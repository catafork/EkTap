import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  ApiError,
  ClearingResponse,
  DailyJobResponse,
  LeaseComparisonResponse,
  OwnerSummary,
  Page,
  Payout,
  PayoutLine,
  SplitRuleVersion,
} from '../shared/api.js';
import { addDays, nepalDay, nepalDayStart } from '../shared/nepalTime.js';
import { requireCronSecret, runDailyJob } from './dailyJob.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import { operators, payoutEntries, payouts, splitRules, trips } from './db/schema.js';
import { runPayouts, simulatedTransfer } from './payouts.js';
import type { SendTransfer, Transfer } from './payouts.js';
import { closeForgottenTrips } from './reader.js';
import {
  as,
  CRON_SECRET,
  driverIdOf,
  earned,
  holdDemoCards,
  pair,
  startTestApi,
  sync,
  tapAt,
  unbalancedTransactions,
} from './testApi.js';
import type { TestApi } from './testApi.js';

const [REGULAR, STUDENT] = DEMO_CARDS;
const KOSHI = 'KOSHI-FLEET';
const MINUTE_MS = 60_000;

const today = nepalDay(new Date());
const daysAgo = (days: number) => addDays(today, -days);

/** A time in Nepal, some days ago. */
function at(ago: number, hour: number, minute = 0): Date {
  return new Date(nepalDayStart(daysAgo(ago))!.getTime() + (hour * 60 + minute) * MINUTE_MS);
}

let api: TestApi | undefined;

async function start(send: SendTransfer = simulatedTransfer) {
  api = await startTestApi({}, send);
  await holdDemoCards(api.db);
  const { db, call } = api;
  const bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
  let runs = 0;
  /** A whole ride of 4 km (Rs 24) unless told otherwise, uploaded now. */
  const ride = async (began: Date, { km = 4, phone = bus, uid = REGULAR.tagSerial as string } = {}) => {
    runs += 1;
    const run = { tripClientId: `run-${runs}` };
    const off = new Date(began.getTime() + 20 * MINUTE_MS);
    await sync(call, phone.token, [tapAt(began, 'ON', uid, 0, run), tapAt(off, 'OFF', uid, km, run)]);
  };
  const owner = as(call, 'koshiOwner');
  const admin = as(call, 'admin');
  const run = (day: string) => runPayouts(db, send, day);
  const list = async () => (await owner<Page<Payout>>('GET', '/payouts')).body.items;
  const lines = async (id: string) =>
    (await owner<Page<PayoutLine>>('GET', `/payouts/${id}/trips`)).body.items;
  const owed = () => earned(db, KOSHI, bus.deviceId);
  return { ...api, bus, ride, owner, admin, run, list, lines, owed };
}

afterEach(async () => {
  if (api === undefined) return;
  const unbalanced = await unbalancedTransactions(api.db);
  await api.close();
  api = undefined;
  expect(unbalanced).toEqual([]);
});

const amounts = (rows: Payout[]) =>
  rows.map((row) => [row.payee.type, row.amountPaisa, row.status]).sort();

