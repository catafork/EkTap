import { describe, expect, it } from 'vitest';
import {
  KOSHI_PASSENGER_ROUTES,
  koshiStatutoryFarePaisa,
} from './koshiSnapshot.js';

describe('koshiSnapshot', () => {
  it('contains all 63 official 2083/03/23 routes within 1 rupee of the 2 percent reduction', () => {
    expect(KOSHI_PASSENGER_ROUTES).toHaveLength(63);
    for (const route of KOSHI_PASSENGER_ROUTES) {
      expect(route.source).toBe('KOSHI');
      expect(route.distanceMetres).toBeGreaterThan(0);
      expect(route.normalFarePaisa).toBeGreaterThan(0);
      const expectedReduced = (route.oldFarePaisa * 98) / 100;
      expect(Math.abs(route.normalFarePaisa - expectedReduced), route.route).toBeLessThanOrEqual(
        100,
      );
      expect(route.deluxeFarePaisa).toBeGreaterThan(route.normalFarePaisa);
    }
  });

  it('includes key Biratnagar and Kakadbhitta routes accurately', () => {
    const brtDharan = KOSHI_PASSENGER_ROUTES.find(
      (r) => r.origin === 'Biratnagar' && r.destination === 'Dharan',
    );
    expect(brtDharan?.distanceMetres).toBe(41_000);
    expect(brtDharan?.normalFarePaisa).toBe(14_900);

    const kakarBrt = KOSHI_PASSENGER_ROUTES.find(
      (r) => r.origin === 'Kakadbhitta' && r.destination === 'Biratnagar',
    );
    expect(kakarBrt?.distanceMetres).toBe(116_000);
    expect(kakarBrt?.normalFarePaisa).toBe(42_100);
  });

  it('calculates statutory Koshi per-km fares in integer paisa', () => {
    const local = koshiStatutoryFarePaisa(24_000, 'TERAI', 'NORMAL');
    expect(local.rateTenThousandths).toBe(37_120);
    expect(local.farePaisa).toBe(8_900);

    const localDeluxe = koshiStatutoryFarePaisa(24_000, 'TERAI', 'DELUXE');
    expect(localDeluxe.farePaisa).toBe(10_700);

    const medium = koshiStatutoryFarePaisa(100_000, 'TERAI', 'NORMAL');
    expect(medium.rateTenThousandths).toBe(36_117);
    expect(medium.farePaisa).toBe(36_100);

    const long = koshiStatutoryFarePaisa(300_000, 'TERAI', 'NORMAL');
    expect(long.rateTenThousandths).toBe(35_327);
    expect(long.farePaisa).toBe(106_000);

    const hilly = koshiStatutoryFarePaisa(50_000, 'HILLY', 'NORMAL');
    expect(hilly.rateTenThousandths).toBe(57_835);
    expect(hilly.farePaisa).toBe(28_900);
  });
});
