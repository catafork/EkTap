/** Registering and managing cards. The admin routes and the card commands both use this. */

import { and, eq, notExists, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type {
  AdminCard,
  ChangeCardStatusRequest,
  ChangeTierRequest,
  Page,
  RegisterCardRequest,
  UnknownCard,
} from '../shared/api.js';
import { isCardId, normaliseCardId } from '../shared/cardId.js';
import { isTier } from '../shared/cardRecord.js';
import type { Tier } from '../shared/cardRecord.js';
import { BALANCE_CAP_PAISA } from '../shared/transitions.js';
import { DEFAULT_TIER_VALID_MS, STATUS_REASON_MAX_LENGTH } from './config.js';
import type { Db } from './db/client.js';
import { cardReplacements, cards, ledgerEntries, unknownCards } from './db/schema.js';
import { ApiProblem } from './errors.js';
import { newId } from './ids.js';
import { parseTimestamp, readSearch } from './input.js';
import type { Unchecked } from './input.js';
import { postTransaction } from './ledger.js';
import { afterId, afterNewest, idOrder, newestFirst, readPage, toPage } from './paging.js';
import type { PageQuery } from './paging.js';

/** Cards with their balances, all added up in the same query. */
export function selectCards<Extra extends Record<string, SQL> = Record<never, SQL>>(
  db: Db,
  where: SQL | undefined,
  extra = {} as Extra,
) {
  return db
    .select({
      ...extra,
      card: cards,
      balancePaisa: sql<string>`coalesce(sum(${ledgerEntries.amountPaisa}), 0)`.mapWith(Number),
    })
    .from(cards)
    .leftJoin(
      ledgerEntries,
      and(eq(ledgerEntries.account, 'CARD_FLOAT'), eq(ledgerEntries.cardId, cards.id)),
    )
    .where(where)
    .groupBy(cards.id)
    .$dynamic();
}

type CardRow = Awaited<ReturnType<typeof selectCards>>[number];

function adminCard({ card, balancePaisa }: CardRow): AdminCard {
  return {
    uid: card.tagSerial,
    tier: card.tier,
    tierExpiry: card.tierExpiry.toISOString(),
    balancePaisa,
    status: card.status,
    statusReason: card.statusReason,
    linked: card.holderId !== null,
    updatedAt: card.updatedAt.toISOString(),
  };
}

export function unknownCard(uid: string): ApiProblem {
  return new ApiProblem('UNKNOWN_CARD', `Card ${uid} is not registered.`);
}

export function requireCardId(value: unknown): string {
  const uid = typeof value === 'string' ? normaliseCardId(value) : '';
  if (!isCardId(uid)) {
    throw new ApiProblem(
      'INVALID_CARD_ID',
      'A card id is 4 to 10 pairs of hex digits, like 04A22B1C5D8001.',
    );
  }
  return uid;
}

function requireTier(input: Unchecked<ChangeTierRequest>): { tier: Tier; tierExpiry: Date } {
  if (!isTier(input.tier)) {
    throw new ApiProblem('INVALID_TIER', 'The tier is REGULAR, STUDENT, SENIOR or TOURIST.');
  }
  if (input.tierExpiry === undefined) {
    return { tier: input.tier, tierExpiry: new Date(Date.now() + DEFAULT_TIER_VALID_MS) };
  }
  const tierExpiry = parseTimestamp(input.tierExpiry);
  if (tierExpiry === null || tierExpiry.getTime() <= Date.now()) {
    throw new ApiProblem(
      'INVALID_TIER_EXPIRY',
      'The tier expiry is a future time, like 2027-12-31T18:15:00.000Z.',
    );
  }
  return { tier: input.tier, tierExpiry };
}

/** Register a card with money paid in cash. The card and its ledger entry are saved together or not at all. */
export async function registerCard(
  db: Db,
  input: Unchecked<RegisterCardRequest>,
): Promise<AdminCard> {
  const uid = requireCardId(input.uid);
  const { tier, tierExpiry } = requireTier(input);
  const amountPaisa = input.openingBalancePaisa;
  if (typeof amountPaisa !== 'number' || !Number.isSafeInteger(amountPaisa) || amountPaisa < 0) {
    throw new ApiProblem('INVALID_AMOUNT', 'The opening balance is zero or more, in whole paisa.');
  }
  if (amountPaisa > BALANCE_CAP_PAISA) {
    throw new ApiProblem('BALANCE_CAP_EXCEEDED', 'That is more than a card may hold.');
  }

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(cards)
      .values({ id: newId(), tagSerial: uid, tier, tierExpiry })
      .onConflictDoNothing({ target: cards.tagSerial })
      .returning({ id: cards.id });
    if (created === undefined) {
      throw new ApiProblem('CARD_ALREADY_REGISTERED', `Card ${uid} is already registered.`);
    }
    if (amountPaisa > 0) {
      await postTransaction(tx, {
        kind: 'TOP_UP',
        idempotencyKey: `opening:${created.id}`,
        entries: [
          { account: 'EXTERNAL_CASH', amountPaisa: -amountPaisa },
          { account: 'CARD_FLOAT', cardId: created.id, amountPaisa },
        ],
      });
    }
    return getCard(tx, uid);
  });
}