describe('split rules', () => {
  const rule = (change: object) => ({ operatorId: KOSHI, ownerPercent: 60, driverPercent: 40, ...change });

  it('are kept in versions, with a vehicle’s own before the operator’s', async () => {
    const { db, bus, ride, owner, owed, call } = await start();
    const second = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
    const add = async (change: object) => owner<SplitRuleVersion>('POST', '/split-rules', rule(change));
    expect(await add({ vehicleId: 'DEMO-BUS-1' })).toMatchObject({
      status: 201,
      body: {
        vehicle: { id: 'DEMO-BUS-1', plate: 'Ba 0 Kha 2001' },
        ownerPercent: 60,
        driverPercent: 40,
        dailyFuelPaisa: 0,
      },
    });
    const now = () => new Date(Date.now() + 1000);
    await ride(now(), { phone: bus });
    expect(await owed()).toEqual({ owner: 1440, driver: 960 });
    await ride(now(), { phone: second });
    expect(await owed()).toEqual({ owner: 1440 + 1680, driver: 960 + 720 });

    await add({ vehicleId: 'DEMO-BUS-1', useOperatorDefault: true });
    await ride(now(), { phone: bus });
    expect((await owed()).driver).toBe(960 + 720 + 720);

    const { body } = await owner<Page<SplitRuleVersion>>('GET', '/split-rules');
    expect(body.items.map((row) => [row.vehicle?.id ?? null, row.ownerPercent])).toEqual([
      ['DEMO-BUS-1', null],
      ['DEMO-BUS-1', 60],
      [null, 70],
    ]);
    const saved = await db.select().from(trips).orderBy(asc(trips.settleNumber));
    expect(saved.map((trip) => trip.ownerPercent)).toEqual([60, 70, 70]);
  });

  it('changed mid-day apply by the time of the tap in, however late and out of order it syncs', async () => {
    const { db, ride, owed, owner } = await start();
    await db.insert(splitRules).values({
      operatorId: KOSHI,
      ownerPercent: 50,
      driverPercent: 50,
      startsAt: at(1, 12),
    });
    await ride(at(1, 14));
    expect(await owed()).toEqual({ owner: 1200, driver: 1200 });
    // Tapped in before noon and out after, and synced last.
    await ride(at(1, 11, 50));
    expect(await owed()).toEqual({ owner: 1200 + 1680, driver: 1200 + 720 });
    const day = `from=${daysAgo(1)}&to=${daysAgo(1)}`;
    const { body } = await owner<OwnerSummary>('GET', `/summary?${day}`);
    expect(body.totals).toMatchObject({ earningsPaisa: 4800, ownerPaisa: 2880, driverPaisa: 1920 });
  });

  it('keep the split of the tap in when the trip is corrected after a change', async () => {
    const { db, call, bus, owed } = await start();
    const uid = REGULAR.tagSerial;
    await sync(call, bus.token, [tapAt(at(2, 9), 'ON', uid, 0)]);
    await db
      .insert(splitRules)
      .values({ operatorId: KOSHI, ownerPercent: 0, driverPercent: 100, startsAt: at(2, 10) });
    await closeForgottenTrips(db, new Date());
    expect(await owed()).toEqual({ owner: 3500, driver: 1500 });
    await sync(call, bus.token, [tapAt(at(2, 11), 'OFF', uid, 4)]);
    expect(await owed()).toEqual({ owner: 1680, driver: 720 });
  });

  it.each([
    [{ driverPercent: 41 }, 400, /add up to 100/],
    [{ ownerPercent: 60.5, driverPercent: 39.5 }, 400, /ownerPercent/],
    [{ ownerPercent: 110, driverPercent: -10 }, 400, /ownerPercent/],
    [{ dailyFuelPaisa: -1 }, 400, /dailyFuelPaisa/],
    [{ startsAt: '2026-01-01T00:00:00.000Z' }, 400, /in the future/],
    [{ useOperatorDefault: true }, 400, /only for a vehicle/],
    [{ vehicleId: 'DEMO-TEMPO-1' }, 404, /no such vehicle/],
    [{ operatorId: 'BRT-TEMPO' }, 404, /no such operator/],
  ])('refuse %o', async (change, status, message) => {
    const { db, owner } = await start();
    const before = await db.$count(splitRules);
    expect(await owner('POST', '/split-rules', rule(change))).toMatchObject({
      status,
      body: { message: expect.stringMatching(message) },
    });
    expect(await db.$count(splitRules)).toBe(before);
  });
});

