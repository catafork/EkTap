/**
 * npm run check:api. Runs the real Express app on an in-memory database, acts
 * as conductor phones over HTTP, and says in plain words what worked.
 */

import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { eq } from 'drizzle-orm';
import type {
  AdminCard,
  AdminFareTable,
  AdminOperator,
  AdminTopUp,
  AdminVerificationDetail,
  Anomaly,
  ApiError,
  AuditEntry,
  BriefingResponse,
  BusesResponse,
  CardReplacement,
  ClaimCodeResponse,
  ClearingResponse,
  ConcessionsResponse,
  ConcessionTrip,
  DailyJobResponse,
  LeaseComparisonResponse,
  OwnerDriver,
  OwnerPhone,
  OwnerSummary,
  OwnerVehicle,
  Page,
  PairDeviceResponse,
  Payout,
  PayoutLine,
  PhoneCard,
  RouteDetail,
  StartTopUpResponse,
  StateResponse,
  SyncEventsResponse,
  TopUp,
  TripDetail,
  UnknownCard,
  Verification,
  WalletCard,
} from '../shared/api.js';
import { PAISA_PER_RUPEE } from '../shared/money.js';
import { addDays, nepalDay, nepalDayStart } from '../shared/nepalTime.js';
import { nepaliDigits, nepaliRupees } from '../shared/nepali.js';
import { runCardCommand } from './cardCommands.js';
import { SIGN_IN_MAX_WRONG_TRIES } from './config.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import {
  anomalies,
  cardReplacements,
  cards,
  devices,
  fareTables,
  ledgerEntries,
  readerEvents,
} from './db/schema.js';
import { DEMO_USERS } from './db/testDb.js';
import { encode, startFakeEsewa } from './fakeEsewa.js';
import { driverPayablePaisa, postTransaction } from './ledger.js';
import { runPayouts, simulatedTransfer } from './payouts.js';
import {
  application,
  as,
  balance,
  CRON_SECRET,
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

const esewa = await startFakeEsewa();
/** While true, the pretend bank breaks down when it is asked to pay a driver. */
let bankBreaksForDrivers = false;
const { db, call, close, photos } = await startTestApi({ ESEWA: esewa.provider }, async (transfer) => {
  if (bankBreaksForDrivers && ['Ram', 'Sita'].includes(transfer.payeeName)) {
    throw new Error('the bank stopped answering (on purpose)');
  }
  return simulatedTransfer(transfer);
});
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

/** A time of day in Nepal, yesterday. */
function yesterday(hour: number, minute = 0): Date {
  const start = nepalDayStart(addDays(nepalDay(new Date()), -1)) as Date;
  return new Date(start.getTime() + (hour * 60 + minute) * 60_000);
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
    'Ba 0 Ha 1001',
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
  const kept = await db.$count(anomalies, eq(anomalies.kind, 'REJECTED_TAP'));
  check('The bad tap is saved for review', kept, 1);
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
  const admin = as(call, 'admin', '/admin/cards');
  const uid = '04A22B1C5D8001';
  const asked = await call(`/sync/card/${uid}`, { token: bus.token });
  check('The phone is told the card is unknown', asked.status, 404);
  const unknown = await admin<Page<UnknownCard>>('GET', '/unknown');
  check('The admin sees the card id', unknown.body.items.map((card) => card.uid), [uid]);
  check('So does npm run card:unknown', (await runCardCommand(db, ['unknown'])).startsWith(uid), true);

  const newCard = { uid: '04:a2:2b:1c:5d:80:01', tier: 'STUDENT', openingBalancePaisa: 10_000 };
  const created = await admin<AdminCard>('POST', '', newCard);
  check('Registering it with colons and lowercase works', [created.status, created.body.uid], [201, uid]);
  const again = await admin<ApiError>('POST', '', newCard);
  check('Registering it again is refused', again.body.error, 'CARD_ALREADY_REGISTERED');
  const nowUnknown = await admin<Page<UnknownCard>>('GET', '/unknown');
  check('It is no longer unknown', nowUnknown.body.items, []);
  check('The phone sees its Rs 100', rupees(await balance(call, bus.token, uid)), 100);

  const found = await admin<Page<AdminCard>>('GET', '?search=2b1c');
  check('Searching part of the id finds it', found.body.items.map((card) => card.uid), [uid]);
  const senior = await admin<AdminCard>('PATCH', `/${uid}/tier`, { tier: 'SENIOR' });
  check('Its tier can be changed', senior.body.tier, 'SENIOR');
  const noReason = await admin<ApiError>('POST', `/${uid}/block`, {});
  check('Blocking needs a reason', noReason.body.error, 'INVALID_REASON');
  const blocked = await admin<AdminCard>('POST', `/${uid}/block`, { reason: 'Lost' });
  check('It can be blocked', [blocked.body.status, blocked.body.statusReason], ['BLOCKED', 'Lost']);
  const unblocked = await admin<AdminCard>('POST', `/${uid}/unblock`, { reason: 'Found' });
  check('And unblocked', unblocked.body.status, 'ACTIVE');
  const added = await runCardCommand(db, ['add', '08:11:22:33', 'REGULAR', '50']);
  check('npm run card:add registers a card', added.startsWith('Registered 08112233: REGULAR'), true);
  const asOwner = await call('/admin/cards', { token: 'koshiOwner' });
  check('An owner login may not manage cards', asOwner.status, 403);
});

