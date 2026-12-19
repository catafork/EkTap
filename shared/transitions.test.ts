import { describe, expect, it } from 'vitest';
import type { CardRecord, UnsignedCardRecord } from './cardRecord.js';
import { MAX_CARD_RECORD_BYTES, cardRecordByteSize } from './cardRecord.js';
import { KATHMANDU_VALLEY_DIESEL_PETROL, groupFarePaisa, maxGroupFarePaisa } from './fares.js';
import { NOW, PLACEHOLDER_SIGNATURE, YEAR_SECONDS, allow, card, trip } from './testCards.js';
import {
  BALANCE_CAP_PAISA,
  applyTopUp,
  guardFailure,
  tapIn,
  tapOut,
} from './transitions.js';
import type { TapInInput, TapOutInput, TopUpInput } from './transitions.js';

const table = KATHMANDU_VALLEY_DIESEL_PETROL;
const BUS_A = 'BA-2-KHA-1234';
const BUS_B = 'BA-2-KHA-9999';
const TAP_POINT = { lat: 27.7172, lng: 85.324 };

/** Re-sign a produced record so it can be fed into the next transition. */
function asRead(record: UnsignedCardRecord): CardRecord {
  return { ...record, signature: PLACEHOLDER_SIGNATURE };
}

function tapInInput(overrides: Partial<TapInInput> = {}): TapInInput {
  return {
    guard: allow(),
    table,
    atEpochSeconds: NOW,
    deviceId: 'RDR-KTM-017',
    operator: 'SAJHA',
    vehicle: BUS_A,
    route: 'R11',
    tripId: 'T-9f8e7d6c',
    groupSize: 1,
    odometerMetres: 1_000,
    at: TAP_POINT,
    ...overrides,
  };
}

function tapOutInput(overrides: Partial<TapOutInput> = {}): TapOutInput {
  return {
    guard: allow(),
    table,
    atEpochSeconds: NOW + 1_800,
    deviceId: 'RDR-KTM-017',
    vehicle: BUS_A,
    odometerMetres: 11_000,
    at: { lat: 27.671, lng: 85.4298 },
    ...overrides,
  };
}

function topUpInput(overrides: Partial<TopUpInput> = {}): TopUpInput {
  return {
    guard: allow(),
    deviceId: 'TOPUP-KTM-02',
    sequence: 4,
    amountPaisa: 50_000,
    ...overrides,
  };
}

describe('guardFailure', () => {
  it('passes a healthy card', () => {
    expect(guardFailure(card(), allow())).toBeNull();
  });

  it('reports a bad signature first of all', () => {
    expect(guardFailure(card(), allow({ signatureValid: false, blocked: true }))).toBe(
      'BAD_SIGNATURE',
    );
  });

  it('reports a blocked card', () => {
    expect(guardFailure(card(), allow({ blocked: true }))).toBe('BLOCKED');
  });

  it('reports a counter that went backwards', () => {
    expect(guardFailure(card({ counter: 10 }), allow({ lastSeenCounter: 11 }))).toBe(
      'STALE_COUNTER',
    );
  });

  it('accepts the counter it last wrote', () => {
    expect(guardFailure(card({ counter: 11 }), allow({ lastSeenCounter: 11 }))).toBeNull();
  });

  it('accepts a counter that moved on', () => {
    expect(guardFailure(card({ counter: 14 }), allow({ lastSeenCounter: 11 }))).toBeNull();
  });
});

