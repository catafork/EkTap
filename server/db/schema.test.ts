import { eq, sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { FARE_TABLES } from '../../shared/fares.js';
import { driverIdOf } from '../testApi.js';
import { DEMO_PAIRING_CODE, insertDemoData } from './demoData.js';
import {
  cards,
  devices,
  drivers,
  fareTables,
  ledgerEntries,
  operators,
  routes,
  splitRules,
  tapEvents,
  vehicles,
} from './schema.js';
import { createTestDb, DEMO_USERS } from './testDb.js';

let db: Awaited<ReturnType<typeof createTestDb>>;

beforeAll(async () => {
  db = await createTestDb();
  await db
    .insert(cards)
    .values({ id: 'C1', tagSerial: '04:01', tier: 'REGULAR', tierExpiry: new Date() });
  await db
    .insert(devices)
    .values({
      id: 'D1',
      vehicleId: 'DEMO-BUS-1',
      driverId: await driverIdOf(db, DEMO_PAIRING_CODE),
      driverName: 'Demo driver',
      publicKey: 'K1',
    });
});

function tap(status: 'ACCEPTED' | 'REJECTED', counter: number) {
  return {
    kind: 'TAP_IN' as const,
    status,
    cardId: 'C1',
    deviceId: 'D1',
    counter,
    recordBefore: '{}',
    recordAfter: status === 'ACCEPTED' ? '{}' : null,
    tappedAt: new Date(),
    lat: 26.45,
    lng: 87.27,
  };
}

describe('tap_events', () => {
  it('accepts a card counter once, and any number of rejected taps', async () => {
    await db.insert(tapEvents).values(tap('REJECTED', 1));
    await db.insert(tapEvents).values(tap('ACCEPTED', 1));
    await db.insert(tapEvents).values(tap('REJECTED', 1));
    await db.insert(tapEvents).values(tap('ACCEPTED', 2));
    await expect(db.insert(tapEvents).values(tap('ACCEPTED', 1))).rejects.toMatchObject({
      cause: { constraint: 'tap_events_accepted_counter' },
    });
  });
});

describe('row level security', () => {
  it('is on for every table, with no policies', async () => {
    const open = await db.execute(sql`
      select relname from pg_class
      where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`);
    expect(open.rows).toEqual([]);
    const policies = await db.execute(sql`select * from pg_policies`);
    expect(policies.rows).toEqual([]);
  });

  it('hides rows from, and refuses writes by, the role behind the browser key', async () => {
    // Supabase grants anon everything on public tables, so only RLS stops it.
    await db.execute(sql`create role anon`);
    await db.execute(sql`grant all on all tables in schema public to anon`);
    await db.transaction(async (tx) => {
      await tx.execute(sql`set local role anon`);
      expect(await tx.select().from(operators)).toEqual([]);
      await expect(
        tx.transaction((inner) =>
          inner.insert(cards).values({
            id: 'C2',
            tagSerial: '04:02',
            tier: 'REGULAR',
            tierExpiry: new Date(),
          }),
        ),
      ).rejects.toMatchObject({
        cause: { message: expect.stringContaining('row-level security') },
      });
    });
    expect(await db.select().from(operators)).toHaveLength(2);
  });
});

describe('demo data', () => {
  it('is the same after a second run', async () => {
    const read = async () => ({
      operators: await db.select().from(operators).orderBy(operators.id),
      vehicles: await db.select().from(vehicles).orderBy(vehicles.id),
      fareTables: await db.select().from(fareTables),
      splitRules: await db.select().from(splitRules).orderBy(splitRules.operatorId),
    });
    const before = await read();
    await insertDemoData(db, DEMO_USERS);
    expect(await read()).toEqual(before);

    expect(before.operators.map((row) => [row.name, row.ownerId, row.isDemo])).toEqual([
      ['Maya Tempo (one owner)', DEMO_USERS.tempoOwner, true],
      ['Ring Road Fleet', DEMO_USERS.koshiOwner, true],
    ]);
    expect(before.vehicles.map((row) => row.kind)).toEqual(['BUS', 'BUS', 'TEMPO']);
    expect(before.fareTables[0].slabs).toEqual(FARE_TABLES[0].slabs);
    expect(before.splitRules.map((row) => [row.ownerPercent, row.driverPercent])).toEqual([
      [70, 30],
      [70, 30],
    ]);
  });

  it('gets its new names over the old ones, and nothing else changes', async () => {
    const read = async () => ({
      operators: await db.select().from(operators).orderBy(operators.id),
      routes: await db.select().from(routes).orderBy(routes.id),
      vehicles: await db.select().from(vehicles).orderBy(vehicles.id),
      drivers: await db.select().from(drivers).orderBy(drivers.code),
      cards: await db.select().from(cards).orderBy(cards.id),
      ledgerEntries: await db.select().from(ledgerEntries).orderBy(ledgerEntries.id),
    });
    const fresh = await read();
    await db.update(operators).set({ name: 'Old company' });
    await db.update(routes).set({ name: 'Demo route' });
    await db.update(drivers).set({ name: 'Demo driver' });
    for (const { id } of fresh.vehicles) {
      await db.update(vehicles).set({ plate: `DEMO ${id}` }).where(eq(vehicles.id, id));
    }

    for (let run = 1; run <= 2; run += 1) {
      await insertDemoData(db, DEMO_USERS);
      expect(await read()).toEqual(fresh);
    }
    expect(fresh.operators.map((row) => [row.id, row.name])).toEqual([
      ['BRT-TEMPO', 'Maya Tempo (one owner)'],
      ['KOSHI-FLEET', 'Ring Road Fleet'],
    ]);
    expect(fresh.routes.map((row) => [row.id, row.name])).toEqual([
      ['DEMO-R1', 'Kalanki to Ratnapark'],
      ['DEMO-R2', 'Ratnapark to Kalanki'],
    ]);
    expect(fresh.vehicles.map((row) => [row.id, row.plate])).toEqual([
      ['DEMO-BUS-1', 'Ba 0 Kha 2001'],
      ['DEMO-BUS-2', 'Ba 0 Kha 2002'],
      ['DEMO-TEMPO-1', 'Ba 0 Ha 1001'],
    ]);
    expect(fresh.drivers.map((row) => [row.code, row.name])).toEqual([
      ['DEMO01', 'Ram'],
      ['DEMO02', 'Sita'],
    ]);
  });
});
