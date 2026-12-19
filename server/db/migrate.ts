import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { MIGRATIONS_FOLDER, requireEnv } from '../config.js';
import { connect } from './client.js';

const db = connect(requireEnv('DATABASE_URL'));
try {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  console.log('Migrations applied.');
} finally {
  await db.$client.end();
}
