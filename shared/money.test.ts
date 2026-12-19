import { describe, expect, it } from 'vitest';
import { PAISA_PER_RUPEE, roundToNearestRupee, rupeesToPaisa } from './money.js';

describe('rupeesToPaisa', () => {
  it('converts whole rupees', () => {
    expect(rupeesToPaisa(24)).toBe(2400);
    expect(rupeesToPaisa(0)).toBe(0);
    expect(rupeesToPaisa(2000)).toBe(200_000);
  });

  it('returns whole paisa for rupees with decimals', () => {
    expect(rupeesToPaisa(18.15)).toBe(1815);
    expect(Number.isInteger(rupeesToPaisa(33.333))).toBe(true);
  });
});

describe('roundToNearestRupee', () => {
  it('leaves whole rupees alone', () => {
    expect(roundToNearestRupee(2400)).toBe(2400);
    expect(roundToNearestRupee(0)).toBe(0);
  });

  it('rounds down below half a rupee', () => {
    expect(roundToNearestRupee(1815)).toBe(1800);
    expect(roundToNearestRupee(1849)).toBe(1800);
  });

  it('rounds exact halves up', () => {
    expect(roundToNearestRupee(1650)).toBe(1700);
    expect(roundToNearestRupee(2750)).toBe(2800);
  });

  it('always returns a whole number of rupees', () => {
    for (let paisa = 0; paisa < 500; paisa += 7) {
      expect(roundToNearestRupee(paisa) % PAISA_PER_RUPEE).toBe(0);
    }
  });
});
