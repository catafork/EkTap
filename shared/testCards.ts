/**
 * Builders used by the shared test suites. Pure, and imported only by tests.
 */

import type { CardRecord, OpenTrip } from './cardRecord.js';
import { CARD_RECORD_VERSION } from './cardRecord.js';
import type { CardGuard } from './transitions.js';

/** An ECDSA P-256 signature is 64 bytes, which is 86 base64url characters. */
export const SIGNATURE_LENGTH = 86;

export const PLACEHOLDER_SIGNATURE = 'A'.repeat(SIGNATURE_LENGTH);

/** 2026-12-19T10:00:00Z */
export const NOW = Date.UTC(2026, 11, 19, 10) / 1000;

export const YEAR_SECONDS = 365 * 24 * 60 * 60;

export function card(overrides: Partial<CardRecord> = {}): CardRecord {
  return {
    version: CARD_RECORD_VERSION,
    cardId: 'KTM-0001-ABCD',
    tier: 'STUDENT',
    tierExpiry: NOW + YEAR_SECONDS,
    balancePaisa: 200_000,
    counter: 10,
    lastTopUpSequence: 3,
    deviceId: 'RDR-KTM-017',
    trip: null,
    signature: PLACEHOLDER_SIGNATURE,
    ...overrides,
  };
}

export function trip(overrides: Partial<OpenTrip> = {}): OpenTrip {
  return {
    operator: 'SAJHA',
    vehicle: 'BA-2-KHA-1234',
    route: 'R11',
    tripId: 'T-9f8e7d6c',
    holdPaisa: 2800,
    startedAt: NOW,
    odometerMetres: 1000,
    groupSize: 1,
    lat: 27.7172,
    lng: 85.324,
    ...overrides,
  };
}

/** A guard that lets everything through. */
export function allow(overrides: Partial<CardGuard> = {}): CardGuard {
  return { signatureValid: true, blocked: false, lastSeenCounter: null, ...overrides };
}
