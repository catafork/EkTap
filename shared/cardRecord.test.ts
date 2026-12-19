import { describe, expect, it } from 'vitest';
import { utf8ByteLength } from './bytes.js';
import type { CardRecord } from './cardRecord.js';
import {
  CARD_ID_MAX_LENGTH,
  DEVICE_ID_MAX_LENGTH,
  MAX_CARD_RECORD_BYTES,
  OPERATOR_MAX_LENGTH,
  ROUTE_MAX_LENGTH,
  TIERS,
  TRIP_ID_MAX_LENGTH,
  VEHICLE_MAX_LENGTH,
  cardRecordByteSize,
  effectiveTier,
  isTier,
  isTierValid,
  parse,
  serialize,
  serializeUnsigned,
} from './cardRecord.js';
import { NOW, PLACEHOLDER_SIGNATURE, YEAR_SECONDS, card, trip } from './testCards.js';

/** Every string at its limit and every number at a realistic maximum. */
function largestPossibleCard(): CardRecord {
  return card({
    cardId: 'C'.repeat(CARD_ID_MAX_LENGTH),
    tier: 'REGULAR',
    tierExpiry: 9_999_999_999,
    balancePaisa: 200_000,
    counter: 999_999_999,
    lastTopUpSequence: 999_999,
    deviceId: 'D'.repeat(DEVICE_ID_MAX_LENGTH),
    trip: trip({
      operator: 'O'.repeat(OPERATOR_MAX_LENGTH),
      vehicle: 'V'.repeat(VEHICLE_MAX_LENGTH),
      route: 'R'.repeat(ROUTE_MAX_LENGTH),
      tripId: 'T'.repeat(TRIP_ID_MAX_LENGTH),
      holdPaisa: 200_000,
      startedAt: 9_999_999_999,
      odometerMetres: 999_999_999,
      groupSize: 9,
      lat: -27.71234,
      lng: -85.31234,
    }),
  });
}

describe('serialize', () => {
  it('uses short keys in a fixed order with the signature last', () => {
    const json = serialize(card());
    expect(json.startsWith('{"v":1,"c":"KTM-0001-ABCD","t":"STUDENT","te":')).toBe(true);
    expect(json.endsWith(`"sig":"${PLACEHOLDER_SIGNATURE}"}`)).toBe(true);
  });

  it('omits the trip key when no trip is open', () => {
    expect(serialize(card())).not.toContain('"tr"');
    expect(serialize(card({ trip: trip() }))).toContain('"tr":{');
  });

  it('writes the unsigned bytes as a prefix of the full record', () => {
    const record = card({ trip: trip() });
    const unsigned = serializeUnsigned(record);
    expect(serialize(record).startsWith(unsigned.slice(0, -1))).toBe(true);
  });

  it('is deterministic', () => {
    expect(serialize(card({ trip: trip() }))).toBe(serialize(card({ trip: trip() })));
  });

  it('refuses a record that would not fit on a tag', () => {
    const tooBig = card({ signature: 'A'.repeat(MAX_CARD_RECORD_BYTES) });
    expect(() => serialize(tooBig)).toThrow(/limit is 450/);
    expect(cardRecordByteSize(tooBig)).toBeGreaterThan(MAX_CARD_RECORD_BYTES);
  });
});

describe('card record size', () => {
  it('keeps an ordinary card with an open trip well inside the limit', () => {
    expect(cardRecordByteSize(card({ trip: trip() }))).toBeLessThanOrEqual(
      MAX_CARD_RECORD_BYTES,
    );
  });

  it('keeps the largest possible record inside the limit', () => {
    const size = cardRecordByteSize(largestPossibleCard());
    expect(size).toBeLessThanOrEqual(MAX_CARD_RECORD_BYTES);
    expect(() => serialize(largestPossibleCard())).not.toThrow();
  });

  it('measures the serialized UTF-8 bytes', () => {
    const record = card({ trip: trip() });
    expect(cardRecordByteSize(record)).toBe(utf8ByteLength(serialize(record)));
  });
});

