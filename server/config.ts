/** Port the Express API listens on in local development. */
export const API_PORT = 3001;

/** Per server instance. Small, because Vercel may run many instances at once. */
export const DB_MAX_CONNECTIONS = 3;

/** Relative to the repo root, where npm scripts run. */
export const MIGRATIONS_FOLDER = 'server/db/migrations';

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Add it to .env, see .env.example.`);
  return value;
}
