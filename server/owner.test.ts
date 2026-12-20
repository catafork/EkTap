import { readFileSync } from 'node:fs';
import { asc } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  BusesResponse,
  DemoPositionResponse,
  OwnerDriver,
  OwnerOperator,
  OwnerPhone,
  OwnerVehicle,
  Page,
} from '../shared/api.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import {
  auditLog,
  demoPositions,
  devices,
  drivers,
  operators,
  payouts,
  splitRules,
  trips,
  vehicles,
} from './db/schema.js';
import { as, holdDemoCards, pair, startTestApi, sync, tapAt } from './testApi.js';
import type { TestApi } from './testApi.js';

const KOSHI = 'KOSHI-FLEET';
const TEMPO = 'BRT-TEMPO';
const ROUTE = 'DEMO-R1';

let api: TestApi | undefined;

async function start() {
  api = await startTestApi();
  await holdDemoCards(api.db);
  return { ...api, koshi: as(api.call, 'koshiOwner'), tempo: as(api.call, 'tempoOwner') };
}

afterEach(async () => {
  await api?.close();
  api = undefined;
});

describe('one owner and another owner’s things', () => {
  /** One of everything that belongs to each owner. */
  async function startWithPhones() {
    const started = await start();
    const { call, db } = started;
    const rowsOf = async (operatorId: string, code: string, vehicleId: string) => {
      const phone = await pair(call, vehicleId, code);
      const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60_000);
      await sync(call, phone.token, [
        tapAt(hoursAgo(25), 'ON', DEMO_CARDS[0].tagSerial, 0),
        tapAt(hoursAgo(24), 'OFF', DEMO_CARDS[0].tagSerial, 4),
      ]);
      await db.update(vehicles).set({ dailyLeasePaisa: 5000 });
      await as(call, 'admin')('POST', '/daily-job');
      return {
        operatorId,
        vehicleId,
        driverId: (await db.select().from(drivers)).find((row) => row.code === code)!.id,
        phoneId: phone.deviceId,
        tripId: (await db.select().from(trips)).find((row) => row.operatorId === operatorId)!.id,
        payoutId: (await db.select().from(payouts)).find((row) => row.operatorId === operatorId)!.id,
      };
    };
    return {
      ...started,
      things: {
        koshiOwner: await rowsOf(KOSHI, DEMO_PAIRING_CODE, 'DEMO-BUS-1'),
        tempoOwner: await rowsOf(TEMPO, DEMO_TEMPO_PAIRING_CODE, 'DEMO-TEMPO-1'),
      },
    };
  }

  type Things = Awaited<ReturnType<typeof startWithPhones>>['things']['koshiOwner'];

  /** Every owner route, aimed at someone else's thing. null: it takes none, and must not show any. */
  const ATTEMPTS: Record<string, null | ((them: Things) => { path: string; body?: object; error: string })> = {
    'GET /operators': null,
    'GET /vehicles': null,
    'GET /drivers': null,
    'GET /phones': null,
    'GET /trips': null,
    'GET /summary': null,
    'GET /briefing': null,
    'GET /payouts': null,
    'GET /split-rules': null,
    'GET /lease-comparison': null,
    // Shared by all owners, so there is nothing to hide. Checked to name no operator.
    'GET /routes': null,
    'POST /vehicles': (them) => ({
      path: '/vehicles',
      body: { operatorId: them.operatorId, plate: 'X 1', kind: 'BUS', routeId: ROUTE },
      error: 'UNKNOWN_OPERATOR',
    }),
    'PATCH /vehicles/:id': (them) => ({
      path: `/vehicles/${them.vehicleId}`,
      body: { plate: 'STOLEN' },
      error: 'UNKNOWN_VEHICLE',
    }),
    'POST /vehicles/:id/retire': (them) => ({
      path: `/vehicles/${them.vehicleId}/retire`,
      error: 'UNKNOWN_VEHICLE',
    }),
    'PUT /vehicles/:id/lease': (them) => ({
      path: `/vehicles/${them.vehicleId}/lease`,
      body: { dailyLeasePaisa: 1 },
      error: 'UNKNOWN_VEHICLE',
    }),
    'PUT /vehicles/:id/demo-position': (them) => ({
      path: `/vehicles/${them.vehicleId}/demo-position`,
      body: { lat: 27.7, lng: 85.3, odometerMetres: 0 },
      error: 'UNKNOWN_VEHICLE',
    }),
    'POST /split-rules': (them) => ({
      path: '/split-rules',
      body: { operatorId: them.operatorId, ownerPercent: 1, driverPercent: 99 },
      error: 'UNKNOWN_OPERATOR',
    }),
    'GET /payouts/:id': (them) => ({ path: `/payouts/${them.payoutId}`, error: 'UNKNOWN_PAYOUT' }),
    'GET /payouts/:id/trips': (them) => ({
      path: `/payouts/${them.payoutId}/trips`,
      error: 'UNKNOWN_PAYOUT',
    }),
    'GET /payouts/:id/csv': (them) => ({
      path: `/payouts/${them.payoutId}/csv`,
      error: 'UNKNOWN_PAYOUT',
    }),
    'POST /drivers': (them) => ({
      path: '/drivers',
      body: { operatorId: them.operatorId, name: 'Spy' },
      error: 'UNKNOWN_OPERATOR',
    }),
    'POST /drivers/:id/disable': (them) => ({
      path: `/drivers/${them.driverId}/disable`,
      error: 'UNKNOWN_DRIVER',
    }),
    'POST /drivers/:id/new-code': (them) => ({
      path: `/drivers/${them.driverId}/new-code`,
      error: 'UNKNOWN_DRIVER',
    }),
    'POST /phones/:id/revoke': (them) => ({
      path: `/phones/${them.phoneId}/revoke`,
      error: 'UNKNOWN_PHONE',
    }),
  };

  it('is checked for every route there is', () => {
    const source = readFileSync('server/owner.ts', 'utf8');
    const routes = [...source.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)];
    expect(Object.keys(ATTEMPTS).sort()).toEqual(
      routes.map(([, method, path]) => `${method.toUpperCase()} ${path}`).sort(),
    );
  });

  it.each([
    ['koshiOwner', 'tempoOwner'],
    ['tempoOwner', 'koshiOwner'],
  ] as const)('%s cannot read or change anything of %s', async (me, other) => {
    const { db, call, things } = await startWithPhones();
    const request = as(call, me);
    const them = things[other];
    const everything = async () => [
      await db.select().from(operators).orderBy(asc(operators.id)),
      await db.select().from(vehicles).orderBy(asc(vehicles.id)),
      await db.select().from(drivers).orderBy(asc(drivers.id)),
      await db.select().from(devices).orderBy(asc(devices.id)),
      await db.select().from(splitRules).orderBy(asc(splitRules.id)),
      await db.select().from(payouts).orderBy(asc(payouts.id)),
      await db.select().from(auditLog),
      await db.select().from(demoPositions),
    ];
    const before = await everything();

    for (const [route, attempt] of Object.entries(ATTEMPTS)) {
      const [method, listPath] = route.split(' ');
      if (attempt === null) {
        const { status, body } = await request<Partial<Page<object>>>(method, listPath);
        expect(status, route).toBe(200);
        if (body.items !== undefined) expect(body.items.length, route).toBeGreaterThan(0);
        for (const id of Object.values(them)) expect(JSON.stringify(body), route).not.toContain(id);
        continue;
      }
      const { path, body, error } = attempt(them);
      const theirs = await request(method, path, body);
      expect(theirs, route).toMatchObject({ status: 404, body: { error } });

      // The answer for something that never existed is the same, word for word.
      const nothing = attempt({
        operatorId: 'x',
        vehicleId: 'x',
        driverId: 'x',
        phoneId: 'x',
        tripId: 'x',
        payoutId: 'x',
      });
      expect(await request(method, nothing.path, nothing.body), route).toEqual(theirs);
    }
    expect(await everything()).toEqual(before);
  });

  it('does not learn that another operator has a plate', async () => {
    const { tempo } = await start();
    const added = await tempo<OwnerVehicle>('POST', '/vehicles', {
      operatorId: TEMPO,
      plate: 'Ba 0 Kha 2001',
      kind: 'TEMPO',
      routeId: ROUTE,
    });
    expect(added.status).toBe(201);
  });

  it('is turned away by role before anything else', async () => {
    const { call } = await start();
    for (const route of Object.keys(ATTEMPTS)) {
      const [method, path] = route.split(' ');
      expect((await as(call, 'nobody', '/owner')(method, path)).status, route).toBe(401);
      expect((await as(call, 'passenger', '/owner')(method, path)).status, route).toBe(403);
      expect((await as(call, 'admin', '/owner')(method, path)).status, route).toBe(403);
    }
  });
});

