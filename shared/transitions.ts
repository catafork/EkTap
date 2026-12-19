/**
 * Card state transitions. Every one is pure: an old record goes in, a new
 * unsigned record comes out, and the caller signs it for the tag it is writing.
 *
 * The counter goes up by exactly one on every write, which is what lets a
 * reader spot a rolled-back copy of a card.
 */

import type { CardRecord, EpochSeconds, OpenTrip, UnsignedCardRecord } from './cardRecord.js';
import { effectiveTier } from './cardRecord.js';
import type { Point } from './distance.js';
import { roundCoordinate, tripDistanceMetres } from './distance.js';
import type { FareTable } from './fares.js';
import { groupFarePaisa, maxGroupFarePaisa } from './fares.js';
import { rupeesToPaisa } from './money.js';

/** A card may not hold more than Rs 2,000. */
export const BALANCE_CAP_PAISA = rupeesToPaisa(2000);

export type RejectReason =
  | 'BAD_SIGNATURE'
  | 'BLOCKED'
  | 'STALE_COUNTER'
  | 'LOW_BALANCE'
  | 'BALANCE_CAP_EXCEEDED'
  | 'OUT_OF_SEQUENCE'
  | 'INVALID_AMOUNT'
  | 'NO_OPEN_TRIP'
  | 'TRIP_ALREADY_OPEN'
  | 'WRONG_VEHICLE';

export type Rejected = { ok: false; reason: RejectReason };

/** What the reader knows about this card beyond the record itself. */
export type CardGuard = {
  /** The result of verifyCardRecord for the tag this record was read from. */
  signatureValid: boolean;
  /** True when the card id is on the operator's hotlist. */
  blocked: boolean;
  /** Highest counter this reader has already accepted for this card. */
  lastSeenCounter: number | null;
};

/** The first reason to turn this card away, or null to carry on. */
export function guardFailure(record: CardRecord, guard: CardGuard): RejectReason | null {
  if (!guard.signatureValid) return 'BAD_SIGNATURE';
  if (guard.blocked) return 'BLOCKED';
  if (guard.lastSeenCounter !== null && record.counter < guard.lastSeenCounter) {
    return 'STALE_COUNTER';
  }
  return null;
}

/** Strip the signature and bump the counter. The one place the counter moves. */
function advance(record: CardRecord): UnsignedCardRecord {
  return {
    version: record.version,
    cardId: record.cardId,
    tier: record.tier,
    tierExpiry: record.tierExpiry,
    balancePaisa: record.balancePaisa,
    counter: record.counter + 1,
    lastTopUpSequence: record.lastTopUpSequence,
    deviceId: record.deviceId,
    trip: record.trip,
  };
}

export type TapInInput = {
  guard: CardGuard;
  table: FareTable;
  atEpochSeconds: EpochSeconds;
  deviceId: string;
  operator: string;
  vehicle: string;
  route: string;
  tripId: string;
  groupSize: number;
  /** Vehicle odometer reading now, in metres. */
  odometerMetres: number;
  at: Point;
};

export type TapInResult =
  | {
      ok: true;
      record: UnsignedCardRecord;
      holdPaisa: number;
      /** A trip left open on another vehicle, whose hold is forfeited. */
      abandonedTripId: string | null;
    }
  | Rejected;

/**
 * Open a trip and deduct the most the group could possibly be charged.
 *
 * A trip still open on another vehicle means the holder forgot to tap out
 * there. That trip keeps its full hold, which is not refunded, and the new trip
 * opens in the same write.
 */
