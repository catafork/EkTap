import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  BriefingResponse,
  ClearingResponse,
  Figures,
  OwnerSummary,
  Page,
  TripDetail,
  TripRecord,
} from '../shared/api.js';
import { addDays, nepalDay, nepalDayStart } from '../shared/nepalTime.js';
import { nepaliDigits, nepaliRupees } from '../shared/nepali.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import { devices, ledgerEntries, ledgerTransactions, trips } from './db/schema.js';
import { postTransaction, reverseTransaction } from './ledger.js';
import { closeForgottenTrips } from './reader.js';
import { as, driverIdOf, holdDemoCards, pair, startTestApi, sync, tapAt } from './testApi.js';
import type { TestApi } from './testApi.js';

const [REGULAR, STUDENT] = DEMO_CARDS;
const MINUTE_MS = 60_000;

let api: TestApi;

async function start() {
  api = await startTestApi();
  await holdDemoCards(api.db);
  const { call } = api;
  const bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
  const tempo = await pair(call, 'DEMO-TEMPO-1', DEMO_TEMPO_PAIRING_CODE);
  /** A whole ride, uploaded now. */
  const ride = (phone: { token: string }, uid: string, at: Date, km: number) =>
    sync(call, phone.token, [
      tapAt(at, 'ON', uid, 0),
      tapAt(new Date(at.getTime() + 20 * MINUTE_MS), 'OFF', uid, km),
    ]);
  const koshi = as(call, 'koshiOwner');
  const summary = async (query: string) =>
    (await koshi<OwnerSummary>('GET', `/summary?${query}`)).body;
  const admin = as(call, 'admin');
  const clearing = async (query = '') =>
    (await admin<ClearingResponse>('GET', `/clearing?${query}`)).body;
  return { ...api, bus, tempo, ride, koshi, admin, summary, clearing };
}

afterEach(() => api.close());

/** A time of day in Nepal. */
function nepalTime(day: string, hour: number, minute = 0): Date {
  return new Date(nepalDayStart(day)!.getTime() + (hour * 60 + minute) * MINUTE_MS);
}

/** The parts of a summary that have any trips in them. */
function busy<T extends Figures>(parts: T[]): T[] {
  return parts.filter((part) => part.trips > 0);
}

const NOTHING: Figures = {
  earningsPaisa: 0,
  ownerPaisa: 0,
  driverPaisa: 0,
  discountPaisa: 0,
  trips: 0,
  riders: 0,
};