it('gives an owner with no operator empty lists', async () => {
  const { db, koshi } = await start();
  await db.update(operators).set({ ownerId: null });
  for (const path of ['/operators', '/vehicles', '/drivers', '/phones', '/trips']) {
    expect(await koshi('GET', path)).toEqual({ status: 200, body: { items: [], nextCursor: null } });
  }
});

describe('vehicles', () => {
  const BUS = { operatorId: KOSHI, plate: ' Ko 1  Kha 4567 ', kind: 'BUS', routeId: ROUTE };

  it('are added, edited and retired', async () => {
    const { call, koshi } = await start();
    const added = await koshi<OwnerVehicle>('POST', '/vehicles', BUS);
    expect(added).toEqual({
      status: 201,
      body: {
        id: expect.any(String),
        operatorId: KOSHI,
        plate: 'Ko 1 Kha 4567',
        kind: 'BUS',
        routeId: ROUTE,
        routeName: 'Kalanki to Ratnapark',
        status: 'ACTIVE',
        dailyLeasePaisa: null,
      },
    });
    const path = `/vehicles/${added.body.id}`;
    const plates = async () =>
      ((await (await call(`/auth/buses?code=${DEMO_PAIRING_CODE}`)).json()) as BusesResponse).map(
        (bus) => bus.plate,
      );
    expect(await plates()).toContain('Ko 1 Kha 4567');

    const edit = { plate: 'Ko 1 Kha 9999', routeId: 'DEMO-R2' };
    expect((await koshi('PATCH', path, edit)).body).toMatchObject(edit);

    expect((await koshi('POST', `${path}/retire`)).body).toMatchObject({ status: 'RETIRED' });
    expect(await plates()).not.toContain('Ko 1 Kha 9999');
    await expect(pair(call, added.body.id, DEMO_PAIRING_CODE)).rejects.toThrow(/401/);
    expect(await koshi('PATCH', path, { plate: 'New' })).toMatchObject({
      status: 409,
      body: { error: 'VEHICLE_RETIRED' },
    });
    // Its plate is free again, and the old row is still there for old trips.
    expect((await koshi('POST', '/vehicles', { ...BUS, plate: 'Ko 1 Kha 9999' })).status).toBe(201);
    const { body } = await koshi<Page<OwnerVehicle>>('GET', '/vehicles');
    expect(body.items.filter((row) => row.plate === 'Ko 1 Kha 9999')).toHaveLength(2);
  });

  it('cannot share a plate within one operator', async () => {
    const { koshi } = await start();
    const taken = { status: 409, body: { error: 'PLATE_TAKEN' } };
    const plate = 'ba 0 kha 2001';
    expect(await koshi('POST', '/vehicles', { ...BUS, plate })).toMatchObject(taken);
    expect(await koshi('PATCH', '/vehicles/DEMO-BUS-2', { plate })).toMatchObject(taken);
  });

  it.each([
    [{ plate: '' }, 400, /plate/],
    [{ plate: 'x'.repeat(31) }, 400, /30 characters/],
    [{ plate: 'a\0b' }, 400, /plate/],
    [{ kind: 'TRAIN' }, 400, /TEMPO or BUS/],
    [{ operatorId: undefined }, 400, /operatorId/],
    [{ routeId: 5 }, 400, /routeId/],
    [{ routeId: 'nowhere' }, 404, /no such route/],
  ])('refuse %o', async (change, status, message) => {
    const { koshi } = await start();
    const answer = await koshi('POST', '/vehicles', { ...BUS, ...change });
    expect(answer).toMatchObject({ status, body: { message: expect.stringMatching(message) } });
  });

  it('need something to change', async () => {
    const { koshi } = await start();
    expect((await koshi('PATCH', '/vehicles/DEMO-BUS-1', {})).status).toBe(400);
  });
});

