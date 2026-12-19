import { describe, expect, it } from 'vitest';
import type { FareTable } from './fares.js';
import {
  FARE_TABLES,
  KATHMANDU_VALLEY_DIESEL_PETROL,
  TIER_DISCOUNT_PERCENT,
  baseFarePaisa,
  discountedFarePaisa,
  fareTableFor,
  findFareTable,
  groupFarePaisa,
  maxBaseFarePaisa,
  maxGroupFarePaisa,
  passengerFarePaisa,
} from './fares.js';
import { rupeesToPaisa } from './money.js';
import { TIERS } from './cardRecord.js';

const table = KATHMANDU_VALLEY_DIESEL_PETROL;

describe('the seeded Kathmandu Valley table', () => {
  it('holds the slabs from the brief, in paisa', () => {
    expect(table.slabs.map((slab) => [slab.upToKm, slab.farePaisa])).toEqual([
      [5, 2400],
      [10, 3300],
      [15, 3900],
      [20, 4400],
    ]);
    expect(table.aboveTopSlabPaisa).toBe(5000);
  });

  it('has slabs in ascending order', () => {
    const kms = table.slabs.map((slab) => slab.upToKm);
    expect([...kms].sort((a, b) => a - b)).toEqual(kms);
  });
});

describe('baseFarePaisa', () => {
  it('charges each slab up to and including its upper bound', () => {
    expect(baseFarePaisa(table, 0)).toBe(2400);
    expect(baseFarePaisa(table, 4_999)).toBe(2400);
    expect(baseFarePaisa(table, 5_000)).toBe(2400);
    expect(baseFarePaisa(table, 5_001)).toBe(3300);
    expect(baseFarePaisa(table, 10_000)).toBe(3300);
    expect(baseFarePaisa(table, 10_001)).toBe(3900);
    expect(baseFarePaisa(table, 15_000)).toBe(3900);
    expect(baseFarePaisa(table, 15_001)).toBe(4400);
    expect(baseFarePaisa(table, 20_000)).toBe(4400);
  });

  it('charges the flat fare beyond the last slab', () => {
    expect(baseFarePaisa(table, 20_001)).toBe(5000);
    expect(baseFarePaisa(table, 100_000)).toBe(5000);
  });

  it('rejects a negative distance', () => {
    expect(() => baseFarePaisa(table, -1)).toThrow(/zero or more/);
  });

  it('takes the dearest slab when it is not the one beyond the table', () => {
    const capped: FareTable = {
      ...table,
      slabs: [
        { upToKm: 5, farePaisa: 2400 },
        { upToKm: 20, farePaisa: 7000 },
      ],
      aboveTopSlabPaisa: 5000,
    };
    expect(maxBaseFarePaisa(capped)).toBe(7000);
  });

  it('never exceeds maxBaseFarePaisa', () => {
    expect(maxBaseFarePaisa(table)).toBe(5000);
    for (let metres = 0; metres <= 60_000; metres += 500) {
      expect(baseFarePaisa(table, metres)).toBeLessThanOrEqual(maxBaseFarePaisa(table));
    }
  });
});

describe('discounts', () => {
  it('applies the rates from the brief', () => {
    expect(TIER_DISCOUNT_PERCENT).toEqual({
      REGULAR: 0,
      STUDENT: 45,
      SENIOR: 50,
      TOURIST: 0,
    });
  });

  it('rounds the discounted fare to a whole rupee', () => {
    // Rs 33 at 45% off is Rs 18.15, which is Rs 18.
    expect(discountedFarePaisa(3300, 'STUDENT')).toBe(1800);
    // Rs 33 at 50% off is Rs 16.50, which rounds up to Rs 17.
    expect(discountedFarePaisa(3300, 'SENIOR')).toBe(1700);
    // Rs 50 at 45% off is Rs 27.50, which rounds up to Rs 28.
    expect(discountedFarePaisa(5000, 'STUDENT')).toBe(2800);
    expect(discountedFarePaisa(5000, 'SENIOR')).toBe(2500);
  });

  it('charges REGULAR and TOURIST the undiscounted fare', () => {
    expect(passengerFarePaisa(table, 'REGULAR', 7_000)).toBe(3300);
    expect(passengerFarePaisa(table, 'TOURIST', 7_000)).toBe(3300);
  });

  it('always returns whole rupees for every tier and slab', () => {
    for (const tier of TIERS) {
      for (let metres = 0; metres <= 30_000; metres += 250) {
        expect(passengerFarePaisa(table, tier, metres) % 100).toBe(0);
      }
    }
  });

  it('never charges a discounted tier more than REGULAR', () => {
    for (const tier of TIERS) {
      for (let metres = 0; metres <= 30_000; metres += 250) {
        expect(passengerFarePaisa(table, tier, metres)).toBeLessThanOrEqual(
          passengerFarePaisa(table, 'REGULAR', metres),
        );
      }
    }
  });
});