describe('owner summary', () => {
  it('puts 23:59 and 00:01 in Nepal on two different days', async () => {
    const { bus, ride, summary } = await start();
    await ride(bus, REGULAR.tagSerial, nepalTime('2026-06-02', 23, 59), 4);
    await ride(bus, STUDENT.tagSerial, nepalTime('2026-06-03', 0, 1), 4);

    const both = await summary('from=2026-06-01&to=2026-06-04');
    expect(both.byDay.map((day) => [day.day, day.trips, day.earningsPaisa])).toEqual([
      ['2026-06-01', 0, 0],
      ['2026-06-02', 1, 2400],
      ['2026-06-03', 1, 1300],
      ['2026-06-04', 0, 0],
    ]);
    expect(busy(both.byHour).map((hour) => [hour.hour, hour.earningsPaisa])).toEqual([
      [0, 1300],
      [23, 2400],
    ]);
    expect(both.byHour).toHaveLength(24);
    expect((await summary('from=2026-06-02&to=2026-06-02')).totals.earningsPaisa).toBe(2400);
    expect((await summary('from=2026-06-03&to=2026-06-03')).totals.earningsPaisa).toBe(1300);
  });

  it('adds up by vehicle and driver to the same totals', async () => {
    const { db, call, bus, ride, summary } = await start();
    const second = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
    await ride(bus, REGULAR.tagSerial, nepalTime('2026-06-02', 8), 4);
    await ride(bus, STUDENT.tagSerial, nepalTime('2026-06-02', 8), 4);
    await ride(second, REGULAR.tagSerial, nepalTime('2026-06-02', 10), 18);

    const { totals, byVehicle, byDriver } = await summary('from=2026-06-02&to=2026-06-02');
    expect(totals).toEqual({
      earningsPaisa: 2400 + 1300 + 4400,
      ownerPaisa: 1680 + 910 + 3080,
      driverPaisa: 720 + 390 + 1320,
      discountPaisa: 1100,
      trips: 3,
      riders: 2,
    });
    expect(byVehicle.map((row) => [row.plate, row.earningsPaisa, row.riders])).toEqual([
      ['Ba 0 Kha 2002', 4400, 1],
      ['Ba 0 Kha 2001', 3700, 2],
    ]);
    const id = await driverIdOf(db, DEMO_PAIRING_CODE);
    expect(byDriver).toEqual([{ id, name: 'Ram', ...totals }]);
  });

  it('counts a late sync on the day of the ride', async () => {
    const { bus, ride, summary } = await start();
    const yesterday = addDays(nepalDay(new Date()), -1);
    await ride(bus, REGULAR.tagSerial, nepalTime(yesterday, 9), 4);
    expect((await summary(`from=${yesterday}&to=${yesterday}`)).totals.trips).toBe(1);
    expect((await summary('')).totals).toEqual(NOTHING);
  });

  it('counts a corrected fare once, and a reversed one not at all', async () => {
    const { db, call, bus, ride, summary } = await start();
    const day = 'from=2026-06-02&to=2026-06-02';
    const on = nepalTime('2026-06-02', 8);
    await sync(call, bus.token, [tapAt(on, 'ON', REGULAR.tagSerial, 0)]);
    expect((await summary(day)).totals).toEqual(NOTHING);
    await closeForgottenTrips(db, nepalTime('2026-06-03', 8));
    expect((await summary(day)).totals).toMatchObject({ trips: 1, earningsPaisa: 5000 });

    const off = nepalTime('2026-06-02', 9);
    await sync(call, bus.token, [tapAt(off, 'OFF', REGULAR.tagSerial, 4)]);
    expect((await summary(day)).totals).toEqual({
      earningsPaisa: 2400,
      ownerPaisa: 1680,
      driverPaisa: 720,
      discountPaisa: 0,
      trips: 1,
      riders: 1,
    });

    await ride(bus, STUDENT.tagSerial, on, 4);
    expect((await summary(day)).totals.trips).toBe(2);
    const [trip] = await db.select().from(trips).where(eq(trips.cardId, STUDENT.id));
    const [charge] = await db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.tripId, trip.id));
    await reverseTransaction(db, charge.id);
    expect((await summary(day)).totals).toMatchObject({
      trips: 1,
      earningsPaisa: 2400,
      discountPaisa: 0,
    });
  });

  it('leaves out cancelled rides', async () => {
    const { call, bus, summary } = await start();
    const on = nepalTime('2026-06-02', 8);
    await sync(call, bus.token, [
      tapAt(on, 'ON', REGULAR.tagSerial, 0),
      tapAt(new Date(on.getTime() + MINUTE_MS), 'CANCEL', REGULAR.tagSerial, 1),
    ]);
    expect((await summary('from=2026-06-02&to=2026-06-02')).totals).toEqual(NOTHING);
  });

  it('is all zeros for an owner with no trips, and never shows another owner’s', async () => {
    const { call, bus, ride } = await start();
    await ride(bus, REGULAR.tagSerial, nepalTime('2026-06-02', 8), 4);
    const tempoOwner = as(call, 'tempoOwner');
    const { status, body } = await tempoOwner<OwnerSummary>(
      'GET',
      '/summary?from=2026-06-02&to=2026-06-03',
    );
    expect(status).toBe(200);
    expect(body.totals).toEqual(NOTHING);
    expect(body.byDay.map(({ day, ...rest }) => [day, rest])).toEqual([
      ['2026-06-02', NOTHING],
      ['2026-06-03', NOTHING],
    ]);
    expect(body).toMatchObject({ byVehicle: [], byDriver: [], silentPhones: [] });
    expect((await tempoOwner<Page<TripRecord>>('GET', '/trips')).body.items).toEqual([]);
    const briefing = await tempoOwner<BriefingResponse>('GET', '/briefing?date=2026-06-02');
    expect(briefing.body.text).toBe(
      '२०२६-०६-०२ मा ० ट्रिप भयो, कुल आम्दानी रु. ०, चालक हिस्सा रु. ०',
    );
  });

  it('lists phones that have gone quiet, the longest first', async () => {
    const { db, call, bus, summary } = await start();
    const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE_MS);
    const set = (id: string, change: Partial<typeof devices.$inferInsert>) =>
      db.update(devices).set(change).where(eq(devices.id, id));
    const silent = async () =>
      (await summary('')).silentPhones.map((phone) => [
        phone.id,
        phone.silentMinutes,
        phone.openTrips,
      ]);
    expect(await silent()).toEqual([]);
    await set(bus.deviceId, { createdAt: ago(600), lastSyncAt: ago(90) });
    expect(await silent()).toEqual([[bus.deviceId, 90, 0]]);

    // A newer phone of the same driver takes its place, unless someone is still on board.
    const newer = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
    expect(await silent()).toEqual([]);
    await sync(call, bus.token, [tapAt(ago(95), 'ON', REGULAR.tagSerial, 0)]);
    await set(bus.deviceId, { lastSyncAt: ago(90) });
    await set(newer.deviceId, { createdAt: ago(61) });
    expect(await silent()).toEqual([
      [bus.deviceId, 90, 1],
      [newer.deviceId, 61, 0],
    ]);
    await set(bus.deviceId, { status: 'REVOKED' });
    expect(await silent()).toEqual([[newer.deviceId, 61, 0]]);
  });

  it.each([
    ['from=yesterday', /from must be a date/],
    ['to=2026-02-30', /to must be a date/],
    ['from=2026-06-03&to=2026-06-02', /from must not be after to/],
    ['from=2025-01-01&to=2026-06-02', /up to 366 days/],
  ])('refuses %s', async (query, message) => {
    const { koshi } = await start();
    expect(await koshi('GET', `/summary?${query}`)).toMatchObject({
      status: 400,
      body: { error: 'BAD_REQUEST', message: expect.stringMatching(message) },
    });
  });
});

