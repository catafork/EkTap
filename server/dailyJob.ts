/** What has to happen once a day. Vercel calls it just after midnight in Nepal, and an admin can too. */

import { createHash, timingSafeEqual } from 'node:crypto';
import type { DailyJobResponse } from '../shared/api.js';
import { addDays, nepalDay } from '../shared/nepalTime.js';
import { PENDING_CHECKED_AT_ONCE } from './config.js';
import type { Db } from './db/client.js';
import { ApiProblem } from './errors.js';
import type { PaymentProviders } from './payments.js';
import { runPayouts } from './payouts.js';
import type { SendTransfer } from './payouts.js';
import type { PhotoStore } from './photos.js';
import { closeForgottenTrips } from './reader.js';
import { moveDueBalances } from './replacements.js';
import { checkPendingTopUps } from './topups.js';
import { deleteOldPhotos } from './verifications.js';

/** Batches of pending top-ups asked about in one run. The rest wait for the next. */
const TOP_UP_BATCHES = 5;

export type Services = {
  payments: PaymentProviders;
  sendTransfer: SendTransfer;
  /** Null when the server has no key for storage: nobody can apply for a tier then. */
  photos: PhotoStore | null;
  /** Undefined: the scheduled route refuses everyone. */
  cronSecret: string | undefined;
};

/** Let in only Vercel's scheduler, which sends "Bearer <CRON_SECRET>". */
export function requireCronSecret(secret: string | undefined, header: string | undefined): void {
  const hash = (text: string) => createHash('sha256').update(text).digest();
  if (!secret || !timingSafeEqual(hash(`Bearer ${secret}`), hash(header ?? ''))) {
    throw new ApiProblem('NOT_SIGNED_IN', 'This is only for the scheduler.');
  }
}

async function checkAllPendingTopUps(db: Db, payments: PaymentProviders) {
  const total = { checked: 0, paid: 0, failed: 0, notAnswered: 0 };
  for (let batch = 0; batch < TOP_UP_BATCHES; batch += 1) {
    const result = await checkPendingTopUps(db, payments);
    total.checked += result.checked;
    total.paid += result.paid;
    total.failed += result.failed;
    total.notAnswered += result.notAnswered;
    // Nothing more to ask about, or nobody there to answer.
    if (result.checked < PENDING_CHECKED_AT_ONCE || result.notAnswered === result.checked) break;
  }
  return total;
}

/**
 * Close forgotten trips, ask about pending top-ups, then pay out yesterday, in
 * that order so that a trip closed now is paid now. After that, move the balances
 * of lost cards and clear up ID photos. A step that fails is reported and does not
 * stop the next. Running it twice does nothing twice.
 *
 * Yesterday is worked out from the clock in Nepal, as the scheduler can be late.
 */
export async function runDailyJob(
  db: Db,
  services: Services,
  now: Date,
): Promise<DailyJobResponse> {
  const failedSteps: string[] = [];
  const step = async <T>(name: string, run: () => Promise<T>): Promise<T | null> => {
    try {
      return await run();
    } catch (error) {
      console.error(`daily job: ${name}`, error);
      failedSteps.push(name);
      return null;
    }
  };
  return {
    closedTrips: await step('closeForgottenTrips', () => closeForgottenTrips(db, now)),
    topUps: await step('checkPendingTopUps', () => checkAllPendingTopUps(db, services.payments)),
    payouts: await step('runPayouts', () =>
      runPayouts(db, services.sendTransfer, addDays(nepalDay(now), -1)),
    ),
    movedBalances: await step('moveDueBalances', () => moveDueBalances(db, now)),
    deletedPhotos: await step('deleteOldPhotos', async () =>
      services.photos === null ? 0 : deleteOldPhotos(db, services.photos),
    ),
    failedSteps,
  };
}
