/**
 * The record written to an NFC tag.
 *
 * Compact JSON with short keys, and never larger than MAX_CARD_RECORD_BYTES so
 * it fits an NTAG215. Times are integer epoch seconds and money is integer
 * paisa, so the whole record is integers and short strings.
 *
 * It carries no name, phone number or ID number. The card id is opaque.
 *
 * Serialized keys:
 *   v   version            c   card id            t   tier
 *   te  tier expiry        b   balance (paisa)    n   counter
 *   s   last top-up seq    d   signing device id  tr  open trip
 *   sig signature (base64url)
 * Inside tr:
 *   o  operator   v  vehicle          r  route      i  trip id
 *   h  hold       st start time       m  odometer   g  group size
 *   la latitude   ln longitude
 */

import { isBase64Url } from './base64url.js';
import { utf8ByteLength } from './bytes.js';

export const CARD_RECORD_VERSION = 1;

/** An NTAG215 holds 504 bytes of user memory. 450 leaves room for NDEF framing. */
export const MAX_CARD_RECORD_BYTES = 450;

export const CARD_ID_MAX_LENGTH = 24;
export const DEVICE_ID_MAX_LENGTH = 24;
export const OPERATOR_MAX_LENGTH = 16;
export const VEHICLE_MAX_LENGTH = 16;
export const ROUTE_MAX_LENGTH = 12;
export const TRIP_ID_MAX_LENGTH = 24;

export const TIERS = ['REGULAR', 'STUDENT', 'SENIOR', 'TOURIST'] as const;
export type Tier = (typeof TIERS)[number];

/** Whole seconds since the Unix epoch. */
export type EpochSeconds = number;

export type OpenTrip = {
  operator: string;
  vehicle: string;
  route: string;
  tripId: string;
  holdPaisa: number;
  startedAt: EpochSeconds;
  /** Vehicle odometer reading at tap-in, in metres. */
  odometerMetres: number;
  /** Passengers travelling on this card, the holder included. At least 1. */
  groupSize: number;
  lat: number;
  lng: number;
};

export type UnsignedCardRecord = {
  version: number;
  cardId: string;
  tier: Tier;
  tierExpiry: EpochSeconds;
  balancePaisa: number;
  counter: number;
  lastTopUpSequence: number;
  deviceId: string;
  trip: OpenTrip | null;
};

export type CardRecord = UnsignedCardRecord & { signature: string };

export function isTier(value: unknown): value is Tier {
  return typeof value === 'string' && (TIERS as readonly string[]).includes(value);
}

function orderedTrip(trip: OpenTrip): Record<string, unknown> {
  return {
    o: trip.operator,
    v: trip.vehicle,
    r: trip.route,
    i: trip.tripId,
    h: trip.holdPaisa,
    st: trip.startedAt,
    m: trip.odometerMetres,
    g: trip.groupSize,
    la: trip.lat,
    ln: trip.lng,
  };
}

/**
 * The record's fields in a fixed order, without the signature. Both the signing
 * input and the serialized record are built from this, so the bytes a reader
 * verifies are exactly the bytes that were signed.
 */
function orderedFields(record: UnsignedCardRecord): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    v: record.version,
    c: record.cardId,
    t: record.tier,
    te: record.tierExpiry,
    b: record.balancePaisa,
    n: record.counter,
    s: record.lastTopUpSequence,
    d: record.deviceId,
  };
  if (record.trip !== null) fields.tr = orderedTrip(record.trip);
  return fields;
}

/** Canonical JSON of everything the signature covers. */
export function serializeUnsigned(record: UnsignedCardRecord): string {
  return JSON.stringify(orderedFields(record));
}

function toJson(record: CardRecord): string {
  return JSON.stringify({ ...orderedFields(record), sig: record.signature });
}

export function cardRecordByteSize(record: CardRecord): number {
  return utf8ByteLength(toJson(record));
}

