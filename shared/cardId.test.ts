import { describe, expect, it } from 'vitest';
import { isCardId, normaliseCardId } from './cardId.js';

describe('normaliseCardId', () => {
  it('drops separators and uppercases', () => {
    expect(normaliseCardId('04:a2:2b:1c:5d:80:01')).toBe('04A22B1C5D8001');
    expect(normaliseCardId(' 04 a2-2b 1c ')).toBe('04A22B1C');
    expect(normaliseCardId('04A22B1C')).toBe('04A22B1C');
  });
});

describe('isCardId', () => {
  it('accepts 4 to 10 whole bytes of uppercase hex only', () => {
    expect(['04A22B1C', '04A22B1C5D8001', '04A22B1C5D800102FF00'].every(isCardId)).toBe(true);
    for (const bad of ['', '04A22B', '04A22B1C5', '04a22b1c', '04A22B1G', '04:A2:2B:1C', '0'.repeat(22)]) {
      expect(isCardId(bad), bad).toBe(false);
    }
  });
});
