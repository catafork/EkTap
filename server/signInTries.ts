/**
 * A limit on wrong codes, so nobody can guess their way to one. `who` is an IP
 * address for a driver's sign-in code, and a person for a card's claim code.
 */

import { eq, sql } from 'drizzle-orm';
import { SIGN_IN_MAX_WRONG_TRIES, SIGN_IN_WINDOW_MS } from './config.js';
import type { Db } from './db/client.js';
import { signInTries } from './db/schema.js';

/**
 * Count a try before looking at its code, so that many sent at once cannot all
 * slip through. False when they have used up its tries for now.
 */
export async function takeTry(db: Db, who: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - SIGN_IN_WINDOW_MS).toISOString();
  const expired = sql`${signInTries.windowStartedAt} < ${cutoff}::timestamptz`;
  const [{ tries }] = await db
    .insert(signInTries)
    .values({ ip: who })
    .onConflictDoUpdate({
      target: signInTries.ip,
      set: {
        tries: sql`case when ${expired} then 1 else ${signInTries.tries} + 1 end`,
        windowStartedAt: sql`case when ${expired} then now() else ${signInTries.windowStartedAt} end`,
      },
    })
    .returning({ tries: signInTries.tries });
  return tries <= SIGN_IN_MAX_WRONG_TRIES;
}

/** The code was right, so the try does not count. Many phones can share one mobile network address. */
export async function giveBackTry(db: Db, who: string): Promise<void> {
  await db
    .update(signInTries)
    .set({ tries: sql`greatest(${signInTries.tries} - 1, 0)` })
    .where(eq(signInTries.ip, who));
}
