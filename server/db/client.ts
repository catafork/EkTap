import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { DB_MAX_CONNECTIONS } from '../config.js';

/** Any Drizzle Postgres database, or a transaction inside one. */
export type Db = PgDatabase<PgQueryResultHKT>;

/**
 * Connect through Supabase's transaction pooler. It hands each transaction to
 * whichever connection is free, so prepared statements cannot be used.
 *
 * fetch_types is off because it opens a second connection in the middle of a
 * transaction to look up array types, and no column here is an array.
 */
export function connect(databaseUrl: string) {
  return drizzle(
    postgres(databaseUrl, {
      prepare: false,
      fetch_types: false,
      ssl: 'require',
      max: DB_MAX_CONNECTIONS,
    }),
  );
}
