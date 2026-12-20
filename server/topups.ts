/**
 * Putting money on cards.
 *
 * An online top-up starts PENDING and adds nothing. Only settleTopUp adds the
 * money, after the provider itself said it was paid, and only once: it locks the
 * top-up, and the ledger refuses the same key twice.
 *
 * Locks are always taken top-up first, then card.
 */

import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type {
  AdminTopUp,
  AppTopUpRequest,
  AppTopUpResponse,
  CashTopUpRequest,
  Checkout,
  CheckPendingResponse,
  OnlineProvider,
  Page,
  StartTopUpRequest,
  TopUp,
} from '../shared/api.js';
import { PAISA_PER_RUPEE } from '../shared/money.js';
import { BALANCE_CAP_PAISA } from '../shared/transitions.js';
import { cardBalance, requireCardId, unknownCard } from './cards.js';
import {
  PAYMENT_WINDOW_MS,
  PENDING_CHECKED_AT_ONCE,
  TOP_UP_MIN_PAISA,
  WALLET_RECENT,
} from './config.js';
import type { Db } from './db/client.js';
import { cards, onlineProviders, profiles, topups } from './db/schema.js';
import { ApiProblem } from './errors.js';
import { hasId } from './ids.js';
import { badRequest, requireOneOf, requireWholeNumber } from './input.js';
import type { Unchecked } from './input.js';
import { postTransaction } from './ledger.js';
import { afterNewest, newestFirst, readPage, toPage } from './paging.js';
import type { PageQuery } from './paging.js';
import type { PaymentProvider, PaymentProviders, PaymentState } from './payments.js';

type CardRow = typeof cards.$inferSelect;
type TopUpRow = typeof topups.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// ---- Reading ----

function selectTopUps(db: Db, where: SQL | undefined) {
  return db
    .select({ topup: topups, cardUid: cards.tagSerial, email: profiles.email })
    .from(topups)
    .innerJoin(cards, eq(cards.id, topups.cardId))
    .innerJoin(profiles, eq(profiles.id, topups.createdBy))
    .where(where)
    .$dynamic();
}

type JoinedRow = Awaited<ReturnType<typeof selectTopUps>>[number];

function topUp({ topup, cardUid }: JoinedRow): TopUp {
  return {
    id: topup.id,
    cardUid,
    amountPaisa: topup.amountPaisa,
    provider: topup.provider,
    status: topup.status,
    held: topup.review === 'OVER_LIMIT',
    providerReference: topup.providerReference,
    receiptNumber:
      topup.receiptNumber === null ? null : `EK-${String(topup.receiptNumber).padStart(6, '0')}`,
    createdAt: topup.createdAt.toISOString(),
    paidAt: topup.paidAt?.toISOString() ?? null,
  };
}

function adminTopUp(row: JoinedRow): AdminTopUp {
  return { ...topUp(row), createdByEmail: row.email, review: row.topup.review };
}

async function pageOfTopUps<T>(
  db: Db,
  where: SQL | undefined,
  query: PageQuery,
  toItem: (row: JoinedRow) => T,
): Promise<Page<T>> {
  const { limit, after } = readPage(query);
  const rows = await selectTopUps(db, and(where, afterNewest(topups.createdAt, topups.id, after)))
    .orderBy(...newestFirst(topups.createdAt, topups.id))
    .limit(limit + 1);
  return toPage(rows, limit, ({ topup }) => [topup.createdAt.toISOString(), topup.id], toItem);
}

/**
 * A passenger's top-ups: those they started, and any on a card they hold. Not
 * those on the card from before its last holder let go of it.
 */
function visibleTo(userId: string): SQL | undefined {
  return or(
    eq(topups.createdBy, userId),
    and(
      eq(cards.holderId, userId),
      sql`${topups.createdAt} > coalesce(${cards.unlinkedAt}, '-infinity')`,
    ),
  );
}

