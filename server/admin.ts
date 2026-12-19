/**
 * The admin's console, under /api/admin (app.ts lets in ADMINs only).
 *
 *   GET   /api/admin                       totals, every bus company, routes and cards
 *   POST  /api/admin/operators             set up a bus company for an owner's login
 *   PATCH /api/admin/operators/:id         change the fare split, or issue a new conductor code
 *   POST  /api/admin/operators/:id/buses   add a bus to a company
 *   POST  /api/admin/cards                 issue a card
 *   PATCH /api/admin/cards/:id             block or unblock a card
 *
 * Owners are found by the email they signed up with, read from Supabase's
 * auth.users. An owner signs up on the website first, then the admin sets them up.
 */

import { randomBytes, randomInt } from 'node:crypto';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { pgSchema, text, uuid } from 'drizzle-orm/pg-core';
import { Router } from 'express';
import {
  effectiveTier,
  isTier,
  OPERATOR_MAX_LENGTH,
  VEHICLE_MAX_LENGTH,
} from '../shared/cardRecord.js';
import { cardBalances, nepalDay, lastNepalDays } from './accounts.js';
import type { Db } from './db/client.js';
import {
  cards,
  devices,
  ledgerEntries,
  ledgerTransactions,
  operators,
  profiles,
  routes,
  splitRules,
  trips,
  vehicles,
} from './db/schema.js';
import { normalizeCardNumber } from './wallet.js';

/** The owner's share of each fare for a new company. The driver gets the rest. */
const DEFAULT_OWNER_PERCENT = 70;
/** How long a student, senior or tourist card keeps its discount when issued. */
const CONCESSION_DAYS = 365;
/** A regular card never needs renewing. */
const REGULAR_TIER_EXPIRY = new Date(Date.UTC(2100, 0, 1));
/** The most cards the admin page lists, newest first. */
const ADMIN_CARD_LIST_LENGTH = 200;
/** Conductor codes: no 0/O or 1/I, so they read clearly off a sticker. */
const PAIRING_CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIRING_CODE_LENGTH = 6;

function newPairingCode(): string {
  let code = '';
  for (let i = 0; i < PAIRING_CODE_LENGTH; i += 1) {
    code += PAIRING_CODE_LETTERS[randomInt(PAIRING_CODE_LETTERS.length)];
  }
  return code;
}

/** "Sajha Yatayat" → "SAJHA-YATAYAT", cut to fit, with a random tail so it is unique. */
function newOperatorId(name: string): string {
  const tail = randomBytes(2).toString('hex').toUpperCase();
  const base = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, OPERATOR_MAX_LENGTH - tail.length - 1);
  return `${base || 'OP'}-${tail}`;
}

/** A number plate as a bus id: "Ba 2 Kha 4567" → "BA2KHA4567". */
export function normalizePlate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const plate = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return plate.length >= 2 && plate.length <= VEHICLE_MAX_LENGTH ? plate : null;
}

/** Supabase's own login table. Read only, for owners' emails. Not created by our migrations. */
const authUsers = pgSchema('auth').table('users', { id: uuid('id'), email: text('email') });

/** auth.users exists on Supabase only. Elsewhere (tests, a bare Postgres) nobody has an email. */
async function hasAuthUsers(db: Db): Promise<boolean> {
  const result: unknown = await db.execute(sql`select to_regclass('auth.users')::text as found`);
  // postgres-js answers with the rows, PGlite with { rows }.
  const rows = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as {
    found: string | null;
  }[];
  return rows[0]?.found != null;
}

async function emailsOf(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0 || !(await hasAuthUsers(db))) return new Map();
  const rows = await db
    .select({ id: authUsers.id, email: authUsers.email })
    .from(authUsers)
    .where(inArray(authUsers.id, [...ids]));
  return new Map(rows.map((row) => [row.id!, row.email ?? '']));
}

async function userByEmail(db: Db, email: string): Promise<string | null> {
  if (!(await hasAuthUsers(db))) return null;
  const [row] = await db
    .select({ id: authUsers.id })
    .from(authUsers)
    .where(sql`lower(${authUsers.email}) = lower(${email})`)
    .limit(1);
  return row?.id ?? null;
}

function percent(raw: unknown): number | null {
  return Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) <= 100
    ? (raw as number)
    : null;
}