await story('An admin sets up a new operator and route, and its owner does the rest', async () => {
  const admin = as(call, 'admin');
  const owner = as(call, 'koshiOwner');
  const stops = [
    { name: 'Traffic Chowk', lat: 26.4525, lng: 87.2718 },
    { name: 'Mahendra Chowk', lat: 26.4625, lng: 87.2718 },
    { name: 'Rani', lat: 26.4725, lng: 87.2718, manualKmFromStart: 3 },
  ];
  const route = await admin<RouteDetail>('POST', '/routes', {
    name: 'City',
    fareRegion: 'KATHMANDU_VALLEY',
    stops,
  });
  check('Stop distances are worked out, or taken as typed', route.body.stops.map((s) => s.kmFromStart), [
    0, 1.112, 3,
  ]);

  const { id: operatorId } = (
    await admin<AdminOperator>('POST', '/operators', { name: 'Morang Yatayat' })
  ).body;
  const profileId = DEMO_USERS.koshiOwner;
  const owned = await admin<AdminOperator>('PUT', `/operators/${operatorId}/owner`, { profileId });
  check('The operator gets an owner login', owned.body.ownerId, profileId);

  const vehicle = await owner<OwnerVehicle>('POST', '/vehicles', {
    operatorId,
    plate: 'Ko 1 Kha 4567',
    kind: 'BUS',
    routeId: route.body.id,
  });
  const driver = await owner<OwnerDriver>('POST', '/drivers', { operatorId, name: 'Sita' });
  check('The owner adds a vehicle and a driver', [vehicle.status, driver.status], [201, 201]);

  const buses = async (code: string) =>
    ((await (await call(`/auth/buses?code=${code}`)).json()) as BusesResponse).map((b) => b.plate);
  check('The code does nothing before approval', await buses(driver.body.code), []);
  await admin('POST', `/operators/${operatorId}/approve`);
  check('Once approved it lists the new vehicle', await buses(driver.body.code), ['Ko 1 Kha 4567']);

  const phone = await pair(call, vehicle.body.id, driver.body.code);
  await call('/sync/state', { token: phone.token });
  const listed = (await owner<Page<OwnerPhone>>('GET', '/phones')).body.items[0];
  check('The owner sees the phone, its driver and its vehicle', [listed.driver.name, listed.vehicle.plate], [
    'Sita',
    'Ko 1 Kha 4567',
  ]);
  check('And when it last synced', listed.lastSyncAt !== null, true);

  const other = as(call, 'tempoOwner');
  const spying = await other<ApiError>('POST', `/phones/${phone.deviceId}/revoke`);
  check('Another owner is told the phone does not exist', spying.status, 404);
  await owner('POST', `/phones/${phone.deviceId}/revoke`);
  const revoked = await call('/sync/state', { token: phone.token });
  check('Its own owner can revoke it', revoked.status, 403);
  const renewed = await owner<OwnerDriver>('POST', `/drivers/${driver.body.id}/new-code`);
  check('A new code replaces the old one', await buses(driver.body.code), []);
  check('And works', await buses(renewed.body.code), ['Ko 1 Kha 4567']);
  await owner('POST', `/vehicles/${vehicle.body.id}/retire`);
  check('A retired vehicle is not offered for new shifts', await buses(renewed.body.code), []);
});

