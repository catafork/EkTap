/** Days as people in Nepal count them. Nepal is 5 h 45 min ahead of UTC, all year. */

const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** The date in Nepal at this moment, like 2026-12-19. */
export function nepalDay(at: Date): string {
  return new Date(at.getTime() + NEPAL_OFFSET_MS).toISOString().slice(0, 10);
}

/** The moment a day begins in Nepal, or null when the text is not a real date. */
export function nepalDayStart(day: string): Date | null {
  const midnight = /^\d{4}-\d\d-\d\d$/.test(day) ? new Date(`${day}T00:00:00.000Z`) : null;
  // JavaScript reads 2026-02-30 as 2 March, so check that the date comes back the same.
  if (midnight === null || Number.isNaN(midnight.getTime())) return null;
  if (midnight.toISOString().slice(0, 10) !== day) return null;
  return new Date(midnight.getTime() - NEPAL_OFFSET_MS);
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}
