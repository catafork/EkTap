import { describe, expect, it } from 'vitest';
import { splitFare } from './split.js';

const rule = (ownerPercent: number, dailyFuelPaisa = 0) => ({ ownerPercent, dailyFuelPaisa });

describe('splitFare', () => {
  it('shares by percentage, and gives the owner the odd paisa', () => {
    expect(splitFare(2400, rule(70), 0)).toEqual({ fuelPaisa: 0, ownerPaisa: 1680, driverPaisa: 720 });
    expect(splitFare(101, rule(67), 0)).toEqual({ fuelPaisa: 0, ownerPaisa: 68, driverPaisa: 33 });
    expect(splitFare(1, rule(1), 0)).toEqual({ fuelPaisa: 0, ownerPaisa: 1, driverPaisa: 0 });
    expect(splitFare(2400, rule(0), 0).driverPaisa).toBe(2400);
    expect(splitFare(2400, rule(100), 0).driverPaisa).toBe(0);
  });

  it('takes fuel first, up to the amount for the day', () => {
    const fuel = rule(50, 5000);
    expect(splitFare(3000, fuel, 0)).toEqual({ fuelPaisa: 3000, ownerPaisa: 3000, driverPaisa: 0 });
    expect(splitFare(3000, fuel, 3000)).toEqual({ fuelPaisa: 2000, ownerPaisa: 2500, driverPaisa: 500 });
    expect(splitFare(3000, fuel, 5000)).toEqual({ fuelPaisa: 0, ownerPaisa: 1500, driverPaisa: 1500 });
    // A rule changed at noon can ask for less than was already taken.
    expect(splitFare(3000, fuel, 9000).fuelPaisa).toBe(0);
  });

  it('always adds up to the fare', () => {
    for (let fare = 0; fare < 300; fare += 7) {
      for (const percent of [0, 1, 33, 50, 99, 100]) {
        const { ownerPaisa, driverPaisa } = splitFare(fare, rule(percent, 100), 40);
        expect(ownerPaisa + driverPaisa).toBe(fare);
        expect(Math.min(ownerPaisa, driverPaisa)).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