export function tapIn(record: CardRecord, input: TapInInput): TapInResult {
  const failure = guardFailure(record, input.guard);
  if (failure !== null) return { ok: false, reason: failure };

  if (record.trip !== null && record.trip.vehicle === input.vehicle) {
    return { ok: false, reason: 'TRIP_ALREADY_OPEN' };
  }

  const tier = effectiveTier(record.tier, record.tierExpiry, input.atEpochSeconds);
  const holdPaisa = maxGroupFarePaisa(input.table, tier, input.groupSize);
  if (record.balancePaisa < holdPaisa) return { ok: false, reason: 'LOW_BALANCE' };

  const trip: OpenTrip = {
    operator: input.operator,
    vehicle: input.vehicle,
    route: input.route,
    tripId: input.tripId,
    holdPaisa,
    startedAt: input.atEpochSeconds,
    odometerMetres: input.odometerMetres,
    groupSize: input.groupSize,
    lat: roundCoordinate(input.at.lat),
    lng: roundCoordinate(input.at.lng),
  };

  return {
    ok: true,
    holdPaisa,
    abandonedTripId: record.trip === null ? null : record.trip.tripId,
    record: {
      ...advance(record),
      balancePaisa: record.balancePaisa - holdPaisa,
      deviceId: input.deviceId,
      trip,
    },
  };
}

export type TapOutInput = {
  guard: CardGuard;
  table: FareTable;
  atEpochSeconds: EpochSeconds;
  deviceId: string;
  vehicle: string;
  odometerMetres: number;
  at: Point;
};

export type TapOutResult =
  | {
      ok: true;
      record: UnsignedCardRecord;
      farePaisa: number;
      refundPaisa: number;
      distanceMetres: number;
    }
  | Rejected;

/** Close the trip, refund the hold less the fare actually owed. */
export function tapOut(record: CardRecord, input: TapOutInput): TapOutResult {
  const failure = guardFailure(record, input.guard);
  if (failure !== null) return { ok: false, reason: failure };

  const trip = record.trip;
  if (trip === null) return { ok: false, reason: 'NO_OPEN_TRIP' };
  if (trip.vehicle !== input.vehicle) return { ok: false, reason: 'WRONG_VEHICLE' };

  const distanceMetres = tripDistanceMetres({
    odometerAtTapIn: trip.odometerMetres,
    odometerAtTapOut: input.odometerMetres,
    tapInPoint: { lat: trip.lat, lng: trip.lng },
    tapOutPoint: input.at,
  });

  // The fare uses the tier the holder boarded with. A tier that expires
  // mid-trip must not make the fare exceed the hold taken at tap-in.
  const tier = effectiveTier(record.tier, record.tierExpiry, trip.startedAt);
  const farePaisa = groupFarePaisa(input.table, tier, distanceMetres, trip.groupSize);
  const refundPaisa = trip.holdPaisa - farePaisa;

  return {
    ok: true,
    farePaisa,
    refundPaisa,
    distanceMetres,
    record: {
      ...advance(record),
      balancePaisa: record.balancePaisa + refundPaisa,
      deviceId: input.deviceId,
      trip: null,
    },
  };
}

export type TopUpInput = {
  guard: CardGuard;
  deviceId: string;
  /** Must be exactly one more than the last sequence the card applied. */
  sequence: number;
  amountPaisa: number;
};

export type TopUpResult = { ok: true; record: UnsignedCardRecord } | Rejected;

/**
 * Apply a top-up, once. Replaying the same sequence, or skipping one, is
 * rejected, so a top-up cannot be credited twice.
 */
export function applyTopUp(record: CardRecord, input: TopUpInput): TopUpResult {
  const failure = guardFailure(record, input.guard);
  if (failure !== null) return { ok: false, reason: failure };

  if (!Number.isSafeInteger(input.amountPaisa) || input.amountPaisa <= 0) {
    return { ok: false, reason: 'INVALID_AMOUNT' };
  }
  if (input.sequence !== record.lastTopUpSequence + 1) {
    return { ok: false, reason: 'OUT_OF_SEQUENCE' };
  }

  const balancePaisa = record.balancePaisa + input.amountPaisa;
  if (balancePaisa > BALANCE_CAP_PAISA) {
    return { ok: false, reason: 'BALANCE_CAP_EXCEEDED' };
  }

  return {
    ok: true,
    record: {
      ...advance(record),
      balancePaisa,
      lastTopUpSequence: input.sequence,
      deviceId: input.deviceId,
    },
  };
}