describe('owner briefing', () => {
  it('says exactly what the summary says', async () => {
    const { bus, ride, koshi, summary } = await start();
    const today = nepalDay(new Date());
    const days = [
      [today, 'आज'],
      [addDays(today, -1), 'हिजो'],
      ['2026-06-02', '२०२६-०६-०२ मा'],
    ] as const;
    // Today's ride began at midnight, so it is in the past whenever this runs.
    await ride(bus, REGULAR.tagSerial, nepalTime(today, 0), 4);
    await ride(bus, STUDENT.tagSerial, nepalTime(days[1][0], 23, 30), 4);
    for (const [uid, km] of [[REGULAR.tagSerial, 25], [STUDENT.tagSerial, 18]] as const) {
      await ride(bus, uid, nepalTime('2026-06-02', 9), km);
    }
    for (const [day, when] of days) {
      const { totals } = await summary(`from=${day}&to=${day}`);
      expect(totals.trips).toBeGreaterThan(0);
      const { body } = await koshi<BriefingResponse>('GET', `/briefing?date=${day}`);
      expect(body).toEqual({
        date: day,
        text:
          `${when} ${nepaliDigits(String(totals.trips))} ट्रिप भयो, ` +
          `कुल आम्दानी ${nepaliRupees(totals.earningsPaisa)}, ` +
          `चालक हिस्सा ${nepaliRupees(totals.driverPaisa)}`,
      });
    }
    const { body } = await koshi<BriefingResponse>('GET', '/briefing?date=2026-06-02');
    expect(body.text).toBe('२०२६-०६-०२ मा २ ट्रिप भयो, कुल आम्दानी रु. ७४, चालक हिस्सा रु. २२.२०');
    expect((await koshi<BriefingResponse>('GET', '/briefing')).body.date).toBe(today);
    expect((await koshi('GET', '/briefing?date=x')).status).toBe(400);
  });
});

