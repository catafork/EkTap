/** Read-only sums over the ledger, for the wallet, owner and admin pages. */

import { and, eq, inArray, sql } from 'drizzle-orm';
import type { SQLWrapper } from 'drizzle-orm';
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

/** Days are counted in Nepal time, so "today" ends at midnight in Kathmandu. */
export const REPORT_TIME_ZONE = 'Asia/Kathmandu';

/** A timestamp column as the Nepal date it falls on, e.g. '2026-12-19'. */
export function nepalDay(column: SQLWrapper) {
  return sql<string>`to_char(${column} at time zone ${sql.raw(`'${REPORT_TIME_ZONE}'`)}, 'YYYY-MM-DD')`;
}

/** Today's date in Nepal, and the n days before it, oldest first, as 'YYYY-MM-DD'. */
export function lastNepalDays(count: number, now: Date): string[] {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: REPORT_TIME_ZONE });
  const days: string[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    days.push(format.format(new Date(now.getTime() - back * 24 * 60 * 60_000)));
  }
  return days;
}
