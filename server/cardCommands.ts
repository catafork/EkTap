/** What `npm run card:unknown` and `npm run card:add` do and say. server/card.ts runs them. */

import { PAISA_PER_RUPEE, rupeesToPaisa } from '../shared/money.js';
import { auditCommand } from './audit.js';
import { listUnknownCards, registerCard } from './cards.js';
import type { Db } from './db/client.js';
import { ApiProblem } from './errors.js';

const ADD_USAGE =
  'Usage: npm run card:add CARD_ID TIER RUPEES\nLike:  npm run card:add 04:A2:2B:1C:5D:80:01 STUDENT 100';

/** Run one command and return what to print. Throws an ApiProblem the user can act on. */
export async function runCardCommand(db: Db, args: readonly string[]): Promise<string> {
  const [command, ...rest] = args;
  if (command === 'unknown') {
    const { items } = await listUnknownCards(db, {});
    if (items.length === 0) return 'No unregistered cards have been tapped.';
    return items
      .map((card) => `${card.uid}  seen ${card.timesSeen}x, last ${card.lastSeenAt}`)
      .join('\n');
  }

  const [uid, tier, rupees] = rest;
  if (rest.length !== 3) throw new ApiProblem('BAD_REQUEST', ADD_USAGE);
  if (!/^\d+(\.\d{1,2})?$/.test(rupees)) {
    throw new ApiProblem('INVALID_AMOUNT', `"${rupees}" is not an amount in rupees.\n${ADD_USAGE}`);
  }
  const input = {
    uid,
    tier: tier.toUpperCase(),
    openingBalancePaisa: rupeesToPaisa(Number(rupees)),
  };
  const card = await db.transaction(async (tx) => {
    const registered = await registerCard(tx, input);
    await auditCommand(tx, { action: 'card.register', target: registered.uid, input });
    return registered;
  });
  return `Registered ${card.uid}: ${card.tier} until ${card.tierExpiry.slice(0, 10)}, Rs ${card.balancePaisa / PAISA_PER_RUPEE}.`;
}