await story('An admin raises the fares', async () => {
  await pairBoth();
  const admin = as(call, 'admin');
  const uid = STUDENT.tagSerial;
  const fares = { slabs: [{ upToKm: 5, farePaisa: 3000 }], aboveTopSlabPaisa: 6000 };
  const region = 'KATHMANDU_VALLEY';
  const past = { ...fares, region, effectiveFrom: yesterday(8).toISOString() };
  check('New fares may not start in the past', (await admin('POST', '/fare-tables', past)).status, 400);
  const soon = { ...past, effectiveFrom: new Date(Date.now() + 60_000).toISOString() };
  const added = await admin<AdminFareTable>('POST', '/fare-tables', soon);
  check('They may start in a minute', added.status, 201);

  // Instead of waiting, move the start to yesterday at noon.
  await db
    .update(fareTables)
    .set({ effectiveFrom: yesterday(12) })
    .where(eq(fareTables.id, added.body.id));
  const edit = await admin<ApiError>('PUT', `/fare-tables/${added.body.id}`, fares);
  check('Fares that have started cannot be edited', edit.body.error, 'FARE_TABLE_IN_USE');
  const { results } = await sync(call, bus.token, [
    tapAt(yesterday(11), 'ON', uid, 0),
    tapAt(yesterday(11, 30), 'OFF', uid, 4),
    tapAt(yesterday(13), 'ON', uid, 0),
    tapAt(yesterday(13, 30), 'OFF', uid, 4),
  ]);
  check('A student ride before noon costs the old Rs 13', results[1].serverFare, 1300);
  check('One after noon costs the new Rs 17', results[3].serverFare, 1700);

  const demote = await admin<ApiError>('PATCH', `/profiles/${DEMO_USERS.admin}`, { role: 'OWNER' });
  check('The last admin cannot be removed', demote.body.error, 'LAST_ADMIN');
});

await story('The dashboards show the same money as the ledger', async () => {
  await pairBoth();
  const admin = as(call, 'admin');
  const owner = as(call, 'koshiOwner');
  const uid = REGULAR.tagSerial;
  // A day of its own, long before the other stories. Midnight in Nepal is the edge.
  const day = addDays(nepalDay(new Date()), -40);
  const at = (hour: number, minute: number) =>
    new Date(yesterday(hour, minute).getTime() - 39 * 24 * 60 * 60_000);
  const clearing = async (after: string) =>
    (await admin<ClearingResponse>('GET', `/clearing?after=${after}`)).body;
  const summary = async (from: string, to: string) =>
    (await owner<OwnerSummary>('GET', `/summary?from=${from}&to=${to}`)).body;
  const start = (await admin<ClearingResponse>('GET', '/clearing')).body.nextAfter;

  await sync(call, bus.token, [
    tapAt(at(23, 59), 'ON', uid, 0),
    tapAt(at(24, 20), 'OFF', uid, 4),
    tapAt(at(24, 21), 'ON', uid, 0),
    tapAt(at(24, 40), 'OFF', uid, 18),
  ]);
  const { byDay } = await summary(day, addDays(day, 1));
  check('A ride from 23:59 and one from 00:21 fall on two days', byDay.map((d) => rupees(d.earningsPaisa)), [
    24, 44,
  ]);

  const news = await clearing(start);
  check('The clearing page is sent both, though they are 40 days old', news.trips.length, 2);
  check('And nothing the next time it asks', (await clearing(news.nextAfter)).trips, []);
  check('The whole ledger adds up to zero', news.ledger, { sumPaisa: 0, balanced: true });

  const otherRun = { tripClientId: 'shift-trip-2' };
  await sync(call, bus.token, [tapAt(at(12, 0), 'ON', uid, 0, otherRun)]);
  await admin('POST', '/close-forgotten-trips');
  await sync(call, bus.token, [tapAt(at(13, 0), 'OFF', uid, 4, otherRun)]);
  const { totals } = await summary(day, day);
  check('A charge that was reversed is not counted twice', [totals.trips, rupees(totals.earningsPaisa)], [
    2, 48,
  ]);
  const [corrected] = (await clearing(news.nextAfter)).trips;
  const detail = (await admin<TripDetail>('GET', `/trips/${corrected.id}`)).body;
  check('The trip shows its charge, the reversal and the new charge', detail.ledger.map((t) => t.kind), [
    'FARE',
    'REVERSAL',
    'FARE',
  ]);

  const { text } = (await owner<BriefingResponse>('GET', `/briefing?date=${day}`)).body;
  check(
    'The Nepali briefing says the same as the summary',
    text,
    `${nepaliDigits(day)} मा २ ट्रिप भयो, कुल आम्दानी ${nepaliRupees(totals.earningsPaisa)}, चालक हिस्सा ${nepaliRupees(totals.driverPaisa)}`,
  );
  console.log(`        ${text}`);
});

