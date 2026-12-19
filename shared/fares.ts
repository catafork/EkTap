/**
 * Fare slabs as data, per region, each version with the date it takes effect.
 * All amounts are integer paisa.
 */

import type { Tier } from './cardRecord.js';
import { roundToNearestRupee, rupeesToPaisa } from './money.js';
import type { EpochSeconds } from './cardRecord.js';

export type FareSlab = {
  /** Upper bound of this slab in kilometres, inclusive. */
  readonly upToKm: number;
  readonly farePaisa: number;
};

export type FareTable = {
  readonly region: string;
  readonly effectiveFrom: EpochSeconds;
  /** Ascending by upToKm. */
  readonly slabs: readonly FareSlab[];
  /** Flat fare beyond the last slab. */
  readonly aboveTopSlabPaisa: number;
};

/** Percentage off the base fare. An expired tier is charged as REGULAR. */
export const TIER_DISCOUNT_PERCENT: Record<Tier, number> = {
  REGULAR: 0,
  STUDENT: 45,
  SENIOR: 50,
  TOURIST: 0,
};

/**
 * Kathmandu Valley, diesel and petrol buses.
 *
 * TODO: confirm these slabs and the effective date against the current
 * Department of Transport Management notice. They were seeded from the brief
 * and have not been checked against the gazette.
 */
export const KATHMANDU_VALLEY_DIESEL_PETROL: FareTable = {
  region: 'KATHMANDU_VALLEY',
  effectiveFrom: Date.UTC(2025, 0, 1) / 1000,
  slabs: [
    { upToKm: 5, farePaisa: rupeesToPaisa(24) },
    { upToKm: 10, farePaisa: rupeesToPaisa(33) },
    { upToKm: 15, farePaisa: rupeesToPaisa(39) },
    { upToKm: 20, farePaisa: rupeesToPaisa(44) },
  ],
  aboveTopSlabPaisa: rupeesToPaisa(50),
};

/**
 * What a new database starts with. The server charges from its fare_tables
 * table, which an admin can add to, and never from here.
 */
export const FARE_TABLES: readonly FareTable[] = [KATHMANDU_VALLEY_DIESEL_PETROL];

/** The table in force for a region at a given time, or null when none covers it. */
export function findFareTable(
  region: string,
  atEpochSeconds: EpochSeconds,
  tables: readonly FareTable[],
): FareTable | null {
  let chosen: FareTable | null = null;
  for (const table of tables) {
    if (table.region !== region) continue;
    if (table.effectiveFrom > atEpochSeconds) continue;
    if (chosen === null || table.effectiveFrom > chosen.effectiveFrom) chosen = table;
  }
  return chosen;
}

/** As findFareTable, for a time that must be covered. */
export function fareTableFor(
  region: string,
  atEpochSeconds: EpochSeconds,
  tables: readonly FareTable[],
): FareTable {
  const table = findFareTable(region, atEpochSeconds, tables);
  if (table === null) {
    throw new Error(`no fare table in force for ${region} at ${atEpochSeconds}`);
  }
  return table;
}

/** Undiscounted fare for one passenger travelling this distance. */
export function baseFarePaisa(table: FareTable, distanceMetres: number): number {
  if (!Number.isFinite(distanceMetres) || distanceMetres < 0) {
    throw new Error(`distance must be zero or more metres, got ${distanceMetres}`);
  }
  const km = distanceMetres / 1000;
  for (const slab of table.slabs) {
    if (km <= slab.upToKm) return slab.farePaisa;
  }
  return table.aboveTopSlabPaisa;
}

/** The dearest base fare in a table, which is what a tap-in holds. */
export function maxBaseFarePaisa(table: FareTable): number {
  let max = table.aboveTopSlabPaisa;
  for (const slab of table.slabs) {
    if (slab.farePaisa > max) max = slab.farePaisa;
  }
  return max;
}

/** Apply a tier's discount and round to the nearest whole rupee. */
export function discountedFarePaisa(basePaisa: number, tier: Tier): number {
  const percentPaid = 100 - TIER_DISCOUNT_PERCENT[tier];
  return roundToNearestRupee(Math.round((basePaisa * percentPaid) / 100));
}

export function passengerFarePaisa(
  table: FareTable,
  tier: Tier,
  distanceMetres: number,
): number {
  return discountedFarePaisa(baseFarePaisa(table, distanceMetres), tier);
}

function requireGroupSize(groupSize: number): void {
  if (!Number.isSafeInteger(groupSize) || groupSize < 1) {
    throw new Error(`group size must be a whole number of 1 or more, got ${groupSize}`);
  }
}

/**
 * Total for everyone travelling on one card. The holder is charged at their own
 * tier; every other passenger is charged the regular fare.
 *
 * Each passenger's fare is rounded to a whole rupee before they are added up.
 */
export function groupFarePaisa(
  table: FareTable,
  holderTier: Tier,
  distanceMetres: number,
  groupSize: number,
): number {
  requireGroupSize(groupSize);
  const holder = passengerFarePaisa(table, holderTier, distanceMetres);
  const others = passengerFarePaisa(table, 'REGULAR', distanceMetres) * (groupSize - 1);
  return holder + others;
}

/** The most a group could be charged, which tap-in deducts as a hold. */
export function maxGroupFarePaisa(
  table: FareTable,
  holderTier: Tier,
  groupSize: number,
): number {
  requireGroupSize(groupSize);
  const base = maxBaseFarePaisa(table);
  const holder = discountedFarePaisa(base, holderTier);
  const others = discountedFarePaisa(base, 'REGULAR') * (groupSize - 1);
  return holder + others;
}
