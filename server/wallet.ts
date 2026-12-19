/**
 * The passenger's wallet, under /api/wallet (app.ts lets in PASSENGERs only).
 *
 *   GET  /api/wallet           the passenger's cards with balances, recent trips and top-ups
 *   POST /api/wallet/cards     link a card by its number (the chip's id, read by a tap or typed)
 *   POST /api/wallet/topups    add money to one of the passenger's cards
 *
 * Top-ups are demo money for now: they come from EXTERNAL_CASH with no payment
 * behind them. A payment gateway replaces that one posting later.
 */

import { randomBytes } from 'node:crypto';
import { and, desc, eq, gt, inArray, ne } from 'drizzle-orm';
import { Router } from 'express';
import { effectiveTier } from '../shared/cardRecord.js';
import { rupeesToPaisa } from '../shared/money.js';
import { cardBalances } from './accounts.js';
import type { Db } from './db/client.js';
import { cards, ledgerEntries, ledgerTransactions, operators, routes, trips } from './db/schema.js';
import { postTransaction } from './ledger.js';

/** A regular card never needs renewing. */
export const REGULAR_TIER_EXPIRY = new Date(Date.UTC(2100, 0, 1));

export const WALLET_TOPUP_MIN_PAISA = rupeesToPaisa(10);
export const WALLET_TOPUP_MAX_PAISA = rupeesToPaisa(5000);
/** How many trips and top-ups the wallet page lists. */
const WALLET_HISTORY_LENGTH = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A card number as typed, in the stored form: uppercase hex, no spaces, colons or dashes. */
export function normalizeCardNumber(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const number = raw.replace(/[\s:-]/g, '').toUpperCase();
  return /^[0-9A-F]{4,24}$/.test(number) ? number : null;
}

function seconds(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}

export function walletRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const userId: string = res.locals.user.id;
    const now = new Date();
    const held = await db.select().from(cards).where(eq(cards.holderId, userId)).orderBy(cards.id);
    const ids = held.map((card) => card.id);
    const balances = await cardBalances(db, ids);

    const recentTrips =
      ids.length === 0
        ? []
        : await db
            .select({
              id: trips.id,
              cardId: trips.cardId,
              status: trips.status,
              startedAt: trips.startedAt,
              endedAt: trips.endedAt,
              distanceMetres: trips.distanceMetres,
              farePaisa: trips.farePaisa,
              busId: trips.vehicleId,
              routeName: routes.name,
              operatorName: operators.name,
            })
            .from(trips)
            .innerJoin(routes, eq(routes.id, trips.routeId))
            .innerJoin(operators, eq(operators.id, trips.operatorId))
            .where(inArray(trips.cardId, ids))
            .orderBy(desc(trips.startedAt))
            .limit(WALLET_HISTORY_LENGTH);

    const topUps =
      ids.length === 0
        ? []
        : await db
            .select({
              cardId: ledgerEntries.cardId,
              amountPaisa: ledgerEntries.amountPaisa,
              at: ledgerTransactions.createdAt,
            })
            .from(ledgerEntries)
            .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.transactionId))
            .where(
              and(
                eq(ledgerTransactions.kind, 'TOP_UP'),
                eq(ledgerEntries.account, 'CARD_FLOAT'),
                gt(ledgerEntries.amountPaisa, 0),
                inArray(ledgerEntries.cardId, ids),
              ),
            )
            .orderBy(desc(ledgerTransactions.createdAt))
            .limit(WALLET_HISTORY_LENGTH);

    res.json({
      topUpLimits: { minPaisa: WALLET_TOPUP_MIN_PAISA, maxPaisa: WALLET_TOPUP_MAX_PAISA },
      cards: held.map((card) => ({
        id: card.id,
        number: card.tagSerial,
        tier: effectiveTier(card.tier, seconds(card.tierExpiry), seconds(now)),
        blocked: card.status === 'BLOCKED',
        balancePaisa: balances.get(card.id) ?? 0,
      })),
      trips: recentTrips,
      topUps,
    });
  });

  /**
   * Links a card to this account. Any NFC card works: a number nobody has seen
   * yet becomes a new regular card. One card per account: linking another card
   * unlinks the old one, which keeps its balance.
   */
  router.post('/cards', async (req, res) => {
    const userId: string = res.locals.user.id;
    const number = normalizeCardNumber(req.body?.number);
    if (number === null) {
      res.status(400).json({ error: 'BAD_CARD_NUMBER' });
      return;
    }
    await db
      .insert(cards)
      .values({
        id: randomBytes(12).toString('base64url'),
        tagSerial: number,
        tier: 'REGULAR',
        tierExpiry: REGULAR_TIER_EXPIRY,
      })
      .onConflictDoNothing();
    const [card] = await db.select().from(cards).where(eq(cards.tagSerial, number));
    if (card.holderId !== null && card.holderId !== userId) {
      res.status(409).json({ error: 'CARD_TAKEN' });
      return;
    }
    const unlinked = await db.transaction(async (tx) => {
      const old = await tx
        .update(cards)
        .set({ holderId: null })
        .where(and(eq(cards.holderId, userId), ne(cards.id, card.id)))
        .returning({ id: cards.id });
      await tx.update(cards).set({ holderId: userId }).where(eq(cards.id, card.id));
      return old.length;
    });
    res.json({ id: card.id, number: card.tagSerial, replacedOldCard: unlinked > 0 });
  });

  router.post('/topups', async (req, res) => {
    const userId: string = res.locals.user.id;
    const { cardId, amountPaisa, requestId } = (req.body ?? {}) as Record<string, unknown>;
    if (
      typeof cardId !== 'string' ||
      typeof requestId !== 'string' ||
      !UUID.test(requestId) ||
      !Number.isSafeInteger(amountPaisa) ||
      (amountPaisa as number) < WALLET_TOPUP_MIN_PAISA ||
      (amountPaisa as number) > WALLET_TOPUP_MAX_PAISA
    ) {
      res.status(400).json({ error: 'BAD_TOP_UP' });
      return;
    }
    const [card] = await db
      .select()
      .from(cards)
      .where(and(eq(cards.id, cardId), eq(cards.holderId, userId)));
    if (card === undefined) {
      res.status(404).json({ error: 'NOT_YOUR_CARD' });
      return;
    }
    if (card.status === 'BLOCKED') {
      res.status(409).json({ error: 'CARD_BLOCKED' });
      return;
    }
    try {
      // The request id makes a double-click or a retry post once.
      await postTransaction(db, {
        kind: 'TOP_UP',
        idempotencyKey: `wallet-topup:${requestId}`,
        entries: [
          { account: 'EXTERNAL_CASH', amountPaisa: -(amountPaisa as number) },
          { account: 'CARD_FLOAT', cardId: card.id, amountPaisa: amountPaisa as number },
        ],
      });
    } catch {
      res.status(409).json({ error: 'REQUEST_ID_REUSED' });
      return;
    }
    const balances = await cardBalances(db, [card.id]);
    res.json({ balancePaisa: balances.get(card.id) });
  });

  return router;
}
