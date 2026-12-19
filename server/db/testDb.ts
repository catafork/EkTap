/** An in-memory Postgres with the real migrations applied. Used only by tests and check:api. */

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { MIGRATIONS_FOLDER } from '../config.js';
import { insertDemoData } from './demoData.js';

export const DEMO_USERS = {
  tempoOwner: '00000000-0000-4000-8000-000000000001',
  koshiOwner: '00000000-0000-4000-8000-000000000002',
  passenger: '00000000-0000-4000-8000-000000000003',
  admin: '00000000-0000-4000-8000-000000000004',
};

async function migratedAndSeeded() {
  const db = drizzle();
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  await insertDemoData(db, DEMO_USERS);
  const snapshot = await db.$client.dumpDataDir('none');
  await db.$client.close();
  return snapshot;
}

/** Made once per process. Starting from it is several times faster than migrating again. */
let snapshot: ReturnType<typeof migratedAndSeeded> | undefined;

export async function createTestDb() {
  snapshot ??= migratedAndSeeded();
  return drizzle(new PGlite({ loadDataDir: await snapshot }));
}
