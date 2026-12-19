/**
 * Card signing. ECDSA P-256 with SHA-256, over Web Crypto, so the same code
 * runs in the browser and in Node.
 *
 * Cards are SIGNED, not encrypted: anyone may read a card, only the issuer can
 * mint one. The signature covers the tag's serial number as well as the record,
 * so a record copied onto a different tag fails verification.
 *
 * The private key never belongs in client code.
 */

import { fromBase64Url, toBase64Url } from './base64url.js';
import { serializeUnsigned } from './cardRecord.js';
import type { CardRecord, UnsignedCardRecord } from './cardRecord.js';

const KEY_ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN_ALGORITHM = { name: 'ECDSA', hash: 'SHA-256' };

/** Prefix that stops a signature being replayed as any other kind of message. */
const SIGNING_DOMAIN = 'EKTAP-CARD-V1';

/**
 * The exact bytes that get signed, as a string.
 *
 * The serial number is length-prefixed, so no serial number and record pair can
 * produce the same input as a different pair.
 */
export function cardSigningInput(
  tagSerialNumber: string,
  record: UnsignedCardRecord,
): string {
  if (tagSerialNumber.length === 0) {
    throw new Error('tag serial number is required to sign or verify a card');
  }
  return `${SIGNING_DOMAIN}:${tagSerialNumber.length}:${tagSerialNumber}:${serializeUnsigned(record)}`;
}

export async function generateCardKeyPair(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(KEY_ALGORITHM, true, ['sign', 'verify']);
}

/** Sign a record for one specific tag. Returns the signature as base64url. */
export async function signCardRecord(
  privateKey: CryptoKey,
  tagSerialNumber: string,
  record: UnsignedCardRecord,
): Promise<string> {
  const input = new TextEncoder().encode(cardSigningInput(tagSerialNumber, record));
  const signature = await crypto.subtle.sign(SIGN_ALGORITHM, privateKey, input);
  return toBase64Url(new Uint8Array(signature));
}

/**
 * Verify a record against the tag it was read from. False when the record was
 * altered, signed by another key, or copied from a different tag.
 */
export async function verifyCardRecord(
  publicKey: CryptoKey,
  tagSerialNumber: string,
  record: CardRecord,
): Promise<boolean> {
  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = fromBase64Url(record.signature);
  } catch {
    return false;
  }
  const input = new TextEncoder().encode(cardSigningInput(tagSerialNumber, record));
  return crypto.subtle.verify(SIGN_ALGORITHM, publicKey, signature, input);
}

/** Export a public key as base64url SPKI, small enough to ship to a reader. */
export async function exportPublicKey(publicKey: CryptoKey): Promise<string> {
  const spki = await crypto.subtle.exportKey('spki', publicKey);
  return toBase64Url(new Uint8Array(spki));
}

export async function importPublicKey(base64UrlSpki: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'spki',
    fromBase64Url(base64UrlSpki),
    KEY_ALGORITHM,
    true,
    ['verify'],
  );
}
