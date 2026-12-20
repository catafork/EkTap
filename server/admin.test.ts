import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  AdminFareTable,
  AdminOperator,
  ApiError,
  Page,
  Person,
  RouteDetail,
  StateResponse,
} from '../shared/api.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import { fareTables, operators, profiles, trips } from './db/schema.js';
import { DEMO_USERS } from './db/testDb.js';
import {
  as,
  earned,
  holdDemoCards,
  pair,
  startTestApi,
  sync,
  tapAt,
  unbalancedTransactions,
} from './testApi.js';
import type { TestApi } from './testApi.js';

const REGION = 'KATHMANDU_VALLEY';
const HOUR_MS = 60 * 60_000;
const [REGULAR] = DEMO_CARDS;

let api: TestApi;

async function start() {
  api = await startTestApi();
  await holdDemoCards(api.db);
  return { ...api, admin: as(api.call, 'admin') };
}

afterEach(async () => {
  const unbalanced = await unbalancedTransactions(api.db);
  await api.close();
  expect(unbalanced).toEqual([]);
});

const inHours = (hours: number) => new Date(Date.now() + hours * HOUR_MS).toISOString();

describe('errors', () => {
  it('always have a code and plain words', async () => {
    const { call, admin } = await start();
    const answers = [
      await admin('GET', '/nothing-here'),
      await as(call, 'passenger')('GET', '/operators'),
      await as(call, 'nobody')('GET', '/operators'),
      await admin('POST', '/operators', {}),
    ];
    expect(answers.map(({ status, body }) => [status, (body as ApiError).error])).toEqual([
      [404, 'NOT_FOUND'],
      [403, 'WRONG_ROLE'],
      [401, 'NOT_SIGNED_IN'],
      [400, 'BAD_REQUEST'],
    ]);
    for (const { body } of answers) {
      expect(body).toEqual({ error: expect.any(String), message: expect.stringMatching(/ .*\.$/) });
    }
  });

  it('cover a body that is not JSON, one that is too big, and strange characters', async () => {
    const { call } = await start();
    const send = async (method: string, path: string, body?: string) => {
      const res = await call(`/admin${path}`, { method, token: 'admin', body });
      return [res.status, ((await res.json()) as ApiError).error];
    };
    expect(await send('POST', '/operators', '{oops')).toEqual([400, 'BAD_REQUEST']);
    expect(await send('POST', '/operators', JSON.stringify('x'.repeat(200_000)))).toEqual([
      413,
      'TOO_LARGE',
    ]);
    expect(await send('GET', '/routes/a%00b')).toEqual([400, 'BAD_REQUEST']);
  });
});

describe('operators', () => {
  it('are created, given an owner, approved and edited, and can then take fares', async () => {
    const { db, call, admin } = await start();
    const created = await admin<AdminOperator>('POST', '/operators', { name: 'Morang Yatayat' });
    expect(created).toEqual({
      status: 201,
      body: {
        id: expect.any(String),
        name: 'Morang Yatayat',
        status: 'PENDING',
        ownerId: null,
        ownerEmail: null,
        ownerPercent: 70,
      },
    });
    const { id } = created.body;

    await as(call, 'koshiOwner')('GET', '/operators');
    const assigned = await admin('PUT', `/operators/${id}/owner`, { profileId: DEMO_USERS.koshiOwner });
    expect(assigned.body).toMatchObject({
      ownerId: DEMO_USERS.koshiOwner,
      ownerEmail: 'koshiOwner@ektap.test',
    });
    const owner = as(call, 'koshiOwner', '/owner');
    const { body: driver } = await owner<{ id: string; code: string }>('POST', '/drivers', {
      operatorId: id,
      name: 'Hari',
    });
    const { body: bus } = await owner<{ id: string }>('POST', '/vehicles', {
      operatorId: id,
      plate: 'Ko 1 Kha 1',
      kind: 'BUS',
      routeId: 'DEMO-R1',
    });
    await expect(pair(call, bus.id, driver.code)).rejects.toThrow(/401/);

    expect((await admin('POST', `/operators/${id}/approve`)).body).toMatchObject({
      status: 'APPROVED',
    });
    const edited = await admin('PATCH', `/operators/${id}`, { name: 'Morang', ownerPercent: 60 });
    expect(edited.body).toMatchObject({ name: 'Morang', ownerPercent: 60 });

    const phone = await pair(call, bus.id, driver.code);
    const uid = REGULAR.tagSerial;
    await sync(call, phone.token, [
      // From now on, as the new share is only for rides that begin after it.
      tapAt(new Date(Date.now() + 1000), 'ON', uid, 0),
      tapAt(new Date(Date.now() + 2000), 'OFF', uid, 4),
    ]);
    expect(await earned(db, id, phone.deviceId)).toEqual({ owner: 1440, driver: 960 });
  });

  it('refuse bad input', async () => {
    const { admin } = await start();
    const at = '/operators/KOSHI-FLEET';
    for (const [method, path, body, status, error] of [
      ['POST', '/operators', { name: '' }, 400, 'BAD_REQUEST'],
      ['POST', '/operators', { name: 'A', ownerPercent: 101 }, 400, 'BAD_REQUEST'],
      ['POST', '/operators', { name: 'A', ownerPercent: 33.3 }, 400, 'BAD_REQUEST'],
      ['PATCH', at, {}, 400, 'BAD_REQUEST'],
      ['PATCH', '/operators/none', { name: 'A' }, 404, 'UNKNOWN_OPERATOR'],
      ['POST', '/operators/none/approve', undefined, 404, 'UNKNOWN_OPERATOR'],
      ['PUT', `${at}/owner`, {}, 400, 'BAD_REQUEST'],
      ['PUT', `${at}/owner`, { profileId: 'x' }, 404, 'NO_SUCH_PROFILE'],
      ['PUT', `${at}/owner`, { profileId: DEMO_USERS.passenger }, 400, 'NOT_AN_OWNER'],
    ] as const) {
      expect(await admin(method, path, body), `${method} ${path}`).toMatchObject({
        status,
        body: { error },
      });
    }
  });

  it('are listed', async () => {
    const { admin } = await start();
    const { body } = await admin<Page<AdminOperator>>('GET', '/operators?limit=1');
    expect(body.items.map((row) => row.id)).toEqual(['BRT-TEMPO']);
    const next = await admin<Page<AdminOperator>>('GET', `/operators?cursor=${body.nextCursor}`);
    expect(next.body.items.map((row) => row.id)).toEqual(['KOSHI-FLEET']);
    expect(next.body.nextCursor).toBeNull();
  });
});