describe('the live demo', () => {
  it('puts a bus where the owner dragged it, for its phone to follow', async () => {
    const { call, koshi } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const followed = async () =>
      ((await (await call('/sync/demo-position', { token })).json()) as DemoPositionResponse).position;
    expect(await followed()).toBeNull();

    const put = (body: object) => koshi('PUT', '/vehicles/DEMO-BUS-1/demo-position', body);
    expect(await put({ lat: 27.69, lng: 85.29, odometerMetres: 1200 })).toMatchObject({
      status: 200,
      body: { lat: 27.69, lng: 85.29, odometerMetres: 1200 },
    });
    await put({ lat: 27.68, lng: 85.3, odometerMetres: 2400 });
    expect(await followed()).toMatchObject({ lat: 27.68, lng: 85.3, odometerMetres: 2400 });

    expect((await put({ lat: 91, lng: 85, odometerMetres: 0 })).status).toBe(400);
    expect((await put({ lat: 27, lng: 85, odometerMetres: 1.5 })).status).toBe(400);
  });
});

describe('drivers', () => {
  it('are added with a working code, get a new one, and are disabled', async () => {
    const { call, koshi } = await start();
    const added = await koshi<OwnerDriver>('POST', '/drivers', { operatorId: KOSHI, name: 'Sita' });
    expect(added).toMatchObject({ status: 201, body: { name: 'Sita', status: 'ACTIVE' } });
    const { id, code } = added.body;
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    await pair(call, 'DEMO-BUS-1', code);

    const renewed = await koshi<OwnerDriver>('POST', `/drivers/${id}/new-code`);
    expect(renewed.body.code).not.toBe(code);
    await expect(pair(call, 'DEMO-BUS-1', code)).rejects.toThrow(/401/);
    await pair(call, 'DEMO-BUS-1', renewed.body.code);

    const disabled = await koshi<OwnerDriver>('POST', `/drivers/${id}/disable`);
    expect(disabled.body.status).toBe('DISABLED');
    await expect(pair(call, 'DEMO-BUS-1', renewed.body.code)).rejects.toThrow(/401/);
    expect(await koshi('POST', `/drivers/${id}/new-code`)).toMatchObject({
      status: 409,
      body: { error: 'DRIVER_DISABLED' },
    });
    expect((await koshi('POST', '/drivers', { operatorId: KOSHI, name: ' ' })).status).toBe(400);
  });

  it('cannot start a shift until the operator is approved', async () => {
    const { db, call } = await start();
    await db.update(operators).set({ status: 'PENDING' });
    await expect(pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE)).rejects.toThrow(/401/);
    expect(await (await call(`/auth/buses?code=${DEMO_PAIRING_CODE}`)).json()).toEqual([]);
  });
});