await story('A passenger links a card and tops it up with eSewa', async () => {
  await pairBoth();
  const admin = as(call, 'admin');
  const wallet = as(call, 'passenger', '/wallet');
  const uid = '05C0FFEE112233';
  await admin('POST', '/cards', { uid, tier: 'REGULAR', openingBalancePaisa: 5000 });
  const { code } = (await admin<ClaimCodeResponse>('POST', `/cards/${uid}/claim-code`)).body;
  const link = (tried: string) => wallet<ApiError>('POST', '/cards', { cardUid: uid, code: tried });
  check('A wrong code is refused', (await link('WRONG234')).body.error, 'UNKNOWN_CARD_OR_CODE');
  check('The right code links the card', (await link(code)).status, 201);
  check('The code works only once', (await link(code)).status, 404);

  const myCard = async () => (await wallet<Page<WalletCard>>('GET', '/cards')).body.items[0];
  const begin = (amountPaisa: number, provider = 'ESEWA') =>
    wallet<StartTopUpResponse>('POST', '/topups', { cardUid: uid, amountPaisa, provider });
  const comeBack = (id: string, data: string) =>
    call(`/payments/esewa/return/${id}?data=${encodeURIComponent(data)}`, { redirect: 'manual' });
  const statusOf = async (id: string) => (await wallet<TopUp>('GET', `/topups/${id}`)).body.status;

  const first = (await begin(100_000)).body;
  check('A started top-up adds nothing yet', rupees((await myCard()).balancePaisa), 50);
  check('It counts for the Rs 2,000 limit', (await begin(100_000)).status, 400);
  const data = esewa.pay(first.checkout);
  const real = JSON.parse(Buffer.from(data, 'base64').toString());
  await comeBack(first.topUp.id, encode({ ...real, total_amount: '2,000.0' }));
  check('A return with a changed amount does nothing', await statusOf(first.topUp.id), 'PENDING');
  await Promise.all(Array.from({ length: 5 }, () => comeBack(first.topUp.id, data)));
  check('The real one, five times at once, pays it', await statusOf(first.topUp.id), 'PAID');
  check('And adds the Rs 1,000 once', rupees((await myCard()).balancePaisa), 1050);
  check('The phone sees the new balance', rupees(await balance(call, bus.token, uid)), 1050);

  const second = (await begin(20_000)).body;
  esewa.pay(second.checkout);
  await wallet('POST', `/topups/${second.topUp.id}/check`);
  check('A payment is found even if the browser never came back', await statusOf(second.topUp.id), 'PAID');
  check('Pretend payments are refused on a real server', (await begin(1000, 'MOCK')).status, 400);

  const cash = { amountPaisa: 10_000, requestId: randomUUID() };
  const receipt = () => admin<AdminTopUp>('POST', `/cards/${uid}/cash-top-up`, cash);
  const [one, two] = [await receipt(), await receipt()];
  check('A cash top-up sent twice gives one receipt', one.body.receiptNumber, two.body.receiptNumber);
  check('The card has Rs 1,350', rupees((await myCard()).balancePaisa), 1350);

  // The demo data has one passenger, so make the tempo's owner another for a moment.
  const role = (name: string) => admin('PATCH', `/profiles/${DEMO_USERS.tempoOwner}`, { role: name });
  await role('PASSENGER');
  const stranger = as(call, 'tempoOwner', '/wallet');
  const tries = [
    await stranger('POST', `/cards/${uid}/unlink`),
    await stranger('POST', `/cards/${uid}/report-lost`),
    await stranger('GET', `/topups/${first.topUp.id}`),
    await stranger('POST', '/topups', { cardUid: uid, amountPaisa: 1000, provider: 'ESEWA' }),
  ];
  await role('OWNER');
  check('Another passenger cannot reach the card', tries.map((t) => t.status), [404, 404, 404, 404]);
  await wallet('POST', `/cards/${uid}/report-lost`);
  check('Reporting it lost blocks it', (await myCard()).status, 'BLOCKED');
});

