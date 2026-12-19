import { sql } from 'drizzle-orm';
import { FARE_TABLES, KATHMANDU_VALLEY_DIESEL_PETROL } from '../../shared/fares.js';
import type { Db } from './client.js';
import { fareTables, operators, profiles, routes, splitRules, vehicles } from './schema.js';

const OWNER_PERCENT = 70;
const DRIVER_PERCENT = 30;

const TEMPO_OPERATOR = 'BRT-TEMPO';
const KOSHI_OPERATOR = 'KOSHI-FLEET';

// TODO: shared/fares.ts has no Koshi Province table yet, so the demo routes are
// charged at Kathmandu Valley fares.
const DEMO_FARE_REGION = KATHMANDU_VALLEY_DIESEL_PETROL.region;

/** Supabase Auth ids of the demo logins. */
export type DemoUserIds = {
  tempoOwner: string;
  koshiOwner: string;
  passenger: string;
  admin: string;
};

/** Insert the demo rows. Rows that are already there are left alone or refreshed. */
export async function insertDemoData(db: Db, users: DemoUserIds): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .insert(profiles)
      .values([
        { id: users.tempoOwner, role: 'OWNER' },
        { id: users.koshiOwner, role: 'OWNER' },
        { id: users.passenger, role: 'PASSENGER' },
        { id: users.admin, role: 'ADMIN' },
      ])
      .onConflictDoUpdate({ target: profiles.id, set: { role: sql`excluded.role` } });

    await tx
      .insert(operators)
      .values([
        {
          id: TEMPO_OPERATOR,
          name: 'Biratnagar Tempo (Solo)',
          ownerId: users.tempoOwner,
          isDemo: true,
        },
        { id: KOSHI_OPERATOR, name: 'Koshi Fleet', ownerId: users.koshiOwner, isDemo: true },
      ])
      .onConflictDoUpdate({ target: operators.id, set: { ownerId: sql`excluded.owner_id` } });

    await tx
      .insert(splitRules)
      .values(
        [TEMPO_OPERATOR, KOSHI_OPERATOR].map((operatorId) => ({
          operatorId,
          ownerPercent: OWNER_PERCENT,
          driverPercent: DRIVER_PERCENT,
        })),
      )
      .onConflictDoNothing();

    await tx
      .insert(fareTables)
      .values(
        FARE_TABLES.map((table) => ({
          ...table,
          effectiveFrom: new Date(table.effectiveFrom * 1000),
        })),
      )
      .onConflictDoUpdate({
        target: [fareTables.region, fareTables.effectiveFrom],
        set: {
          slabs: sql`excluded.slabs`,
          aboveTopSlabPaisa: sql`excluded.above_top_slab_paisa`,
        },
      });

    await tx
      .insert(routes)
      .values([
        { id: 'DEMO-R1', name: 'Demo route 1', fareRegion: DEMO_FARE_REGION },
        { id: 'DEMO-R2', name: 'Demo route 2', fareRegion: DEMO_FARE_REGION },
      ])
      .onConflictDoNothing();

    await tx
      .insert(vehicles)
      .values([
        { id: 'DEMO-TEMPO-1', operatorId: TEMPO_OPERATOR, routeId: 'DEMO-R1', kind: 'TEMPO' },
        { id: 'DEMO-BUS-1', operatorId: KOSHI_OPERATOR, routeId: 'DEMO-R1', kind: 'BUS' },
        { id: 'DEMO-BUS-2', operatorId: KOSHI_OPERATOR, routeId: 'DEMO-R2', kind: 'BUS' },
      ])
      .onConflictDoNothing();
  });
}
