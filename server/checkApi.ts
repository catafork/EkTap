/**
 * npm run check:api. Runs the real Express app on an in-memory database, acts
 * as conductor phones over HTTP, and says in plain words what worked.
 */

import { isDeepStrictEqual } from 'node:util';
import { PAISA_PER_RUPEE } from '../shared/money.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import { anomalies } from './db/schema.js';
import { balance, earned, pair, startTestApi, sync, tapAt, unbalancedTransactions } from './testApi.js';
import type { Phone } from './testApi.js';

const TEMPO_OPERATOR = 'BRT-TEMPO';
const BUS_OPERATOR = 'KOSHI-FLEET';
const [REGULAR, STUDENT] = DEMO_CARDS;

const { db, call, close } = await startTestApi();
let failures = 0;

function check(what: string, actual: unknown, expected: unknown): void {
  const passed = isDeepStrictEqual(actual, expected);
  console.log(`  ${passed ? 'PASS' : 'FAIL'}  ${what}`);
  if (passed) return;
  failures += 1;
  console.log(`        expected ${JSON.stringify(expected)}`);
  console.log(`        got      ${JSON.stringify(actual)}`);
}

/** Run one story. A crash counts as a failure and does not stop the others. */
async function story(title: string, run: () => Promise<void>): Promise<void> {
  console.log(`\n${title}`);
  try {
    await run();
  } catch (error) {
    failures += 1;
    console.log(`  FAIL  stopped early: ${String(error)}`);
  }
  check('The ledger adds up to zero', await unbalancedTransactions(db), []);
}

const rupees = (paisa: number) => paisa / PAISA_PER_RUPEE;

/** Yesterday in Nepal, which is 5 h 45 min ahead of UTC. */
function yesterday(hour: number, minute = 0): Date {
  const day = new Date(Date.now() - 24 * 60 * 60_000);
  return new Date(
    Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour - 5, minute - 45),
  );
}

/** Two newly paired phones for each story, and what their owners were already owed. */
let tempo: Phone;
let bus: Phone;
let owedBefore: { tempo: number; bus: number };

const cardPaisa = (uid: string) => balance(call, tempo.token, uid);
const ownerPaisa = async (operatorId: string, phone: Phone) =>
  (await earned(db, operatorId, phone.deviceId)).owner;

async function pairBoth(): Promise<void> {
  tempo = await pair(call, 'DEMO-TEMPO-1', DEMO_TEMPO_PAIRING_CODE);
  bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
  owedBefore = {
    tempo: await ownerPaisa(TEMPO_OPERATOR, tempo),
    bus: await ownerPaisa(BUS_OPERATOR, bus),
  };
}

/** What this story has earned each side, in rupees. */
async function earnedNow() {
  const onTempo = await earned(db, TEMPO_OPERATOR, tempo.deviceId);
  const onBus = await earned(db, BUS_OPERATOR, bus.deviceId);
  return {
    tempo: { owner: rupees(onTempo.owner - owedBefore.tempo), driver: rupees(onTempo.driver) },
    bus: { owner: rupees(onBus.owner - owedBefore.bus), driver: rupees(onBus.driver) },
  };
}

await story('The server starts and phones can pair', async () => {
  check('The server answers', (await call('/health')).status, 200);
  const listed = (await (await call(`/auth/buses?code=${DEMO_TEMPO_PAIRING_CODE}`)).json()) as {
    id: string;
  }[];
  check("The tempo owner's code lists the tempo", listed.map((row) => row.id), ['DEMO-TEMPO-1']);
  await pairBoth();
  check('A paired phone gets its data', (await call('/sync/state', { token: bus.token })).status, 200);
  check('A phone that never paired is refused', (await call('/sync/state', { token: 'x' })).status, 401);
});

await story('A tempo ride and a bus ride, and the tempo syncs last', async () => {
  await pairBoth();
  const uid = REGULAR.tagSerial;
  const start = await cardPaisa(uid);
  const onBus = await sync(call, bus.token, [
    tapAt(yesterday(9), 'ON', uid, 100),
    tapAt(yesterday(10), 'OFF', uid, 118),
  ]);
  check('The bus ride from 9:00, 18 km, costs Rs 44', onBus.results[1].serverFare, 4400);
  const onTempo = await sync(call, tempo.token, [
    tapAt(yesterday(8), 'ON', uid, 20),
    tapAt(yesterday(8, 30), 'OFF', uid, 24),
  ]);
  check('The tempo ride from 8:00, 4 km, costs Rs 24', onTempo.results[1].serverFare, 2400);
  const paid = await earnedNow();
  check('The tempo gets Rs 24: owner 16.80, driver 7.20', paid.tempo, { owner: 16.8, driver: 7.2 });
  check('The bus gets Rs 44: owner 30.80, driver 13.20', paid.bus, { owner: 30.8, driver: 13.2 });
  check('The card paid Rs 68 in all', rupees(start - (await cardPaisa(uid))), 68);
});