describe('routes', () => {
  const A = { name: 'Traffic Chowk', nameNe: 'ट्राफिक चोक', lat: 26.4525, lng: 87.2718 };
  const B = { name: 'Mahendra Chowk', lat: 26.4625, lng: 87.2718 };
  const C = { name: 'Rani', lat: 26.4725, lng: 87.2718 };

  it('work out each stop’s distance, and take a manual one', async () => {
    const { call, admin } = await start();
    const created = await admin<RouteDetail>('POST', '/routes', {
      name: 'City',
      fareRegion: REGION,
      stops: [A, B, C],
    });
    expect(created.status).toBe(201);
    // 0.01 degrees of latitude is 1.112 km.
    expect(created.body.stops.map((stop) => stop.kmFromStart)).toEqual([0, 1.112, 2.224]);
    expect(created.body.stops[0]).toEqual({
      ...A,
      seq: 1,
      kmFromStart: 0,
      manualKmFromStart: null,
    });

    const path = `/routes/${created.body.id}`;
    const manual = await admin<RouteDetail>('PUT', `${path}/stops`, {
      stops: [A, { ...B, manualKmFromStart: 1.5 }, C],
    });
    expect(manual.body.stops.map((stop) => stop.kmFromStart)).toEqual([0, 1.5, 2.612]);

    // What was read can be sent back: only the manual distance stays manual.
    const { body: read } = await admin<RouteDetail>('GET', path);
    expect((await admin('PUT', `${path}/stops`, { stops: read.stops })).body).toEqual(read);

    const reordered = await admin<RouteDetail>('PUT', `${path}/stops`, { stops: [C, A, B] });
    expect(reordered.body.stops.map((stop) => [stop.seq, stop.name])).toEqual([
      [1, 'Rani'],
      [2, 'Traffic Chowk'],
      [3, 'Mahendra Chowk'],
    ]);
    expect(reordered.body.stops.map((stop) => stop.kmFromStart)).toEqual([0, 2.224, 3.336]);
    expect((await admin('PATCH', path, { name: 'City loop' })).body).toMatchObject({
      name: 'City loop',
      fareRegion: REGION,
    });

    // The phone gets the same stops.
    const owner = as(call, 'koshiOwner', '/owner');
    await owner('PATCH', '/vehicles/DEMO-BUS-1', { routeId: created.body.id });
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const state = (await (await call('/sync/state', { token })).json()) as StateResponse;
    expect(state.route.stops.map((stop) => [stop.name, stop.kmFromStart])).toEqual([
      ['Rani', 0],
      ['Traffic Chowk', 2.224],
      ['Mahendra Chowk', 3.336],
    ]);
  });

  it.each([
    [{ name: 5 }, /name/],
    [{ fareRegion: 'NOWHERE' }, /No fares are in force/],
    [{ stops: 'many' }, /stops must be a list/],
    [{ stops: [null] }, /Stop 1: name/],
    [{ stops: [A, { ...B, lat: 91 }] }, /Stop 2: lat/],
    [{ stops: [A, { ...B, lng: '87' }] }, /Stop 2: lng/],
    [{ stops: [A, { ...B, manualKmFromStart: -1 }] }, /Stop 2: manualKm/],
    [{ stops: [A, { ...B, manualKmFromStart: 5 }, { ...C, manualKmFromStart: 4 }] }, /Stop 3.*5 km/],
  ])('refuse %o', async (change, message) => {
    const { admin } = await start();
    const input = { name: 'City', fareRegion: REGION, stops: [A], ...change };
    expect(await admin('POST', '/routes', input)).toMatchObject({
      status: 400,
      body: { error: 'BAD_REQUEST', message: expect.stringMatching(message) },
    });
    expect((await admin<Page<object>>('GET', '/routes')).body.items).toHaveLength(2);
  });

  it('that do not exist are 404', async () => {
    const { admin } = await start();
    const unknown = { status: 404, body: { error: 'UNKNOWN_ROUTE' } };
    expect(await admin('GET', '/routes/none')).toMatchObject(unknown);
    expect(await admin('PATCH', '/routes/none', { name: 'A' })).toMatchObject(unknown);
    expect(await admin('PUT', '/routes/none/stops', { stops: [] })).toMatchObject(unknown);
  });
});

