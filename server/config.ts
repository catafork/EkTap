/** Port the Express API listens on in local development. */
export const API_PORT = 3001;

/** Per server instance. Small, because Vercel may run many instances at once. */
export const DB_MAX_CONNECTIONS = 3;

/** Relative to the repo root, where npm scripts run. */
export const MIGRATIONS_FOLDER = 'server/db/migrations';

/**
 * The Supabase project of the rusil-version branch, which is another project with a
 * database of its own. This one must never migrate it, seed it or run on it.
 */
const OTHER_PROJECT = 'nvucvsbamtgeqsjnnczd';

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Add it to .env, see .env.example.`);
  if (value.includes(OTHER_PROJECT)) {
    throw new Error(
      `${name} belongs to the Supabase project of rusil-version. Make a project of your own and put its values in .env: see "Your own database" in README.md.`,
    );
  }
  return value;
}

/** Conductor phone rules, sent to the phone in /api/sync/state. */
export const READER_NEGATIVE_LIMIT_PAISA = 5000;
export const READER_OFFLINE_RIDE_CAP_PER_DAY = 4;
export const READER_DEBOUNCE_SECONDS = 5;

/** Wrong sign-in codes one IP address may try in each window. */
export const SIGN_IN_MAX_WRONG_TRIES = 10;
export const SIGN_IN_WINDOW_MS = 15 * 60_000;

/** How long after it is revoked a phone may still upload the taps it made before that. */
export const REVOKED_UPLOAD_MS = 24 * 60 * 60_000;

/** A card registered without a tier expiry keeps its tier for one year. */
export const DEFAULT_TIER_VALID_MS = 365 * 24 * 60 * 60_000;

/** Rs 1,00,000. More than this in one day is a typing mistake, for fuel and for a lease. */
export const DAILY_FUEL_MAX_PAISA = 10_000_000;
export const DAILY_LEASE_MAX_PAISA = 10_000_000;

/** The periods an owner compares their lease with EkTap over. */
export const LEASE_COMPARISON_DAYS = [7, 30];

/** A photo of an ID card. With base64 on top it still fits in what Vercel lets through. */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PHOTO_REQUEST_LIMIT = '3mb';
/** How long an admin's link to a photo works. */
export const PHOTO_LINK_SECONDS = 5 * 60;

/** An upload that has not finished after this long was cut off. */
export const UPLOAD_ABANDONED_MS = 30 * 60_000;

/** How long a lost card's balance waits for trips that have not synced yet. */
export const REPLACEMENT_WAIT_MS = 48 * 60 * 60_000;

/** Phones stop boarding a card at -Rs 50. Below this, several must have missed it. */
export const BALANCE_ALARM_PAISA = -10_000;

/** A tap this long before its phone was even paired comes from a wrong clock. */
export const PHONE_CLOCK_FAR_MS = 30 * 60_000;

/** A driver is flagged for this many runs in a week that ended with this many riders on board. */
export const LEFT_OPEN_RIDERS = 5;
export const LEFT_OPEN_RUNS = 3;
export const LEFT_OPEN_DAYS = 7;

export const CONCESSION_MAX_MONTHS = 24;
/** About 4 MB, which is the most Vercel sends in one answer. */
export const CSV_MAX_ROWS = 30_000;

/** A code for linking a card to a login. */
export const CLAIM_CODE_VALID_MS = 24 * 60 * 60_000;
export const CLAIM_MAX_WRONG_TRIES = 5;

/** How many trips and top-ups GET /api/wallet lists. */
export const WALLET_RECENT = 20;

/** Rs 10. */
export const TOP_UP_MIN_PAISA = 1000;

/** A payment the provider has never heard of is given up on after this long. eSewa's sessions last 5 minutes. */
export const PAYMENT_WINDOW_MS = 30 * 60_000;

/** How long to wait for a payment provider to answer. */
export const PROVIDER_TIMEOUT_MS = 10_000;

/** Pending top-ups asked about in one go, so that the request ends in time. */
export const PENDING_CHECKED_AT_ONCE = 20;

export const STATUS_REASON_MAX_LENGTH = 200;

/** Rows in one page of any list. */
export const PAGE_LIMIT_DEFAULT = 50;
export const PAGE_LIMIT_MAX = 100;

/** The owner's share of each fare unless an admin sets another. The driver gets the rest. */
export const DEFAULT_OWNER_PERCENT = 70;

/** The most days one owner summary may cover. */
export const SUMMARY_MAX_DAYS = 366;

/** A phone on shift syncs every 15 minutes or so. After this long without one, its owner is told. */
export const PHONE_SILENT_MS = 60 * 60_000;

export const NAME_MAX_LENGTH = 100;
export const PLATE_MAX_LENGTH = 30;
export const ROUTE_MAX_STOPS = 200;
export const ROUTE_MAX_KM = 2000;
export const FARE_MAX_SLABS = 50;
export const FARE_MAX_KM = 1000;
/** Rs 10,000. Anything above this is a typing mistake. */
export const FARE_MAX_PAISA = 1_000_000;

/** A tap stamped further ahead of the server than this comes from a phone with a wrong clock. */
export const READER_CLOCK_TOLERANCE_MS = 5 * 60_000;

/** /api/sync/state looks back this much further than `since`, for changes that were mid-commit. */
export const CARD_SYNC_OVERLAP_MS = 60_000;

/** A trip open for longer than this was never tapped out of. */
export const FORGOTTEN_TRIP_MS = 12 * 60 * 60_000;

/** Most taps one /api/sync/events request may carry. The phone sends 100 at a time. */
export const READER_MAX_EVENTS_PER_SYNC = 500;

export const DOTM_CACHE_TTL_MS = 6 * 60 * 60_000;
export const DOTM_MIN_REFRESH_INTERVAL_MS = 60_000;
export const DOTM_FETCH_TIMEOUT_MS = 10_000;
export const DOTM_NOTICE_TIMEOUT_MS = 5_000;
export const DOTM_GEO_TIMEOUT_MS = 5_000;
export const DOTM_GEO_CACHE_TTL_MS = 24 * 60 * 60_000;
export const DOTM_OSM_MIN_INTERVAL_MS = 1_100;