await story('The rider forgets to tap out of the tempo and boards the bus', async () => {
  await pairBoth();
  const uid = REGULAR.tagSerial;
  await sync(call, tempo.token, [tapAt(yesterday(11), 'ON', uid, 30)]);
  const boarding = await sync(call, bus.token, [tapAt(yesterday(12), 'ON', uid, 200)]);
  check('Boarding the bus does not close the tempo ride', boarding.staleClosed, 0);
  const end = await sync(call, tempo.token, [tapAt(yesterday(12, 30), 'END', uid, 42)]);
  check('End trip on the tempo charges its own 12 km, Rs 39', end.results[0].serverFare, 3900);
  check('Only the tempo has been paid', await earnedNow(), {
    tempo: { owner: 27.3, driver: 11.7 },
    bus: { owner: 0, driver: 0 },
  });
  const off = await sync(call, bus.token, [tapAt(yesterday(13), 'OFF', uid, 203)]);
  check('The bus ride is still open and costs Rs 24', off.results[0].serverFare, 2400);
  check('Now the bus has been paid too', (await earnedNow()).bus, { owner: 16.8, driver: 7.2 });
});

await story('Good and bad taps arrive together, from a phone set to 2020', async () => {
  await pairBoth();
  const uid = STUDENT.tagSerial;
  const on = tapAt(new Date('2020-01-01T08:00:00Z'), 'ON', uid, 0);
  const bad = { ...tapAt(yesterday(8), 'ON', uid, 0), odometerKm: 'far' };
  const off = tapAt(new Date('2020-01-01T08:30:00Z'), 'OFF', uid, 7);
  const { results } = await sync(call, bus.token, [on, bad, off]);
  const answer = (e: { clientId: string }) => results.find((r) => r.clientId === e.clientId);
  check('The bad tap is rejected', answer(bad)?.status, 'rejected');
  check('The good taps go through', [answer(on)?.status, answer(off)?.status], ['accepted', 'accepted']);
  check("The ride is priced at today's student fare, Rs 18", answer(off)?.serverFare, 1800);
  check('The bad tap is saved for review', (await db.select().from(anomalies)).length, 1);
});

await story('A phone sends the same taps five times at once', async () => {
  await pairBoth();
  const uid = STUDENT.tagSerial;
  const start = await cardPaisa(uid);
  const taps = [tapAt(yesterday(14), 'ON', uid, 0), tapAt(yesterday(15), 'OFF', uid, 4)];
  const answers = await Promise.all(
    Array.from({ length: 5 }, () => sync(call, bus.token, taps)),
  );
  const fares = answers.map((answer) => answer.results[1].serverFare);
  check('All five get the same answer, Rs 13', fares, Array(5).fill(1300));
  check('The card pays once', rupees(start - (await cardPaisa(uid))), 13);
});

await story('Nobody taps out for over 12 hours', async () => {
  await pairBoth();
  const uid = STUDENT.tagSerial;
  const start = await cardPaisa(uid);
  await sync(call, tempo.token, [tapAt(yesterday(8), 'ON', uid, 50)]);
  const closeAs = (token: string) =>
    call('/admin/close-forgotten-trips', { method: 'POST', token });
  check('A passenger login may not close trips', (await closeAs('passenger')).status, 403);
  check('An admin login closes the one open trip', await (await closeAs('admin')).json(), { closed: 1 });
  check('The card pays the top student fare, Rs 28', rupees(start - (await cardPaisa(uid))), 28);
  const late = await sync(call, tempo.token, [tapAt(yesterday(8, 30), 'OFF', uid, 54)]);
  check('The real tap-out arrives: 4 km, Rs 13', late.results[0].serverFare, 1300);
  check('The Rs 28 is given back and Rs 13 charged', rupees(start - (await cardPaisa(uid))), 13);
  check('The tempo keeps its share of Rs 13 only', (await earnedNow()).tempo, { owner: 9.1, driver: 3.9 });
});

await close();
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} checks failed.`);
process.exitCode = failures === 0 ? 0 : 1;