await story('Owners and drivers are paid for the day', async () => {
  await pairBoth();
  const admin = as(call, 'admin');
  const owner = as(call, 'koshiOwner');
  const uid = REGULAR.tagSerial;
  const today = nepalDay(new Date());
  const day = addDays(today, -1);
  const driverId = await driverIdOf(db, DEMO_PAIRING_CODE);
  const owed = () => driverPayablePaisa(db, driverId);
  const payoutsOf = async (id: string, of: string) =>
    (await owner<Page<Payout>>('GET', '/payouts?limit=100')).body.items.filter(
      (payout) => payout.payee.id === id && payout.day === of && payout.status !== 'FAILED',
    );
  // Settle everything the other stories left first, up to two days ago.
  await runPayouts(db, simulatedTransfer, addDays(today, -2));

  const trip = { tripClientId: 'payday' };
  await sync(call, bus.token, [
    tapAt(yesterday(21), 'ON', uid, 0, trip),
    tapAt(yesterday(22), 'OFF', uid, 18, trip),
  ]);
  const before = await owed();
  check('The driver is owed money', before > 0, true);

  bankBreaksForDrivers = true;
  console.log('  (the next errors are on purpose)');
  const first = (await admin<DailyJobResponse>('POST', '/daily-job')).body;
  check('When the bank breaks halfway, the rest is still paid', (first.payouts?.sent ?? 0) > 0, true);
  const [waiting] = await payoutsOf(driverId, day);
  check("The driver's payout is waiting", waiting.status, 'PENDING');
  bankBreaksForDrivers = false;

  const cron = () => call('/cron/daily', { token: CRON_SECRET });
  const answers = await Promise.all([cron(), cron(), cron()]);
  check('Three more runs at once all go well', answers.map((res) => res.status), [200, 200, 200]);
  const paid = await payoutsOf(driverId, day);
  check('The driver has one payout for the day, and it is sent', paid.map((p) => p.status), ['SENT']);
  // Two of the stories above left the driver money dated today, which is not over yet.
  const ofToday = await owed();
  check('Only what is from today is still owed: Rs 5.40 and Rs 10', rupees(ofToday), 15.4);
  check('The payout is all the rest', paid[0].amountPaisa, before - ofToday);
  check('And it says that no real money moved', paid[0].simulated, true);

  const statement = (
    await owner<Page<PayoutLine>>('GET', `/payouts/${paid[0].id}/trips?limit=100`)
  ).body.items;
  check(
    'The trips in the statement add up to it',
    statement.reduce((sum, line) => sum + line.sharePaisa, 0),
    paid[0].amountPaisa,
  );
  const csv = await (await call(`/owner/payouts/${paid[0].id}/csv`, { token: 'koshiOwner' })).text();
  check('So does the CSV', csv.trim().split('\r\n').length, statement.length + 2);

  const late = { tripClientId: 'late' };
  await sync(call, bus.token, [
    tapAt(yesterday(5), 'ON', uid, 0, late),
    tapAt(yesterday(6), 'OFF', uid, 4, late),
  ]);
  await admin('POST', '/daily-job');
  check('A ride that syncs late waits for the next payout', rupees((await owed()) - ofToday), 7.2);
  await admin('POST', `/payouts/${paid[0].id}/fail`, { reason: 'Bounced' });
  check('A payout that bounces is owed again', rupees((await owed()) - before), 7.2);
  check('Without the secret the scheduler is refused', (await call('/cron/daily')).status, 401);
});

