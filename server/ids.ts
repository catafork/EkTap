import { randomBytes } from 'node:crypto';

/** 16 random bytes as base64url: 22 characters, inside every id length limit. */
export function newId(): string {
  return randomBytes(16).toString('base64url');
}
