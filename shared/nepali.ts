/** Numbers and money in Nepali text. */

import { PAISA_PER_RUPEE } from './money.js';

export function nepaliDigits(text: string): string {
  return text.replace(/\d/g, (digit) => '०१२३४५६७८९'[Number(digit)]);
}

/** Rs 1,23,456.50 as रु. १,२३,४५६.५०. Paisa are shown only when there are some. */
export function nepaliRupees(paisa: number): string {
  const rupees = String(Math.floor(paisa / PAISA_PER_RUPEE));
  const rest = paisa % PAISA_PER_RUPEE;
  // The last three digits, then pairs: the way Nepal groups thousands, lakhs and crores.
  const grouped = rupees.replace(/(\d)(?=(\d\d)+\d$)/g, '$1,');
  const decimals = rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`;
  return `रु. ${nepaliDigits(grouped + decimals)}`;
}

/** One sentence about a day, from figures already worked out. `when` is like आज. */
export function briefingText(
  when: string,
  figures: { trips: number; earningsPaisa: number; driverPaisa: number },
): string {
  const trips = nepaliDigits(String(figures.trips));
  const earnings = nepaliRupees(figures.earningsPaisa);
  const driver = nepaliRupees(figures.driverPaisa);
  return `${when} ${trips} ट्रिप भयो, कुल आम्दानी ${earnings}, चालक हिस्सा ${driver}`;
}