/** The latest top-ups that reached a card, for the first screen of the wallet. */
export async function recentTopUps(db: Db, userId: string): Promise<TopUp[]> {
  const rows = await selectTopUps(
    db,
    and(visibleTo(userId), eq(topups.status, 'PAID'), isNull(topups.review)),
  )
    .orderBy(...newestFirst(topups.createdAt, topups.id))
    .limit(WALLET_RECENT);
  return rows.map(topUp);
}

export function listMyTopUps(db: Db, userId: string, query: PageQuery): Promise<Page<TopUp>> {
  return pageOfTopUps(db, visibleTo(userId), query, topUp);
}

/** Every top-up, or with ?review=true only those that need a person to look at them. */
export function listAllTopUps(
  db: Db,
  query: PageQuery & { review?: unknown },
): Promise<Page<AdminTopUp>> {
  const flagged = query.review === 'true' ? sql`${topups.review} is not null` : undefined;
  return pageOfTopUps(db, flagged, query, adminTopUp);
}

async function findTopUp(db: Db, where: SQL | undefined): Promise<JoinedRow> {
  const [row] = await selectTopUps(db, where);
  if (row === undefined) throw new ApiProblem('UNKNOWN_TOP_UP', 'There is no such top-up.');
  return row;
}

export async function getMyTopUp(db: Db, userId: string, id: string): Promise<TopUp> {
  return topUp(await findTopUp(db, and(hasId(topups.id, id), visibleTo(userId))));
}

// ---- The limit ----

/** Lock a card, so that two top-ups at once cannot each think the room is theirs. */
async function lockCard(tx: Db, where: SQL | undefined): Promise<CardRow | undefined> {
  const [card] = await tx.select().from(cards).where(where).for('no key update');
  return card;
}

/** Refuse a top-up that would not fit if every payment still on its way arrived too. */
async function requireRoom(tx: Db, card: CardRow, amountPaisa: number): Promise<void> {
  if (card.status === 'BLOCKED') {
    throw new ApiProblem('CARD_BLOCKED', 'This card is blocked, so no money can be put on it.');
  }
  const [{ pending }] = await tx
    .select({ pending: sql<number>`coalesce(sum(${topups.amountPaisa}), 0)`.mapWith(Number) })
    .from(topups)
    .where(and(eq(topups.cardId, card.id), eq(topups.status, 'PENDING')));
  const room = BALANCE_CAP_PAISA - (await cardBalance(tx, card.id)) - pending;
  if (amountPaisa > room) {
    const most = Math.max(0, Math.floor(room / PAISA_PER_RUPEE));
    const waiting = pending > 0 ? ' Payments that are not finished yet count too.' : '';
    throw new ApiProblem(
      'BALANCE_CAP_EXCEEDED',
      `A card holds up to Rs ${BALANCE_CAP_PAISA / PAISA_PER_RUPEE}. This one has room for Rs ${most}.${waiting}`,
    );
  }
}

function requireAmount(value: unknown): number {
  const amount = requireWholeNumber(value, 'amountPaisa', TOP_UP_MIN_PAISA, BALANCE_CAP_PAISA);
  if (amount % PAISA_PER_RUPEE !== 0) {
    throw badRequest('amountPaisa must be whole rupees, in paisa: Rs 100 is 10000.');
  }
  return amount;
}

// ---- Cash ----

/**
 * Cash handed to an admin. requestId is the admin page's own id for the top-up:
 * sent twice, by a double click or a lost answer, it gives the same receipt again.
 */
