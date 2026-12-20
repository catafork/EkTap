import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  OwnerSummary,
  PhoneCard,
  StateResponse,
  TapEvent,
  TapType,
} from '../shared/api.js';
import { nepalDay, nepalDayStart } from '../shared/nepalTime.js';
import { SIGN_IN_MAX_WRONG_TRIES } from './config.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import {
  anomalies,
  cardReplacements,
  cards,
  devices,
  drivers,
  ledgerEntries,
  readerEvents,
  signInTries,
  trips,
} from './db/schema.js';
import { driverPayablePaisa, postTransaction } from './ledger.js';
import { closeForgottenTrips } from './reader.js';
import {
  as,
  balance,
  driverIdOf,
  earned,
  holdCards,
  holdDemoCards,
  pair,
  startTestApi,
  sync,
  tapAt,
  unbalancedTransactions,
} from './testApi.js';
import type { TestApi } from './testApi.js';

const [REGULAR, STUDENT, , BLOCKED] = DEMO_CARDS;

let api: TestApi;

/** The real app on a fresh database. */
async function start() {
  api = await startTestApi();
  await holdDemoCards(api.db);
  return api;
}

afterEach(async () => {
  const unbalanced = await unbalancedTransactions(api.db);
  await api.close();
  expect(unbalanced).toEqual([]);
});

/** A tap on a fixed day, one minute after the last one. */
let clock = Date.UTC(2026, 5, 1, 8);
function tap(type: TapType, cardUid: string, odometerKm: number, extra: Partial<TapEvent> = {}) {
  clock += 60_000;
  return tapAt(new Date(clock), type, cardUid, odometerKm, extra);
}

describe('pairing', () => {
  it('lists the buses for a pairing code, in any case', async () => {
    const { call } = await start();
    const buses = await (await call('/auth/buses?code=demo01')).json();
    expect(buses).toEqual([
      { id: 'DEMO-BUS-1', plate: 'Ba 0 Kha 2001', routeName: 'Kalanki to Ratnapark', operatorName: 'Ring Road Fleet' },
      { id: 'DEMO-BUS-2', plate: 'Ba 0 Kha 2002', routeName: 'Ratnapark to Kalanki', operatorName: 'Ring Road Fleet' },
    ]);
    expect(await (await call('/auth/buses?code=NOPE')).json()).toEqual([]);
  });

  it('pairs a phone and refuses a bus of another operator', async () => {
    const { call } = await start();
    const paired = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    expect(paired.bus).toEqual({ id: 'DEMO-BUS-1', plate: 'Ba 0 Kha 2001', routeName: 'Kalanki to Ratnapark' });
    const res = await call('/auth/device', {
      method: 'POST',
      body: JSON.stringify({ code: DEMO_PAIRING_CODE, busId: 'DEMO-TEMPO-1', conductorName: 'Ram' }),
    });
    expect(res.status).toBe(401);
  });

  it('turns away a missing token with 401 and a revoked phone with 403', async () => {
    const { db, call } = await start();
    expect((await call('/sync/state')).status).toBe(401);
    expect((await call('/sync/state', { token: 'forged' })).status).toBe(401);
    const { token, deviceId } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    expect((await call('/sync/state', { token })).status).toBe(200);
    await db.update(devices).set({ status: 'REVOKED' }).where(eq(devices.id, deviceId));
    expect((await call('/sync/state', { token })).status).toBe(403);
  });
});

