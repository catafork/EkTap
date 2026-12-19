import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Column, SQL } from 'drizzle-orm';

/** 16 random bytes as base64url: 22 characters, inside every id length limit. */
export function newId(): string {
  return randomBytes(16).toString('base64url');
}

/** 12 characters, for operators, routes and vehicles, whose ids may be no longer than that. */
export function newShortId(): string {
  return randomBytes(9).toString('base64url');
}

/** Compared as text, so an id that is not even the right kind is simply not found. */
export function hasId(column: Column, id: string): SQL {
  return sql`${column}::text = ${id}`;
}