export async function cashTopUp(
  db: Db,
  adminId: string,
  cardId: string,
  input: Unchecked<CashTopUpRequest>,
): Promise<AdminTopUp> {
  const uid = requireCardId(cardId);
  const amountPaisa = requireAmount(input.amountPaisa);
  const id = String(input.requestId).toLowerCase();
  if (!UUID.test(id)) throw badRequest('requestId must be a new UUID for each top-up.');

  return db.transaction(async (tx) => {
    const card = await lockCard(tx, eq(cards.tagSerial, uid));
    if (card === undefined) throw unknownCard(uid);
    const [seen] = await tx.select().from(topups).where(eq(topups.id, id));
    if (seen !== undefined) {
      const isSame =
        seen.provider === 'CASH' && seen.cardId === card.id && seen.amountPaisa === amountPaisa;
      if (!isSame) throw badRequest('This requestId was used for another top-up.');
      return adminTopUp(await findTopUp(tx, eq(topups.id, id)));
    }
    await requireRoom(tx, card, amountPaisa);
    await tx.insert(topups).values({
      id,
      cardId: card.id,
      createdBy: adminId,
      provider: 'CASH',
      status: 'PAID',
      amountPaisa,
      paidAt: sql`now()`,
      receiptNumber: sql`nextval('topup_receipt_number')`,
    });
    await postTopUp(tx, id, amountPaisa, { account: 'CARD_FLOAT', cardId: card.id });
    return adminTopUp(await findTopUp(tx, eq(topups.id, id)));
  });
}

async function postTopUp(
  tx: Db,
  id: string,
  amountPaisa: number,
  to: { account: 'CARD_FLOAT'; cardId: string } | { account: 'HELD_TOP_UPS' },
): Promise<void> {
  await postTransaction(tx, {
    kind: 'TOP_UP',
    idempotencyKey: `topup:${id}`,
    entries: [
      { account: 'EXTERNAL_CASH', amountPaisa: -amountPaisa },
      { ...to, amountPaisa },
    ],
  });
}

// ---- Online ----

function requireProvider(providers: PaymentProviders, name: OnlineProvider): PaymentProvider {
  const provider = providers[name];
  if (provider === undefined) {
    throw new ApiProblem('PROVIDER_NOT_AVAILABLE', `${name} payments are switched off here.`);
  }
  return provider;
}

/** Start a top-up of a card the passenger holds, and say how to pay for it. */
export async function startTopUp(
  db: Db,
  providers: PaymentProviders,
  userId: string,
  input: Unchecked<StartTopUpRequest>,
  origin: string,
): Promise<{ topUp: TopUp; checkout: Checkout }> {
  const uid = requireCardId(input.cardUid);
  const amountPaisa = requireAmount(input.amountPaisa);
  const name = requireOneOf(input.provider, 'provider', onlineProviders);
  const provider = requireProvider(providers, name);

  const row = await db.transaction(async (tx) => {
    const card = await lockCard(tx, and(eq(cards.tagSerial, uid), eq(cards.holderId, userId)));
    if (card === undefined) throw unknownCard(uid);
    await requireRoom(tx, card, amountPaisa);
    const [{ id }] = await tx
      .insert(topups)
      .values({ cardId: card.id, createdBy: userId, provider: name, amountPaisa })
      .returning({ id: topups.id });
    return findTopUp(tx, eq(topups.id, id));
  });
  const returnUrl = `${origin}/api/payments/${name.toLowerCase()}/return/${row.topup.id}`;
  let started: Awaited<ReturnType<PaymentProvider['checkout']>>;
  try {
    started = await provider.checkout(row.topup, returnUrl);
  } catch (error) {
    // No payment page, so nothing can be paid: the top-up must not stay pending and hold room.
    await db.update(topups).set({ status: 'FAILED' }).where(eq(topups.id, row.topup.id));
    throw error;
  }
  const { reference, ...checkout } = started;
  if (reference === undefined) return { topUp: topUp(row), checkout };
  await db.update(topups).set({ providerReference: reference }).where(eq(topups.id, row.topup.id));
  return { topUp: { ...topUp(row), providerReference: reference }, checkout };
}

/**
 * Act on what a provider said about a top-up. The only place online money is
 * added. `gaveUp` is true when the passenger came back without having paid.
 *
 * FAILED is not final: a payment confirmed later is still taken, so that money
 * someone really paid is never lost.
 */