describe('phones', () => {
  it('are listed newest first with their driver, vehicle and last sync', async () => {
    const { call, koshi } = await start();
    const first = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const second = await pair(call, 'DEMO-BUS-2', DEMO_PAIRING_CODE);
    await call('/sync/state', { token: first.token });

    const { body } = await koshi<Page<OwnerPhone>>('GET', '/phones');
    expect(body.items.map((phone) => phone.id)).toEqual([second.deviceId, first.deviceId]);
    expect(body.items[1]).toEqual({
      id: first.deviceId,
      driver: { id: expect.any(String), name: 'Ram' },
      vehicle: { id: 'DEMO-BUS-1', plate: 'Ba 0 Kha 2001' },
      status: 'ACTIVE',
      pairedAt: expect.any(String),
      lastSyncAt: expect.any(String),
      revokedAt: null,
    });
    expect(body.items[0].lastSyncAt).toBeNull();
  });

  it('are revoked once, and keep the time it happened', async () => {
    const { call, koshi } = await start();
    const { token, deviceId } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const path = `/phones/${deviceId}/revoke`;
    const revoked = await koshi<OwnerPhone>('POST', path);
    expect(revoked.body).toMatchObject({ status: 'REVOKED', revokedAt: expect.any(String) });
    expect((await call('/sync/state', { token })).status).toBe(403);
    expect((await koshi('POST', path)).body).toEqual(revoked.body);
  });
});

describe('pages', () => {
  /** Follow nextCursor to the end and return every page. */
  async function allPages<T>(request: ReturnType<typeof as>, path: string, limit: number) {
    const pages: T[][] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const query: string = cursor === '' ? '' : `&cursor=${cursor}`;
      const { body } = await request<Page<T>>('GET', `${path}?limit=${limit}${query}`);
      pages.push(body.items);
      cursor = body.nextCursor;
    }
    return pages;
  }

  it('hold every row once, whatever the size', async () => {
    const { call, koshi } = await start();
    for (let i = 0; i < 5; i += 1) await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const whole = (await koshi<Page<OwnerPhone>>('GET', '/phones')).body.items;
    expect(whole).toHaveLength(5);
    for (const [limit, sizes] of [
      [2, [2, 2, 1]],
      [5, [5]],
      [1, [1, 1, 1, 1, 1]],
    ] as const) {
      const pages = await allPages<OwnerPhone>(koshi, '/phones', limit);
      expect(pages.map((page) => page.length)).toEqual(sizes);
      expect(pages.flat()).toEqual(whole);
    }
    const vehiclePages = await allPages<OwnerVehicle>(koshi, '/vehicles', 1);
    expect(vehiclePages.flat().map((row) => row.id)).toEqual(['DEMO-BUS-1', 'DEMO-BUS-2']);
  });

  it('refuse a bad limit or cursor', async () => {
    const { koshi } = await start();
    const cursor = (keys: unknown) => Buffer.from(JSON.stringify(keys)).toString('base64url');
    for (const query of [
      'limit=0',
      'limit=101',
      'limit=ten',
      'cursor=nonsense',
      `cursor=${cursor({})}`,
      `cursor=${cursor([])}`,
      `cursor=${cursor(['not a time', 'x'])}`,
      `cursor=${cursor(['a\0b'])}`,
    ]) {
      const { status, body } = await koshi('GET', `/phones?${query}`);
      expect(status, query).toBe(400);
      expect(body, query).toMatchObject({ error: 'BAD_REQUEST' });
    }
  });
});

it('shows an owner their operators', async () => {
  const { koshi } = await start();
  expect((await koshi<Page<OwnerOperator>>('GET', '/operators')).body.items).toEqual([
    { id: KOSHI, name: 'Ring Road Fleet', status: 'APPROVED', ownerPercent: 70 },
  ]);
});
