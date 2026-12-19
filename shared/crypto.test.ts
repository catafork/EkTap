import { beforeAll, describe, expect, it } from 'vitest';
import { isBase64Url } from './base64url.js';
import {
  MAX_CARD_RECORD_BYTES,
  cardRecordByteSize,
  serialize,
  serializeUnsigned,
} from './cardRecord.js';
import type { CardRecord } from './cardRecord.js';
import {
  cardSigningInput,
  exportPublicKey,
  generateCardKeyPair,
  importPublicKey,
  signCardRecord,
  verifyCardRecord,
} from './crypto.js';
import { SIGNATURE_LENGTH, card, trip } from './testCards.js';

const TAG_A = '04:a2:b3:c4:d5:e6:f7';
const TAG_B = '04:11:22:33:44:55:66';

let issuer: CryptoKeyPair;
let other: CryptoKeyPair;

beforeAll(async () => {
  issuer = await generateCardKeyPair();
  other = await generateCardKeyPair();
});

async function signedCard(tag: string, overrides: Partial<CardRecord> = {}): Promise<CardRecord> {
  const record = card(overrides);
  return { ...record, signature: await signCardRecord(issuer.privateKey, tag, record) };
}

describe('cardSigningInput', () => {
  it('covers the serial number and the canonical record', () => {
    const record = card({ trip: trip() });
    const input = cardSigningInput(TAG_A, record);
    expect(input.startsWith(`EKTAP-CARD-V1:${TAG_A.length}:${TAG_A}:`)).toBe(true);
    expect(input.endsWith(serializeUnsigned(record))).toBe(true);
  });

  it('does not include the signature', () => {
    const record = card({ signature: 'ZZZZ' });
    expect(cardSigningInput(TAG_A, record)).not.toContain('ZZZZ');
  });

  it('differs for the same record on a different tag', () => {
    expect(cardSigningInput(TAG_A, card())).not.toBe(cardSigningInput(TAG_B, card()));
  });

  it('cannot be made ambiguous by a serial number containing the separator', () => {
    const left = cardSigningInput('04:a2', card());
    const right = cardSigningInput('04:a2:', card());
    expect(left).not.toBe(right);
  });

  it('requires a serial number', () => {
    expect(() => cardSigningInput('', card())).toThrow(/serial number is required/);
  });
});

describe('signCardRecord', () => {
  it('produces a base64url signature of the expected length', async () => {
    const signature = await signCardRecord(issuer.privateKey, TAG_A, card());
    expect(isBase64Url(signature)).toBe(true);
    expect(signature.length).toBe(SIGNATURE_LENGTH);
  });
});

describe('verifyCardRecord', () => {
  it('accepts a record on the tag it was signed for', async () => {
    const record = await signedCard(TAG_A, { trip: trip() });
    expect(await verifyCardRecord(issuer.publicKey, TAG_A, record)).toBe(true);
  });

  it('rejects a record copied to another tag', async () => {
    const record = await signedCard(TAG_A);
    expect(await verifyCardRecord(issuer.publicKey, TAG_B, record)).toBe(false);
  });

  it('rejects a tampered balance', async () => {
    const record = await signedCard(TAG_A, { balancePaisa: 1_000 });
    const tampered: CardRecord = { ...record, balancePaisa: 200_000 };
    expect(await verifyCardRecord(issuer.publicKey, TAG_A, tampered)).toBe(false);
  });

  it('rejects a tampered tier', async () => {
    const record = await signedCard(TAG_A, { tier: 'REGULAR' });
    expect(
      await verifyCardRecord(issuer.publicKey, TAG_A, { ...record, tier: 'SENIOR' }),
    ).toBe(false);
  });

  it('rejects a rolled-back counter', async () => {
    const record = await signedCard(TAG_A, { counter: 12 });
    expect(await verifyCardRecord(issuer.publicKey, TAG_A, { ...record, counter: 11 })).toBe(
      false,
    );
  });

  it('rejects a tampered trip hold', async () => {
    const record = await signedCard(TAG_A, { trip: trip({ holdPaisa: 2_800 }) });
    const tampered: CardRecord = { ...record, trip: trip({ holdPaisa: 100 }) };
    expect(await verifyCardRecord(issuer.publicKey, TAG_A, tampered)).toBe(false);
  });

  it('rejects a record signed by another key', async () => {
    const record = await signedCard(TAG_A);
    expect(await verifyCardRecord(other.publicKey, TAG_A, record)).toBe(false);
  });

  it('rejects a signature that is not base64url instead of throwing', async () => {
    const record = await signedCard(TAG_A);
    expect(
      await verifyCardRecord(issuer.publicKey, TAG_A, { ...record, signature: 'not base64!' }),
    ).toBe(false);
  });

  it('rejects a signature of the right shape but the wrong value', async () => {
    const record = await signedCard(TAG_A);
    expect(
      await verifyCardRecord(issuer.publicKey, TAG_A, {
        ...record,
        signature: 'A'.repeat(SIGNATURE_LENGTH),
      }),
    ).toBe(false);
  });
});

describe('public key export and import', () => {
  it('round trips through base64url SPKI', async () => {
    const exported = await exportPublicKey(issuer.publicKey);
    expect(isBase64Url(exported)).toBe(true);
    const reimported = await importPublicKey(exported);
    expect(await exportPublicKey(reimported)).toBe(exported);
  });

  it('verifies with the reimported key', async () => {
    const record = await signedCard(TAG_A, { trip: trip() });
    const reimported = await importPublicKey(await exportPublicKey(issuer.publicKey));
    expect(await verifyCardRecord(reimported, TAG_A, record)).toBe(true);
  });

  it('exports two different key pairs to different strings', async () => {
    expect(await exportPublicKey(issuer.publicKey)).not.toBe(
      await exportPublicKey(other.publicKey),
    );
  });
});

describe('a signed record on a tag', () => {
  it('fits inside the byte limit with a real signature and an open trip', async () => {
    const record = await signedCard(TAG_A, { trip: trip() });
    expect(cardRecordByteSize(record)).toBeLessThanOrEqual(MAX_CARD_RECORD_BYTES);
    expect(() => serialize(record)).not.toThrow();
  });
});