async function settleTopUp(
  db: Db,
  id: string,
  result: PaymentState,
  { gaveUp }: { gaveUp: boolean },
): Promise<void> {
  await db.transaction(async (tx) => {
    const [topup] = await tx.select().from(topups).where(eq(topups.id, id)).for('update');
    if (topup.status === 'PAID') return;
    const save = (change: Partial<TopUpRow>) =>
      tx
        .update(topups)
        .set({ ...change, lastCheckedAt: sql`now()` })
        .where(eq(topups.id, id));

    if (result.state === 'PENDING') {
      await save({});
      return;
    }
    if (result.state === 'UNCLEAR') {
      await save({ review: 'UNCLEAR' });
      return;
    }
    if (result.state === 'FAILED' || result.state === 'NOT_FOUND') {
      // "Not found" is also what a provider says before the passenger gets there.
      const expired = Date.now() - topup.createdAt.getTime() > PAYMENT_WINDOW_MS;
      await save(result.state === 'FAILED' || gaveUp || expired ? { status: 'FAILED' } : {});
      return;
    }

    const { reference } = result;
    if (result.amountPaisa !== topup.amountPaisa) {
      await save({ review: 'AMOUNT_DIFFERS', providerReference: reference });
      return;
    }
    await lockCard(tx, eq(cards.id, topup.cardId));
    const fits = (await cardBalance(tx, topup.cardId)) + topup.amountPaisa <= BALANCE_CAP_PAISA;
    await postTopUp(
      tx,
      id,
      topup.amountPaisa,
      fits ? { account: 'CARD_FLOAT', cardId: topup.cardId } : { account: 'HELD_TOP_UPS' },
    );
    await save({
      status: 'PAID',
      providerReference: reference,
      paidAt: new Date(),
      review: fits ? null : 'OVER_LIMIT',
    });
  });
}

/**
 * A top-up from the passenger app, which cannot open a payment page yet. It only
 * works with the mock provider, so never outside demo mode. The app's requestId
 * becomes the top-up's id: sent twice, it adds the money once.
 */
export async function topUpFromApp(
  db: Db,
  providers: PaymentProviders,
  userId: string,
  input: Unchecked<AppTopUpRequest>,
): Promise<AppTopUpResponse> {
  requireProvider(providers, 'MOCK');
  const uid = requireCardId(input.cardId);
  const amountPaisa = requireAmount(input.amountPaisa);
  const id = String(input.requestId).toLowerCase();
  if (!UUID.test(id)) throw badRequest('requestId must be a new UUID for each top-up.');
  const card = await db.transaction(async (tx) => {
    const held = await lockCard(tx, and(eq(cards.tagSerial, uid), eq(cards.holderId, userId)));
    if (held === undefined) throw unknownCard(uid);
    const [seen] = await tx.select().from(topups).where(eq(topups.id, id));
    if (seen === undefined) {
      await requireRoom(tx, held, amountPaisa);
      await tx
        .insert(topups)
        .values({ id, cardId: held.id, createdBy: userId, provider: 'MOCK', amountPaisa });
    } else if (seen.cardId !== held.id || seen.amountPaisa !== amountPaisa) {
      throw badRequest('This requestId was used for another top-up.');
    }
    return held;
  });
  await checkMyTopUp(db, providers, userId, id);
  return { balancePaisa: await cardBalance(db, card.id) };
}

/** The provider of an online top-up, or null for cash, which is settled from the start. */
function onlineProviderOf(topup: TopUpRow): OnlineProvider | null {
  return topup.provider === 'CASH' ? null : topup.provider;
}

/**
 * The passenger's browser is back from the provider. Whatever it brought, the
 * provider is asked before any money is added.
 */
