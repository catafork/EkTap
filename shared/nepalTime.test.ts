import { describe, expect, it } from 'vitest';
import { addDays, nepalDay, nepalDayStart } from './nepalTime.js';

describe('nepalDay', () => {
  it('changes at midnight in Nepal, which is 18:15 UTC', () => {
    expect(nepalDay(new Date('2026-12-18T18:14:59.999Z'))).toBe('2026-12-18');
    expect(nepalDay(new Date('2026-12-18T18:15:00.000Z'))).toBe('2026-12-19');
  });
});

describe('nepalDayStart', () => {
  it('is the first moment of that day', () => {
    expect(nepalDayStart('2026-12-19')).toEqual(new Date('2026-12-18T18:15:00.000Z'));
  });

  it('refuses what is not a date', () => {
    for (const bad of ['', 'today', '2026-12', '2026-13-01', '2026-02-30', '2026-12-19T00:00']) {
      expect(nepalDayStart(bad), bad).toBeNull();
    }
  });
});

describe('addDays', () => {
  it('crosses months and years, both ways', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
});