export async function getCard(db: Db, cardId: string): Promise<AdminCard> {
  const uid = requireCardId(cardId);
  const [row] = await selectCards(db, eq(cards.tagSerial, uid));
  if (row === undefined) throw unknownCard(uid);
  return adminCard(row);
}

/** What is on a card now. Lock the card first when acting on it. */
export async function cardBalance(db: Db, id: string): Promise<number> {
  const [{ balancePaisa }] = await selectCards(db, eq(cards.id, id));
  return balancePaisa;
}

/** One page of cards in id order. The search matches any part of a card id. */
export async function listCards(
  db: Db,
  query: PageQuery & { search?: unknown },
): Promise<Page<AdminCard>> {
  const { limit, after } = readPage(query);
  const search = normaliseCardId(readSearch(query.search));
  const rows = await selectCards(
    db,
    and(sql`strpos(${cards.tagSerial}, ${search}) > 0`, afterId(cards.tagSerial, after)),
  )
    .orderBy(idOrder(cards.tagSerial))
    .limit(limit + 1);
  return toPage(rows, limit, ({ card }) => [card.tagSerial], adminCard);
}

async function updateCard(
  db: Db,
  cardId: string,
  changes: Partial<typeof cards.$inferInsert>,
): Promise<AdminCard> {
  const uid = requireCardId(cardId);
  await db.update(cards).set(changes).where(eq(cards.tagSerial, uid));
  return getCard(db, uid);
}

export async function changeTier(
  db: Db,
  cardId: string,
  input: Unchecked<ChangeTierRequest>,
): Promise<AdminCard> {
  return updateCard(db, cardId, requireTier(input));
}

/** A card that was replaced stays blocked: whoever found it must not ride on it. */
async function refuseReplaced(db: Db, uid: string): Promise<void> {
  const [replaced] = await db
    .select({ id: cards.id })
    .from(cards)
    .innerJoin(cardReplacements, eq(cardReplacements.oldCardId, cards.id))
    .where(eq(cards.tagSerial, uid));
  if (replaced !== undefined) {
    throw new ApiProblem('CARD_REPLACED', `Card ${uid} was lost and replaced. It stays blocked.`);
  }
}

export async function changeCardStatus(
  db: Db,
  cardId: string,
  status: 'ACTIVE' | 'BLOCKED',
  input: Unchecked<ChangeCardStatusRequest>,
): Promise<AdminCard> {
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  // Postgres cannot store a NUL character.
  if (reason === '' || reason.length > STATUS_REASON_MAX_LENGTH || reason.includes('\0')) {
    throw new ApiProblem(
      'INVALID_REASON',
      `Give a reason of up to ${STATUS_REASON_MAX_LENGTH} characters.`,
    );
  }
  if (status === 'ACTIVE') await refuseReplaced(db, requireCardId(cardId));
  return updateCard(db, cardId, { status, statusReason: reason });
}

/** Remember a card that a phone asked about and nobody has registered. */
export async function saveUnknownCard(db: Db, uid: string): Promise<void> {
  await db
    .insert(unknownCards)
    .values({ tagSerial: uid })
    .onConflictDoUpdate({
      target: unknownCards.tagSerial,
      set: { timesSeen: sql`${unknownCards.timesSeen} + 1`, lastSeenAt: sql`now()` },
    });
}

/** Unregistered cards that phones asked about, the latest first. */
export async function listUnknownCards(db: Db, query: PageQuery): Promise<Page<UnknownCard>> {
  const { limit, after } = readPage(query);
  const { tagSerial, lastSeenAt } = unknownCards;
  const rows = await db
    .select()
    .from(unknownCards)
    .where(
      and(
        notExists(db.select().from(cards).where(eq(cards.tagSerial, tagSerial))),
        afterNewest(lastSeenAt, tagSerial, after),
      ),
    )
    .orderBy(...newestFirst(lastSeenAt, tagSerial))
    .limit(limit + 1);
  return toPage(
    rows,
    limit,
    (row) => [row.lastSeenAt.toISOString(), row.tagSerial],
    (row) => ({
      uid: row.tagSerial,
      timesSeen: row.timesSeen,
      firstSeenAt: row.firstSeenAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
    }),
  );
}
