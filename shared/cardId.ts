/**
 * Card ids as every part of EkTap stores them: uppercase hex, no separators.
 * NFC tools also print them as 04:a2:2b:..., so input is normalised first.
 */

/** Tags have ids of 4 to 10 bytes. */
const CARD_ID = /^(?:[0-9A-F]{2}){4,10}$/;

export function normaliseCardId(input: string): string {
  return input.replace(/[:\s-]/g, '').toUpperCase();
}

/** True for an id that is already normalised and could be a real tag's. */
export function isCardId(id: string): boolean {
  return CARD_ID.test(id);
}
