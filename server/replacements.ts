/**
 * Moving a lost card's balance to a new card.
 *
 * The old card is blocked at once, but a bus without internet may still hold its
 * last trips. So the balance waits 48 hours, and is then moved through the ledger.
 * Anything that arrives on the old card later, a trip or a top-up, is moved after it.
 */

import { and, asc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { CardReplacement, Page, ReplaceCardRequest } from '../shared/api.js';
import { PAISA_PER_RUPEE } from '../shared/money.js';
import { BALANCE_CAP_PAISA } from '../shared/transitions.js';
import type { Change } from './audit.js';
import { cardBalance, requireCardId, unknownCard } from './cards.js';
import { REPLACEMENT_WAIT_MS } from './config.js';
import type { Db } from './db/client.js';
import { cardReplacements, cards, verifications } from './db/schema.js';
import { ApiProblem } from './errors.js';
import { hasId, newId } from './ids.js';
import type { Unchecked } from './input.js';
import { postTransaction } from './ledger.js';
import { afterNewest, newestFirst, readPage, toPage } from './paging.js';
import type { PageQuery } from './paging.js';

const oldCards = alias(cards, 'old_card');
const newCards = alias(cards, 'new_card');

function selectReplacements(db: Db, where: SQL | undefined) {
  return db
    .select({
      replacement: cardReplacements,
      oldUid: oldCards.tagSerial,
      newUid: newCards.tagSerial,
    })
    .from(cardReplacements)
    .innerJoin(oldCards, eq(oldCards.id, cardReplacements.oldCardId))
    .innerJoin(newCards, eq(newCards.id, cardReplacements.newCardId))
    .where(where)
    .$dynamic();
}

type Row = Awaited<ReturnType<typeof selectReplacements>>[number];

function toReplacement({ replacement, oldUid, newUid }: Row): CardReplacement {
  return {
    id: replacement.id,
    oldUid,
    newUid,
    createdAt: replacement.createdAt.toISOString(),
    moveAfter: replacement.moveAfter.toISOString(),
    movedAt: replacement.movedAt?.toISOString() ?? null,
    movedPaisa: replacement.movedPaisa,
  };
}

async function getReplacement(db: Db, id: string): Promise<CardReplacement> {
  const [row] = await selectReplacements(db, eq(cardReplacements.id, id));
  return toReplacement(row);
}

export async function listReplacements(
  db: Db,
  query: PageQuery,
): Promise<Page<CardReplacement>> {
  const { limit, after } = readPage(query);
  const { createdAt, id } = cardReplacements;
  const rows = await selectReplacements(db, afterNewest(createdAt, id, after))
    .orderBy(...newestFirst(createdAt, id))
    .limit(limit + 1);
  return toPage(
    rows,
    limit,
    ({ replacement }) => [replacement.createdAt.toISOString(), replacement.id],
    toReplacement,
  );
}

/** Block a lost card and register the one that takes its place, for the same holder and tier. */
export async function replaceCard(
  tx: Db,
  cardId: string,
  input: Unchecked<ReplaceCardRequest>,
): Promise<Change<CardReplacement>> {
  const oldUid = requireCardId(cardId);
  const newUid = requireCardId(input.newCardUid);
  // An application that still waits goes with the holder. Locked before the card, as a decision does.
  const waiting = await tx
    .select({ id: verifications.id })
    .from(verifications)
    .where(
      and(
        inArray(verifications.status, ['UPLOADING', 'PENDING']),
        inArray(
          verifications.cardId,
          tx.select({ id: cards.id }).from(cards).where(eq(cards.tagSerial, oldUid)),
        ),
      ),
    )
    .for('update');
  const [old] = await tx
    .select()
    .from(cards)
    .where(eq(cards.tagSerial, oldUid))
    .for('no key update');
  if (old === undefined) throw unknownCard(oldUid);
  if ((await tx.$count(cardReplacements, eq(cardReplacements.oldCardId, old.id))) > 0) {
    throw new ApiProblem('CARD_REPLACED', `Card ${oldUid} has been replaced already.`);
  }
  const [created] = await tx
    .insert(cards)
    .values({
      id: newId(),
      tagSerial: newUid,
      tier: old.tier,
      tierExpiry: old.tierExpiry,
      holderId: old.holderId,
    })
    .onConflictDoNothing({ target: cards.tagSerial })
    .returning({ id: cards.id });
  if (created === undefined) {
    throw new ApiProblem('CARD_ALREADY_REGISTERED', `Card ${newUid} is already registered.`);
  }
  for (const { id } of waiting) {
    await tx.update(verifications).set({ cardId: created.id }).where(eq(verifications.id, id));
  }
  await tx
    .update(cards)
    .set({ status: 'BLOCKED', statusReason: `Lost, and replaced by ${newUid}` })
    .where(eq(cards.id, old.id));
  const [{ id }] = await tx
    .insert(cardReplacements)
    .values({
      oldCardId: old.id,
      newCardId: created.id,
      moveAfter: new Date(Date.now() + REPLACEMENT_WAIT_MS),
    })
    .returning({ id: cardReplacements.id });
  return {
    status: 201,
    body: await getReplacement(tx, id),
    target: oldUid,
    before: { status: old.status, statusReason: old.statusReason },
  };
}

/**
 * Move whatever is on the old card, once the 48 hours are over. A balance below
 * zero moves too, so that losing a card does not wipe out a debt.
 */
export async function moveBalance(tx: Db, id: string, now: Date): Promise<Change<CardReplacement>> {
  const [replacement] = await tx
    .select()
    .from(cardReplacements)
    .where(hasId(cardReplacements.id, id))
    .for('update');
  if (replacement === undefined) {
    throw new ApiProblem('UNKNOWN_REPLACEMENT', 'There is no such replacement.');
  }
  if (now < replacement.moveAfter) {
    throw new ApiProblem(
      'TOO_EARLY',
      `Trips may still sync. The balance can be moved from ${replacement.moveAfter.toISOString()}.`,
    );
  }
  const { oldCardId, newCardId } = replacement;
  // In the same order every time, so that two moves cannot wait for each other.
  await tx
    .select()
    .from(cards)
    .where(or(eq(cards.id, oldCardId), eq(cards.id, newCardId)))
    .orderBy(asc(cards.id))
    .for('no key update');
  const amountPaisa = await cardBalance(tx, oldCardId);
  if (amountPaisa > 0 && (await cardBalance(tx, newCardId)) + amountPaisa > BALANCE_CAP_PAISA) {
    throw new ApiProblem(
      'BALANCE_CAP_EXCEEDED',
      `The new card has no room for it: a card holds up to Rs ${BALANCE_CAP_PAISA / PAISA_PER_RUPEE}.`,
    );
  }
  if (amountPaisa !== 0) {
    await postTransaction(tx, {
      kind: 'TRANSFER',
      idempotencyKey: `replacement:${replacement.id}:${replacement.moves + 1}`,
      entries: [
        { account: 'CARD_FLOAT', cardId: oldCardId, amountPaisa: -amountPaisa },
        { account: 'CARD_FLOAT', cardId: newCardId, amountPaisa },
      ],
    });
  }
  await tx
    .update(cardReplacements)
    .set({
      movedAt: replacement.movedAt ?? now,
      movedPaisa: replacement.movedPaisa + amountPaisa,
      moves: amountPaisa === 0 ? replacement.moves : replacement.moves + 1,
    })
    .where(eq(cardReplacements.id, replacement.id));
  const body = await getReplacement(tx, replacement.id);
  return { body, target: body.oldUid };
}

/** Move every balance whose wait is over, and whatever came in on old cards since. Returns how many moved. */
export async function moveDueBalances(db: Db, now: Date): Promise<number> {
  const due = await db
    .select({ id: cardReplacements.id })
    .from(cardReplacements)
    .where(
      and(
        lte(cardReplacements.moveAfter, now),
        or(
          isNull(cardReplacements.movedAt),
          sql`(
            select sum(e.amount_paisa) from ledger_entries e
            where e.account = 'CARD_FLOAT' and e.card_id = ${cardReplacements.oldCardId}
          ) <> 0`,
        ),
      ),
    );
  let moved = 0;
  for (const { id } of due) {
    try {
      await db.transaction((tx) => moveBalance(tx, id, now));
      moved += 1;
    } catch (error) {
      // A full card has room again after a few rides, so this one is tried again tomorrow.
      if (!(error instanceof ApiProblem)) throw error;
      console.error(`replacement ${id}: ${error.code}`);
    }
  }
  return moved;
}
