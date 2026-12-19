/** Checks on what callers send. Each one throws a 400 that says what is wrong. */

import { ApiProblem } from './errors.js';

/** A request body before anything in it has been checked. */
export type Unchecked<T> = { [K in keyof T]?: unknown };

export function badRequest(message: string): ApiProblem {
  return new ApiProblem('BAD_REQUEST', message);
}

/** Text with something in it. Control characters are refused: Postgres cannot store all of them. */
export function requireText(value: unknown, what: string, maxLength: number): string {
  const text = typeof value === 'string' ? value.trim().replace(/ +/g, ' ') : '';
  // eslint-disable-next-line no-control-regex
  if (text === '' || text.length > maxLength || /[\x00-\x1f\x7f]/.test(text)) {
    throw badRequest(`${what} must be text of 1 to ${maxLength} characters.`);
  }
  return text;
}

export function requireNumber(value: unknown, what: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw badRequest(`${what} must be a number from ${min} to ${max}.`);
  }
  return value;
}

export function requireWholeNumber(value: unknown, what: string, min: number, max: number): number {
  if (!Number.isInteger(value)) {
    throw badRequest(`${what} must be a whole number from ${min} to ${max}.`);
  }
  return requireNumber(value, what, min, max);
}

export function requireOneOf<T extends string>(
  value: unknown,
  what: string,
  choices: readonly T[],
): T {
  if (!choices.includes(value as T)) throw badRequest(`${what} must be ${choices.join(' or ')}.`);
  return value as T;
}

/** A full ISO 8601 time, like 2027-12-31T18:15:00.000Z, or null when it is anything else. */
export function parseTimestamp(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT.+(Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? null : time;
}

/** An optional ?search=, as typed. */
export function readSearch(value: unknown): string {
  return value === undefined || value === '' ? '' : requireText(value, 'search', 100);
}