await story('An owner changes the split, and compares EkTap with a lease', async () => {
  await pairBoth();
  const owner = as(call, 'koshiOwner');
  const uid = REGULAR.tagSerial;
  const vehicle = { operatorId: BUS_OPERATOR, vehicleId: 'DEMO-BUS-1' };
  const rule = { ...vehicle, ownerPercent: 60, driverPercent: 40, dailyFuelPaisa: 2000 };
  const bad = await owner('POST', '/split-rules', { ...rule, driverPercent: 50 });
  check('A split that is not 100 in all is refused', bad.status, 400);
  check('A new one is saved', (await owner('POST', '/split-rules', rule)).status, 201);

  const old = { tripClientId: 'old-split' };
  await sync(call, bus.token, [
    tapAt(yesterday(19), 'ON', uid, 0, old),
    tapAt(yesterday(20), 'OFF', uid, 18, old),
  ]);
  // Rs 60 each, as the fares went up yesterday at noon in the story above.
  check("Yesterday's ride still gets 70/30", (await earnedNow()).bus, { owner: 42, driver: 18 });
  const fresh = { tripClientId: 'new-split' };
  await sync(call, bus.token, [
    tapAt(new Date(Date.now() + 1000), 'ON', uid, 0, fresh),
    tapAt(new Date(Date.now() + 2000), 'OFF', uid, 18, fresh),
  ]);
  check('A ride from now on pays Rs 20 of fuel first, then 60/40', (await earnedNow()).bus, {
    owner: 42 + 44,
    driver: 18 + 16,
  });

  await owner('PUT', '/vehicles/DEMO-BUS-1/lease', { dailyLeasePaisa: 10_000 });
  const { periods } = (await owner<LeaseComparisonResponse>('GET', '/lease-comparison')).body;
  check('The comparison covers 7 and 30 days', periods.map((period) => period.days), [7, 30]);
  const [week] = periods;
  check('It says how many days have data', week.vehicles[0].daysWithData, 1);
  check(
    'Owner and driver share the same total either way',
    week.totals.lease.ownerPaisa + week.totals.lease.driverPaisa,
    week.totals.ektap.ownerPaisa + week.totals.ektap.driverPaisa,
  );
});

await story('A new card may not ride on credit, and a driver sees their share', async () => {
  await pairBoth();
  const admin = as(call, 'admin');
  const uid = '04CC000000000005';
  await admin('POST', '/cards', { uid, tier: 'REGULAR', openingBalancePaisa: 0 });
  const onPhone = async () =>
    (await (await call(`/sync/card/${uid}`, { token: bus.token })).json()) as PhoneCard;
  const state = async (token: string) =>
    (await (await call('/sync/state', { token })).json()) as StateResponse;
  check('An empty new card may not owe', (await onPhone()).canOwe, false);

  const before = (await state(bus.token)).driver;
  check("The driver's part of a fare is the 40% the owner set", [before.name, before.driverPercent], ['Ram', 40]);
  const now = Date.now();
  const { results } = await sync(call, bus.token, [
    tapAt(new Date(now), 'ON', uid, 0),
    tapAt(new Date(now + 1000), 'OFF', uid, 4),
  ]);
  check('A ride that did happen is still taken', results.map((r) => r.status), ['accepted', 'accepted']);
  check('Riding does not let the card owe more', (await onPhone()).canOwe, false);
  const cash = { amountPaisa: 10_000, requestId: randomUUID() };
  await admin('POST', `/cards/${uid}/cash-top-up`, cash);
  check('A top-up does', (await onPhone()).canOwe, true);

  const second = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
  const { today } = (await state(second.token)).driver;
  check("Ram's other phone counts the ride too", today.trips - before.today.trips, 1);
  const summary = (await as(call, 'koshiOwner')<OwnerSummary>('GET', '/summary')).body;
  const shown = summary.byDriver.find((driver) => driver.name === 'Ram');
  check("It says the same as the owner's page", today, {
    trips: shown?.trips,
    farePaisa: shown?.earningsPaisa,
    driverPaisa: shown?.driverPaisa,
  });
});

/** A new card for the passenger's login, with Rs 500 on it. */
async function newCard(uid: string): Promise<void> {
  await as(call, 'admin')('POST', '/cards', { uid, tier: 'REGULAR', openingBalancePaisa: 50_000 });
  await db.update(cards).set({ holderId: DEMO_USERS.passenger }).where(eq(cards.tagSerial, uid));
}

await story('A passenger proves to be a student while on a bus', async () => {
  await pairBoth();
  const uid = '04CC000000000001';
  await newCard(uid);
  const admin = as(call, 'admin');
  const wallet = as(call, 'passenger', '/wallet');
  const now = Date.now();
  const first = { tripClientId: 'before-approval' };
  await sync(call, bus.token, [tapAt(new Date(now), 'ON', uid, 0, first)]);

  const fake = await wallet('POST', '/verifications', { ...application(uid), photo: btoa('<html>') });
  check('A file that is not a photo is refused', fake.status, 400);
  const { id, idLast4 } = (await wallet<Verification>('POST', '/verifications', application(uid))).body;
  check('Only the end of the ID number is kept', idLast4, '4417');
  const opened = await admin<AdminVerificationDetail>('GET', `/verifications/${id}`);
  check('The admin gets a link to the photo', opened.body.photoUrl !== null, true);
  await admin('POST', `/verifications/${id}/approve`, { tierExpiry: '2030-12-31T18:15:00.000Z' });
  check('After the decision the photo is gone', photos.files.size, 0);

  const second = { tripClientId: 'after-approval' };
  const { results } = await sync(call, bus.token, [
    tapAt(new Date(now + 1000), 'OFF', uid, 4, first),
    tapAt(new Date(now + 2000), 'ON', uid, 4, second),
    tapAt(new Date(now + 3000), 'OFF', uid, 8, second),
  ]);
  const [openTrip, , nextTrip] = results.map((result) => result.serverFare ?? 0);
  check('The trip that was open keeps the full fare, and the next one is cheaper', nextTrip < openTrip, true);
});