export function adminRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const now = new Date();
    const today = lastNepalDays(1, now)[0];
    const tripDay = nepalDay(trips.endedAt);

    const [float] = await db
      .select({ total: sql<string>`coalesce(sum(${ledgerEntries.amountPaisa}), 0)` })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.account, 'CARD_FLOAT'));
    const [ridesToday] = await db
      .select({
        count: sql<number>`count(*)::int`,
        fares: sql<number>`coalesce(sum(${trips.farePaisa}), 0)::int`,
      })
      .from(trips)
      .where(sql`${tripDay} = ${today}`);
    const [phones] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(devices)
      .where(eq(devices.status, 'ACTIVE'));

    const companies = await db
      .select({
        id: operators.id,
        name: operators.name,
        ownerId: operators.ownerId,
        pairingCode: operators.pairingCode,
        isDemo: operators.isDemo,
        ownerPercent: splitRules.ownerPercent,
        driverPercent: splitRules.driverPercent,
      })
      .from(operators)
      .leftJoin(splitRules, eq(splitRules.operatorId, operators.id))
      .orderBy(operators.name);
    const companyIds = companies.map((company) => company.id);
    const buses =
      companyIds.length === 0
        ? []
        : await db
            .select({
              id: vehicles.id,
              operatorId: vehicles.operatorId,
              routeName: routes.name,
              kind: vehicles.kind,
            })
            .from(vehicles)
            .innerJoin(routes, eq(routes.id, vehicles.routeId))
            .where(inArray(vehicles.operatorId, companyIds))
            .orderBy(vehicles.id);
    const shares = await db
      .select({
        operatorId: ledgerEntries.operatorId,
        earned: sql<string>`coalesce(sum(${ledgerEntries.amountPaisa}) filter (where ${ledgerTransactions.kind} <> 'PAYOUT'), 0)`,
        unpaid: sql<string>`sum(${ledgerEntries.amountPaisa})`,
      })
      .from(ledgerEntries)
      .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.transactionId))
      .where(eq(ledgerEntries.account, 'OPERATOR_PAYABLE'))
      .groupBy(ledgerEntries.operatorId);

    const recentCards = await db
      .select()
      .from(cards)
      .orderBy(desc(cards.updatedAt))
      .limit(ADMIN_CARD_LIST_LENGTH);
    const balances = await cardBalances(
      db,
      recentCards.map((card) => card.id),
    );
    const emails = await emailsOf(db, [
      ...new Set([
        ...companies.map((company) => company.ownerId),
        ...recentCards.flatMap((card) => (card.holderId === null ? [] : [card.holderId])),
      ]),
    ]);
    const nowSeconds = Math.floor(now.getTime() / 1000);

    res.json({
      totals: {
        cardBalancesPaisa: Number(float.total),
        ridesToday: ridesToday.count,
        faresTodayPaisa: ridesToday.fares,
        activePhones: phones.count,
      },
      companies: companies.map((company) => {
        const share = shares.find((row) => row.operatorId === company.id);
        return {
          id: company.id,
          name: company.name,
          isDemo: company.isDemo,
          ownerEmail: emails.get(company.ownerId) ?? null,
          pairingCode: company.pairingCode,
          ownerPercent: company.ownerPercent,
          driverPercent: company.driverPercent,
          earnedPaisa: Number(share?.earned ?? 0),
          unpaidPaisa: Number(share?.unpaid ?? 0),
          buses: buses.filter((bus) => bus.operatorId === company.id),
        };
      }),
      routes: await db
        .select({ id: routes.id, name: routes.name })
        .from(routes)
        .orderBy(routes.name),
      cards: recentCards.map((card) => ({
        id: card.id,
        number: card.tagSerial,
        tier: effectiveTier(card.tier, Math.floor(card.tierExpiry.getTime() / 1000), nowSeconds),
        blocked: card.status === 'BLOCKED',
        balancePaisa: balances.get(card.id) ?? 0,
        holderEmail: card.holderId === null ? null : (emails.get(card.holderId) ?? null),
      })),
    });
  });

  router.post('/operators', async (req, res) => {
    const { ownerEmail, name } = (req.body ?? {}) as Record<string, unknown>;
    const ownerPercent = percent(req.body?.ownerPercent ?? DEFAULT_OWNER_PERCENT);
    if (
      typeof ownerEmail !== 'string' ||
      typeof name !== 'string' ||
      name.trim() === '' ||
      ownerPercent === null
    ) {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    const ownerId = await userByEmail(db, ownerEmail.trim());
    if (ownerId === null) {
      res.status(404).json({ error: 'NO_SUCH_USER' });
      return;
    }
    const id = newOperatorId(name.trim());
    const pairingCode = newPairingCode();
    await db.transaction(async (tx) => {
      await tx
        .insert(profiles)
        .values({ id: ownerId, role: 'OWNER' })
        .onConflictDoUpdate({ target: profiles.id, set: { role: 'OWNER' } });
      await tx.insert(operators).values({ id, name: name.trim(), ownerId, pairingCode });
      await tx
        .insert(splitRules)
        .values({ operatorId: id, ownerPercent, driverPercent: 100 - ownerPercent });
    });
    res.json({ id, pairingCode });
  });

  router.patch('/operators/:id', async (req, res) => {
    const id = String(req.params.id);
    const [company] = await db.select().from(operators).where(eq(operators.id, id));
    if (company === undefined) {
      res.status(404).json({ error: 'NO_SUCH_OPERATOR' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.ownerPercent !== undefined) {
      const ownerPercent = percent(body.ownerPercent);
      if (ownerPercent === null) {
        res.status(400).json({ error: 'BAD_PERCENT' });
        return;
      }
      await db
        .insert(splitRules)
        .values({ operatorId: id, ownerPercent, driverPercent: 100 - ownerPercent })
        .onConflictDoUpdate({
          target: splitRules.operatorId,
          set: { ownerPercent, driverPercent: 100 - ownerPercent },
        });
    }
    if (body.newPairingCode === true) {
      await db.update(operators).set({ pairingCode: newPairingCode() }).where(eq(operators.id, id));
    }
    const [updated] = await db
      .select({
        id: operators.id,
        pairingCode: operators.pairingCode,
        ownerPercent: splitRules.ownerPercent,
      })
      .from(operators)
      .leftJoin(splitRules, eq(splitRules.operatorId, operators.id))
      .where(eq(operators.id, id));
    res.json(updated);
  });

  router.post('/operators/:id/buses', async (req, res) => {
    const operatorId = String(req.params.id);
    const plate = normalizePlate(req.body?.plate);
    const routeId: unknown = req.body?.routeId;
    if (plate === null || typeof routeId !== 'string') {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    const [company] = await db.select().from(operators).where(eq(operators.id, operatorId));
    const [route] = await db.select().from(routes).where(eq(routes.id, routeId));
    if (company === undefined || route === undefined) {
      res.status(404).json({ error: 'NO_SUCH_OPERATOR_OR_ROUTE' });
      return;
    }
    const [added] = await db
      .insert(vehicles)
      .values({ id: plate, operatorId, routeId, kind: 'BUS' })
      .onConflictDoNothing()
      .returning({ id: vehicles.id });
    if (added === undefined) {
      res.status(409).json({ error: 'BUS_EXISTS' });
      return;
    }
    res.json(added);
  });

  router.post('/cards', async (req, res) => {
    const number = normalizeCardNumber(req.body?.number);
    const tier: unknown = req.body?.tier;
    if (number === null || !isTier(tier)) {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    const tierExpiry =
      tier === 'REGULAR'
        ? REGULAR_TIER_EXPIRY
        : new Date(Date.now() + CONCESSION_DAYS * 24 * 60 * 60_000);
    const [issued] = await db
      .insert(cards)
      .values({ id: randomBytes(12).toString('base64url'), tagSerial: number, tier, tierExpiry })
      .onConflictDoNothing()
      .returning({ id: cards.id, number: cards.tagSerial });
    if (issued === undefined) {
      res.status(409).json({ error: 'CARD_EXISTS' });
      return;
    }
    res.json(issued);
  });

  router.patch('/cards/:id', async (req, res) => {
    const blocked: unknown = req.body?.blocked;
    if (typeof blocked !== 'boolean') {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    const [updated] = await db
      .update(cards)
      .set({ status: blocked ? 'BLOCKED' : 'ACTIVE' })
      .where(eq(cards.id, String(req.params.id)))
      .returning({ id: cards.id, status: cards.status });
    if (updated === undefined) {
      res.status(404).json({ error: 'NO_SUCH_CARD' });
      return;
    }
    res.json({ id: updated.id, blocked: updated.status === 'BLOCKED' });
  });

  return router;
}
