/**
 * Double-entry ledger. postTransaction is the only code that writes entries.
 *
 * Amounts are signed paisa and every transaction sums to zero:
 *   top-up  EXTERNAL_CASH -100,  CARD_FLOAT +100 (or HELD_TOP_UPS, when the card is full)
 *   fare    CARD_FLOAT -100,     OPERATOR_PAYABLE +70,  DRIVER_PAYABLE +30
 *   payout  OPERATOR_PAYABLE -70, PAYOUTS +70
 *
 * Nothing is ever updated or deleted. A mistake is fixed by reversing it.
 */

import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { Db } from './db/client.js';
import { cards, devices, ledgerEntries, ledgerTransactions } from './db/schema.js';

export type LedgerAccount =
  | { account: 'EXTERNAL_CASH' }
  | { account: 'CARD_FLOAT'; cardId: string }
  | { account: 'OPERATOR_PAYABLE'; operatorId: string }
  | { account: 'DRIVER_PAYABLE'; driverId: string }
  /** Only to reverse an entry from before drivers had their own table. */
  | { account: 'DRIVER_PAYABLE'; deviceId: string }
  | { account: 'PAYOUTS' }
  /** Paid top-ups that did not fit on their card, until an admin releases them. */
  | { account: 'HELD_TOP_UPS' };

export type LedgerEntry = LedgerAccount & { amountPaisa: number };

export type LedgerPosting = {
  kind: (typeof ledgerTransactions.$inferSelect)['kind'];
  /** Names the real-world event, e.g. "topup:<id>". Posts at most once. */
  idempotencyKey: string;
  entries: readonly LedgerEntry[];
  reversesId?: string;
};

export type PostResult = {
  transactionId: string;
  /** True when this key had already been posted and nothing was written. */
  alreadyPosted: boolean;
};

type EntryRow = Pick<
  typeof ledgerEntries.$inferInsert,
  'account' | 'cardId' | 'operatorId' | 'driverId' | 'deviceId' | 'amountPaisa'
>;

function requireBalanced(entries: readonly LedgerEntry[]): void {
  if (entries.length < 2) throw new Error('a ledger transaction needs at least two entries');
  let total = 0;
  for (const { amountPaisa } of entries) {
    if (!Number.isSafeInteger(amountPaisa) || amountPaisa === 0) {
      throw new Error(`ledger amounts are non-zero whole paisa, got ${amountPaisa}`);
    }
    total += amountPaisa;
  }
  if (total !== 0) throw new Error(`ledger entries must sum to zero, got ${total}`);
}

/** Entries as comparable text, in an order that does not depend on the input. */
function fingerprint(entries: readonly EntryRow[]): string {
  return entries
    .map((entry) =>
      JSON.stringify([
        entry.account,
        entry.cardId ?? entry.operatorId ?? entry.driverId ?? entry.deviceId ?? null,
        entry.amountPaisa,
      ]),
    )
    .sort()
    .join();
}

/**
 * Post one balanced transaction, all of it or none of it. Pass an open
 * transaction as db to commit it together with the caller's own writes.
 *
 * Posting the same key again returns the first transaction. Reusing a key for
 * different entries is a bug in the caller, so it throws.
 */
export async function postTransaction(db: Db, posting: LedgerPosting): Promise<PostResult> {
  requireBalanced(posting.entries);

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(ledgerTransactions)
      .values({
        kind: posting.kind,
        idempotencyKey: posting.idempotencyKey,
        reversesId: posting.reversesId,
      })
      .onConflictDoNothing({ target: ledgerTransactions.idempotencyKey })
      .returning({ id: ledgerTransactions.id });

    if (created !== undefined) {
      await tx
        .insert(ledgerEntries)
        .values(posting.entries.map((entry) => ({ ...entry, transactionId: created.id })));
      const cardIds = posting.entries.flatMap((entry) =>
        entry.account === 'CARD_FLOAT' ? [entry.cardId] : [],
      );
      await tx.update(cards).set({ updatedAt: sql`now()` }).where(inArray(cards.id, cardIds));
      return { transactionId: created.id, alreadyPosted: false };
    }

    const existing = await tx
      .select({ kind: ledgerTransactions.kind, entry: ledgerEntries })
      .from(ledgerTransactions)
      .innerJoin(ledgerEntries, eq(ledgerEntries.transactionId, ledgerTransactions.id))
      .where(eq(ledgerTransactions.idempotencyKey, posting.idempotencyKey));
    if (
      existing[0].kind !== posting.kind ||
      fingerprint(existing.map((row) => row.entry)) !== fingerprint(posting.entries)
    ) {
      throw new Error(`idempotency key ${posting.idempotencyKey} was used for different entries`);
    }
    return { transactionId: existing[0].entry.transactionId, alreadyPosted: true };
  });
}

function negated(row: typeof ledgerEntries.$inferSelect): LedgerEntry {
  // The ledger_entries_account_ref check guarantees the id that matches the account.
  return {
    account: row.account,
    cardId: row.cardId ?? undefined,
    operatorId: row.operatorId ?? undefined,
    driverId: row.driverId ?? undefined,
    deviceId: row.deviceId ?? undefined,
    amountPaisa: -row.amountPaisa,
  } as LedgerEntry;
}

/** Cancel a transaction by posting its opposite. Safe to call twice. */
export async function reverseTransaction(db: Db, transactionId: string): Promise<PostResult> {
  const rows = await db
    .select()
    .from(ledgerEntries)
    .where(eq(ledgerEntries.transactionId, transactionId));
  return postTransaction(db, {
    kind: 'REVERSAL',
    idempotencyKey: `reversal:${transactionId}`,
    reversesId: transactionId,
    entries: rows.map(negated),
  });
}

/** What a driver is owed. Older entries name one of the driver's devices instead of the driver. */
export async function driverPayablePaisa(db: Db, driverId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${ledgerEntries.amountPaisa}), 0)` })
    .from(ledgerEntries)
    .leftJoin(devices, eq(devices.id, ledgerEntries.deviceId))
    .where(
      and(
        eq(ledgerEntries.account, 'DRIVER_PAYABLE'),
        or(eq(ledgerEntries.driverId, driverId), eq(devices.driverId, driverId)),
      ),
    );
  return Number(row.total);
}
