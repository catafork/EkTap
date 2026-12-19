/** How one fare is shared between a vehicle's owner and its driver. */

export type SplitRule = {
  /** The driver gets the rest of 100. */
  readonly ownerPercent: number;
  /** Taken from a vehicle's first fares of the day, before anything is shared. */
  readonly dailyFuelPaisa: number;
};

export type FareSplit = {
  /** The part of ownerPaisa that is for fuel. */
  readonly fuelPaisa: number;
  readonly ownerPaisa: number;
  readonly driverPaisa: number;
};

/**
 * Share a fare. Until the day's fuel is covered the owner, who buys it, gets all
 * of it. What is left is shared by percentage, and a paisa that does not divide
 * goes to the owner, so the two always add up to the fare.
 */
export function splitFare(
  farePaisa: number,
  rule: SplitRule,
  fuelTakenTodayPaisa: number,
): FareSplit {
  const fuelLeft = Math.max(0, rule.dailyFuelPaisa - fuelTakenTodayPaisa);
  const fuelPaisa = Math.min(farePaisa, fuelLeft);
  const driverPaisa = Math.floor(((farePaisa - fuelPaisa) * (100 - rule.ownerPercent)) / 100);
  return { fuelPaisa, ownerPaisa: farePaisa - driverPaisa, driverPaisa };
}
