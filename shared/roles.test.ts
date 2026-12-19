import { describe, expect, it } from 'vitest';
import { isRole } from './roles.js';

describe('isRole', () => {
  it('accepts each role and nothing else', () => {
    expect(['PASSENGER', 'OWNER', 'ADMIN'].every(isRole)).toBe(true);
    expect(isRole('admin')).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});