await story('Someone copies a card', async () => {
  await pairBoth();
  const uid = '04CC000000000002';
  await newCard(uid);
  const admin = as(call, 'admin');
  const now = Date.now();
  await sync(call, bus.token, [tapAt(new Date(now), 'ON', uid, 0)]);
  await sync(call, tempo.token, [tapAt(new Date(now + 60_000), 'ON', uid, 0, { lat: 26.45, lng: 87.27 })]);
  const path = '/anomalies?kind=CARD_IN_TWO_PLACES&status=OPEN';
  const [flag, ...more] = (await admin<Page<Anomaly>>('GET', path)).body.items;
  console.log(`  "${flag.summary}"`);
  check('The card in two cities is flagged once', [flag.card?.uid, more.length], [uid, 0]);
  check('But nothing happens to it by itself', flag.card?.status, 'ACTIVE');
  const { body } = await admin<Anomaly>('POST', `/anomalies/${flag.id}/block-card`, { note: 'Copied' });
  check('The admin blocks it from there', [body.status, body.card?.status], ['RESOLVED', 'BLOCKED']);
});

await story('A passenger loses a card while a bus is offline', async () => {
  await pairBoth();
  const [oldUid, newUid] = ['04CC000000000003', '04CC000000000004'];
  await newCard(oldUid);
  const admin = as(call, 'admin');
  const { body: replacement } = await admin<CardReplacement>('POST', `/cards/${oldUid}/replace`, {
    newCardUid: newUid,
  });
  const move = () => admin('POST', `/replacements/${replacement.id}/move-balance`);
  check('The balance waits 48 hours', (await move()).status, 409);
  const now = Date.now();
  const { results } = await sync(call, bus.token, [
    tapAt(new Date(now - 2000), 'ON', oldUid, 0),
    tapAt(new Date(now - 1000), 'OFF', oldUid, 4),
  ]);
  // As if two days had passed.
  await db.update(cardReplacements).set({ moveAfter: new Date() });
  await move();
  await move();
  check('Then the new card has it, less the late trip', await cardPaisa(newUid), 50_000 - (results[1].serverFare ?? 0));
  check('And the old one is empty', await cardPaisa(oldUid), 0);
});

await story('An admin looks at the Concession record and the audit log', async () => {
  const admin = as(call, 'admin');
  const { body: record } = await admin<ConcessionsResponse>(
    'GET',
    `/concessions?from=${nepalDay(yesterday(8)).slice(0, 7)}`,
  );
  check('It has discounts', record.totalDiscountPaisa > 0, true);
  console.log(`  "${record.note}"`);
  const [row] = record.rows;
  const { items } = (
    await admin<Page<ConcessionTrip>>(
      'GET',
      `/concessions/trips?limit=100&from=${row.month}&to=${row.month}&operatorId=${row.operator.id}&tier=${row.tier}`,
    )
  ).body;
  check(
    'The trips of the first row add up to it',
    [items.length, items.reduce((sum, trip) => sum + trip.discountPaisa, 0)],
    [row.trips, row.discountPaisa],
  );
  const log = (await admin<Page<AuditEntry>>('GET', '/audit?target=04CC000000000003')).body.items;
  check(
    'The log has everything done to the lost card',
    log.map(({ action }) => action),
    ['replacement.moveBalance', 'replacement.moveBalance', 'card.replace', 'card.register'],
  );
  check('And who did it', new Set(log.map(({ actor }) => actor?.email)), new Set(['admin@ektap.test']));
});

await close();
await esewa.close();
console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} checks failed.`);
process.exitCode = failures === 0 ? 0 : 1;
