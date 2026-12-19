/**
 * Trip distance from GPS.
 *
 * The odometer adds up the gaps between fixes, throwing away fixes it cannot
 * trust. A trip's distance is the odometer at tap-out minus the odometer at
 * tap-in, and when that is unavailable it falls back to the straight line
 * between the two taps, scaled up for the fact that roads bend.
 */

export const EARTH_RADIUS_METRES = 6_371_008.8;

/** Fixes less accurate than this say nothing useful about distance. */
export const MAX_FIX_ACCURACY_METRES = 50;

/** 40 m/s is 144 km/h. Faster than this is a glitch, not a bus. */
export const MAX_PLAUSIBLE_SPEED_MPS = 40;

/** Roads are longer than the straight line. Applied only to the fallback. */
export const STRAIGHT_LINE_ROAD_FACTOR = 1.3;

/** 5 decimal places is about 1.1 m, and keeps a card record small. */
export const COORDINATE_DECIMALS = 5;

export type Point = { lat: number; lng: number };

export type GpsFix = Point & {
  accuracyMetres: number;
  atEpochSeconds: number;
};

export type Odometer = {
  /** Whole metres travelled. */
  metres: number;
  /** The last fix that was trusted enough to measure from. */
  lastFix: GpsFix | null;
};

export function roundCoordinate(value: number): number {
  const scale = 10 ** COORDINATE_DECIMALS;
  return Math.round(value * scale) / scale;
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance in metres. */
export function straightLineMetres(from: Point, to: Point): number {
  const fromLat = toRadians(from.lat);
  const toLat = toRadians(to.lat);
  const deltaLat = toRadians(to.lat - from.lat);
  const deltaLng = toRadians(to.lng - from.lng);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(fromLat) * Math.cos(toLat) * Math.sin(deltaLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METRES * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Two taps closer together than this say nothing: phones disagree on the place. */
const COPIED_CARD_MIN_METRES = 2000;
/** Two phones' clocks can differ by this much without being wrong. */
const COPIED_CARD_CLOCK_SECONDS = 120;

/** True when no vehicle could have carried one card between two places in the time. */
export function isImpossibleMove(from: Point, to: Point, seconds: number): boolean {
  const reachable =
    COPIED_CARD_MIN_METRES + MAX_PLAUSIBLE_SPEED_MPS * (seconds + COPIED_CARD_CLOCK_SECONDS);
  return straightLineMetres(from, to) > reachable;
}

/**
 * How far along a route each stop is, in whole metres: the straight lines from
 * stop to stop added up. A stop with a known distance uses that instead, and the
 * stops after it carry on from there.
 */
export function metresAlongRoute(
  stops: readonly (Point & { manualMetres: number | null })[],
): number[] {
  const metres: number[] = [];
  stops.forEach((stop, i) => {
    const worked =
      i === 0 ? 0 : metres[i - 1] + Math.round(straightLineMetres(stops[i - 1], stop));
    metres.push(stop.manualMetres ?? worked);
  });
  return metres;
}

export function newOdometer(): Odometer {
  return { metres: 0, lastFix: null };
}

/**
 * Fold one GPS fix into an odometer.
 *
 * A fix that is too inaccurate is dropped outright: it cannot be measured from
 * either. A fix that implies an impossible speed does not add distance, but it
 * does become the new anchor, because the vehicle really is somewhere else and
 * only that one segment is untrustworthy. Fixes that arrive out of order are
 * ignored.
 *
 * A device that teleports on every fix therefore accrues no distance. Tap-in
 * holds the maximum fare, so the exposure is bounded by the fare table.
 */
export function addFix(odometer: Odometer, fix: GpsFix): Odometer {
  if (fix.accuracyMetres > MAX_FIX_ACCURACY_METRES) return odometer;

  const previous = odometer.lastFix;
  if (previous === null) return { metres: odometer.metres, lastFix: fix };

  const seconds = fix.atEpochSeconds - previous.atEpochSeconds;
  if (seconds <= 0) return odometer;

  const metres = straightLineMetres(previous, fix);
  if (metres / seconds > MAX_PLAUSIBLE_SPEED_MPS) {
    return { metres: odometer.metres, lastFix: fix };
  }
  return { metres: Math.round(odometer.metres + metres), lastFix: fix };
}

export type TripDistanceInput = {
  odometerAtTapIn: number;
  odometerAtTapOut: number;
  tapInPoint: Point;
  tapOutPoint: Point;
};

/**
 * Trip distance in whole metres. Uses the odometer when it moved forward,
 * otherwise the straight line between the taps times STRAIGHT_LINE_ROAD_FACTOR.
 */
export function tripDistanceMetres(input: TripDistanceInput): number {
  const travelled = input.odometerAtTapOut - input.odometerAtTapIn;
  if (travelled > 0) return Math.round(travelled);
  return Math.round(
    straightLineMetres(input.tapInPoint, input.tapOutPoint) * STRAIGHT_LINE_ROAD_FACTOR,
  );
}