describe('people', () => {
  it('are listed newest first with their email, and found by it', async () => {
    const { db, call, admin } = await start();
    await as(call, 'passenger')('GET', '/anything');
    await db
      .update(profiles)
      .set({ createdAt: new Date(Date.now() + HOUR_MS) })
      .where(eq(profiles.id, DEMO_USERS.passenger));
    const { body } = await admin<Page<Person>>('GET', '/profiles');
    expect(body.items).toHaveLength(4);
    expect(body.items[0]).toEqual({
      id: DEMO_USERS.passenger,
      email: 'passenger@ektap.test',
      role: 'PASSENGER',
      createdAt: expect.any(String),
    });
    const found = await admin<Page<Person>>('GET', '/profiles?search=PASSENGER@');
    expect(found.body.items.map((row) => row.id)).toEqual([DEMO_USERS.passenger]);
    expect((await admin<Page<Person>>('GET', '/profiles?search=%25')).body.items).toEqual([]);
  });

  it('never lose their last admin', async () => {
    const { call, admin } = await start();
    const roleOf = (id: string) => `/profiles/${id}`;
    const last = { status: 409, body: { error: 'LAST_ADMIN' } };
    expect(await admin('PATCH', roleOf(DEMO_USERS.admin), { role: 'OWNER' })).toMatchObject(last);
    expect((await admin('PATCH', roleOf(DEMO_USERS.admin), { role: 'ADMIN' })).status).toBe(200);

    expect((await admin('PATCH', roleOf(DEMO_USERS.passenger), { role: 'ADMIN' })).body).toMatchObject(
      { role: 'ADMIN' },
    );
    expect((await admin('PATCH', roleOf(DEMO_USERS.admin), { role: 'PASSENGER' })).status).toBe(200);
    const other = as(call, 'passenger', '/admin');
    expect(await other('PATCH', roleOf(DEMO_USERS.passenger), { role: 'OWNER' })).toMatchObject(last);
  });
});

