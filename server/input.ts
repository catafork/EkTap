/** Checks on what callers send. Each one throws a 400 that says what is wrong. */

import { addDays, nepalDay, nepalDayStart } from '../shared/nepalTime.js';
import { ApiProblem } from './errors.js';

/** A request body before anything in it has been checked. */
export type Unchecked<T> = { [K in keyof T]?: unknown };

export function badRequest(message: string): ApiProblem {
  return new ApiProblem('BAD_REQUEST', message);
}

/** Text with something in it. Control characters are refused: Postgres cannot store all of them. */
export function requireText(value: unknown, what: string, maxLength: number): string {
  const text = typeof value === 'string' ? value.trim().replace(/ +/g, ' ') : '';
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

/** A day in Nepal, like 2026-12-19. */
export function requireDay(value: unknown, what: string): string {
  if (typeof value !== 'string' || nepalDayStart(value) === null) {
    throw badRequest(`${what} must be a date like 2026-12-19.`);
  }
  return value;
}

export type DayRange = {
  from: string;
  to: string;
  /** From the first moment of `from` up to, but not including, the day after `to`. */
  start: Date;
  end: Date;
};

/** ?from= and ?to=, both days included. `to` is today when left out, and `from` is the same as `to`. */
export function readDays(query: { from?: unknown; to?: unknown }): DayRange {
  const to = query.to === undefined ? nepalDay(new Date()) : requireDay(query.to, 'to');
  const from = query.from === undefined ? to : requireDay(query.from, 'from');
  if (from > to) throw badRequest('from must not be after to.');
  return {
    from,
    to,
    start: nepalDayStart(from) as Date,
    end: nepalDayStart(addDays(to, 1)) as Date,
  };
}

/** An optional ?search=, as typed. */
export function readSearch(value: unknown): string {
  return value === undefined || value === '' ? '' : requireText(value, 'search', 100);
}
