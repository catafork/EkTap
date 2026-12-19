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

/** Conductor phone rules, sent to the phone in /api/sync/state. */
export const READER_NEGATIVE_LIMIT_PAISA = 5000;
export const READER_OFFLINE_RIDE_CAP_PER_DAY = 4;
export const READER_DEBOUNCE_SECONDS = 5;

/** A tap stamped further ahead of the server than this comes from a phone with a wrong clock. */
export const READER_CLOCK_TOLERANCE_MS = 5 * 60_000;

/** /api/sync/state looks back this much further than `since`, for changes that were mid-commit. */
export const CARD_SYNC_OVERLAP_MS = 60_000;

/** A trip open for longer than this was never tapped out of. */
export const FORGOTTEN_TRIP_MS = 12 * 60 * 60_000;

/** Most taps one /api/sync/events request may carry. The phone sends 100 at a time. */
export const READER_MAX_EVENTS_PER_SYNC = 500;

/** A gateway payment the passenger never started paying is given up on after this. */
export const PAYMENT_ABANDONED_MS = 30 * 60_000;