describe('owner trips', () => {
  it('are filtered by date, vehicle and driver, in pages', async () => {
    const { db, call, bus, ride, koshi } = await start();
    const second = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
    await ride(bus, REGULAR.tagSerial, nepalTime('2026-06-02', 23, 59), 4);
    await ride(second, REGULAR.tagSerial, nepalTime('2026-06-03', 0, 21), 18);
    await sync(call, bus.token, [tapAt(nepalTime('2026-06-03', 9), 'ON', STUDENT.tagSerial, 0)]);

    const list = async (query: string) =>
      (await koshi<Page<TripRecord>>('GET', `/trips?${query}`)).body;
    const fares = async (query: string) =>
      (await list(query)).items.map((trip) => trip.farePaisa);
    expect(await fares('')).toEqual([null, 4400, 2400]);
    expect(await fares('from=2026-06-02&to=2026-06-02')).toEqual([2400]);
    expect(await fares('from=2026-06-03&to=2026-06-03')).toEqual([null, 4400]);
    expect(await fares('vehicleId=DEMO-BUS-2')).toEqual([4400]);
    const driverId = await driverIdOf(db, DEMO_PAIRING_CODE);
    expect(await fares(`driverId=${driverId}&to=2026-06-02`)).toEqual([2400]);

    const first = await list('limit=2');
    expect(first.items).toHaveLength(2);
    const last = await list(`limit=2&cursor=${first.nextCursor}`);
    expect(last.items).toEqual([
      {
        id: expect.any(String),
        status: 'CLOSED',
        startedAt: nepalTime('2026-06-02', 23, 59).toISOString(),
        endedAt: nepalTime('2026-06-03', 0, 19).toISOString(),
        settledAt: expect.any(String),
        operator: { id: 'KOSHI-FLEET', name: 'Ring Road Fleet' },
        vehicle: { id: 'DEMO-BUS-1', plate: 'Ba 0 Kha 2001' },
        driver: { id: driverId, name: 'Ram' },
        route: { id: 'DEMO-R1', name: 'Kalanki to Ratnapark' },
        distanceMetres: 4000,
        fullFarePaisa: 2400,
        discountPaisa: 0,
        ownerPercent: 70,
        fuelPaisa: 0,
        farePaisa: 2400,
        ownerPaisa: 1680,
        driverPaisa: 720,
      },
    ]);
    expect(last.nextCursor).toBeNull();
  });

  it('answer 404 for another owner’s vehicle or driver', async () => {
    const { db, koshi } = await start();
    const theirs = await driverIdOf(db, DEMO_TEMPO_PAIRING_CODE);
    expect(await koshi('GET', '/trips?vehicleId=DEMO-TEMPO-1')).toMatchObject({
      status: 404,
      body: { error: 'UNKNOWN_VEHICLE' },
    });
    expect(await koshi('GET', `/trips?driverId=${theirs}`)).toMatchObject({
      status: 404,
      body: { error: 'UNKNOWN_DRIVER' },
    });
  });
});

describe('clearing', () => {
  it('sends only new trips, a late sync included', async () => {
    const { bus, tempo, ride, clearing } = await start();
    const empty = await clearing();
    expect(empty).toMatchObject({ trips: [], nextAfter: '0' });

    await ride(bus, REGULAR.tagSerial, nepalTime('2026-06-03', 9), 18);
    const first = await clearing(`after=${empty.nextAfter}`);
    expect(first.trips.map((trip) => trip.farePaisa)).toEqual([4400]);
    expect((await clearing(`after=${first.nextAfter}`)).trips).toEqual([]);
    expect((await clearing(`after=${first.nextAfter}`)).nextAfter).toBe(first.nextAfter);

    // Ridden a day earlier, synced later.
    await ride(tempo, STUDENT.tagSerial, nepalTime('2026-06-02', 9), 4);
    const second = await clearing(`after=${first.nextAfter}`);
    expect(second.trips).toMatchObject([
      {
        operator: { name: 'Maya Tempo (one owner)' },
        vehicle: { plate: 'Ba 0 Ha 1001' },
        route: { name: 'Kalanki to Ratnapark' },
        distanceMetres: 4000,
        fullFarePaisa: 2400,
        discountPaisa: 1100,
        farePaisa: 1300,
        ownerPaisa: 910,
        driverPaisa: 390,
      },
    ]);
    expect((await clearing()).trips.map((trip) => trip.farePaisa)).toEqual([1300, 4400]);
  });

  it('catches up without missing any when there are more than fit', async () => {
    const { bus, ride, clearing } = await start();
    for (let hour = 6; hour < 11; hour += 1) {
      await ride(bus, REGULAR.tagSerial, nepalTime('2026-06-02', hour), 4);
    }
    const everything = (await clearing()).trips.map((trip) => trip.id);
    expect(everything).toHaveLength(5);
    const seen: string[] = [];
    let after = '0';
    for (const size of [2, 2, 1, 0]) {
      const { trips: batch, nextAfter } = await clearing(`limit=2&after=${after}`);
      expect(batch).toHaveLength(size);
      seen.unshift(...batch.map((trip) => trip.id));
      after = nextAfter;
    }
    expect(seen).toEqual(everything);
  });

  it('sends a corrected trip again with its new figures', async () => {
    const { db, call, bus, clearing } = await start();
    await sync(call, bus.token, [tapAt(nepalTime('2026-06-02', 8), 'ON', REGULAR.tagSerial, 0)]);
    expect((await clearing()).trips).toEqual([]);
    await closeForgottenTrips(db, nepalTime('2026-06-03', 8));
    const closed = await clearing();
    expect(closed.trips).toMatchObject([
      { status: 'AUTO_CLOSED', distanceMetres: null, farePaisa: 5000, ownerPaisa: 3500 },
    ]);

    await sync(call, bus.token, [tapAt(nepalTime('2026-06-02', 9), 'OFF', REGULAR.tagSerial, 4)]);
    const corrected = await clearing(`after=${closed.nextAfter}`);
    expect(corrected.trips).toMatchObject([
      { id: closed.trips[0].id, status: 'CLOSED', farePaisa: 2400, ownerPaisa: 1680, driverPaisa: 720 },
    ]);
    expect((await clearing()).trips).toHaveLength(1);
  });

  it('totals what is held and owed, old wages on phones included', async () => {
    const { db, bus, tempo, ride, clearing } = await start();
    const before = (await clearing()).totals;
    expect(before.cardMoneyPaisa).toBe(43_000);
    await ride(bus, REGULAR.tagSerial, nepalTime('2026-06-02', 8), 18);
    await ride(tempo, REGULAR.tagSerial, nepalTime('2026-06-02', 10), 4);
    await postTransaction(db, {
      kind: 'FARE',
      idempotencyKey: 'fare:before-drivers',
      entries: [
        { account: 'CARD_FLOAT', cardId: REGULAR.id, amountPaisa: -500 },
        { account: 'DRIVER_PAYABLE', deviceId: bus.deviceId, amountPaisa: 500 },
      ],
    });
    const { totals, ledger } = await clearing();
    expect(totals.cardMoneyPaisa).toBe(43_000 - 4400 - 2400 - 500);
    expect(totals.operators).toEqual([
      { id: 'BRT-TEMPO', name: 'Maya Tempo (one owner)', owedPaisa: 1680 },
      { id: 'KOSHI-FLEET', name: 'Ring Road Fleet', owedPaisa: 3080 },
    ]);
    expect(totals.drivers.map((row) => [row.operatorId, row.owedPaisa])).toEqual([
      ['KOSHI-FLEET', 1320 + 500],
      ['BRT-TEMPO', 720],
    ]);
    expect(ledger).toEqual({ sumPaisa: 0, balanced: true });
  });

  it('notices when the ledger does not add up', async () => {
    const { db, clearing } = await start();
    const [{ id }] = await db.select().from(ledgerTransactions).limit(1);
    await db
      .insert(ledgerEntries)
      .values({ transactionId: id, account: 'EXTERNAL_CASH', amountPaisa: 7 });
    expect((await clearing()).ledger).toEqual({ sumPaisa: 7, balanced: false });
  });

  it('refuses a bad after or limit', async () => {
    const { admin } = await start();
    for (const query of ['after=x', 'after=-1', 'after=1.5', 'limit=0', 'limit=101']) {
      expect((await admin('GET', `/clearing?${query}`)).status, query).toBe(400);
    }
  });
});

