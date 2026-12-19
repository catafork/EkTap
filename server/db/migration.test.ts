/** Upgrades a database that was in use before drivers had their own table. */

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { expect, it } from 'vitest';
import { MIGRATIONS_FOLDER } from '../config.js';
import { driverPayablePaisa } from '../ledger.js';
import { FROM_THE_START } from '../splitRules.js';
import { unbalancedTransactions } from '../testApi.js';
import { FARE_TABLES } from '../../shared/fares.js';
import { loadFareTables } from '../fareTables.js';
import {
  anomalies,
  cards,
  devices,
  drivers,
  ledgerEntries,
  ledgerTransactions,
  operators,
  splitRules,
  trips,
  vehicles,
} from './schema.js';

const MIGRATIONS_BEFORE_DRIVERS = 4;

const OLD_ROWS = `
  insert into profiles (id, role) values ('00000000-0000-4000-8000-000000000001', 'OWNER');
  insert into operators (id, name, owner_id, pairing_code) values
    ('FLEET', 'Fleet', '00000000-0000-4000-8000-000000000001', 'DEMO01'),
    ('TEMPO', 'Tempo', '00000000-0000-4000-8000-000000000001', 'DEMO02');
  insert into split_rules values ('FLEET', 80, 20);
  insert into routes values ('R1', 'Route 1', 'KATHMANDU_VALLEY');
  insert into vehicles (id, operator_id, route_id, kind) values
    ('BUS-1', 'FLEET', 'R1', 'BUS'), ('TEMPO-1', 'TEMPO', 'R1', 'TEMPO');
  insert into devices (id, vehicle_id, driver_name, token_hash, status) values
    ('RAM-1', 'BUS-1', 'Ram', 'h1', 'ACTIVE'),
    ('RAM-2', 'BUS-1', 'Ram', 'h2', 'REVOKED'),
    ('SITA-1', 'BUS-1', 'Sita', 'h3', 'ACTIVE');
  insert into cards (id, tag_serial, tier, tier_expiry) values ('C1', '04:a2:2b:1c', 'REGULAR', now());
  insert into trips (id, card_id, vehicle_id, operator_id, route_id, device_id, shift_trip_id, tier, group_size, started_at)
    values ('T1', 'C1', 'BUS-1', 'FLEET', 'R1', 'RAM-1', 'S1', 'REGULAR', 1, now());
  insert into anomalies (kind, device_id, details)
    values ('REJECTED_EVENT', 'RAM-1', '{"event": "x", "reason": "malformed"}');
  insert into reader_events (client_id, type, status, card_uid, device_id, shift_trip_id, odometer_metres, tapped_at, received_at) values
    (gen_random_uuid(), 'ON', 'ACCEPTED', '04A22B1C', 'RAM-1', 'S1', 0, now(), '2026-06-01'),
    (gen_random_uuid(), 'ON', 'ACCEPTED', '04A22B1C', 'SITA-1', 'S2', 0, now(), '2026-06-02');
  insert into trips (id, card_id, vehicle_id, operator_id, route_id, device_id, shift_trip_id, tier, group_size, started_at, ended_at, status) values
    ('T2', 'C1', 'BUS-1', 'FLEET', 'R1', 'RAM-1', 'S2', 'REGULAR', 1, '2026-06-01', '2026-06-01', 'CLOSED'),
    ('T3', 'C1', 'BUS-1', 'FLEET', 'R1', 'RAM-1', 'S3', 'REGULAR', 1, '2026-05-01', '2026-05-01', 'CLOSED');
  insert into ledger_transactions (id, kind, idempotency_key) values
    ('00000000-0000-4000-8000-00000000000a', 'FARE', 'fare:T2'),
    ('00000000-0000-4000-8000-00000000000b', 'FARE', 'fare:b');
  insert into ledger_entries (transaction_id, account, card_id, device_id, amount_paisa) values
    ('00000000-0000-4000-8000-00000000000a', 'CARD_FLOAT', 'C1', null, -700),
    ('00000000-0000-4000-8000-00000000000a', 'DRIVER_PAYABLE', null, 'RAM-1', 700),
    ('00000000-0000-4000-8000-00000000000b', 'CARD_FLOAT', 'C1', null, -500),
    ('00000000-0000-4000-8000-00000000000b', 'DRIVER_PAYABLE', null, 'RAM-2', 500);
`;

