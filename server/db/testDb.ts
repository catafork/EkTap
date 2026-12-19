/** An in-memory Postgres with the real migrations applied. Used only by tests. */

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

export async function createTestDb() {
  const db = drizzle();
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  await insertDemoData(db, DEMO_USERS);
  return db;
}