describe('fare tables', () => {
  const SLABS = [
    { upToKm: 5, farePaisa: 3000 },
    { upToKm: 10, farePaisa: 4000 },
  ];
  const NEW_TABLE = { region: REGION, slabs: SLABS, aboveTopSlabPaisa: 6000 };

  it('are added for the future, changed until they start, and then never again', async () => {
    const { db, admin } = await start();
    const effectiveFrom = inHours(24);
    const added = await admin<AdminFareTable>('POST', '/fare-tables', { ...NEW_TABLE, effectiveFrom });
    expect(added).toMatchObject({ status: 201, body: { started: false, slabs: SLABS } });
    expect(await admin('POST', '/fare-tables', { ...NEW_TABLE, effectiveFrom })).toMatchObject({
      status: 409,
      body: { error: 'FARE_DATE_TAKEN' },
    });

    const path = `/fare-tables/${added.body.id}`;
    const change = { slabs: [SLABS[0]], aboveTopSlabPaisa: 7000 };
    expect((await admin('PUT', path, change)).body).toMatchObject(change);

    await db
      .update(fareTables)
      .set({ effectiveFrom: new Date(Date.now() - 1000) })
      .where(eq(fareTables.id, added.body.id));
    const before = await db.select().from(fareTables);
    expect(await admin('PUT', path, NEW_TABLE)).toMatchObject({
      status: 409,
      body: { error: 'FARE_TABLE_IN_USE' },
    });
    expect(await db.select().from(fareTables)).toEqual(before);

    const { body } = await admin<Page<AdminFareTable>>('GET', '/fare-tables');
    expect(body.items.map((row) => [row.started, row.aboveTopSlabPaisa])).toEqual([
      [true, 7000],
      [true, 5000],
    ]);
  });

  it('decide what a ride costs, by when it began', async () => {
    const { db, call, admin } = await start();
    const added = await admin<AdminFareTable>('POST', '/fare-tables', {
      ...NEW_TABLE,
      effectiveFrom: inHours(1),
    });
    // Let the new fares start two hours ago.
    await db
      .update(fareTables)
      .set({ effectiveFrom: new Date(Date.now() - 2 * HOUR_MS) })
      .where(eq(fareTables.id, added.body.id));

    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const uid = REGULAR.tagSerial;
    const ago = (hours: number) => new Date(Date.now() - hours * HOUR_MS);
    const { results } = await sync(call, token, [
      tapAt(ago(4), 'ON', uid, 0),
      tapAt(ago(1.5), 'OFF', uid, 4),
      tapAt(ago(1), 'ON', uid, 0),
      tapAt(ago(0.5), 'OFF', uid, 4),
    ]);
    expect(results.map((result) => result.serverFare)).toEqual([undefined, 2400, undefined, 3000]);

    const state = (await (await call('/sync/state', { token })).json()) as StateResponse;
    expect(state.fareTable.slabs.map((slab) => slab.farePaisa)).toEqual([3000, 4000, 6000]);
  });

  it('set the charge for a forgotten tap-out', async () => {
    const { db, call, admin } = await start();
    const { token } = await pair(call, 'DEMO-TEMPO-1', DEMO_TEMPO_PAIRING_CODE);
    await sync(call, token, [tapAt(new Date(Date.now() - 13 * HOUR_MS), 'ON', REGULAR.tagSerial, 0)]);
    await db.update(fareTables).set({ aboveTopSlabPaisa: 9000 });
    await admin('POST', '/close-forgotten-trips');
    expect((await db.select().from(trips))[0].farePaisa).toBe(9000);
  });

  it('open a new region, from any date, for routes to use', async () => {
    const { admin } = await start();
    const region = 'KOSHI';
    const effectiveFrom = '2026-01-01T00:00:00.000Z';
    const route = { name: 'Biratnagar', fareRegion: region };
    expect((await admin('POST', '/routes', route)).status).toBe(400);
    expect((await admin('POST', '/fare-tables', { ...NEW_TABLE, region, effectiveFrom })).status).toBe(201);
    expect((await admin('POST', '/routes', route)).status).toBe(201);
    // The second one may not reach into the past.
    const earlier = { ...NEW_TABLE, region, effectiveFrom: '2026-02-01T00:00:00.000Z' };
    expect(await admin('POST', '/fare-tables', earlier)).toMatchObject({
      status: 400,
      body: { message: expect.stringMatching(/must be in the future/) },
    });
  });

  it.each([
    [{ region: 'koshi' }, /region must be capitals/],
    [{ effectiveFrom: 'soon' }, /effectiveFrom/],
    [{ effectiveFrom: '2027-01-01' }, /effectiveFrom/],
    [{ effectiveFrom: '2025-06-01T00:00:00.000Z' }, /in the future/],
    [{ slabs: [] }, /1 to 50 slabs/],
    [{ slabs: [null] }, /Slab 1: upToKm/],
    [{ slabs: [SLABS[1], SLABS[0]] }, /Slab 2: upToKm must be more/],
    [{ slabs: [{ upToKm: 5, farePaisa: 2450 }] }, /Slab 1: farePaisa must be whole rupees/],
    [{ slabs: [{ upToKm: 5, farePaisa: 24.5 }] }, /Slab 1: farePaisa must be a whole number/],
    [{ aboveTopSlabPaisa: 0 }, /aboveTopSlabPaisa/],
  ])('refuse %o', async (change, message) => {
    const { db, admin } = await start();
    const input = { ...NEW_TABLE, effectiveFrom: inHours(24), ...change };
    expect(await admin('POST', '/fare-tables', input)).toMatchObject({
      status: 400,
      body: { message: expect.stringMatching(message) },
    });
    expect(await db.$count(fareTables)).toBe(1);
  });

  it('that do not exist are 404', async () => {
    const { admin } = await start();
    expect(await admin('PUT', '/fare-tables/none', NEW_TABLE)).toMatchObject({
      status: 404,
      body: { error: 'UNKNOWN_FARE_TABLE' },
    });
  });
});

it('keeps operators that were working before approval existed', async () => {
  const { db } = await start();
  expect((await db.select().from(operators)).map((row) => row.status)).toEqual([
    'APPROVED',
    'APPROVED',
  ]);
});