describe('state and cards', () => {
  it('sends the route, the shared fare table, the rules and every card', async () => {
    const { call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const state: any = await (await call('/sync/state', { token })).json();
    expect(state.bus).toEqual({ id: 'DEMO-BUS-1', plate: 'Ba 0 Kha 2001', operatorName: 'Ring Road Fleet' });
    expect(state.route.stops[0]).toMatchObject({ seq: 1, name: 'Kalanki', kmFromStart: 0 });
    expect(state.route.stops).toHaveLength(10);
    expect(state.fareTable.slabs[0]).toEqual({ upToKm: 5, farePaisa: 2400 });
    expect(state.fareTable.slabs.at(-1).farePaisa).toBe(5000);
    expect(state.fareTable).toMatchObject({ studentDiscountPct: 45, seniorDiscountPct: 50 });
    expect(state.rules).toEqual({ negativeLimitPaisa: 5000, offlineRideCapPerDay: 4, debounceSeconds: 5 });
    expect(state.cards).toContainEqual(
      expect.objectContaining({ uid: STUDENT.tagSerial, passengerType: 'student', balancePaisa: 15000, blocked: false }),
    );
    expect(state.cards).toContainEqual(expect.objectContaining({ uid: BLOCKED.tagSerial, blocked: true }));
  });

  it('looks up one card by tag serial, never with a name', async () => {
    const { call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const card = (await (await call(`/sync/card/${REGULAR.tagSerial}`, { token })).json()) as {
      passengerName: string | null;
    };
    expect(card).toMatchObject({ uid: REGULAR.tagSerial, passengerType: 'regular', balancePaisa: 20000 });
    expect(card.passengerName).toBeNull();
    expect((await call('/sync/card/FFFF', { token })).status).toBe(404);
  });

  it('takes no ride on a card nobody holds, and lets one already on board get off', async () => {
    const { db, call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const uid = '04AB000000000009';
    await as(call, 'admin')('POST', '/cards', { uid, tier: 'REGULAR', openingBalancePaisa: 10_000 });
    expect((await call(`/sync/card/${uid}`, { token })).status).toBe(404);
    expect((await sync(call, token, [tap('ON', uid, 0)])).results[0].status).toBe('unknown_card');

    await holdCards(db, [uid]);
    expect((await sync(call, token, [tap('ON', uid, 0)])).results[0].status).toBe('accepted');
    await db.update(cards).set({ holderId: null }).where(eq(cards.tagSerial, uid));
    expect((await sync(call, token, [tap('OFF', uid, 3)])).results[0]).toMatchObject({ status: 'accepted', serverFare: 2400 });
    expect((await sync(call, token, [tap('ON', uid, 3)])).results[0].status).toBe('unknown_card');
  });
});

describe('canOwe', () => {
  const NEW_UID = '04CC000000000001';

  /** A bus phone, and a card registered without any money. */
  async function startWithNewCard() {
    const { db, call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const admin = as(call, 'admin');
    await admin('POST', '/cards', { uid: NEW_UID, tier: 'REGULAR', openingBalancePaisa: 0 });
    await holdCards(db, [NEW_UID]);
    const state = async (since = '') =>
      (await (await call(`/sync/state?since=${since}`, { token })).json()) as StateResponse;
    /** What both routes say about a card. They must always agree. */
    const seen = async (uid: string) => {
      const card = (await (await call(`/sync/card/${uid}`, { token })).json()) as PhoneCard;
      expect((await state()).cards.find((one) => one.uid === uid)).toEqual(card);
      return card;
    };
    return { db, call, token, admin, state, seen };
  }

  it('is false for a new card, whose ride is still accepted', async () => {
    const { call, token, seen } = await startWithNewCard();
    expect(await seen(NEW_UID)).toMatchObject({ canOwe: false, balancePaisa: 0 });
    const { results } = await sync(call, token, [tap('ON', NEW_UID, 0), tap('OFF', NEW_UID, 4)]);
    expect(results.map((result) => result.status)).toEqual(['accepted', 'accepted']);
    expect(await seen(NEW_UID)).toMatchObject({ canOwe: false, balancePaisa: -2400 });
  });

  it('becomes true with the first top-up, and the next sync says so', async () => {
    const { db, admin, state, seen } = await startWithNewCard();
    expect((await seen(REGULAR.tagSerial)).canOwe).toBe(true);
    // As if every card had changed long ago, so that a sync has nothing to send.
    await db.update(cards).set({ updatedAt: new Date('2026-01-01') });
    const { serverTime } = await state();
    expect((await state(serverTime)).cards).toEqual([]);

    const cash = { amountPaisa: 10_000, requestId: crypto.randomUUID() };
    expect((await admin('POST', `/cards/${NEW_UID}/cash-top-up`, cash)).status).toBe(201);
    expect((await state(serverTime)).cards).toMatchObject([
      { uid: NEW_UID, canOwe: true, balancePaisa: 10_000 },
    ]);
  });

  it('stays true once the money is spent', async () => {
    const { call, token, seen } = await startWithNewCard();
    const { tagSerial } = DEMO_CARDS[2];
    await sync(call, token, [
      tap('ON', tagSerial, 0),
      tap('OFF', tagSerial, 40),
      tap('ON', tagSerial, 40),
      tap('OFF', tagSerial, 80),
    ]);
    expect(await seen(tagSerial)).toMatchObject({ canOwe: true, balancePaisa: 3000 - 2 * 2500 });
  });

  it('is false when the only money that came in is a reversed fare', async () => {
    const { db, call, token, seen } = await startWithNewCard();
    const on = tap('ON', NEW_UID, 0);
    await sync(call, token, [on]);
    await closeForgottenTrips(db, new Date(Date.parse(on.deviceTs) + 13 * 60 * 60_000));
    expect((await seen(NEW_UID)).balancePaisa).toBe(-5000);
    await sync(call, token, [tap('CANCEL', NEW_UID, 0)]);
    const [card] = await db.select().from(cards).where(eq(cards.tagSerial, NEW_UID));
    const moved = await db.select().from(ledgerEntries).where(eq(ledgerEntries.cardId, card.id));
    expect(moved.map((entry) => entry.amountPaisa).sort((a, b) => a - b)).toEqual([-5000, 5000]);
    expect(await seen(NEW_UID)).toMatchObject({ canOwe: false, balancePaisa: 0 });
  });

  it('is true for a card that got the balance of a lost one', async () => {
    const { db, admin, seen } = await startWithNewCard();
    const uid = '04CC000000000002';
    const lost = `/cards/${REGULAR.tagSerial}/replace`;
    const { body } = await admin<{ id: string }>('POST', lost, { newCardUid: uid });
    expect((await seen(uid)).canOwe).toBe(false);
    await db.update(cardReplacements).set({ moveAfter: new Date() });
    await admin('POST', `/replacements/${body.id}/move-balance`);
    expect(await seen(uid)).toMatchObject({ canOwe: true, balancePaisa: 20_000 });
  });
});

describe('the driver in the state', () => {
  it('adds up one driver on two phones, the same as the owner sees', async () => {
    const { call } = await start();
    const first = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const second = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
    const tempo = await pair(call, 'DEMO-TEMPO-1', DEMO_TEMPO_PAIRING_CODE);
    const driverOn = async ({ token }: { token: string }) =>
      ((await (await call('/sync/state', { token })).json()) as StateResponse).driver;
    const nothing = { trips: 0, farePaisa: 0, driverPaisa: 0 };
    expect(await driverOn(first)).toEqual({ name: 'Ram', driverPercent: 30, today: nothing });

    const midnight = (nepalDayStart(nepalDay(new Date())) as Date).getTime();
    const ride = (phone: { token: string }, uid: string, from: number, km: number) =>
      sync(call, phone.token, [
        tapAt(new Date(from), 'ON', uid, 0),
        tapAt(new Date(from + 1000), 'OFF', uid, km),
      ]);
    // One second before midnight in Nepal is yesterday, though it ended today.
    await ride(first, REGULAR.tagSerial, midnight - 1000, 18);
    expect((await driverOn(first)).today).toEqual(nothing);
    await ride(first, REGULAR.tagSerial, midnight, 4);
    await ride(second, STUDENT.tagSerial, midnight, 4);
    // Still on board, so nobody has paid yet.
    await sync(call, second.token, [tapAt(new Date(midnight + 2000), 'ON', REGULAR.tagSerial, 0)]);

    const ram = {
      name: 'Ram',
      driverPercent: 30,
      today: { trips: 2, farePaisa: 2400 + 1300, driverPaisa: 720 + 390 },
    };
    expect(await driverOn(first)).toEqual(ram);
    expect(await driverOn(second)).toEqual(ram);
    expect(await driverOn(tempo)).toEqual({ name: 'Sita', driverPercent: 30, today: nothing });
    const { body } = await as(call, 'koshiOwner')<OwnerSummary>('GET', '/summary');
    expect(body.byDriver).toMatchObject([
      { name: ram.name, trips: 2, earningsPaisa: 3700, driverPaisa: 1110 },
    ]);
  });

  it('has the split in force now for the bus it is on', async () => {
    const { call } = await start();
    const first = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const second = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
    const percentOn = async ({ token }: { token: string }) =>
      ((await (await call('/sync/state', { token })).json()) as StateResponse).driver.driverPercent;
    const owner = as(call, 'koshiOwner');
    const rule = { operatorId: 'KOSHI-FLEET', vehicleId: 'DEMO-BUS-1' };
    await owner('POST', '/split-rules', { ...rule, ownerPercent: 60, driverPercent: 40 });
    const startsAt = new Date(Date.now() + 60 * 60_000).toISOString();
    await owner('POST', '/split-rules', { ...rule, ownerPercent: 50, driverPercent: 50, startsAt });
    expect([await percentOn(first), await percentOn(second)]).toEqual([40, 30]);
  });
});

describe('taps', () => {
  it('charges the shared fare for the distance and splits it in the ledger', async () => {
    const { db, call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const on = tap('ON', STUDENT.tagSerial, 1.0);
    const off = tap('OFF', STUDENT.tagSerial, 8.0, { fare: 1400 });
    const { results } = await sync(call, token, [on, off]);
    // 7 km is the Rs 33 slab; a student pays 55%: Rs 18.15, rounded to Rs 18.
    expect(results).toEqual([
      { clientId: on.clientId, status: 'accepted' },
      { clientId: off.clientId, status: 'accepted', serverFare: 1800 },
    ]);
    expect(await balance(call, token, STUDENT.tagSerial)).toBe(15000 - 1800);

    const [trip] = await db.select().from(trips).where(eq(trips.cardId, STUDENT.id));
    expect(trip).toMatchObject({ status: 'CLOSED', distanceMetres: 7000, fullFarePaisa: 3300, farePaisa: 1800 });
    const [driver] = await db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.account, 'DRIVER_PAYABLE'));
    expect(driver).toMatchObject({
      driverId: await driverIdOf(db, DEMO_PAIRING_CODE),
      deviceId: null,
      amountPaisa: 540, // 30% of Rs 18
    });
  });

  it('processes a resent tap once', async () => {
    const { call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const on = tap('ON', REGULAR.tagSerial, 0);
    const off = tap('OFF', REGULAR.tagSerial, 3);
    await sync(call, token, [on, off]);
    const again = await sync(call, token, [on, off]);
    expect(again.results[1]).toEqual({ clientId: off.clientId, status: 'accepted', serverFare: 2400 });
    expect(await balance(call, token, REGULAR.tagSerial)).toBe(20000 - 2400);
  });

  it('puts taps in time order, whatever order they arrive in', async () => {
    const { call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const on = tap('ON', REGULAR.tagSerial, 0);
    const off = tap('OFF', REGULAR.tagSerial, 12);
    const { results } = await sync(call, token, [off, on]);
    expect(results.map((r) => r.status)).toEqual(['accepted', 'accepted']);
    expect(results[1].serverFare).toBe(3900);
  });

  it('records an unknown card and a tap-off with nothing open, and charges nothing', async () => {
    const { call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const { results } = await sync(call, token, [tap('ON', 'FFFF', 0), tap('OFF', REGULAR.tagSerial, 4)]);
    expect(results.map((r) => r.status)).toEqual(['unknown_card', 'no_open_trip']);
    expect(await balance(call, token, REGULAR.tagSerial)).toBe(20000);
  });

  it('closes a trip left open at its minimum fare when the card boards again', async () => {
    const { call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const first = await sync(call, token, [tap('ON', REGULAR.tagSerial, 0)]);
    expect(first.staleClosed).toBe(0);
    const second = await sync(call, token, [tap('ON', REGULAR.tagSerial, 9)]);
    expect(second.staleClosed).toBe(1);
    expect(await balance(call, token, REGULAR.tagSerial)).toBe(20000 - 2400);
  });

  it('closes a ride with END like a tap-off', async () => {
    const { call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const on = tap('ON', REGULAR.tagSerial, 0);
    const end = tap('END', REGULAR.tagSerial, 25);
    const { results } = await sync(call, token, [on, end]);
    expect(results[1]).toEqual({ clientId: end.clientId, status: 'accepted', serverFare: 5000 });
  });
});

const HOUR_MS = 60 * 60_000;
const TEMPO_OPERATOR = 'BRT-TEMPO';
const BUS_OPERATOR = 'KOSHI-FLEET';

/** A tempo's phone and a bus's phone, of two unrelated owners. */
async function startTwoPhones() {
  const { db, call } = await start();
  const tempo = await pair(call, 'DEMO-TEMPO-1', DEMO_TEMPO_PAIRING_CODE);
  const bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
  return { db, call, tempo, bus };
}

function at(hour: number, minute = 0): Date {
  return new Date(Date.UTC(2026, 5, 2, hour, minute));
}

function tripsOf(db: TestApi['db'], cardId: string) {
  return db.select().from(trips).where(eq(trips.cardId, cardId)).orderBy(trips.startedAt);
}

describe('two vehicles, one card', () => {
  it('pays each owner for their own ride when the first ride syncs last', async () => {
    const { db, call, tempo, bus } = await startTwoPhones();
    const uid = REGULAR.tagSerial;
    // Both phones use the same shift trip id here, so only the device tells the rides apart.
    const onTempo = [tapAt(at(8), 'ON', uid, 10), tapAt(at(8, 30), 'OFF', uid, 14)];
    const onBus = [tapAt(at(9), 'ON', uid, 50), tapAt(at(10), 'OFF', uid, 68)];

    expect((await sync(call, bus.token, onBus)).results[1].serverFare).toBe(4400);
    expect((await sync(call, tempo.token, onTempo)).results[1].serverFare).toBe(2400);

    expect(await earned(db, TEMPO_OPERATOR, tempo.deviceId)).toEqual({ owner: 1680, driver: 720 });
    expect(await earned(db, BUS_OPERATOR, bus.deviceId)).toEqual({ owner: 3080, driver: 1320 });
    expect(await balance(call, bus.token, uid)).toBe(20000 - 2400 - 4400);
  });

  it('keeps a forgotten tempo ride open while the rider is on the bus, until End trip', async () => {
    const { db, call, tempo, bus } = await startTwoPhones();
    const uid = REGULAR.tagSerial;
    await sync(call, tempo.token, [tapAt(at(8), 'ON', uid, 10)]);
    const boarded = await sync(call, bus.token, [tapAt(at(9), 'ON', uid, 50)]);
    expect(boarded.staleClosed).toBe(0);
    expect((await tripsOf(db, REGULAR.id)).map((trip) => trip.status)).toEqual(['OPEN', 'OPEN']);

    const end = await sync(call, tempo.token, [tapAt(at(9, 30), 'END', uid, 22)]);
    expect(end.results[0]).toMatchObject({ status: 'accepted', serverFare: 3900 });
    expect((await tripsOf(db, REGULAR.id)).map((trip) => trip.status)).toEqual(['CLOSED', 'OPEN']);
    expect(await earned(db, TEMPO_OPERATOR, tempo.deviceId)).toEqual({ owner: 2730, driver: 1170 });
    expect(await earned(db, BUS_OPERATOR, bus.deviceId)).toEqual({ owner: 0, driver: 0 });

    const off = await sync(call, bus.token, [tapAt(at(10), 'OFF', uid, 53)]);
    expect(off.results[0].serverFare).toBe(2400);
    expect(await earned(db, BUS_OPERATOR, bus.deviceId)).toEqual({ owner: 1680, driver: 720 });
  });

  it.each(['OFF', 'END', 'CANCEL'] as const)('never closes another trip with %s', async (type) => {
    const { db, call, tempo, bus } = await startTwoPhones();
    const uid = REGULAR.tagSerial;
    await sync(call, tempo.token, [tapAt(at(8), 'ON', uid, 10)]);
    const { results } = await sync(call, bus.token, [tapAt(at(9), type, uid, 60)]);
    expect(results[0].status).toBe('no_open_trip');
    const otherRun = tapAt(at(9), type, uid, 60, { tripClientId: 'shift-trip-2' });
    expect((await sync(call, tempo.token, [otherRun])).results[0].status).toBe('no_open_trip');
    expect((await tripsOf(db, REGULAR.id)).map((trip) => trip.status)).toEqual(['OPEN']);
    expect(await balance(call, bus.token, uid)).toBe(20000);
  });

  it('charges nothing for a cancelled ride', async () => {
    const { call, tempo } = await startTwoPhones();
    const uid = REGULAR.tagSerial;
    const taps = [tapAt(at(8), 'ON', uid, 10), tapAt(at(8, 5), 'CANCEL', uid, 12)];
    expect((await sync(call, tempo.token, taps)).results[1]).toMatchObject({ serverFare: 0 });
    expect(await balance(call, tempo.token, uid)).toBe(20000);
  });

  it('charges the tier the passenger boarded with', async () => {
    const { db, call, tempo } = await startTwoPhones();
    const uid = STUDENT.tagSerial;
    await sync(call, tempo.token, [tapAt(at(8), 'ON', uid, 10)]);
    await db.update(cards).set({ tier: 'REGULAR' }).where(eq(cards.id, STUDENT.id));
    const { results } = await sync(call, tempo.token, [tapAt(at(8, 30), 'OFF', uid, 17)]);
    expect(results[0].serverFare).toBe(1800);
  });
});

describe('bad taps', () => {
  it('rejects only the bad ones, and saves each once for review', async () => {
    const { db, call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const on = tap('ON', REGULAR.tagSerial, 0);
    const malformed = { ...tap('ON', STUDENT.tagSerial, 0), odometerKm: 'far' };
    // Well formed, but Postgres cannot store either of them.
    const hugeOdometer = tap('ON', STUDENT.tagSerial, 1e12);
    const nulCharacter = tap('ON', 'AB\u0000CD', 0);
    const off = tap('OFF', REGULAR.tagSerial, 3);
    const batch = [on, malformed, hugeOdometer, nulCharacter, null, off];

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { results } = await sync(call, token, batch);
      const statusOf = (e: { clientId: string }) => results.find((r) => r.clientId === e.clientId)?.status;
      expect(results).toHaveLength(batch.length);
      expect([on, off].map(statusOf)).toEqual(['accepted', 'accepted']);
      expect([malformed, hugeOdometer, nulCharacter].map(statusOf)).toEqual(Array(3).fill('rejected'));
    }
    expect(await balance(call, token, REGULAR.tagSerial)).toBe(20000 - 2400);

    const saved = await db.select().from(anomalies).where(eq(anomalies.kind, 'REJECTED_TAP'));
    expect(saved).toHaveLength(4);
    expect(saved.map((row) => (row.details as { event: string }).event)).toContain(
      JSON.stringify(malformed),
    );
  });

  it('prices a ride from a phone whose clock says 2020 by the time received', async () => {
    const { db, call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const on = tapAt(new Date('2020-01-01T08:00:00Z'), 'ON', STUDENT.tagSerial, 0);
    const off = tapAt(new Date('2020-01-01T08:30:00Z'), 'OFF', STUDENT.tagSerial, 7);
    const { results } = await sync(call, token, [on, off]);
    expect(results[1]).toMatchObject({ status: 'accepted', serverFare: 1800 });
    const events = await db.select().from(readerEvents);
    expect(events.map((event) => event.clockWrong)).toEqual([true, true]);
    const [trip] = await tripsOf(db, STUDENT.id);
    expect(Date.now() - trip.startedAt.getTime()).toBeLessThan(60_000);
  });

  it('prices a trip that was already stored with a 2020 date', async () => {
    const { db, call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    await sync(call, token, [tap('ON', REGULAR.tagSerial, 0)]);
    await db.update(trips).set({ startedAt: new Date('2020-01-01T08:00:00Z') });
    const { results } = await sync(call, token, [tap('OFF', REGULAR.tagSerial, 7)]);
    expect(results[0]).toMatchObject({ status: 'accepted', serverFare: 3300 });
  });

  it('flags a tap from the future, and trusts a sane clock', async () => {
    const { db, call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    await sync(call, token, [
      tapAt(new Date(Date.now() + 24 * HOUR_MS), 'ON', REGULAR.tagSerial, 0),
      tapAt(new Date(Date.now() - HOUR_MS), 'ON', STUDENT.tagSerial, 0),
    ]);
    const events = await db.select().from(readerEvents).orderBy(readerEvents.cardId);
    expect(events.map((event) => event.clockWrong)).toEqual([true, false]);
  });

  it('answers a tap sent many times at once, and charges it once', async () => {
    const { call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const taps = [tap('ON', REGULAR.tagSerial, 0), tap('OFF', REGULAR.tagSerial, 3), tap('ON', 'FFFF', 0)];
    const answers = await Promise.all(Array.from({ length: 5 }, () => sync(call, token, taps)));
    for (const { results } of answers) expect(results).toEqual(answers[0].results);
    expect(await balance(call, token, REGULAR.tagSerial)).toBe(20000 - 2400);
  });
});

describe('a forgotten tap-out', () => {
  it('is charged the most for the tier after 12 hours, and not before', async () => {
    const { db, call, tempo } = await startTwoPhones();
    const uid = STUDENT.tagSerial;
    await sync(call, tempo.token, [tapAt(at(8), 'ON', uid, 10)]);
    expect(await closeForgottenTrips(db, at(20))).toBe(0);
    expect(await closeForgottenTrips(db, at(20, 1))).toBe(1);
    expect(await closeForgottenTrips(db, at(20, 2))).toBe(0);

    // The top fare is Rs 50; a student pays 55%: Rs 27.50, rounded to Rs 28.
    const [trip] = await tripsOf(db, STUDENT.id);
    expect(trip).toMatchObject({
      status: 'AUTO_CLOSED',
      distanceMetres: null,
      fullFarePaisa: 5000,
      discountPaisa: 2200,
      farePaisa: 2800,
    });
    expect(await balance(call, tempo.token, uid)).toBe(15000 - 2800);
    expect(await earned(db, TEMPO_OPERATOR, tempo.deviceId)).toEqual({ owner: 1960, driver: 840 });
  });

  it.each([
    ['OFF', 1300],
    ['END', 1300],
    ['CANCEL', 0],
  ] as const)('is corrected when the real %s syncs later', async (type, fare) => {
    const { db, call, tempo } = await startTwoPhones();
    const uid = STUDENT.tagSerial;
    await sync(call, tempo.token, [tapAt(at(8), 'ON', uid, 10)]);
    await closeForgottenTrips(db, at(23));

    const late = tapAt(at(8, 30), type, uid, 14);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { results } = await sync(call, tempo.token, [late]);
      expect(results[0]).toEqual({ clientId: late.clientId, status: 'accepted', serverFare: fare });
    }
    const [trip] = await tripsOf(db, STUDENT.id);
    expect(trip).toMatchObject({ status: 'CLOSED', distanceMetres: 4000, farePaisa: fare });
    expect(trip.endedAt).toEqual(at(8, 30));
    expect(await balance(call, tempo.token, uid)).toBe(15000 - fare);
    const { owner, driver } = await earned(db, TEMPO_OPERATOR, tempo.deviceId);
    expect(owner + driver).toBe(fare);
  });

  it('is closed by an admin only', async () => {
    const { call, tempo } = await startTwoPhones();
    await sync(call, tempo.token, [tapAt(at(8), 'ON', REGULAR.tagSerial, 10)]);
    const close = (token?: string) =>
      call('/admin/close-forgotten-trips', { method: 'POST', token });
    expect((await close()).status).toBe(401);
    expect((await close('koshiOwner')).status).toBe(403);
    expect(await (await close('admin')).json()).toEqual({ closed: 1 });
  });
});

describe('state since the last sync', () => {
  /** Tag serials of the cards a phone is sent, after every card last changed two hours ago. */
  async function startQuiet() {
    const { db, call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const longAgo = new Date(Date.now() - 2 * HOUR_MS);
    await db.update(cards).set({ updatedAt: longAgo });
    const changed = async (since: Date) => {
      const res = await call(`/sync/state?since=${since.toISOString()}`, { token });
      return ((await res.json()) as { cards: { uid: string }[] }).cards.map((card) => card.uid);
    };
    return { db, call, token, longAgo, changed };
  }

  it('sends a card whose balance, tier or status changed, and no other', async () => {
    const { db, call, token, changed } = await startQuiet();
    const since = new Date();
    expect(await changed(since)).toEqual([]);
    await sync(call, token, [tap('ON', REGULAR.tagSerial, 0), tap('OFF', REGULAR.tagSerial, 3)]);
    expect(await changed(since)).toEqual([REGULAR.tagSerial]);
    await db.update(cards).set({ tier: 'REGULAR' }).where(eq(cards.id, STUDENT.id));
    await db.update(cards).set({ status: 'ACTIVE' }).where(eq(cards.id, BLOCKED.id));
    expect((await changed(since)).sort()).toEqual(
      [REGULAR.tagSerial, STUDENT.tagSerial, BLOCKED.tagSerial].sort(),
    );
  });

  it('sends a card that was unlinked, so the phone forgets it', async () => {
    const { db, call, token, changed } = await startQuiet();
    const since = new Date();
    await db.update(cards).set({ holderId: null }).where(eq(cards.id, REGULAR.id));
    expect(await changed(since)).toEqual([REGULAR.tagSerial]);
    const state = (await (await call(`/sync/state?since=${since.toISOString()}`, { token })).json()) as StateResponse;
    expect(state.cards[0]).toMatchObject({ uid: REGULAR.tagSerial, linked: false });
  });

  it('looks back one extra minute', async () => {
    const { longAgo, changed } = await startQuiet();
    expect(await changed(new Date(longAgo.getTime() + 59_000))).toHaveLength(DEMO_CARDS.length);
    expect(await changed(new Date(longAgo.getTime() + 61_000))).toEqual([]);
  });

  it('sends a card whose tier ran out', async () => {
    const { db, longAgo, changed } = await startQuiet();
    await db
      .update(cards)
      .set({ tierExpiry: new Date(Date.now() - HOUR_MS) })
      .where(eq(cards.id, STUDENT.id));
    await db.update(cards).set({ updatedAt: longAgo });
    expect(await changed(new Date(Date.now() - 1.5 * HOUR_MS))).toEqual([STUDENT.tagSerial]);
    expect(await changed(new Date())).toEqual([]);
  });

  it('resends a card whose tap-off was not charged, as the phone already took the fare', async () => {
    const { call, token, changed } = await startQuiet();
    await sync(call, token, [tap('OFF', REGULAR.tagSerial, 3)]);
    expect(await changed(new Date())).toEqual([REGULAR.tagSerial]);
  });
});

describe('drivers', () => {
  it('pays one driver in one place across two shifts', async () => {
    const { db, call } = await start();
    const uid = REGULAR.tagSerial;
    const morning = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    await sync(call, morning.token, [tap('ON', uid, 0), tap('OFF', uid, 4)]);
    const evening = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
    await sync(call, evening.token, [tap('ON', uid, 0), tap('OFF', uid, 18)]);

    expect(evening.deviceId).not.toBe(morning.deviceId);
    // 30% of Rs 24 and of Rs 44.
    const driverId = await driverIdOf(db, DEMO_PAIRING_CODE);
    expect(await driverPayablePaisa(db, driverId)).toBe(720 + 1320);
    expect((await tripsOf(db, REGULAR.id)).map((trip) => trip.driverId)).toEqual([driverId, driverId]);
  });

  it('corrects a charge whose wage was posted to the phone, before drivers existed', async () => {
    const { db, call } = await start();
    const uid = REGULAR.tagSerial;
    const { token, deviceId } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    await sync(call, token, [tapAt(at(8), 'ON', uid, 0)]);
    const [trip] = await tripsOf(db, REGULAR.id);
    await postTransaction(db, {
      kind: 'FARE',
      idempotencyKey: `fare:${trip.id}`,
      entries: [
        { account: 'CARD_FLOAT', cardId: REGULAR.id, amountPaisa: -5000 },
        { account: 'OPERATOR_PAYABLE', operatorId: BUS_OPERATOR, amountPaisa: 3500 },
        { account: 'DRIVER_PAYABLE', deviceId, amountPaisa: 1500 },
      ],
    });
    await db.update(trips).set({ status: 'AUTO_CLOSED' });
    expect((await earned(db, BUS_OPERATOR, deviceId)).driver).toBe(1500);

    await sync(call, token, [tapAt(at(9), 'OFF', uid, 4)]);
    expect(await earned(db, BUS_OPERATOR, deviceId)).toEqual({ owner: 1680, driver: 720 });
    expect(await balance(call, token, uid)).toBe(20000 - 2400);
  });

  it('turns away the code of a disabled driver', async () => {
    const { db, call } = await start();
    await db.update(drivers).set({ status: 'DISABLED' }).where(eq(drivers.code, DEMO_PAIRING_CODE));
    expect(await (await call(`/auth/buses?code=${DEMO_PAIRING_CODE}`)).json()).toEqual([]);
    await expect(pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE)).rejects.toThrow(/401/);
  });
});

describe('wrong codes', () => {
  const IP = '203.0.113.7';
  const listed = async (call: TestApi['call'], code: string, ip: string) =>
    (await call(`/auth/buses?code=${code}`, { ip })).status;

  it('are limited per address, however fast they come', async () => {
    const { db, call } = await start();
    const tries = await Promise.all(
      Array.from({ length: SIGN_IN_MAX_WRONG_TRIES + 5 }, (_, i) => listed(call, `BAD${i}`, IP)),
    );
    expect(tries.filter((status) => status === 200)).toHaveLength(SIGN_IN_MAX_WRONG_TRIES);
    expect(tries.filter((status) => status === 429)).toHaveLength(5);

    // Now even the right code is refused, on both routes, but only from that address.
    expect(await listed(call, DEMO_PAIRING_CODE, IP)).toBe(429);
    const body = JSON.stringify({ code: DEMO_PAIRING_CODE, busId: 'DEMO-BUS-1', conductorName: 'Ram' });
    const refused = await call('/auth/device', { method: 'POST', body, ip: IP });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ error: 'TOO_MANY_TRIES' });
    expect(await listed(call, DEMO_PAIRING_CODE, '203.0.113.8')).toBe(200);

    await db.update(signInTries).set({ windowStartedAt: new Date(Date.now() - 16 * 60_000) });
    expect(await listed(call, DEMO_PAIRING_CODE, IP)).toBe(200);
  });

  it('do not count right codes, which many phones may send from one address', async () => {
    const { call } = await start();
    for (let i = 0; i < SIGN_IN_MAX_WRONG_TRIES + 5; i += 1) {
      expect(await listed(call, DEMO_PAIRING_CODE, IP)).toBe(200);
    }
  });
});

describe('a revoked phone', () => {
  async function startRevoked() {
    const { db, call } = await start();
    const phone = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    await db.update(devices).set({ status: 'REVOKED' }).where(eq(devices.id, phone.deviceId));
    const upload = (events: unknown[]) =>
      call('/sync/events', { method: 'POST', token: phone.token, body: JSON.stringify({ events }) });
    return { db, call, ...phone, upload };
  }

  it('uploads the taps it made before, marked for review, and nothing after', async () => {
    const { db, call, token, deviceId, upload } = await startRevoked();
    const [on, off] = [tap('ON', REGULAR.tagSerial, 0), tap('OFF', REGULAR.tagSerial, 4)];
    const after = tapAt(new Date(Date.now() + 1000), 'ON', STUDENT.tagSerial, 4);

    const res = await upload([on, off, after]);
    expect(res.status).toBe(200);
    const { results } = (await res.json()) as { results: { clientId: string; status: string }[] };
    expect(Object.fromEntries(results.map((r) => [r.clientId, r.status]))).toEqual({
      [on.clientId]: 'accepted',
      [off.clientId]: 'accepted',
      [after.clientId]: 'rejected',
    });
    expect((await db.select().from(readerEvents)).map((event) => event.needsReview)).toEqual([true, true]);
    expect(
      await db.select().from(anomalies).where(eq(anomalies.kind, 'REJECTED_TAP')),
    ).toMatchObject([{ deviceId }]);
    expect((await earned(db, BUS_OPERATOR, deviceId)).driver).toBe(720);
    expect((await call('/sync/state', { token })).status).toBe(403);
  });

  it('is not told 403 about a card while it can still upload, or the app would stop', async () => {
    const { call, token } = await startRevoked();
    const res = await call(`/sync/card/${REGULAR.tagSerial}`, { token });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: 'DEVICE_REVOKED' });
  });

  it('is shut out of everything after 24 hours', async () => {
    const { db, call, token, upload } = await startRevoked();
    await db.update(devices).set({ revokedAt: new Date(Date.now() - 24 * HOUR_MS - 1000) });
    expect((await upload([tap('ON', REGULAR.tagSerial, 0)])).status).toBe(403);
    expect((await call(`/sync/card/${REGULAR.tagSerial}`, { token })).status).toBe(403);
  });

  it('works again once it is made active', async () => {
    const { db, call, token } = await startRevoked();
    await db.update(devices).set({ status: 'ACTIVE' });
    expect((await db.select().from(devices))[0].revokedAt).toBeNull();
    expect((await call('/sync/state', { token })).status).toBe(200);
  });
});

describe('card ids from phones', () => {
  it('are normalised before they are looked up', async () => {
    const { call } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const spelled = '04:de:00:00:00:00:00:01';
    const { results } = await sync(call, token, [tap('ON', spelled, 0), tap('OFF', REGULAR.tagSerial, 4)]);
    expect(results.map((r) => r.status)).toEqual(['accepted', 'accepted']);
    expect(await balance(call, token, spelled)).toBe(20000 - 2400);
  });
});
