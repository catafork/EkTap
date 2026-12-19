/**
 * /api/wallet. server/app.ts lets only a PASSENGER in.
 *
 * Every query is limited to cards the person holds. Someone else's card is
 * answered exactly like one that does not exist.
 */

import { createHash } from 'node:crypto';
import { and, eq, gt, isNull, lt, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { Router } from 'express';
import type { Request, Response } from 'express';
import type {
  ClaimCodeResponse,
  LinkCardRequest,
  Page,
  StartTopUpResponse,
  TopUp,
  Verification,
  WalletCard,
  WalletTrip,
} from '../shared/api.js';
import { isCardId, normaliseCardId } from '../shared/cardId.js';
import { requireCardId, selectCards, unknownCard } from './cards.js';
import { CLAIM_CODE_VALID_MS, CLAIM_MAX_WRONG_TRIES } from './config.js';
import type { Services } from './dailyJob.js';
import type { Db } from './db/client.js';
import { cardClaims, cards, trips } from './db/schema.js';
import { ApiProblem } from './errors.js';
import { newCode } from './ids.js';
import type { Unchecked } from './input.js';
import { afterId, afterNewest, idOrder, newestFirst, readPage, toPage } from './paging.js';
import { selectTrips, tripRecord } from './reports.js';
import { giveBackTry, takeTry } from './signInTries.js';
import { checkMyTopUp, getMyTopUp, listMyTopUps, startTopUp } from './topups.js';
import { applyForTier, listMyVerifications } from './verifications.js';

// ---- Linking ----

function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

/** A code that lets one person link a card, once, within a day. It replaces any earlier one. */
export async function createClaimCode(db: Db, cardId: string): Promise<ClaimCodeResponse> {
  const uid = requireCardId(cardId);
  const [card] = await db.select().from(cards).where(eq(cards.tagSerial, uid));
  if (card === undefined) throw unknownCard(uid);
  if (card.holderId !== null) {
    throw new ApiProblem('CARD_HAS_HOLDER', 'Someone holds this card. Unlink it first.');
  }
  const code = newCode();
  const claim = {
    codeHash: hashCode(code),
    tries: 0,
    expiresAt: new Date(Date.now() + CLAIM_CODE_VALID_MS),
  };
  await db
    .insert(cardClaims)
    .values({ cardId: card.id, ...claim })
    .onConflictDoUpdate({ target: cardClaims.cardId, set: claim });
  return { uid, code, expiresAt: claim.expiresAt.toISOString() };
}

/**
 * Link a card to a person. Each person gets a number of wrong tries, and so does
 * each code, as anyone can make more logins. Whatever is wrong, the answer is the
 * same, so that it says nothing about which cards exist.
 */
async function linkCard(db: Db, userId: string, input: Unchecked<LinkCardRequest>): Promise<string> {
  const uid = typeof input.cardUid === 'string' ? normaliseCardId(input.cardUid) : '';
  const code = typeof input.code === 'string' ? input.code.trim().toUpperCase() : '';
  const tryKey = `claim:${userId}`;
  if (!(await takeTry(db, tryKey))) {
    throw new ApiProblem('TOO_MANY_TRIES', 'Too many wrong codes. Wait 15 minutes and try again.');
  }
  const wrong = new ApiProblem(
    'UNKNOWN_CARD_OR_CODE',
    'This card id and code do not go together, or the code is too old. Ask for a new code.',
  );
  if (!isCardId(uid)) throw wrong;

  // Counted before the code is looked at, so that many tries at once cannot slip through.
  const [claim] = await db
    .update(cardClaims)
    .set({ tries: sql`${cardClaims.tries} + 1` })
    .from(cards)
    .where(
      and(
        eq(cards.id, cardClaims.cardId),
        eq(cards.tagSerial, uid),
        gt(cardClaims.expiresAt, sql`now()`),
        lt(cardClaims.tries, CLAIM_MAX_WRONG_TRIES),
      ),
    )
    .returning({ cardId: cardClaims.cardId, codeHash: cardClaims.codeHash });
  if (claim === undefined || claim.codeHash !== hashCode(code)) throw wrong;

  await db.transaction(async (tx) => {
    // Deleting the code is what makes it work once: a second request finds nothing to delete.
    const used = await tx
      .delete(cardClaims)
      .where(and(eq(cardClaims.cardId, claim.cardId), eq(cardClaims.codeHash, claim.codeHash)))
      .returning();
    const linked = await tx
      .update(cards)
      .set({ holderId: userId })
      .where(and(eq(cards.id, claim.cardId), isNull(cards.holderId)))
      .returning();
    if (used.length === 0 || linked.length === 0) throw wrong;
  });
  await giveBackTry(db, tryKey);
  return uid;
}

/** Let go of a card. The next holder must not see this one's trips, so note when it happened. */
export async function unlinkCard(db: Db, where: SQL | undefined): Promise<boolean> {
  const unlinked = await db
    .update(cards)
    .set({ holderId: null, unlinkedAt: sql`now()` })
    .where(where)
    .returning();
  return unlinked.length > 0;
}

// ---- Reading ----

function holds(userId: string): SQL {
  return eq(cards.holderId, userId);
}

function selectWalletCards(db: Db, where: SQL | undefined) {
  return selectCards(db, where, {
    changedAt: sql<Date | null>`(
      select max(t.created_at) from ledger_entries e
      join ledger_transactions t on t.id = e.transaction_id
      where e.card_id = ${cards.id}
    )`.mapWith(cards.updatedAt),
    pending: sql<number>`(
      select coalesce(sum(p.amount_paisa), 0) from topups p
      where p.card_id = ${cards.id} and p.status = 'PENDING'
    )`.mapWith(Number),
  });
}

type WalletRow = Awaited<ReturnType<typeof selectWalletCards>>[number];

function walletCard({ card, balancePaisa, changedAt, pending }: WalletRow): WalletCard {
  return {
    uid: card.tagSerial,
    tier: card.tier,
    tierExpiry: card.tierExpiry.toISOString(),
    status: card.status,
    balancePaisa,
    balanceUpdatedAt: changedAt?.toISOString() ?? null,
    pendingTopUpsPaisa: pending,
  };
}

export function walletRouter(db: Db, { payments, photos }: Services): Router {
  const router = Router();
  const me = (res: Response): string => res.locals.user.id;

  const myCard = (res: Response, uid: string) => and(eq(cards.tagSerial, uid), holds(me(res)));

  async function getMyCard(res: Response, uid: string): Promise<WalletCard> {
    const [row] = await selectWalletCards(db, myCard(res, uid));
    if (row === undefined) throw unknownCard(uid);
    return walletCard(row);
  }

  // ---- Cards ----

  router.get('/cards', async (req, res: Response<Page<WalletCard>>) => {
    const { limit, after } = readPage(req.query);
    const rows = await selectWalletCards(db, and(holds(me(res)), afterId(cards.tagSerial, after)))
      .orderBy(idOrder(cards.tagSerial))
      .limit(limit + 1);
    res.json(toPage(rows, limit, ({ card }) => [card.tagSerial], walletCard));
  });

  router.post('/cards', async (req, res: Response<WalletCard>) => {
    const uid = await linkCard(db, me(res), req.body ?? {});
    res.status(201).json(await getMyCard(res, uid));
  });

  router.post('/cards/:uid/unlink', async (req, res: Response<{ uid: string }>) => {
    const uid = requireCardId(req.params.uid);
    if (!(await unlinkCard(db, myCard(res, uid)))) throw unknownCard(uid);
    res.json({ uid });
  });

  router.post('/cards/:uid/report-lost', async (req, res: Response<WalletCard>) => {
    const uid = requireCardId(req.params.uid);
    // A card an admin blocked keeps the admin's reason.
    await db
      .update(cards)
      .set({ status: 'BLOCKED', statusReason: 'Reported lost by its holder' })
      .where(and(myCard(res, uid), eq(cards.status, 'ACTIVE')));
    res.json(await getMyCard(res, uid));
  });

  // ---- Trips ----

  router.get('/trips', async (req, res: Response<Page<WalletTrip>>) => {
    const { limit, after } = readPage(req.query);
    const uid = req.query.cardUid === undefined ? null : requireCardId(req.query.cardUid);
    if (uid !== null) await getMyCard(res, uid);
    const order = newestFirst(trips.startedAt, trips.id);
    const ids = db
      .select({ id: trips.id })
      .from(trips)
      .innerJoin(cards, eq(cards.id, trips.cardId))
      .where(
        and(
          holds(me(res)),
          uid === null ? undefined : eq(cards.tagSerial, uid),
          // Not the rides of whoever held the card before.
          sql`${trips.startedAt} > coalesce(${cards.unlinkedAt}, '-infinity')`,
          afterNewest(trips.startedAt, trips.id, after),
        ),
      )
      .orderBy(...order)
      .limit(limit + 1);
    const rows = await selectTrips(db, ids).orderBy(...order);
    res.json(
      toPage(
        rows,
        limit,
        ({ trip }) => [trip.startedAt.toISOString(), trip.id],
        (row) => {
          const trip = tripRecord(row);
          return {
            id: trip.id,
            cardUid: row.cardUid,
            status: trip.status,
            startedAt: trip.startedAt,
            endedAt: trip.endedAt,
            route: trip.route,
            plate: trip.vehicle.plate,
            distanceMetres: trip.distanceMetres,
            fullFarePaisa: trip.fullFarePaisa,
            discountPaisa: trip.discountPaisa,
            farePaisa: trip.farePaisa,
          };
        },
      ),
    );
  });

  // ---- Top-ups ----

  router.get('/topups', async (req, res: Response<Page<TopUp>>) => {
    res.json(await listMyTopUps(db, me(res), req.query));
  });

  router.post('/topups', async (req: Request, res: Response<StartTopUpResponse>) => {
    const origin = `${req.protocol}://${req.host}`;
    res.status(201).json(await startTopUp(db, payments, me(res), req.body ?? {}, origin));
  });

  router.get('/topups/:id', async (req, res: Response<TopUp>) => {
    res.json(await getMyTopUp(db, me(res), req.params.id));
  });

  router.post('/topups/:id/check', async (req, res: Response<TopUp>) => {
    res.json(await checkMyTopUp(db, payments, me(res), req.params.id));
  });

  // ---- Student and senior fares ----

  router.get('/verifications', async (req, res: Response<Page<Verification>>) => {
    res.json(await listMyVerifications(db, me(res), req.query));
  });

  router.post('/verifications', async (req: Request, res: Response<Verification>) => {
    res.status(201).json(await applyForTier(db, photos, me(res), req.body ?? {}));
  });

  return router;
}