/** Canonical JSON of the full record. Throws if it would not fit on a tag. */
export function serialize(record: CardRecord): string {
  const json = toJson(record);
  const size = utf8ByteLength(json);
  if (size > MAX_CARD_RECORD_BYTES) {
    throw new Error(`card record is ${size} bytes, limit is ${MAX_CARD_RECORD_BYTES}`);
  }
  return json;
}

function requireObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${what}: expected an object`);
  }
  return value as Record<string, unknown>;
}

function requireString(value: unknown, what: string, maxLength: number): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${what}: expected a non-empty string`);
  }
  if (value.length > maxLength) {
    throw new Error(`${what}: longer than ${maxLength} characters`);
  }
  return value;
}

function requireWholeNumber(value: unknown, what: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${what}: expected a non-negative whole number`);
  }
  return value;
}

function requireCoordinate(value: unknown, what: string, limit: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit) {
    throw new Error(`${what}: expected a number between -${limit} and ${limit}`);
  }
  return value;
}

function parseTrip(value: unknown): OpenTrip {
  const raw = requireObject(value, 'tr');
  const groupSize = requireWholeNumber(raw.g, 'tr.g');
  if (groupSize < 1) throw new Error('tr.g: group size must be at least 1');
  return {
    operator: requireString(raw.o, 'tr.o', OPERATOR_MAX_LENGTH),
    vehicle: requireString(raw.v, 'tr.v', VEHICLE_MAX_LENGTH),
    route: requireString(raw.r, 'tr.r', ROUTE_MAX_LENGTH),
    tripId: requireString(raw.i, 'tr.i', TRIP_ID_MAX_LENGTH),
    holdPaisa: requireWholeNumber(raw.h, 'tr.h'),
    startedAt: requireWholeNumber(raw.st, 'tr.st'),
    odometerMetres: requireWholeNumber(raw.m, 'tr.m'),
    groupSize,
    lat: requireCoordinate(raw.la, 'tr.la', 90),
    lng: requireCoordinate(raw.ln, 'tr.ln', 180),
  };
}

/** Parse a tag's text record. Throws on anything that is not a valid card. */
export function parse(text: string): CardRecord {
  let decoded: unknown;
  try {
    decoded = JSON.parse(text);
  } catch {
    throw new Error('card record: not JSON');
  }
  const raw = requireObject(decoded, 'card record');

  if (raw.v !== CARD_RECORD_VERSION) {
    throw new Error(`v: unsupported card record version ${String(raw.v)}`);
  }
  if (!isTier(raw.t)) {
    throw new Error(`t: unknown tier ${String(raw.t)}`);
  }
  const signature = requireString(raw.sig, 'sig', MAX_CARD_RECORD_BYTES);
  if (!isBase64Url(signature)) {
    throw new Error('sig: not base64url');
  }

  return {
    version: CARD_RECORD_VERSION,
    cardId: requireString(raw.c, 'c', CARD_ID_MAX_LENGTH),
    tier: raw.t,
    tierExpiry: requireWholeNumber(raw.te, 'te'),
    balancePaisa: requireWholeNumber(raw.b, 'b'),
    counter: requireWholeNumber(raw.n, 'n'),
    lastTopUpSequence: requireWholeNumber(raw.s, 's'),
    deviceId: requireString(raw.d, 'd', DEVICE_ID_MAX_LENGTH),
    trip: raw.tr === undefined ? null : parseTrip(raw.tr),
    signature,
  };
}

/** A tier is valid up to and including the instant it expires. */
export function isTierValid(tierExpiry: EpochSeconds, atEpochSeconds: EpochSeconds): boolean {
  return atEpochSeconds <= tierExpiry;
}

/** The tier a card is charged at. An expired tier is charged as REGULAR. */
export function effectiveTier(
  tier: Tier,
  tierExpiry: EpochSeconds,
  atEpochSeconds: EpochSeconds,
): Tier {
  return isTierValid(tierExpiry, atEpochSeconds) ? tier : 'REGULAR';
}