describe('parse', () => {
  it('round trips a card with no trip', () => {
    const record = card();
    expect(parse(serialize(record))).toEqual(record);
  });

  it('round trips a card with an open trip', () => {
    const record = card({ trip: trip() });
    expect(parse(serialize(record))).toEqual(record);
  });

  it('round trips every tier', () => {
    for (const tier of TIERS) {
      const record = card({ tier });
      expect(parse(serialize(record)).tier).toBe(tier);
    }
  });

  it('round trips the largest possible record', () => {
    const record = largestPossibleCard();
    expect(parse(serialize(record))).toEqual(record);
  });

  it('rejects text that is not JSON', () => {
    expect(() => parse('not json')).toThrow(/not JSON/);
  });

  it('rejects JSON that is not an object', () => {
    expect(() => parse('[]')).toThrow(/expected an object/);
    expect(() => parse('7')).toThrow(/expected an object/);
  });

  it('rejects another record version', () => {
    expect(() => parse(serialize(card()).replace('"v":1', '"v":2'))).toThrow(/version/);
  });

  it('rejects an unknown tier', () => {
    expect(() => parse(serialize(card()).replace('"STUDENT"', '"VIP"'))).toThrow(/tier/);
  });

  it('rejects a missing or malformed signature', () => {
    expect(() => parse(serialize(card()).replace(`"${PLACEHOLDER_SIGNATURE}"`, '""'))).toThrow(
      /sig/,
    );
    expect(() => parse(serialize(card()).replace(PLACEHOLDER_SIGNATURE, 'not base64!'))).toThrow(
      /base64url/,
    );
  });

  it('rejects a negative or fractional balance', () => {
    expect(() => parse(serialize(card()).replace('"b":200000', '"b":-1'))).toThrow(/b:/);
    expect(() => parse(serialize(card()).replace('"b":200000', '"b":1.5'))).toThrow(/b:/);
  });

  it('rejects a card id longer than the limit', () => {
    const json = JSON.stringify({
      ...JSON.parse(serialize(card())),
      c: 'C'.repeat(CARD_ID_MAX_LENGTH + 1),
    });
    expect(() => parse(json)).toThrow(/longer than/);
  });

  it('rejects a group size below one', () => {
    const json = serialize(card({ trip: trip({ groupSize: 1 }) })).replace('"g":1', '"g":0');
    expect(() => parse(json)).toThrow(/at least 1/);
  });

  it('rejects coordinates outside the globe', () => {
    const json = serialize(card({ trip: trip() })).replace('"la":27.7172', '"la":91');
    expect(() => parse(json)).toThrow(/tr.la/);
  });

  it('rejects a trip that is not an object', () => {
    const json = serialize(card({ trip: trip() })).replace(/"tr":\{.*?\}/, '"tr":7');
    expect(() => parse(json)).toThrow(/tr: expected an object/);
  });
});

describe('tiers', () => {
  it('recognises only the four tiers', () => {
    for (const tier of TIERS) expect(isTier(tier)).toBe(true);
    expect(isTier('VIP')).toBe(false);
    expect(isTier(1)).toBe(false);
  });

  it('is valid up to and including the expiry instant', () => {
    expect(isTierValid(NOW, NOW - 1)).toBe(true);
    expect(isTierValid(NOW, NOW)).toBe(true);
    expect(isTierValid(NOW, NOW + 1)).toBe(false);
  });

  it('charges an expired tier as REGULAR', () => {
    expect(effectiveTier('STUDENT', NOW + YEAR_SECONDS, NOW)).toBe('STUDENT');
    expect(effectiveTier('STUDENT', NOW - 1, NOW)).toBe('REGULAR');
    expect(effectiveTier('SENIOR', NOW - 1, NOW)).toBe('REGULAR');
    expect(effectiveTier('TOURIST', NOW - 1, NOW)).toBe('REGULAR');
    expect(effectiveTier('REGULAR', NOW - 1, NOW)).toBe('REGULAR');
  });
});