it('gives every old phone, trip and wage a driver', async () => {
  const before = mkdtempSync(join(tmpdir(), 'ektap-migrations-'));
  cpSync(MIGRATIONS_FOLDER, before, { recursive: true });
  const journalPath = join(before, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
  journal.entries.length = MIGRATIONS_BEFORE_DRIVERS;
  writeFileSync(journalPath, JSON.stringify(journal));

  const db = drizzle();
  await migrate(db, { migrationsFolder: before });
  rmSync(before, { recursive: true });
  await db.$client.exec(OLD_ROWS);
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

  const people = await db.select().from(drivers).orderBy(drivers.name);
  expect(people.map(({ name, operatorId }) => [name, operatorId])).toEqual([
    ['Ram', 'FLEET'],
    ['Sita', 'FLEET'],
    // Had a code and no phones yet.
    ['Tempo', 'TEMPO'],
  ]);
  const [ram, sita, tempo] = people;
  // Sita worked last, so she keeps the fleet's code and Ram gets one of his own.
  expect([sita.code, tempo.code]).toEqual(['DEMO01', 'DEMO02']);
  expect(ram.code).toMatch(/^[0-9A-F]{8}$/);

  const phones = await db.select().from(devices).orderBy(devices.id);
  expect(phones.map((phone) => phone.driverId)).toEqual([ram.id, ram.id, sita.id]);
  expect(phones.map((phone) => phone.revokedAt !== null)).toEqual([false, true, false]);
  const rides = await db.select().from(trips).orderBy(trips.id);
  expect(rides.map((trip) => trip.driverId)).toEqual([ram.id, ram.id, ram.id]);
  // T1 is open. T3 was free and ended long before T2 was charged.
  expect(rides.map((trip) => trip.settleNumber)).toEqual([null, 2, 1]);
  expect(rides.map((trip) => [trip.ownerPercent, trip.dailyFuelPaisa])).toEqual([
    [80, 0],
    [80, 0],
    [80, 0],
  ]);
  expect((await db.select().from(splitRules))[0].startsAt).toEqual(FROM_THE_START);
  const charges = await db.select().from(ledgerTransactions).orderBy(ledgerTransactions.id);
  expect(charges.map((charge) => charge.tripId)).toEqual(['T2', 'b']);
  const next = await db.execute(sql`select nextval('trip_settle_number')::int as number`);
  expect(next.rows).toEqual([{ number: 3 }]);

  // The ledger rows still name phones. Ram's total takes in both of his.
  const wages = (await db.select().from(ledgerEntries)).filter((row) => row.account === 'DRIVER_PAYABLE');
  expect(wages.every((row) => row.driverId === null && row.deviceId !== null)).toBe(true);
  expect(await driverPayablePaisa(db, ram.id)).toBe(1200);
  expect(await driverPayablePaisa(db, sita.id)).toBe(0);
  expect(await unbalancedTransactions(db)).toEqual([]);

  expect(phones.map((phone) => phone.lastSyncAt !== null)).toEqual([true, false, true]);
  // Both were working already, so neither has to wait for approval.
  expect((await db.select().from(operators)).map((row) => row.status)).toEqual([
    'APPROVED',
    'APPROVED',
  ]);
  // No seed has run here, and the fares are the ones the code used to hold.
  expect(await loadFareTables(db)).toEqual(FARE_TABLES);

  expect((await db.select().from(vehicles)).every((row) => row.plate === row.id)).toBe(true);
  expect((await db.select().from(cards))[0].tagSerial).toBe('04A22B1C');
  expect(await db.select().from(anomalies)).toMatchObject([
    { kind: 'REJECTED_TAP', severity: 'LOW', status: 'OPEN', deviceId: 'RAM-1' },
  ]);
});
