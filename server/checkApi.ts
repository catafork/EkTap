/**
 * npm run check:api. Runs the real Express app on an in-memory database, acts
 * as conductor phones over HTTP, and says in plain words what worked.
 */

import { isDeepStrictEqual } from 'node:util';
import { eq } from 'drizzle-orm';
import type {
  AdminCard,
  BusesResponse,
  CardsResponse,
  PairDeviceResponse,
  SyncEventsResponse,
  UnknownCardsResponse,
} from '../shared/api.js';
import { PAISA_PER_RUPEE } from '../shared/money.js';
import { runCardCommand } from './cardCommands.js';
import { SIGN_IN_MAX_WRONG_TRIES } from './config.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import { anomalies, devices, ledgerEntries, readerEvents } from './db/schema.js';
import { driverPayablePaisa, postTransaction } from './ledger.js';
import {
  balance,
  driverIdOf,
  earned,
  pair,
  startTestApi,
  sync,
  tapAt,
  unbalancedTransactions,
} from './testApi.js';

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

/** Two newly paired phones for each story, and what their owners and drivers were already owed. */
let tempo: PairDeviceResponse;
let bus: PairDeviceResponse;
let owedBefore: Awaited<ReturnType<typeof owedNow>>;

const cardPaisa = (uid: string) => balance(call, tempo.token, uid);
const owedNow = async () => ({
  tempo: await earned(db, TEMPO_OPERATOR, tempo.deviceId),
  bus: await earned(db, BUS_OPERATOR, bus.deviceId),
});

async function pairBoth(): Promise<void> {
  tempo = await pair(call, 'DEMO-TEMPO-1', DEMO_TEMPO_PAIRING_CODE);
  bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
  owedBefore = await owedNow();
}

/** What this story has earned each side, in rupees. */
async function earnedNow() {
  const now = await owedNow();
  const since = (side: 'tempo' | 'bus') => ({
    owner: rupees(now[side].owner - owedBefore[side].owner),
    driver: rupees(now[side].driver - owedBefore[side].driver),
  });
  return { tempo: since('tempo'), bus: since('bus') };
}

