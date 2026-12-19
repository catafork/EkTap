import { describe, expect, it } from 'vitest';
import { LAB_PAYLOAD_BYTES, buildLabPayload, utf8ByteLength } from './labPayload';

describe('utf8ByteLength', () => {
  it('counts ascii as one byte each', () => {
    expect(utf8ByteLength('abc')).toBe(3);
  });

  it('counts multi-byte code points', () => {
    expect(utf8ByteLength('\u00e9')).toBe(2);
    expect(utf8ByteLength('\u0915')).toBe(3);
    expect(utf8ByteLength('\u{1f600}')).toBe(4);
  });
});

describe('buildLabPayload', () => {
  it('is exactly LAB_PAYLOAD_BYTES bytes', () => {
    expect(utf8ByteLength(buildLabPayload('a'))).toBe(LAB_PAYLOAD_BYTES);
    expect(utf8ByteLength(buildLabPayload('seed-42-1766000000000'))).toBe(LAB_PAYLOAD_BYTES);
  });

  it('stays exact when the seed needs JSON escaping', () => {
    expect(utf8ByteLength(buildLabPayload('a"b\\c'))).toBe(LAB_PAYLOAD_BYTES);
  });

  it('stays exact when the seed is multi-byte', () => {
    expect(utf8ByteLength(buildLabPayload('\u0915\u{1f600}'))).toBe(LAB_PAYLOAD_BYTES);
  });

  it('is deterministic for the same seed', () => {
    expect(buildLabPayload('same')).toBe(buildLabPayload('same'));
  });

  it('differs for a different seed', () => {
    expect(buildLabPayload('one')).not.toBe(buildLabPayload('two'));
  });

  it('round trips through JSON with the seed intact', () => {
    const parsed: unknown = JSON.parse(buildLabPayload('round-trip'));
    expect((parsed as { seed: string }).seed).toBe('round-trip');
  });

  it('throws when the seed leaves no room for padding', () => {
    expect(() => buildLabPayload('s'.repeat(LAB_PAYLOAD_BYTES))).toThrow(/too long/);
  });
});