describe('one trip', () => {
  it('comes with its taps and every ledger entry, in order', async () => {
    const { db, call, bus, admin, clearing } = await start();
    const uid = STUDENT.tagSerial;
    await sync(call, bus.token, [tapAt(nepalTime('2026-06-02', 8), 'ON', uid, 10)]);
    await closeForgottenTrips(db, nepalTime('2026-06-03', 8));
    await sync(call, bus.token, [tapAt(nepalTime('2026-06-02', 9), 'OFF', uid, 14)]);
    const [{ id }] = (await clearing()).trips;

    const { body } = await admin<TripDetail>('GET', `/trips/${id}`);
    expect(body).toMatchObject({
      id,
      status: 'CLOSED',
      farePaisa: 1300,
      cardUid: uid,
      tier: 'STUDENT',
      groupSize: 1,
    });
    expect(body.taps.map((tap) => [tap.type, tap.odometerKm, tap.phoneId, tap.clockWrong])).toEqual([
      ['ON', 10, bus.deviceId, false],
      ['OFF', 14, bus.deviceId, false],
    ]);
    const amounts = body.ledger.map(({ kind, entries }) => [
      kind,
      entries.map((entry) => [entry.holder, entry.amountPaisa]),
    ]);
    const entriesOf = (card: number, owner: number, driver: number) => [
      [uid, card],
      ['Ring Road Fleet', owner],
      ['Ram', driver],
    ];
    expect(amounts).toEqual([
      ['FARE', entriesOf(-2800, 1960, 840)],
      ['REVERSAL', entriesOf(2800, -1960, -840)],
      ['FARE', entriesOf(-1300, 910, 390)],
    ]);
    expect(body.ledger[1].reversesId).toBe(body.ledger[0].id);
  });

  it('is 404 when there is none', async () => {
    const { admin } = await start();
    expect(await admin('GET', '/trips/none')).toMatchObject({
      status: 404,
      body: { error: 'UNKNOWN_TRIP' },
    });
  });
});
