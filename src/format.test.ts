import { describe, expect, it } from 'vitest';
import { cardNumber, count, endOfDay, lastDay, paisaFrom, regionName, rupees } from './format';

describe('money', () => {
  it('is shown in rupees, with paisa only when there are any', () => {
    expect(rupees(0)).toBe('Rs 0');
    expect(rupees(2400)).toBe('Rs 24');
    expect(rupees(1680)).toBe('Rs 16.80');
    expect(rupees(12_345_650)).toBe('Rs 1,23,456.50');
    expect(rupees(-58_100)).toBe('-Rs 581');
  });

  it('is sent in whole paisa', () => {
    expect(paisaFrom('24')).toBe(2400);
    expect(paisaFrom('0.1')).toBe(10);
  });
});

describe('an expiry date', () => {
  it('lasts to the end of the chosen day in Nepal, and is shown as that day', () => {
    expect(endOfDay('2027-12-31')).toBe('2027-12-31T18:15:00.000Z');
    expect(lastDay(endOfDay('2027-12-31'))).toBe('31 Dec 2027');
  });
});

describe('words', () => {
  it('read well', () => {
    expect(cardNumber('04AB12CD34EF80')).toBe('04AB 12CD 34EF 80');
    expect(regionName('KATHMANDU_VALLEY')).toBe('Kathmandu Valley');
    expect([count(1, 'trip'), count(0, 'trip')]).toEqual(['1 trip', '0 trips']);
  });
});
