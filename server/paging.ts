/**
 * Lists, one page at a time. A page ends with a cursor that names its last row,
 * and the next page starts after that row, so rows added or changed in between
 * never make a page skip or repeat one.
 */

import { sql } from 'drizzle-orm';
import type { Column, SQL } from 'drizzle-orm';
import type { Page } from '../shared/api.js';
import { PAGE_LIMIT_DEFAULT, PAGE_LIMIT_MAX } from './config.js';
import { badRequest, parseTimestamp } from './input.js';

export type PageQuery = { limit?: unknown; cursor?: unknown };

type PageRequest = {
  limit: number;
  /** The sort keys of the last row already seen. Null for the first page. */
  after: string[] | null;
};

function badCursor() {
  return badRequest('cursor must be the nextCursor of the page before.');
}

export function readPage(query: PageQuery): PageRequest {
  const limit = query.limit === undefined ? PAGE_LIMIT_DEFAULT : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_LIMIT_MAX) {
    throw badRequest(`limit must be a whole number from 1 to ${PAGE_LIMIT_MAX}.`);
  }
  if (query.cursor === undefined) return { limit, after: null };
  let after: unknown;
  try {
    after = JSON.parse(Buffer.from(String(query.cursor), 'base64url').toString());
  } catch {
    throw badCursor();
  }
  const isKeys =
    Array.isArray(after) && after.every((key) => typeof key === 'string' && /^[ -~]+$/.test(key));
  if (!isKeys) throw badCursor();
  return { limit, after: after as string[] };
}

/** Make a page from up to limit + 1 rows. The extra one only shows that there is more. */
export function toPage<Row, Item>(
  rows: Row[],
  limit: number,
  keysOf: (row: Row) => string[],
  toItem: (row: Row) => Item,
): Page<Item> {
  const shown = rows.slice(0, limit);
  return {
    items: shown.map(toItem),
    nextCursor:
      rows.length > limit
        ? Buffer.from(JSON.stringify(keysOf(shown[limit - 1]))).toString('base64url')
        : null,
  };
}

/** For a list in id order, whose cursor is [id]. */
export function afterId(id: Column, after: string[] | null): SQL | undefined {
  if (after === null) return undefined;
  if (after.length !== 1) throw badCursor();
  return sql`${id}::text > ${after[0]}`;
}

export function idOrder(id: Column): SQL {
  return sql`${id}::text`;
}

// Postgres keeps microseconds and a cursor only milliseconds, so both sides are cut to those.
const milliseconds = (time: Column | SQL) => sql`date_trunc('milliseconds', ${time})`;

/** For a list with the newest first, whose cursor is [time, id]. */
export function afterNewest(
  time: Column | SQL,
  id: Column | SQL,
  after: string[] | null,
): SQL | undefined {
  if (after === null) return undefined;
  const at = parseTimestamp(after[0]);
  if (after.length !== 2 || at === null) throw badCursor();
  return sql`(${milliseconds(time)}, ${id}::text) < (${at.toISOString()}::timestamptz, ${after[1]})`;
}

export function newestFirst(time: Column | SQL, id: Column | SQL): SQL[] {
  return [sql`${milliseconds(time)} desc`, sql`${id}::text desc`];
}
