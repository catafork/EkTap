/** Read-only sums over the ledger, for the wallet, owner and admin pages. */

import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from './db/client.js';
import { ledgerEntries } from './db/schema.js';

/** Each card's balance: the sum of its CARD_FLOAT entries. A card with no entries is 0. */
export async function cardBalances(
  db: Db,
  cardIds: readonly string[],
): Promise<Map<string, number>> {
  const balances = new Map(cardIds.map((id) => [id, 0]));
  if (cardIds.length === 0) return balances;
  const rows = await db
    .select({ cardId: ledgerEntries.cardId, total: sql<string>`sum(${ledgerEntries.amountPaisa})` })
    .from(ledgerEntries)
    .where(
      and(eq(ledgerEntries.account, 'CARD_FLOAT'), inArray(ledgerEntries.cardId, [...cardIds])),
    )
    .groupBy(ledgerEntries.cardId);
  for (const row of rows) balances.set(row.cardId!, Number(row.total));
  return balances;
}
