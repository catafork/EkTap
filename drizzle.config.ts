import { defineConfig } from 'drizzle-kit';

// Only used to generate SQL from the schema. server/db/migrate.ts applies it.
export default defineConfig({
  dialect: 'postgresql',
  schema: './server/db/schema.ts',
  out: './server/db/migrations',
});
