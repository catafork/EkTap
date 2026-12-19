import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE } from './db/demoData.js';
import { devices, ledgerEntries, trips } from './db/schema.js';
import { createTestDb } from './db/testDb.js';

const [REGULAR, STUDENT, , BLOCKED] = DEMO_CARDS;

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

async function start() {
  const db = await createTestDb();
  const app = createApp(db, async () => null);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const { port } = server!.address() as AddressInfo;
  const call = (path: string, init: RequestInit & { token?: string } = {}) =>
    fetch(`http://localhost:${port}/api${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.token === undefined ? {} : { Authorization: `Bearer ${init.token}` }),
      },
    });
  return { db, call };
}

async function pair(call: Awaited<ReturnType<typeof start>>['call'], busId = 'DEMO-BUS-1') {
  const res = await call('/auth/device', {
    method: 'POST',
    body: JSON.stringify({ code: DEMO_PAIRING_CODE, busId, conductorName: 'Ram' }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { token: string; deviceId: string; bus: { id: string } };
}

let clock = Date.UTC(2026, 5, 1, 8);

function tap(type: string, cardUid: string, odometerKm: number, extra: Record<string, unknown> = {}) {
  clock += 60_000;
  return {
    clientId: randomUUID(),
    type,
    cardUid,
    tripClientId: 'shift-trip-1',
    odometerKm,
    lat: 27.7,
    lng: 85.3,
    deviceTs: new Date(clock).toISOString(),
    ts: clock,
    ...extra,
  };
}

async function sync(call: Awaited<ReturnType<typeof start>>['call'], token: string, events: unknown[]) {
  const res = await call('/sync/events', { method: 'POST', token, body: JSON.stringify({ events }) });
  expect(res.status).toBe(200);
  return (await res.json()) as {
    results: { clientId: string; status: string; serverFare?: number }[];
    staleClosed: number;
  };
}

async function balance(call: Awaited<ReturnType<typeof start>>['call'], token: string, uid: string) {
  const res = await call(`/sync/card/${uid}`, { token });
  return ((await res.json()) as { balancePaisa: number }).balancePaisa;
}

describe('pairing', () => {
  it('lists the buses for a pairing code, in any case', async () => {
    const { call } = await start();
    const buses = await (await call('/auth/buses?code=demo01')).json();
    expect(buses).toEqual([
      { id: 'DEMO-BUS-1', plate: 'DEMO-BUS-1', routeName: 'Demo route 1', operatorName: 'Koshi Fleet' },
      { id: 'DEMO-BUS-2', plate: 'DEMO-BUS-2', routeName: 'Demo route 2', operatorName: 'Koshi Fleet' },
    ]);
    expect(await (await call('/auth/buses?code=NOPE')).json()).toEqual([]);
  });

  it('pairs a phone and refuses a bus of another operator', async () => {
    const { call } = await start();
    const paired = await pair(call);
    expect(paired.bus).toEqual({ id: 'DEMO-BUS-1', plate: 'DEMO-BUS-1', routeName: 'Demo route 1' });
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
    const { token, deviceId } = await pair(call);
    expect((await call('/sync/state', { token })).status).toBe(200);
    await db.update(devices).set({ status: 'REVOKED' }).where(eq(devices.id, deviceId));
    expect((await call('/sync/state', { token })).status).toBe(403);
  });
});

describe('state and cards', () => {
  it('sends the route, the shared fare table, the rules and every card', async () => {
    const { call } = await start();
    const { token } = await pair(call);
    const state: any = await (await call('/sync/state', { token })).json();
    expect(state.bus).toEqual({ id: 'DEMO-BUS-1', plate: 'DEMO-BUS-1', operatorName: 'Koshi Fleet' });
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
    const { token } = await pair(call);
    const card = (await (await call(`/sync/card/${REGULAR.tagSerial}`, { token })).json()) as {
      passengerName: string | null;
    };
    expect(card).toMatchObject({ uid: REGULAR.tagSerial, passengerType: 'regular', balancePaisa: 20000 });
    expect(card.passengerName).toBeNull();
    expect((await call('/sync/card/FFFF', { token })).status).toBe(404);
  });
});

describe('taps', () => {
  it('charges the shared fare for the distance and splits it in the ledger', async () => {
    const { db, call } = await start();
    const { token, deviceId } = await pair(call);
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
      .where(and(eq(ledgerEntries.account, 'DRIVER_PAYABLE'), eq(ledgerEntries.deviceId, deviceId)));
    expect(driver.amountPaisa).toBe(540); // 30% of Rs 18
  });

  it('processes a resent tap once', async () => {
    const { call } = await start();
    const { token } = await pair(call);
    const on = tap('ON', REGULAR.tagSerial, 0);
    const off = tap('OFF', REGULAR.tagSerial, 3);
    await sync(call, token, [on, off]);
    const again = await sync(call, token, [on, off]);
    expect(again.results[1]).toEqual({ clientId: off.clientId, status: 'accepted', serverFare: 2400 });
    expect(await balance(call, token, REGULAR.tagSerial)).toBe(20000 - 2400);
  });

  it('puts taps in time order, whatever order they arrive in', async () => {
    const { call } = await start();
    const { token } = await pair(call);
    const on = tap('ON', REGULAR.tagSerial, 0);
    const off = tap('OFF', REGULAR.tagSerial, 12);
    const { results } = await sync(call, token, [off, on]);
    expect(results.map((r) => r.status)).toEqual(['accepted', 'accepted']);
    expect(results[1].serverFare).toBe(3900);
  });

  it('records an unknown card and a tap-off with nothing open, and charges nothing', async () => {
    const { call } = await start();
    const { token } = await pair(call);
    const { results } = await sync(call, token, [tap('ON', 'FFFF', 0), tap('OFF', REGULAR.tagSerial, 4)]);
    expect(results.map((r) => r.status)).toEqual(['unknown_card', 'no_open_trip']);
    expect(await balance(call, token, REGULAR.tagSerial)).toBe(20000);
  });

  it('closes a trip left open at its minimum fare when the card boards again', async () => {
    const { call } = await start();
    const { token } = await pair(call);
    const first = await sync(call, token, [tap('ON', REGULAR.tagSerial, 0)]);
    expect(first.staleClosed).toBe(0);
    const second = await sync(call, token, [tap('ON', REGULAR.tagSerial, 9)]);
    expect(second.staleClosed).toBe(1);
    expect(await balance(call, token, REGULAR.tagSerial)).toBe(20000 - 2400);
  });

  it('closes a ride with END like a tap-off', async () => {
    const { call } = await start();
    const { token } = await pair(call);
    const on = tap('ON', REGULAR.tagSerial, 0);
    const end = tap('END', REGULAR.tagSerial, 25);
    const { results } = await sync(call, token, [on, end]);
    expect(results[1]).toEqual({ clientId: end.clientId, status: 'accepted', serverFare: 5000 });
  });

  it('rejects a malformed batch whole', async () => {
    const { call } = await start();
    const { token } = await pair(call);
    const res = await call('/sync/events', {
      method: 'POST',
      token,
      body: JSON.stringify({ events: [tap('ON', REGULAR.tagSerial, 0), { clientId: 'x' }] }),
    });
    expect(res.status).toBe(400);
    expect(await balance(call, token, REGULAR.tagSerial)).toBe(20000);
  });
});