describe('groupFarePaisa', () => {
  it('charges the holder their tier and everyone else the regular fare', () => {
    // 10 km: student Rs 18, regular Rs 33.
    expect(groupFarePaisa(table, 'STUDENT', 10_000, 1)).toBe(1800);
    expect(groupFarePaisa(table, 'STUDENT', 10_000, 2)).toBe(1800 + 3300);
    expect(groupFarePaisa(table, 'STUDENT', 10_000, 3)).toBe(1800 + 3300 * 2);
    expect(groupFarePaisa(table, 'SENIOR', 10_000, 3)).toBe(1700 + 3300 * 2);
    expect(groupFarePaisa(table, 'REGULAR', 10_000, 3)).toBe(3300 * 3);
  });

  it('rejects a group size below one or not whole', () => {
    expect(() => groupFarePaisa(table, 'REGULAR', 1_000, 0)).toThrow(/1 or more/);
    expect(() => groupFarePaisa(table, 'REGULAR', 1_000, 2.5)).toThrow(/whole number/);
  });
});

describe('maxGroupFarePaisa', () => {
  it('is the dearest slab for the whole group', () => {
    expect(maxGroupFarePaisa(table, 'REGULAR', 1)).toBe(5000);
    expect(maxGroupFarePaisa(table, 'STUDENT', 1)).toBe(2800);
    expect(maxGroupFarePaisa(table, 'SENIOR', 2)).toBe(2500 + 5000);
    expect(maxGroupFarePaisa(table, 'STUDENT', 3)).toBe(2800 + 5000 * 2);
  });

  it('is never less than the fare for any distance, so a hold always covers it', () => {
    for (const tier of TIERS) {
      for (let groupSize = 1; groupSize <= 5; groupSize += 1) {
        const hold = maxGroupFarePaisa(table, tier, groupSize);
        for (let metres = 0; metres <= 60_000; metres += 500) {
          expect(groupFarePaisa(table, tier, metres, groupSize)).toBeLessThanOrEqual(hold);
        }
      }
    }
  });
});

describe('findFareTable', () => {
  it('answers null for a date or region with no fares', () => {
    expect(findFareTable('KATHMANDU_VALLEY', Date.UTC(2020, 0, 1) / 1000, FARE_TABLES)).toBeNull();
    expect(findFareTable('POKHARA', Date.UTC(2026, 0, 1) / 1000, FARE_TABLES)).toBeNull();
  });
});

describe('fareTableFor', () => {
  const older: FareTable = { ...table, effectiveFrom: Date.UTC(2024, 0, 1) / 1000 };
  const newer: FareTable = {
    ...table,
    effectiveFrom: Date.UTC(2026, 0, 1) / 1000,
    aboveTopSlabPaisa: rupeesToPaisa(60),
  };

  it('finds the seeded table', () => {
    expect(fareTableFor('KATHMANDU_VALLEY', Date.UTC(2026, 5, 1) / 1000, FARE_TABLES)).toBe(table);
    expect(FARE_TABLES).toContain(table);
  });

  it('picks the most recent table already in force', () => {
    const tables = [older, newer, table];
    expect(fareTableFor('KATHMANDU_VALLEY', Date.UTC(2024, 6, 1) / 1000, tables)).toBe(older);
    expect(fareTableFor('KATHMANDU_VALLEY', Date.UTC(2025, 6, 1) / 1000, tables)).toBe(table);
    expect(fareTableFor('KATHMANDU_VALLEY', Date.UTC(2026, 6, 1) / 1000, tables)).toBe(newer);
  });

  it('throws when no table is in force yet', () => {
    expect(() => fareTableFor('KATHMANDU_VALLEY', Date.UTC(2020, 0, 1) / 1000, FARE_TABLES)).toThrow(
      /no fare table/,
    );
  });

  it('throws for an unknown region', () => {
    expect(() => fareTableFor('POKHARA', Date.UTC(2026, 0, 1) / 1000, FARE_TABLES)).toThrow(/POKHARA/);
  });
});