describe('tapIn', () => {
  it('holds the maximum group fare and opens a trip', () => {
    const result = tapIn(card(), tapInInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.holdPaisa).toBe(maxGroupFarePaisa(table, 'STUDENT', 1));
    expect(result.holdPaisa).toBe(2_800);
    expect(result.record.balancePaisa).toBe(200_000 - 2_800);
    expect(result.record.counter).toBe(11);
    expect(result.abandonedTripId).toBeNull();
    expect(result.record.trip).toEqual({
      operator: 'SAJHA',
      vehicle: BUS_A,
      route: 'R11',
      tripId: 'T-9f8e7d6c',
      holdPaisa: 2_800,
      startedAt: NOW,
      odometerMetres: 1_000,
      groupSize: 1,
      lat: 27.7172,
      lng: 85.324,
    });
  });

  it('holds more for a group, charging the others at the regular rate', () => {
    const result = tapIn(card(), tapInInput({ groupSize: 3 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.holdPaisa).toBe(2_800 + 5_000 * 2);
    expect(result.record.balancePaisa).toBe(200_000 - 12_800);
  });

  it('holds the regular maximum when the tier has expired', () => {
    const expired = card({ tierExpiry: NOW - 1 });
    const result = tapIn(expired, tapInInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.holdPaisa).toBe(5_000);
  });

  it('rounds the tap coordinates to five decimal places', () => {
    const result = tapIn(card(), tapInInput({ at: { lat: 27.717245678, lng: 85.323956789 } }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.record.trip?.lat).toBe(27.71725);
    expect(result.record.trip?.lng).toBe(85.32396);
  });

  it('records the device that wrote the card', () => {
    const result = tapIn(card(), tapInInput({ deviceId: 'RDR-KTM-099' }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.record.deviceId).toBe('RDR-KTM-099');
  });

  it('refuses a card that cannot cover the hold', () => {
    expect(tapIn(card({ balancePaisa: 2_799 }), tapInInput())).toEqual({
      ok: false,
      reason: 'LOW_BALANCE',
    });
  });

  it('accepts a card with exactly the hold', () => {
    expect(tapIn(card({ balancePaisa: 2_800 }), tapInInput()).ok).toBe(true);
  });

  it('refuses a blocked card, a bad signature and a rolled-back counter', () => {
    expect(tapIn(card(), tapInInput({ guard: allow({ blocked: true }) }))).toEqual({
      ok: false,
      reason: 'BLOCKED',
    });
    expect(tapIn(card(), tapInInput({ guard: allow({ signatureValid: false }) }))).toEqual({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
    expect(tapIn(card(), tapInInput({ guard: allow({ lastSeenCounter: 11 }) }))).toEqual({
      ok: false,
      reason: 'STALE_COUNTER',
    });
  });

  it('refuses a second tap-in on the vehicle already being ridden', () => {
    const riding = card({ trip: trip({ vehicle: BUS_A }) });
    expect(tapIn(riding, tapInInput({ vehicle: BUS_A }))).toEqual({
      ok: false,
      reason: 'TRIP_ALREADY_OPEN',
    });
  });

  it('checks the balance before touching an open trip', () => {
    const riding = card({ balancePaisa: 100, trip: trip({ vehicle: BUS_A }) });
    expect(tapIn(riding, tapInInput({ vehicle: BUS_B }))).toEqual({
      ok: false,
      reason: 'LOW_BALANCE',
    });
  });
});

describe('a forgotten tap-out', () => {
  it('keeps the old hold and opens the new trip in the same write', () => {
    const forgotten = trip({ vehicle: BUS_A, tripId: 'T-forgotten', holdPaisa: 2_800 });
    const riding = card({ balancePaisa: 197_200, trip: forgotten });

    const result = tapIn(riding, tapInInput({ vehicle: BUS_B, tripId: 'T-new' }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.abandonedTripId).toBe('T-forgotten');
    // The abandoned hold is forfeited: only the new hold comes off the balance.
    expect(result.record.balancePaisa).toBe(197_200 - 2_800);
    expect(result.record.trip?.vehicle).toBe(BUS_B);
    expect(result.record.trip?.tripId).toBe('T-new');
    // One write, so the counter moves once.
    expect(result.record.counter).toBe(riding.counter + 1);
  });

  it('leaves the holder unable to tap out of the trip they abandoned', () => {
    const riding = card({ balancePaisa: 197_200, trip: trip({ vehicle: BUS_A }) });
    const moved = tapIn(riding, tapInInput({ vehicle: BUS_B, tripId: 'T-new' }));
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(tapOut(asRead(moved.record), tapOutInput({ vehicle: BUS_A }))).toEqual({
      ok: false,
      reason: 'WRONG_VEHICLE',
    });
  });
});

describe('tapOut', () => {
  it('refunds the hold less the fare and closes the trip', () => {
    const riding = card({ balancePaisa: 197_200, trip: trip({ odometerMetres: 1_000 }) });
    const result = tapOut(riding, tapOutInput({ odometerMetres: 11_000 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.distanceMetres).toBe(10_000);
    expect(result.farePaisa).toBe(1_800);
    expect(result.refundPaisa).toBe(2_800 - 1_800);
    expect(result.record.balancePaisa).toBe(197_200 + 1_000);
    expect(result.record.trip).toBeNull();
    expect(result.record.counter).toBe(riding.counter + 1);
  });

  it('leaves the card down by exactly the fare across a whole journey', () => {
    const start = card({ balancePaisa: 200_000 });
    const after = tapIn(start, tapInInput());
    expect(after.ok).toBe(true);
    if (!after.ok) return;

    const done = tapOut(asRead(after.record), tapOutInput({ odometerMetres: 11_000 }));
    expect(done.ok).toBe(true);
    if (!done.ok) return;

    expect(done.record.balancePaisa).toBe(200_000 - done.farePaisa);
    expect(done.farePaisa).toBe(1_800);
    expect(done.record.counter).toBe(start.counter + 2);
  });

  it('charges the group fare recorded at tap-in', () => {
    const riding = card({ trip: trip({ groupSize: 3, holdPaisa: 12_800 }) });
    const result = tapOut(riding, tapOutInput({ odometerMetres: 11_000 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.farePaisa).toBe(groupFarePaisa(table, 'STUDENT', 10_000, 3));
    expect(result.farePaisa).toBe(1_800 + 3_300 * 2);
    expect(result.refundPaisa).toBe(12_800 - 8_400);
  });

  it('charges a tier that was already expired at boarding as REGULAR', () => {
    const expired = card({
      tierExpiry: NOW - 1,
      trip: trip({ holdPaisa: 5_000, startedAt: NOW }),
    });
    const result = tapOut(expired, tapOutInput({ odometerMetres: 11_000 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.farePaisa).toBe(3_300);
  });

  it('uses the tier the holder boarded with when it expires mid-trip', () => {
    // Valid at tap-in, expired by tap-out.
    const expiring = card({
      tierExpiry: NOW + 60,
      trip: trip({ holdPaisa: 2_800, startedAt: NOW }),
    });
    const result = tapOut(expiring, tapOutInput({ atEpochSeconds: NOW + 1_800 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.farePaisa).toBe(1_800);
    expect(result.refundPaisa).toBeGreaterThanOrEqual(0);
  });

  it('falls back to the straight line when the odometer did not move', () => {
    const riding = card({ trip: trip({ odometerMetres: 5_000 }) });
    const result = tapOut(riding, tapOutInput({ odometerMetres: 5_000 }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // About 11.6 km of straight line, scaled by 1.3, lands in the 20 km slab.
    expect(result.distanceMetres).toBeGreaterThan(15_000);
    expect(result.distanceMetres).toBeLessThan(15_200);
    // Rs 44 at 45% off is Rs 24.20, which is Rs 24.
    expect(result.farePaisa).toBe(2_400);
    expect(result.refundPaisa).toBe(2_800 - 2_400);
  });

  it('refuses a tap-out with no trip open', () => {
    expect(tapOut(card(), tapOutInput())).toEqual({ ok: false, reason: 'NO_OPEN_TRIP' });
  });

  it('refuses a tap-out on a different vehicle', () => {
    const riding = card({ trip: trip({ vehicle: BUS_A }) });
    expect(tapOut(riding, tapOutInput({ vehicle: BUS_B }))).toEqual({
      ok: false,
      reason: 'WRONG_VEHICLE',
    });
  });

  it('refuses a blocked card, a bad signature and a rolled-back counter', () => {
    const riding = card({ trip: trip() });
    expect(tapOut(riding, tapOutInput({ guard: allow({ blocked: true }) })).ok).toBe(false);
    expect(tapOut(riding, tapOutInput({ guard: allow({ signatureValid: false }) }))).toEqual({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
    expect(tapOut(riding, tapOutInput({ guard: allow({ lastSeenCounter: 99 }) }))).toEqual({
      ok: false,
      reason: 'STALE_COUNTER',
    });
  });

  it('never refunds less than nothing, for any tier, group and distance', () => {
    for (const tier of ['REGULAR', 'STUDENT', 'SENIOR', 'TOURIST'] as const) {
      for (let groupSize = 1; groupSize <= 4; groupSize += 1) {
        const opened = tapIn(
          card({ tier, balancePaisa: BALANCE_CAP_PAISA }),
          tapInInput({ groupSize }),
        );
        expect(opened.ok).toBe(true);
        if (!opened.ok) continue;

        for (const metres of [0, 4_999, 5_000, 12_000, 20_000, 80_000]) {
          const closed = tapOut(
            asRead(opened.record),
            tapOutInput({ odometerMetres: 1_000 + metres }),
          );
          expect(closed.ok).toBe(true);
          if (!closed.ok) continue;
          expect(closed.refundPaisa).toBeGreaterThanOrEqual(0);
          expect(closed.record.balancePaisa).toBeLessThanOrEqual(BALANCE_CAP_PAISA);
        }
      }
    }
  });
});

describe('applyTopUp', () => {
  it('credits the next sequence in line', () => {
    const result = applyTopUp(card({ balancePaisa: 100_000, lastTopUpSequence: 3 }), topUpInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.record.balancePaisa).toBe(150_000);
    expect(result.record.lastTopUpSequence).toBe(4);
    expect(result.record.counter).toBe(11);
    expect(result.record.deviceId).toBe('TOPUP-KTM-02');
  });

  it('refuses a replay of the sequence already applied', () => {
    expect(
      applyTopUp(card({ balancePaisa: 100_000 }), topUpInput({ sequence: 3 })),
    ).toEqual({ ok: false, reason: 'OUT_OF_SEQUENCE' });
  });

  it('refuses a skipped sequence', () => {
    expect(
      applyTopUp(card({ balancePaisa: 100_000 }), topUpInput({ sequence: 5 })),
    ).toEqual({ ok: false, reason: 'OUT_OF_SEQUENCE' });
  });

  it('cannot be applied twice for the same money', () => {
    const base = card({ balancePaisa: 100_000, lastTopUpSequence: 3 });
    const first = applyTopUp(base, topUpInput({ sequence: 4 }));
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(applyTopUp(asRead(first.record), topUpInput({ sequence: 4 }))).toEqual({
      ok: false,
      reason: 'OUT_OF_SEQUENCE',
    });
  });

  it('refuses to go over the balance cap', () => {
    expect(
      applyTopUp(
        card({ balancePaisa: 190_000 }),
        topUpInput({ sequence: 4, amountPaisa: 10_001 }),
      ),
    ).toEqual({ ok: false, reason: 'BALANCE_CAP_EXCEEDED' });
  });

  it('allows a top-up that lands exactly on the cap', () => {
    const result = applyTopUp(
      card({ balancePaisa: 190_000 }),
      topUpInput({ sequence: 4, amountPaisa: 10_000 }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.record.balancePaisa).toBe(BALANCE_CAP_PAISA);
  });

  it('knows the cap is Rs 2,000', () => {
    expect(BALANCE_CAP_PAISA).toBe(200_000);
  });

  it('refuses an amount that is zero, negative or not whole paisa', () => {
    for (const amountPaisa of [0, -100, 12.5]) {
      expect(applyTopUp(card({ balancePaisa: 1_000 }), topUpInput({ amountPaisa }))).toEqual({
        ok: false,
        reason: 'INVALID_AMOUNT',
      });
    }
  });

  it('refuses a blocked card, a bad signature and a rolled-back counter', () => {
    const base = card({ balancePaisa: 100_000 });
    expect(applyTopUp(base, topUpInput({ guard: allow({ blocked: true }) }))).toEqual({
      ok: false,
      reason: 'BLOCKED',
    });
    expect(applyTopUp(base, topUpInput({ guard: allow({ signatureValid: false }) }))).toEqual({
      ok: false,
      reason: 'BAD_SIGNATURE',
    });
    expect(applyTopUp(base, topUpInput({ guard: allow({ lastSeenCounter: 11 }) }))).toEqual({
      ok: false,
      reason: 'STALE_COUNTER',
    });
  });
});

describe('every write', () => {
  it('moves the counter by exactly one', () => {
    const base = card({ balancePaisa: 100_000, counter: 41 });

    const opened = tapIn(base, tapInInput());
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.record.counter).toBe(42);

    const closed = tapOut(asRead(opened.record), tapOutInput());
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.record.counter).toBe(43);

    const credited = applyTopUp(asRead(closed.record), topUpInput({ sequence: 4 }));
    expect(credited.ok).toBe(true);
    if (!credited.ok) return;
    expect(credited.record.counter).toBe(44);
  });

  it('leaves a record that still fits on the tag', () => {
    const opened = tapIn(card(), tapInInput({ groupSize: 9 }));
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(cardRecordByteSize(asRead(opened.record))).toBeLessThanOrEqual(
      MAX_CARD_RECORD_BYTES,
    );
  });

  it('never changes the card id, version or tier', () => {
    const base = card({ balancePaisa: 100_000 });
    const opened = tapIn(base, tapInInput());
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.record.cardId).toBe(base.cardId);
    expect(opened.record.version).toBe(base.version);
    expect(opened.record.tier).toBe(base.tier);
    expect(opened.record.tierExpiry).toBe(base.tierExpiry);
  });

  it('does not mutate the record it was given', () => {
    const base = card({ balancePaisa: 100_000, trip: null });
    const snapshot = JSON.stringify(base);
    tapIn(base, tapInInput());
    applyTopUp(base, topUpInput());
    expect(JSON.stringify(base)).toBe(snapshot);
  });
});

describe('an expired tier', () => {
  it('costs the holder the regular fare for the whole journey', () => {
    const expired = card({ balancePaisa: 200_000, tierExpiry: NOW - YEAR_SECONDS });
    const opened = tapIn(expired, tapInInput());
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.holdPaisa).toBe(5_000);

    const closed = tapOut(asRead(opened.record), tapOutInput({ odometerMetres: 11_000 }));
    expect(closed.ok).toBe(true);
    if (!closed.ok) return;
    expect(closed.farePaisa).toBe(3_300);
    expect(closed.record.balancePaisa).toBe(200_000 - 3_300);
  });
});
