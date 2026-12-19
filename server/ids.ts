import { randomBytes, randomInt } from 'node:crypto';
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

/** No 0, O, 1, I or L, which are easy to mix up when a code is read out. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

/** A code for a person to type. */
export function newCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join(
    '',
  );
}

/** Compared as text, so an id that is not even the right kind is simply not found. */
export function hasId(column: Column, id: string): SQL {
  return sql`${column}::text = ${id}`;
}
