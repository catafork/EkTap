/** Building CSV files that open well in a spreadsheet. */

import { PAISA_PER_RUPEE } from '../shared/money.js';
import { nepalDay, nepalDayStart } from '../shared/nepalTime.js';

/** A text cell. A leading = + - or @ would make a spreadsheet run it as a formula. */
export function csvText(text: string | null): string {
  const safe = /^[=+\-@\t\r]/.test(text ?? '') ? `'${text}` : (text ?? '');
  return `"${safe.replaceAll('"', '""')}"`;
}

/** Paisa as rupees with two decimals, worked out without ever dividing into a fraction. */
export function csvRupees(paisa: number | null): string {
  if (paisa === null) return '';
  const whole = Math.abs(paisa);
  const rupees = Math.floor(whole / PAISA_PER_RUPEE);
  return `${paisa < 0 ? '-' : ''}${rupees}.${String(whole % PAISA_PER_RUPEE).padStart(2, '0')}`;
}

/** The time in Nepal, as 2026-12-19 08:15. */
export function nepalClock(at: Date): string {
  const day = nepalDay(at);
  const minutes = Math.floor((at.getTime() - (nepalDayStart(day) as Date).getTime()) / 60_000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${day} ${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/** The mark at the start tells Excel that this is UTF-8, for names in Nepali. */
export function csvFile(lines: string[]): string {
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
