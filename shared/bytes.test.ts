import { describe, expect, it } from 'vitest';
import { utf8ByteLength } from './bytes.js';

describe('utf8ByteLength', () => {
  it('counts ascii as one byte each', () => {
    expect(utf8ByteLength('abc')).toBe(3);
  });

  it('is zero for the empty string', () => {
    expect(utf8ByteLength('')).toBe(0);
  });

  it('counts multi-byte code points', () => {
    expect(utf8ByteLength('\u00e9')).toBe(2);
    expect(utf8ByteLength('\u0915')).toBe(3);
    expect(utf8ByteLength('\u{1f600}')).toBe(4);
  });

  it('agrees with TextEncoder', () => {
    const samples = ['', 'a', 'Rs 24', '\u0928\u092e\u0938\u094d\u0924\u0947', '\u{1f68c}\u{1f4b3}'];
    for (const sample of samples) {
      expect(utf8ByteLength(sample)).toBe(new TextEncoder().encode(sample).byteLength);
    }
  });
});
