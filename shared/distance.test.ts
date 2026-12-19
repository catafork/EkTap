import { describe, expect, it } from 'vitest';
import type { GpsFix } from './distance.js';
import {
  MAX_FIX_ACCURACY_METRES,
  STRAIGHT_LINE_ROAD_FACTOR,
  addFix,
  isImpossibleMove,
  metresAlongRoute,
  newOdometer,
  roundCoordinate,
  straightLineMetres,
  tripDistanceMetres,
} from './distance.js';
import { NOW } from './testCards.js';

/** A degree of latitude is about this many metres anywhere on the globe. */
const METRES_PER_DEGREE_LATITUDE = 111_194.9;

function fix(overrides: Partial<GpsFix> = {}): GpsFix {
  return { lat: 0, lng: 0, accuracyMetres: 5, atEpochSeconds: NOW, ...overrides };
}

describe('roundCoordinate', () => {
  it('keeps five decimal places', () => {
    expect(roundCoordinate(27.717245678)).toBe(27.71725);
    expect(roundCoordinate(-85.312344999)).toBe(-85.31234);
    expect(roundCoordinate(27.7172)).toBe(27.7172);
  });
});

describe('straightLineMetres', () => {
  it('is zero for the same point', () => {
    expect(straightLineMetres({ lat: 27.7172, lng: 85.324 }, { lat: 27.7172, lng: 85.324 })).toBe(0);
  });

  it('measures a degree of latitude', () => {
    const metres = straightLineMetres({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(metres).toBeCloseTo(METRES_PER_DEGREE_LATITUDE, 0);
  });

  it('measures a degree of longitude at the equator', () => {
    const metres = straightLineMetres({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
    expect(metres).toBeCloseTo(METRES_PER_DEGREE_LATITUDE, 0);
  });

  it('is symmetric', () => {
    const a = { lat: 27.7172, lng: 85.324 };
    const b = { lat: 27.671, lng: 85.4298 };
    expect(straightLineMetres(a, b)).toBeCloseTo(straightLineMetres(b, a), 6);
  });
});

describe('addFix', () => {
  it('starts at zero with no anchor', () => {
    expect(newOdometer()).toEqual({ metres: 0, lastFix: null });
  });

  it('takes the first trusted fix as the anchor without adding distance', () => {
    const odometer = addFix(newOdometer(), fix());
    expect(odometer.metres).toBe(0);
    expect(odometer.lastFix).not.toBeNull();
  });

  it('adds the gap between consecutive fixes', () => {
    let odometer = addFix(newOdometer(), fix());
    odometer = addFix(odometer, fix({ lat: 0.001, atEpochSeconds: NOW + 20 }));
    expect(odometer.metres).toBe(111);
  });

  it('accumulates over several fixes', () => {
    let odometer = newOdometer();
    for (let step = 0; step <= 4; step += 1) {
      odometer = addFix(
        odometer,
        fix({ lat: step * 0.001, atEpochSeconds: NOW + step * 20 }),
      );
    }
    // The running total is rounded at each fix, so this is 444 and not the
    // 445 that rounding only once would give. Four segments of 111.19 m.
    expect(odometer.metres).toBe(444);
  });

  it('drops a fix that is too inaccurate, anchor and all', () => {
    const anchored = addFix(newOdometer(), fix());
    const after = addFix(
      anchored,
      fix({
        lat: 0.001,
        accuracyMetres: MAX_FIX_ACCURACY_METRES + 1,
        atEpochSeconds: NOW + 20,
      }),
    );
    expect(after).toBe(anchored);
  });

  it('accepts a fix exactly at the accuracy limit', () => {
    const anchored = addFix(newOdometer(), fix());
    const after = addFix(
      anchored,
      fix({
        lat: 0.001,
        accuracyMetres: MAX_FIX_ACCURACY_METRES,
        atEpochSeconds: NOW + 20,
      }),
    );
    expect(after.metres).toBe(111);
  });

  it('ignores the first fix too when it is inaccurate', () => {
    const odometer = addFix(newOdometer(), fix({ accuracyMetres: 500 }));
    expect(odometer).toEqual({ metres: 0, lastFix: null });
  });

  it('adds no distance for an impossible jump but re-anchors', () => {
    const anchored = addFix(newOdometer(), fix());
    // A whole degree of latitude in ten seconds is about 11 km/s.
    const after = addFix(anchored, fix({ lat: 1, atEpochSeconds: NOW + 10 }));
    expect(after.metres).toBe(0);
    expect(after.lastFix?.lat).toBe(1);
  });

  it('ignores fixes that arrive out of order', () => {
    const anchored = addFix(newOdometer(), fix({ atEpochSeconds: NOW + 100 }));
    const after = addFix(anchored, fix({ lat: 0.001, atEpochSeconds: NOW }));
    expect(after).toBe(anchored);
  });

  it('ignores a fix with the same timestamp', () => {
    const anchored = addFix(newOdometer(), fix());
    expect(addFix(anchored, fix({ lat: 0.001 }))).toBe(anchored);
  });

  it('only ever reports whole metres', () => {
    let odometer = newOdometer();
    for (let step = 0; step <= 10; step += 1) {
      odometer = addFix(
        odometer,
        fix({ lat: step * 0.0003, atEpochSeconds: NOW + step * 10 }),
      );
      expect(Number.isInteger(odometer.metres)).toBe(true);
    }
  });
});

describe('tripDistanceMetres', () => {
  const taps = {
    tapInPoint: { lat: 0, lng: 0 },
    tapOutPoint: { lat: 0.05, lng: 0 },
  };

  it('uses the odometer when it moved forward', () => {
    expect(
      tripDistanceMetres({ ...taps, odometerAtTapIn: 1_000, odometerAtTapOut: 9_400 }),
    ).toBe(8_400);
  });

  it('falls back to the straight line times the road factor', () => {
    const straight = straightLineMetres(taps.tapInPoint, taps.tapOutPoint);
    const expected = Math.round(straight * STRAIGHT_LINE_ROAD_FACTOR);
    expect(
      tripDistanceMetres({ ...taps, odometerAtTapIn: 5_000, odometerAtTapOut: 5_000 }),
    ).toBe(expected);
    expect(
      tripDistanceMetres({ ...taps, odometerAtTapIn: 5_000, odometerAtTapOut: 4_000 }),
    ).toBe(expected);
    expect(expected).toBeGreaterThan(Math.round(straight));
  });

  it('is zero when the odometer did not move and both taps are in one place', () => {
    expect(
      tripDistanceMetres({
        tapInPoint: { lat: 27.7172, lng: 85.324 },
        tapOutPoint: { lat: 27.7172, lng: 85.324 },
        odometerAtTapIn: 500,
        odometerAtTapOut: 500,
      }),
    ).toBe(0);
  });
});

describe('isImpossibleMove', () => {
  const kathmandu = { lat: 27.7, lng: 85.32 };
  const biratnagar = { lat: 26.45, lng: 87.27 };

  it('notices a card in two cities at once, and allows a bus or a plane', () => {
    expect(isImpossibleMove(kathmandu, biratnagar, 0)).toBe(true);
    expect(isImpossibleMove(kathmandu, biratnagar, 30 * 60)).toBe(true);
    expect(isImpossibleMove(kathmandu, biratnagar, 3 * 60 * 60)).toBe(false);
  });

  it('says nothing about taps near each other', () => {
    expect(isImpossibleMove(kathmandu, { lat: 27.71, lng: 85.33 }, 0)).toBe(false);
  });
});

describe('metresAlongRoute', () => {
  it('adds up the lines between stops, and goes on from a distance that is known', () => {
    const stop = (lat: number, manualMetres: number | null = null) => ({ lat, lng: 87, manualMetres });
    expect(metresAlongRoute([stop(26), stop(26.01), stop(26.02)])).toEqual([0, 1112, 2224]);
    expect(metresAlongRoute([stop(26), stop(26.01, 1500), stop(26.02)])).toEqual([0, 1500, 2612]);
    expect(metresAlongRoute([])).toEqual([]);
  });
});