describe('daily fuel', () => {
  async function startWithFuel(dailyFuelPaisa: number) {
    const started = await start();
    await started.db.insert(splitRules).values({
      operatorId: KOSHI,
      ownerPercent: 50,
      driverPercent: 50,
      dailyFuelPaisa,
      startsAt: at(5, 0),
    });
    return started;
  }

  it('is taken from the first fares, once a day for each vehicle', async () => {
    const { db, call, ride, owed } = await startWithFuel(4000);
    await ride(at(2, 8));
    expect(await owed()).toEqual({ owner: 2400, driver: 0 });
    await ride(at(2, 9));
    // Rs 16 of this one is fuel, and the other Rs 8 is shared.
    expect(await owed()).toEqual({ owner: 2400 + 1600 + 400, driver: 400 });
    await ride(at(2, 10));
    expect(await owed()).toEqual({ owner: 5600, driver: 1600 });

    const second = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
    await ride(at(2, 11), { phone: second });
    await ride(at(1, 8));
    expect((await owed()).driver).toBe(1600);
    const saved = await db.select().from(trips).orderBy(asc(trips.settleNumber));
    expect(saved.map((trip) => trip.fuelPaisa)).toEqual([2400, 1600, 0, 2400, 2400]);
  });

  it('above the day’s income takes it all, and no more', async () => {
    const { ride, owed, run, list, owner } = await startWithFuel(1_000_000);
    await ride(at(1, 8));
    await ride(at(1, 9));
    expect(await owed()).toEqual({ owner: 4800, driver: 0 });
    await run(daysAgo(1));
    expect(amounts(await list())).toEqual([['OWNER', 4800, 'SENT']]);
    const day = `from=${daysAgo(1)}&to=${daysAgo(1)}`;
    const { body } = await owner<OwnerSummary>('GET', `/summary?${day}`);
    expect(body.totals).toMatchObject({ ownerPaisa: 4800, driverPaisa: 0 });
  });

  it('is worked out again when a trip is corrected', async () => {
    const { db, call, bus, ride, owed } = await startWithFuel(3000);
    const uid = STUDENT.tagSerial;
    await sync(call, bus.token, [tapAt(at(2, 8), 'ON', uid, 0)]);
    await closeForgottenTrips(db, new Date());
    // The top student fare is Rs 28, all of it fuel.
    expect(await owed()).toEqual({ owner: 2800, driver: 0 });
    await sync(call, bus.token, [tapAt(at(2, 9), 'OFF', uid, 4)]);
    expect(await owed()).toEqual({ owner: 1300, driver: 0 });
    await ride(at(2, 10));
    // Rs 17 of fuel was left to take.
    expect(await owed()).toEqual({ owner: 1300 + 1700 + 350, driver: 350 });
  });
});

