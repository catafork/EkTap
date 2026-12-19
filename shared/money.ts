/**
 * Money is integer paisa everywhere. These are the only two conversions
 * allowed, and both return paisa.
 */

export const PAISA_PER_RUPEE = 100;

/** Rupees as written in a fare notice, converted to integer paisa. */
export function rupeesToPaisa(rupees: number): number {
  return Math.round(rupees * PAISA_PER_RUPEE);
}

/**
 * Round a paisa amount to the nearest whole rupee. Exact halves round up,
 * so 1850 paisa (Rs 18.50) becomes 1900 paisa (Rs 19).
 */
export function roundToNearestRupee(paisa: number): number {
  return Math.round(paisa / PAISA_PER_RUPEE) * PAISA_PER_RUPEE;
}
