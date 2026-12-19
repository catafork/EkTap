import { describe, expect, it } from 'vitest';
import { fromBase64Url, isBase64Url, toBase64Url } from './base64url.js';

describe('base64url', () => {
  it('encodes without padding and without + or /', () => {
    const encoded = toBase64Url(new Uint8Array([251, 255, 190, 255]));
    expect(encoded).not.toContain('=');
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    expect(encoded).toBe('-_--_w');
  });

  it('round trips every byte value', () => {
    const bytes = new Uint8Array(256);
    for (let index = 0; index < 256; index += 1) bytes[index] = index;
    expect([...fromBase64Url(toBase64Url(bytes))]).toEqual([...bytes]);
  });

  it('round trips lengths that need each amount of padding', () => {
    for (const length of [0, 1, 2, 3, 4, 63, 64, 65, 86]) {
      const bytes = new Uint8Array(length).fill(7);
      expect(fromBase64Url(toBase64Url(bytes)).byteLength).toBe(length);
    }
  });

  it('encodes a 64-byte signature as 86 characters', () => {
    expect(toBase64Url(new Uint8Array(64)).length).toBe(86);
  });

  it('rejects characters outside the alphabet', () => {
    expect(() => fromBase64Url('abc+def')).toThrow(/base64url/);
    expect(() => fromBase64Url('abc/def')).toThrow(/base64url/);
    expect(() => fromBase64Url('abcd=')).toThrow(/base64url/);
  });

  it('treats only non-empty alphabet strings as base64url', () => {
    expect(isBase64Url('')).toBe(false);
    expect(isBase64Url('A')).toBe(true);
    expect(isBase64Url('a-_9')).toBe(true);
    expect(isBase64Url('a b')).toBe(false);
  });
});