describe('a payout', () => {
  it('pays the owner and the driver what the ledger says, with a statement', async () => {
    const { db, call, ride, run, list, lines, owed, owner, admin } = await start();
    await ride(at(1, 8));
    await ride(at(1, 9), { km: 18 });
    await ride(new Date(Date.now() - 1000));
    expect(await run(daysAgo(1))).toEqual({
      day: daysAgo(1),
      simulated: true,
      created: 2,
      sent: 2,
      failed: 0,
      pending: 0,
      errors: 0,
    });
    // Today's ride is not paid yet.
    expect(await owed()).toEqual({ owner: 1680, driver: 720 });

    const rows = await list();
    expect(amounts(rows)).toEqual([
      ['DRIVER', 720 + 1320, 'SENT'],
      ['OWNER', 1680 + 3080, 'SENT'],
    ]);
    const driver = rows.find((row) => row.payee.type === 'DRIVER')!;
    expect(driver).toEqual({
      id: expect.any(String),
      day: daysAgo(1),
      payee: {
        type: 'DRIVER',
        id: await driverIdOf(db, DEMO_PAIRING_CODE),
        name: 'Ram',
      },
      operator: { id: KOSHI, name: 'Ring Road Fleet' },
      amountPaisa: 2040,
      status: 'SENT',
      simulated: true,
      transferReference: `SIM-${driver.id.slice(0, 8)}`,
      failureReason: null,
      createdAt: expect.any(String),
      sentAt: expect.any(String),
    });
    expect((await owner('GET', `/payouts/${driver.id}`)).body).toEqual(driver);
    expect(await lines(driver.id)).toEqual([
      {
        tripId: expect.any(String),
        startedAt: at(1, 9).toISOString(),
        plate: 'Ba 0 Kha 2001',
        routeName: 'Kalanki to Ratnapark',
        distanceMetres: 18_000,
        farePaisa: 4400,
        sharePaisa: 1320,
      },
      expect.objectContaining({ farePaisa: 2400, sharePaisa: 720 }),
    ]);
    const firstPage = await admin<Page<PayoutLine>>('GET', `/payouts/${driver.id}/trips?limit=1`);
    const { body: lastPage } = await admin<Page<PayoutLine>>(
      'GET',
      `/payouts/${driver.id}/trips?limit=1&cursor=${firstPage.body.nextCursor}`,
    );
    expect(lastPage.items.map((line) => line.sharePaisa)).toEqual([720]);
    expect(lastPage.nextCursor).toBeNull();

    const csv = await call(`/owner/payouts/${driver.id}/csv`, { token: 'koshiOwner' });
    expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(csv.headers.get('content-disposition')).toContain(`ektap-payout-${daysAgo(1)}-`);
    const text = Buffer.from(await csv.arrayBuffer()).toString('utf8');
    expect(text.startsWith('\uFEFFTrip,Began (Nepal time),Plate')).toBe(true);
    const [, first, secondRow, total] = text.trim().split('\r\n');
    expect(first).toMatch(new RegExp(`^"[^"]+",${daysAgo(1)} 08:00,"Ba 0 Kha 2001","Kalanki to Ratnapark",4.000,24.00,7.20$`));
    expect(secondRow).toMatch(/,18\.000,44\.00,13\.20$/);
    expect(total).toBe('"Total",,,,,,20.40');
  });

  it('cannot be made twice for a day, even by runs at the same moment', async () => {
    const { db, ride, run, list, admin } = await start();
    await ride(at(1, 8));
    const results = await Promise.all([1, 2, 3, 4].map(() => run(daysAgo(1))));
    expect(results.reduce((sum, result) => sum + result.created, 0)).toBe(2);
    expect(results.every((result) => result.errors === 0)).toBe(true);
    await run(daysAgo(1));
    expect(amounts(await list())).toEqual([
      ['DRIVER', 720, 'SENT'],
      ['OWNER', 1680, 'SENT'],
    ]);
    const { totals } = (await admin<ClearingResponse>('GET', '/clearing')).body;
    expect(totals.operators.find((row) => row.id === KOSHI)?.owedPaisa).toBe(0);
    // And the database itself refuses to have one entry in two payouts.
    const [entry] = await db.select().from(payoutEntries).limit(1);
    const [other] = (await db.select().from(payouts)).filter((row) => row.id !== entry.payoutId);
    await expect(
      db.insert(payoutEntries).values({ payoutId: other.id, ledgerEntryId: entry.ledgerEntryId }),
    ).rejects.toMatchObject({ cause: { constraint: 'payout_entries_paid_once' } });
  });

  it('that stops halfway is finished by the next run, with the same transfer', async () => {
    const asked: Transfer[] = [];
    let isDown = true;
    const { ride, run, list, owed } = await start(async (transfer) => {
      asked.push(transfer);
      if (isDown && transfer.payeeName === 'Ram') throw new Error('connection lost');
      return simulatedTransfer(transfer);
    });
    await ride(at(1, 8));
    expect(await run(daysAgo(1))).toMatchObject({ created: 2, sent: 1, pending: 1, errors: 1 });
    // It is on its way, so it is not owed, and cannot be paid by anything else.
    expect(await owed()).toEqual({ owner: 0, driver: 0 });
    isDown = false;
    expect(await run(daysAgo(1))).toMatchObject({ created: 0, sent: 2, pending: 0, errors: 0 });
    expect(amounts(await list())).toEqual([
      ['DRIVER', 720, 'SENT'],
      ['OWNER', 1680, 'SENT'],
    ]);
    const toDriver = asked.filter((transfer) => transfer.amountPaisa === 720);
    expect(toDriver).toHaveLength(2);
    expect(toDriver[0]).toEqual(toDriver[1]);
  });

  it('that cannot be saved leaves the others alone, and nothing half done', async () => {
    const { db, ride, run, list, owed } = await start();
    await ride(at(1, 8));
    await db.execute(`create function refuse() returns trigger language plpgsql as
      $$ begin if new.driver_id is not null then raise exception 'disk full'; end if; return new; end $$`);
    await db.execute('create trigger refuse before insert on payouts for each row execute function refuse()');
    expect(await run(daysAgo(1))).toMatchObject({ created: 1, sent: 1, errors: 1 });
    expect(amounts(await list())).toEqual([['OWNER', 1680, 'SENT']]);
    expect(await owed()).toEqual({ owner: 0, driver: 720 });
    await db.execute('drop trigger refuse on payouts');
    expect(await run(daysAgo(1))).toMatchObject({ created: 1, sent: 2, errors: 0 });
    expect(await owed()).toEqual({ owner: 0, driver: 0 });
  });

  it('that fails gives the money back, to be paid again', async () => {
    let refuse = true;
    const { ride, run, list, owed, owner } = await start(async (transfer) =>
      refuse ? { ok: false, reason: 'Account closed' } : simulatedTransfer(transfer),
    );
    await ride(at(2, 8));
    expect(await run(daysAgo(2))).toMatchObject({ created: 2, sent: 0, failed: 2 });
    expect(await owed()).toEqual({ owner: 1680, driver: 720 });
    const [failed] = await list();
    expect(failed).toMatchObject({ failureReason: 'Account closed', sentAt: null });

    refuse = false;
    await ride(at(1, 8));
    expect(await run(daysAgo(1))).toMatchObject({ created: 2, sent: 2 });
    expect(amounts((await list()).filter((row) => row.status === 'SENT'))).toEqual([
      ['DRIVER', 1440, 'SENT'],
      ['OWNER', 3360, 'SENT'],
    ]);
    expect(await owed()).toEqual({ owner: 0, driver: 0 });
    // The failed one still says what it was for.
    const kept = await owner<Page<PayoutLine>>('GET', `/payouts/${failed.id}/trips`);
    expect(kept.body.items).toHaveLength(1);
  });

  it('that bounces later is marked by an admin, and the same day can be paid again', async () => {
    const { ride, run, list, admin, owed } = await start();
    await ride(at(1, 8));
    await run(daysAgo(1));
    const driver = (await list()).find((row) => row.payee.type === 'DRIVER')!;
    const fail = (reason?: string) => admin('POST', `/payouts/${driver.id}/fail`, { reason });
    expect((await fail()).status).toBe(400);
    expect((await fail('Bounced')).body).toMatchObject({ status: 'FAILED', failureReason: 'Bounced' });
    expect(await fail('Bounced')).toMatchObject({ status: 409, body: { error: 'PAYOUT_FAILED' } });
    expect((await owed()).driver).toBe(720);
    await run(daysAgo(1));
    expect((await owed()).driver).toBe(0);
    expect(amounts(await list())).toEqual([
      ['DRIVER', 720, 'FAILED'],
      ['DRIVER', 720, 'SENT'],
      ['OWNER', 1680, 'SENT'],
    ]);
  });

  it('leaves a trip that syncs late to the next one', async () => {
    const { ride, run, list, lines } = await start();
    await ride(at(3, 8));
    await run(daysAgo(3));
    await ride(at(3, 9), { km: 18 });
    expect(await run(daysAgo(3))).toMatchObject({ created: 0 });
    await ride(at(2, 8));
    expect(await run(daysAgo(2))).toMatchObject({ created: 2, sent: 2 });
    const next = (await list()).find(
      (row) => row.day === daysAgo(2) && row.payee.type === 'DRIVER',
    )!;
    expect(next.amountPaisa).toBe(1320 + 720);
    expect((await lines(next.id)).map((line) => line.startedAt)).toEqual([
      at(2, 8).toISOString(),
      at(3, 9).toISOString(),
    ]);
  });

  it('is never negative: what was paid too much comes off the next ones', async () => {
    const { db, call, bus, ride, run, list, lines, owed } = await start();
    const uid = REGULAR.tagSerial;
    await sync(call, bus.token, [tapAt(at(4, 8), 'ON', uid, 0)]);
    await closeForgottenTrips(db, at(3, 8));
    await run(daysAgo(4));
    expect(amounts(await list())).toEqual([
      ['DRIVER', 1500, 'SENT'],
      ['OWNER', 3500, 'SENT'],
    ]);
    // The ride was 4 km, Rs 24 and not Rs 50, so both were paid too much.
    await sync(call, bus.token, [tapAt(at(4, 9), 'OFF', uid, 4)]);
    expect(await owed()).toEqual({ owner: -1820, driver: -780 });
    expect(await run(daysAgo(3))).toMatchObject({ created: 0, errors: 0 });

    await ride(at(2, 8));
    expect(await run(daysAgo(2))).toMatchObject({ created: 0 });
    await ride(at(1, 8));
    expect(await run(daysAgo(1))).toMatchObject({ created: 2 });
    const last = (await list()).filter((row) => row.day === daysAgo(1));
    expect(amounts(last)).toEqual([
      ['DRIVER', 720 * 2 - 780, 'SENT'],
      ['OWNER', 1680 * 2 - 1820, 'SENT'],
    ]);
    const driver = last.find((row) => row.payee.type === 'DRIVER')!;
    expect((await lines(driver.id)).map((line) => line.sharePaisa)).toEqual([720, 720, -780]);
    expect(await owed()).toEqual({ owner: 0, driver: 0 });
  });

  it('waits for an operator to have an owner, and for the day to be over', async () => {
    const { db, ride, run, list, admin } = await start();
    await ride(at(1, 8));
    const [{ ownerId }] = await db.select().from(operators).where(eq(operators.id, KOSHI));
    await db.update(operators).set({ ownerId: null }).where(eq(operators.id, KOSHI));
    expect(await run(daysAgo(1))).toMatchObject({ created: 1 });
    await db.update(operators).set({ ownerId }).where(eq(operators.id, KOSHI));
    expect(await run(daysAgo(1))).toMatchObject({ created: 1 });
    expect(await list()).toHaveLength(2);
    await expect(run(today)).rejects.toThrow(/not over/);
    expect((await admin('GET', '/payouts/none')).body).toMatchObject({ error: 'UNKNOWN_PAYOUT' });
  });

  it('writes a CSV that a spreadsheet cannot run', async () => {
    const { call, ride, run, list, owner } = await start();
    await owner('PATCH', '/vehicles/DEMO-BUS-1', { plate: '=HYPERLINK("x")' });
    await ride(at(1, 8));
    await run(daysAgo(1));
    const [{ id }] = await list();
    const csv = await call(`/admin/payouts/${id}/csv`, { token: 'admin' });
    expect(await csv.text()).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('the daily job', () => {
  it('closes trips, then pays them, and does nothing twice', async () => {
    const { call, bus, admin, list } = await start();
    await sync(call, bus.token, [tapAt(at(1, 6), 'ON', REGULAR.tagSerial, 0)]);
    // At least 18 hours have passed since 06:00 yesterday.
    const { status, body } = await admin<DailyJobResponse>('POST', '/daily-job');
    expect(status).toBe(200);
    expect(body).toEqual({
      closedTrips: 1,
      topUps: { checked: 0, paid: 0, failed: 0, notAnswered: 0 },
      payouts: expect.objectContaining({ day: daysAgo(1), created: 2, sent: 2, errors: 0 }),
      movedBalances: 0,
      deletedPhotos: 0,
      failedSteps: [],
    });
    expect(amounts(await list())).toEqual([
      ['DRIVER', 1500, 'SENT'],
      ['OWNER', 3500, 'SENT'],
    ]);
    const again = await admin<DailyJobResponse>('POST', '/daily-job');
    expect(again.body).toMatchObject({ closedTrips: 0, payouts: { created: 0, sent: 2 } });
  });

  it('takes yesterday from the clock in Nepal, however late it starts', async () => {
    const { db } = await start();
    const services = { payments: {}, sendTransfer: simulatedTransfer, photos: null, cronSecret: undefined };
    const dayPaid = async (now: string) =>
      (await runDailyJob(db, services, new Date(now))).payouts?.day;
    // Midnight in Nepal is 18:15 UTC.
    expect(await dayPaid('2026-06-02T19:00:00.000Z')).toBe('2026-06-02');
    expect(await dayPaid('2026-06-02T19:59:59.000Z')).toBe('2026-06-02');
    expect(await dayPaid('2026-06-03T00:30:00.000Z')).toBe('2026-06-02');
    expect(await dayPaid('2026-06-02T18:14:00.000Z')).toBe('2026-06-01');
  });

  it('goes on when a step fails, and says which', async () => {
    const { db, call, bus, ride, admin } = await start();
    await ride(at(1, 8));
    await sync(call, bus.token, [tapAt(at(1, 6), 'ON', STUDENT.tagSerial, 0)]);
    await db.execute(`create function refuse() returns trigger language plpgsql as
      $$ begin raise exception 'trips are locked'; end $$`);
    await db.execute('create trigger refuse before update on trips for each row execute function refuse()');
    const { body } = await admin<DailyJobResponse>('POST', '/daily-job');
    expect(body).toMatchObject({
      closedTrips: null,
      payouts: { sent: 2 },
      failedSteps: ['closeForgottenTrips'],
    });
  });

  it('is started by the scheduler’s secret and nothing else', async () => {
    const { call } = await start();
    const cron = (token?: string) => call('/cron/daily', { token });
    for (const wrong of [undefined, 'wrong', 'admin', 'undefined', `${CRON_SECRET}x`]) {
      const res = await cron(wrong);
      expect(res.status, String(wrong)).toBe(401);
      expect(((await res.json()) as ApiError).error).toBe('NOT_SIGNED_IN');
    }
    const res = await cron(CRON_SECRET);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ failedSteps: [] });
    expect((await call('/admin/daily-job', { method: 'POST', token: 'koshiOwner' })).status).toBe(403);
    // A server with no secret set lets nobody in.
    for (const unset of [undefined, '']) {
      expect(() => requireCronSecret(unset, `Bearer ${String(unset)}`)).toThrow();
      expect(() => requireCronSecret(unset, undefined)).toThrow();
      expect(() => requireCronSecret(unset, 'Bearer ')).toThrow();
    }
  });
});

describe('lease and EkTap side by side', () => {
  it('compares whole days with data, with fuel taken off both', async () => {
    const { db, ride, owner } = await start();
    const lease = (id: string, dailyLeasePaisa: unknown) =>
      owner('PUT', `/vehicles/${id}/lease`, { dailyLeasePaisa });
    expect((await lease('DEMO-BUS-1', 5000)).body).toMatchObject({ dailyLeasePaisa: 5000 });
    for (const bad of [0, -1, 1.5, '5000', undefined]) {
      expect((await lease('DEMO-BUS-1', bad)).status, String(bad)).toBe(400);
    }
    await db.insert(splitRules).values({
      operatorId: KOSHI,
      ownerPercent: 70,
      driverPercent: 30,
      dailyFuelPaisa: 1000,
      startsAt: at(5, 0),
    });
    await ride(at(20, 8), { km: 18 });
    await ride(at(2, 8), { km: 18 });
    await ride(at(2, 9), { km: 18 });
    await ride(at(1, 8));
    // Today is not over, so it does not count.
    await ride(new Date(Date.now() - 1000));

    const { body } = await owner<LeaseComparisonResponse>('GET', '/lease-comparison');
    const [week, month] = body.periods;
    expect(week).toMatchObject({ days: 7, from: daysAgo(7), to: daysAgo(1) });
    // Rs 88 and Rs 24 on two days, Rs 10 of each day for fuel. The rest is 70/30.
    expect(week.vehicles).toEqual([
      {
        id: 'DEMO-BUS-1',
        plate: 'Ba 0 Kha 2001',
        dailyLeasePaisa: 5000,
        daysWithData: 2,
        incomePaisa: 11_200,
        fuelPaisa: 2000,
        lease: { ownerPaisa: 10_000, driverPaisa: -800 },
        ektap: { ownerPaisa: 6440, driverPaisa: 2760 },
      },
    ]);
    expect(month.vehicles[0]).toMatchObject({ daysWithData: 3, incomePaisa: 15_600 });
    for (const { totals, vehicles } of body.periods) {
      const left = totals.incomePaisa - totals.fuelPaisa;
      expect(totals.lease.ownerPaisa + totals.lease.driverPaisa).toBe(left);
      expect(totals.ektap.ownerPaisa + totals.ektap.driverPaisa).toBe(left);
      expect(vehicles).toHaveLength(1);
    }

    await lease('DEMO-BUS-1', null);
    const none = await owner<LeaseComparisonResponse>('GET', '/lease-comparison');
    expect(none.body.periods.map((period) => period.vehicles)).toEqual([[], []]);
  });

  it('has zero days for a vehicle that took no fares', async () => {
    const { owner } = await start();
    await owner('PUT', '/vehicles/DEMO-BUS-2/lease', { dailyLeasePaisa: 5000 });
    const { body } = await owner<LeaseComparisonResponse>('GET', '/lease-comparison');
    expect(body.periods[0].vehicles[0]).toMatchObject({
      daysWithData: 0,
      lease: { ownerPaisa: 0, driverPaisa: 0 },
      ektap: { ownerPaisa: 0, driverPaisa: 0 },
    });
  });
});

it('pays two unrelated operators apart', async () => {
  const { call, ride, run, list } = await start();
  const tempo = await pair(call, 'DEMO-TEMPO-1', DEMO_TEMPO_PAIRING_CODE);
  await ride(at(1, 8));
  await ride(at(1, 10), { phone: tempo, km: 18 });
  expect(await run(daysAgo(1))).toMatchObject({ created: 4, sent: 4 });
  expect(amounts(await list())).toEqual([
    ['DRIVER', 720, 'SENT'],
    ['OWNER', 1680, 'SENT'],
  ]);
  const theirs = await as(call, 'tempoOwner')<Page<Payout>>('GET', '/payouts');
  expect(amounts(theirs.body.items)).toEqual([
    ['DRIVER', 1320, 'SENT'],
    ['OWNER', 3080, 'SENT'],
  ]);
});