await story('The server starts and phones can pair', async () => {
  check('The server answers', (await call('/health')).status, 200);
  const listed = (await (
    await call(`/auth/buses?code=${DEMO_TEMPO_PAIRING_CODE}`)
  ).json()) as BusesResponse;
  check("The tempo driver's code lists the tempo by its plate", listed.map((row) => row.plate), [
    'DEMO Ha 1001',
  ]);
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

await story('One driver works two shifts, after some wages from before drivers had accounts', async () => {
  await pairBoth();
  const uid = REGULAR.tagSerial;
  const driverId = await driverIdOf(db, DEMO_PAIRING_CODE);
  const owed = () => driverPayablePaisa(db, driverId);
  const start = await owed();
  await postTransaction(db, {
    kind: 'FARE',
    idempotencyKey: 'fare:before-drivers',
    entries: [
      { account: 'CARD_FLOAT', cardId: REGULAR.id, amountPaisa: -1000 },
      { account: 'DRIVER_PAYABLE', deviceId: bus.deviceId, amountPaisa: 1000 },
    ],
  });
  check('An old Rs 10 wage, saved on a phone, counts for the driver', (await owed()) - start, 1000);

  await sync(call, bus.token, [
    tapAt(yesterday(6), 'ON', uid, 0),
    tapAt(yesterday(7), 'OFF', uid, 4),
  ]);
  const evening = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
  await sync(call, evening.token, [
    tapAt(yesterday(17), 'ON', uid, 0),
    tapAt(yesterday(18), 'OFF', uid, 18),
  ]);
  check('The second shift is a different phone', evening.deviceId === bus.deviceId, false);
  check(
    'Rs 10, 7.20 and 13.20 add up to Rs 30.40 in one place',
    rupees((await owed()) - start),
    30.4,
  );
  const onSecondPhone = await db.$count(ledgerEntries, eq(ledgerEntries.deviceId, evening.deviceId));
  check('No new wage is saved on a phone', onSecondPhone, 0);
});

await story('Someone guesses sign-in codes', async () => {
  const ip = '203.0.113.7';
  const tryCode = async (code: string, from: string) =>
    (await call(`/auth/buses?code=${code}`, { ip: from })).status;
  const guesses = await Promise.all(
    Array.from({ length: SIGN_IN_MAX_WRONG_TRIES + 3 }, (_, i) => tryCode(`GUESS${i}`, ip)),
  );
  check(
    `After ${SIGN_IN_MAX_WRONG_TRIES} wrong codes the rest are refused`,
    guesses.filter((status) => status === 429).length,
    3,
  );
  check('Even a right code is refused from there', await tryCode(DEMO_PAIRING_CODE, ip), 429);
  check('Other addresses are not affected', await tryCode(DEMO_PAIRING_CODE, '203.0.113.8'), 200);
});

await story('A phone is revoked while it still holds taps', async () => {
  await pairBoth();
  const uid = REGULAR.tagSerial;
  const held = [tapAt(yesterday(19), 'ON', uid, 0), tapAt(yesterday(20), 'OFF', uid, 4)];
  await db.update(devices).set({ status: 'REVOKED' }).where(eq(devices.id, bus.deviceId));
  const later = tapAt(new Date(Date.now() + 1000), 'ON', uid, 4);

  const card = await call(`/sync/card/${uid}`, { token: bus.token });
  check('A card lookup does not answer 403, which would lock the app', card.status, 409);
  const upload = (events: unknown[]) =>
    call('/sync/events', { method: 'POST', token: bus.token, body: JSON.stringify({ events }) });
  const res = await upload([...held, later]);
  const { results } = (await res.json()) as SyncEventsResponse;
  const statusOf = (e: { clientId: string }) =>
    results.find((r) => r.clientId === e.clientId)?.status;
  check('The taps from before are accepted', held.map(statusOf), ['accepted', 'accepted']);
  check('A tap from after is rejected', statusOf(later), 'rejected');
  check('The driver is paid for the ride', (await earnedNow()).bus, { owner: 16.8, driver: 7.2 });
  const marked = await db.$count(readerEvents, eq(readerEvents.needsReview, true));
  check('Both taps are marked for review', marked, 2);
  const state = await call('/sync/state', { token: bus.token });
  check('Then the phone learns it is revoked', state.status, 403);

  const longAgo = new Date(Date.now() - 25 * 60 * 60_000);
  await db.update(devices).set({ revokedAt: longAgo }).where(eq(devices.id, bus.deviceId));
  check('A day later it can upload nothing', (await upload(held)).status, 403);
});

await story('A new card is tapped, registered and managed', async () => {
  await pairBoth();
  const admin = async <T>(method: string, path: string, body?: object) => {
    const res = await call(`/admin/cards${path}`, {
      method,
      token: 'admin',
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as T };
  };
  const uid = '04A22B1C5D8001';
  const asked = await call(`/sync/card/${uid}`, { token: bus.token });
  check('The phone is told the card is unknown', asked.status, 404);
  const unknown = await admin<UnknownCardsResponse>('GET', '/unknown');
  check('The admin sees the card id', unknown.body.cards.map((card) => card.uid), [uid]);
  check('So does npm run card:unknown', (await runCardCommand(db, ['unknown'])).startsWith(uid), true);

  const newCard = { uid: '04:a2:2b:1c:5d:80:01', tier: 'STUDENT', openingBalancePaisa: 10_000 };
  const created = await admin<AdminCard>('POST', '', newCard);
  check('Registering it with colons and lowercase works', [created.status, created.body.uid], [201, uid]);
  check('Registering it again is refused', await admin('POST', '', newCard), {
    status: 409,
    body: { error: 'CARD_ALREADY_REGISTERED' },
  });
  check('It is no longer unknown', (await admin('GET', '/unknown')).body, { cards: [] });
  check('The phone sees its Rs 100', rupees(await balance(call, bus.token, uid)), 100);

  const found = await admin<CardsResponse>('GET', '?search=2b1c');
  check('Searching part of the id finds it', found.body.cards.map((card) => card.uid), [uid]);
  const senior = await admin<AdminCard>('PATCH', `/${uid}/tier`, { tier: 'SENIOR' });
  check('Its tier can be changed', senior.body.tier, 'SENIOR');
  check('Blocking needs a reason', (await admin('POST', `/${uid}/block`, {})).body, {
    error: 'INVALID_REASON',
  });
  const blocked = await admin<AdminCard>('POST', `/${uid}/block`, { reason: 'Lost' });
  check('It can be blocked', [blocked.body.status, blocked.body.statusReason], ['BLOCKED', 'Lost']);
  const unblocked = await admin<AdminCard>('POST', `/${uid}/unblock`, { reason: 'Found' });
  check('And unblocked', unblocked.body.status, 'ACTIVE');
  const added = await runCardCommand(db, ['add', '08:11:22:33', 'REGULAR', '50']);
  check('npm run card:add registers a card', added.startsWith('Registered 08112233: REGULAR'), true);
  const asOwner = await call('/admin/cards', { token: 'koshiOwner' });
  check('An owner login may not manage cards', asOwner.status, 403);
});

await close();
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} checks failed.`);
process.exitCode = failures === 0 ? 0 : 1;