export async function returnFromPayment(
  db: Db,
  providers: PaymentProviders,
  providerPath: string,
  id: string,
  query: Record<string, unknown>,
): Promise<void> {
  const { topup } = await findTopUp(db, hasId(topups.id, id));
  const name = onlineProviderOf(topup);
  if (name === null || name.toLowerCase() !== providerPath) {
    throw new ApiProblem('UNKNOWN_TOP_UP', 'There is no such top-up.');
  }
  const provider = requireProvider(providers, name);
  try {
    const saysPaid = provider.readReturn(topup, query);
    await settleTopUp(db, topup.id, await provider.check(topup), { gaveUp: !saysPaid });
  } catch (error) {
    if (!(error instanceof ApiProblem)) throw error;
    // Forged, or the provider is down. The top-up stays as it was and can be checked again.
    console.error(`top-up ${topup.id}: ${error.code}`);
  }
}

/** Ask the provider again, for a passenger who closed the browser before coming back. */
export async function checkMyTopUp(
  db: Db,
  providers: PaymentProviders,
  userId: string,
  id: string,
): Promise<TopUp> {
  const { topup } = await findTopUp(db, and(hasId(topups.id, id), visibleTo(userId)));
  const name = onlineProviderOf(topup);
  if (name !== null && topup.status !== 'PAID') {
    const result = await requireProvider(providers, name).check(topup);
    await settleTopUp(db, topup.id, result, { gaveUp: false });
  }
  return getMyTopUp(db, userId, id);
}

/** Ask about the pending top-ups that have waited longest since they were last asked about. */
export async function checkPendingTopUps(
  db: Db,
  providers: PaymentProviders,
): Promise<CheckPendingResponse> {
  const names = onlineProviders.filter((name) => providers[name] !== undefined);
  const pending = await db
    .select()
    .from(topups)
    .where(and(eq(topups.status, 'PENDING'), inArray(topups.provider, names)))
    .orderBy(sql`${topups.lastCheckedAt} asc nulls first`, asc(topups.createdAt))
    .limit(PENDING_CHECKED_AT_ONCE);
  const outcomes = await Promise.allSettled(
    pending.map(async (topup) => {
      const provider = requireProvider(providers, topup.provider as OnlineProvider);
      await settleTopUp(db, topup.id, await provider.check(topup), { gaveUp: false });
    }),
  );
  const ids = pending.map((topup) => topup.id);
  const countNow = (status: TopUpRow['status']) =>
    db.$count(topups, and(inArray(topups.id, ids), eq(topups.status, status)));
  return {
    checked: pending.length,
    paid: await countNow('PAID'),
    failed: await countNow('FAILED'),
    notAnswered: outcomes.filter((outcome) => outcome.status === 'rejected').length,
  };
}

/** Put held money on its card, once there is room for it. */
export async function releaseTopUp(db: Db, id: string): Promise<AdminTopUp> {
  return db.transaction(async (tx) => {
    const [topup] = await tx.select().from(topups).where(hasId(topups.id, id)).for('update');
    if (topup === undefined) {
      throw new ApiProblem('UNKNOWN_TOP_UP', 'There is no such top-up.');
    }
    if (topup.review !== 'OVER_LIMIT') {
      throw new ApiProblem('TOP_UP_NOT_HELD', 'No money is being held for this top-up.');
    }
    const card = (await lockCard(tx, eq(cards.id, topup.cardId))) as CardRow;
    await requireRoom(tx, card, topup.amountPaisa);
    await postTransaction(tx, {
      kind: 'TOP_UP',
      idempotencyKey: `topup:${topup.id}:released`,
      entries: [
        { account: 'HELD_TOP_UPS', amountPaisa: -topup.amountPaisa },
        { account: 'CARD_FLOAT', cardId: topup.cardId, amountPaisa: topup.amountPaisa },
      ],
    });
    await tx.update(topups).set({ review: null }).where(eq(topups.id, topup.id));
    return adminTopUp(await findTopUp(tx, eq(topups.id, topup.id)));
  });
}
