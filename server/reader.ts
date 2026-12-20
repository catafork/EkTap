/**
 * The conductor phone's API. The phone reads a card's tag serial only; the
 * balance is the card's CARD_FLOAT account in the ledger, and every fare is
 * worked out here with shared/fares.ts before it is posted.
 *
 *   GET  /api/auth/buses?code=X     buses of the operator that the driver with code X works for
 *   POST /api/auth/device           pair a phone with a bus, returns its token
 *   POST /api/sync/events           upload taps, each processed at most once
 *   GET  /api/sync/card/:uid        one card, for a card the phone has not seen
 *   GET  /api/sync/state?since=T    route, fares, rules, the driver's day and the cards changed since T
 */

import { createHash, randomBytes } from 'node:crypto';
import { and, asc, between, desc, eq, gte, lt, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { Router } from 'express';
import type { RequestHandler, Response } from 'express';
import type {
  BusesResponse,
  DemoPositionResponse,
  PairDeviceRequest,
  PairDeviceResponse,
  PhoneCard,
  StateResponse,
  SyncEventsResponse,
  TapEvent,
  TapResult,
  TapStatus,
} from '../shared/api.js';
import { isCardId, normaliseCardId } from '../shared/cardId.js';
import { effectiveTier } from '../shared/cardRecord.js';
import type { Tier } from '../shared/cardRecord.js';
import { tripDistanceMetres } from '../shared/distance.js';
import {
  fareTableFor,
  findFareTable,
  maxGroupFarePaisa,
  passengerFarePaisa,
  TIER_DISCOUNT_PERCENT,
} from '../shared/fares.js';
import type { FareTable } from '../shared/fares.js';
import { splitFare } from '../shared/split.js';
import { lookForAnomalies, rejectedTap, saveFindings } from './anomalies.js';
import { saveUnknownCard, selectCards } from './cards.js';
import {
  CARD_SYNC_OVERLAP_MS,
  FORGOTTEN_TRIP_MS,
  READER_CLOCK_TOLERANCE_MS,
  READER_DEBOUNCE_SECONDS,
  READER_MAX_EVENTS_PER_SYNC,
  READER_NEGATIVE_LIMIT_PAISA,
  READER_OFFLINE_RIDE_CAP_PER_DAY,
  REVOKED_UPLOAD_MS,
} from './config.js';
import type { Db } from './db/client.js';
import {
  cards,
  demoPositions,
  devices,
  drivers,
  ledgerEntries,
  ledgerTransactions,
  operators,
  readerEvents,
  routes,
  routeStops,
  trips,
  vehicles,
} from './db/schema.js';
import { ApiProblem, causeOf } from './errors.js';
import { epochSeconds, loadFareTables } from './fareTables.js';
import { newId } from './ids.js';
import { badRequest } from './input.js';
import type { Unchecked } from './input.js';
import { postTransaction, reverseTransaction } from './ledger.js';
import { getDriverToday } from './reports.js';
import { giveBackTry, takeTry } from './signInTries.js';
import { fuelTakenToday, ruleAt } from './splitRules.js';

/** The phone's fare table has no "above the top slab" field, so that fare becomes a last slab this far out. */
const OPEN_ENDED_SLAB_KM = 1_000_000;

/** Names the database lock that settleTrip takes. Any number no other lock uses. */
const SETTLE_LOCK = 1;

type ReaderDevice = {
  id: string;
  driverId: string;
  /** Set for a revoked phone that is still allowed to upload its earlier taps. */
  revokedAt: Date | null;
  vehicleId: string;
  operatorId: string;
  routeId: string;
  fareRegion: string;
};

type Trip = typeof trips.$inferSelect;

/** A tap with every field checked and the ones the server does not use left out. */
type EventIn = Required<Omit<TapEvent, 'ts'>>;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const EVENT_TYPES = new Set(['ON', 'OFF', 'END', 'CANCEL']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalCoordinate(value: unknown, limit: number): number | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit
    ? value
    : undefined;
}

/** A tap as the phone sent it, or null when any field is unusable. */
export function parseEvent(raw: unknown): EventIn | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = raw as Unchecked<TapEvent>;
  const lat = optionalCoordinate(e.lat, 90);
  const lng = optionalCoordinate(e.lng, 180);
  if (
    typeof e.clientId !== 'string' ||
    !UUID.test(e.clientId) ||
    typeof e.type !== 'string' ||
    !EVENT_TYPES.has(e.type) ||
    typeof e.cardUid !== 'string' ||
    normaliseCardId(e.cardUid) === '' ||
    typeof e.tripClientId !== 'string' ||
    typeof e.odometerKm !== 'number' ||
    !Number.isFinite(e.odometerKm) ||
    e.odometerKm < 0 ||
    typeof e.deviceTs !== 'string' ||
    Number.isNaN(Date.parse(e.deviceTs)) ||
    lat === undefined ||
    lng === undefined
  ) {
    return null;
  }
  return {
    clientId: e.clientId,
    type: e.type as EventIn['type'],
    cardUid: normaliseCardId(e.cardUid),
    tripClientId: e.tripClientId,
    odometerKm: e.odometerKm,
    lat,
    lng,
    deviceTs: e.deviceTs,
    // Nobody is charged this, so a strange one is no reason to refuse the tap.
    fare: typeof e.fare === 'number' && Number.isSafeInteger(e.fare) ? e.fare : null,
  };
}

function tierAt(card: typeof cards.$inferSelect, at: Date): Tier {
  return effectiveTier(card.tier, epochSeconds(card.tierExpiry), epochSeconds(at));
}

/**
 * Whether money was ever put on a card: a top-up of any kind, or the balance of a
 * lost card. A fare that was given back is money in too, but nobody paid it.
 */
const CAN_OWE = sql<boolean>`coalesce(bool_or(${ledgerEntries.amountPaisa} > 0 and exists (
  select from ${ledgerTransactions}
  where ${ledgerTransactions.id} = ${ledgerEntries.transactionId}
    and ${ledgerTransactions.kind} in ('TOP_UP', 'TRANSFER')
)), false)`;

/** Cards as the phone stores them. */
async function phoneCards(db: Db, where: SQL | undefined, now: Date): Promise<PhoneCard[]> {
  const rows = await selectCards(db, where, { canOwe: CAN_OWE });
  return rows.map(({ card, balancePaisa, canOwe }) => ({
    uid: card.tagSerial,
    passengerType: tierAt(card, now).toLowerCase() as PhoneCard['passengerType'],
    passengerName: null,
    balancePaisa,
    canOwe,
    blocked: card.status === 'BLOCKED',
    linked: card.holderId !== null,
    updatedAt: card.updatedAt.toISOString(),
  }));
}

/** Cards that changed after `since`. A tier that ran out since then changed too. */
function changedSince(since: Date, now: Date): SQL | undefined {
  const from = new Date(since.getTime() - CARD_SYNC_OVERLAP_MS);
  return or(gte(cards.updatedAt, from), between(cards.tierExpiry, from, now));
}

const REVOKED = 'This phone was revoked. Sign in again to start a new shift.';

function notPaired(): ApiProblem {
  return new ApiProblem('NOT_PAIRED', 'This phone is not signed in.');
}

/**
 * Bearer token of a paired phone. 401 for an unknown token, 403 once the phone
 * is revoked. With lateUploads, a revoked phone gets in for a while longer and
 * the route must look at revokedAt.
 */
function readerAuth(db: Db, { lateUploads }: { lateUploads: boolean }): RequestHandler {
  return async (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (token === undefined) throw notPaired();
    const [row] = await db
      .select({
        id: devices.id,
        driverId: devices.driverId,
        revokedAt: devices.revokedAt,
        vehicleId: vehicles.id,
        operatorId: vehicles.operatorId,
        routeId: vehicles.routeId,
        fareRegion: routes.fareRegion,
      })
      .from(devices)
      .innerJoin(vehicles, eq(vehicles.id, devices.vehicleId))
      .innerJoin(routes, eq(routes.id, vehicles.routeId))
      .where(eq(devices.tokenHash, hashToken(token)));
    if (row === undefined) throw notPaired();
    const uploading =
      lateUploads &&
      row.revokedAt !== null &&
      Date.now() - row.revokedAt.getTime() < REVOKED_UPLOAD_MS;
    if (row.revokedAt !== null && !uploading) throw new ApiProblem('DEVICE_REVOKED', REVOKED);
    res.locals.device = row satisfies ReaderDevice;
    next();
  };
}

/**
 * Post a fare: the card pays, and the operator and driver saved on the trip share
 * it by the split saved on the trip. Returns what went to the day's fuel.
 */
async function postFare(
  db: Db,
  trip: Trip,
  farePaisa: number,
  idempotencyKey: string,
): Promise<number> {
  if (farePaisa === 0) return 0;
  const fuelTaken = trip.dailyFuelPaisa === 0 ? 0 : await fuelTakenToday(db, trip);
  const { fuelPaisa, ownerPaisa, driverPaisa } = splitFare(farePaisa, trip, fuelTaken);
  await postTransaction(db, {
    kind: 'FARE',
    idempotencyKey,
    entries: [
      { account: 'CARD_FLOAT', cardId: trip.cardId, amountPaisa: -farePaisa },
      ...(ownerPaisa > 0 ? [{ account: 'OPERATOR_PAYABLE' as const, operatorId: trip.operatorId, amountPaisa: ownerPaisa }] : []),
      ...(driverPaisa > 0 ? [{ account: 'DRIVER_PAYABLE' as const, driverId: trip.driverId, amountPaisa: driverPaisa }] : []),
    ],
  });
  return fuelPaisa;
}

/** The fares in force when the trip began, or now when the trip's date is not one we have fares for. */
async function fareTableOf(db: Db, trip: Trip, fares: readonly FareTable[]): Promise<FareTable> {
  const [route] = await db.select().from(routes).where(eq(routes.id, trip.routeId));
  return (
    findFareTable(route.fareRegion, epochSeconds(trip.startedAt), fares) ??
    fareTableFor(route.fareRegion, epochSeconds(new Date()), fares)
  );
}

/**
 * Write a trip's outcome and charge it. A trip that was already charged for a
 * forgotten tap-out gets that charge reversed before the real one is posted.
 */
async function settleTrip(
  db: Db,
  trip: Trip,
  outcome: {
    status: 'CLOSED' | 'AUTO_CLOSED';
    endedAt: Date;
    distanceMetres: number | null;
    fullFarePaisa: number;
    farePaisa: number;
  },
): Promise<void> {
  // ledger_transactions.trip_id is read out of this key.
  const fareKey = `fare:${trip.id}`;
  const correcting = trip.status === 'AUTO_CLOSED';
  if (correcting) {
    const [charged] = await db
      .select({ id: ledgerTransactions.id })
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.idempotencyKey, fareKey));
    await reverseTransaction(db, charged.id);
  }
  const fuelPaisa = await postFare(db, trip, outcome.farePaisa, correcting ? `${fareKey}:corrected` : fareKey);

  // Held until this is committed, so trips become visible in the order of their
  // numbers. Without it a page asking for what came after 7 could be shown 9
  // before 8 is committed, and would then never ask for 8.
  await db.execute(sql`select pg_advisory_xact_lock(${SETTLE_LOCK}, 0)`);
  await db
    .update(trips)
    .set({
      ...outcome,
      discountPaisa: outcome.fullFarePaisa - outcome.farePaisa,
      fuelPaisa,
      settledAt: sql`clock_timestamp()`,
      settleNumber: sql`nextval('trip_settle_number')`,
    })
    .where(eq(trips.id, trip.id));
}

/** Close a trip at this tap's odometer and position, charge it, and return the fare. */
async function closeTrip(
  db: Db,
  trip: Trip,
  closing: { odometerMetres: number; lat: number | null; lng: number | null; at: Date },
  status: 'CLOSED' | 'AUTO_CLOSED',
  charge: boolean,
  fares: readonly FareTable[],
): Promise<number> {
  const [tapIn] = await db
    .select()
    .from(readerEvents)
    .where(and(eq(readerEvents.tripId, trip.id), eq(readerEvents.type, 'ON')));
  const from = tapIn ?? { odometerMetres: closing.odometerMetres, lat: null, lng: null };
  const travelled = closing.odometerMetres - from.odometerMetres;
  const distanceMetres =
    travelled > 0 || from.lat === null || from.lng === null || closing.lat === null || closing.lng === null
      ? Math.max(0, travelled)
      : tripDistanceMetres({
          odometerAtTapIn: from.odometerMetres,
          odometerAtTapOut: closing.odometerMetres,
          tapInPoint: { lat: from.lat, lng: from.lng },
          tapOutPoint: { lat: closing.lat, lng: closing.lng },
        });

  const table = await fareTableOf(db, trip, fares);
  const fullFarePaisa = charge ? passengerFarePaisa(table, 'REGULAR', distanceMetres) : 0;
  const farePaisa = charge ? passengerFarePaisa(table, trip.tier, distanceMetres) : 0;
  await settleTrip(db, trip, { status, endedAt: closing.at, distanceMetres, fullFarePaisa, farePaisa });
  return farePaisa;
}

/**
 * Close every trip that has been open too long at the most its passenger could
 * have been charged. If the real tap-out syncs later, applyEvent corrects it.
 */
export async function closeForgottenTrips(db: Db, now: Date): Promise<number> {
  const forgotten = and(
    eq(trips.status, 'OPEN'),
    lt(trips.startedAt, new Date(now.getTime() - FORGOTTEN_TRIP_MS)),
  );
  const fares = await loadFareTables(db);
  const found = await db.select({ id: trips.id, cardId: trips.cardId }).from(trips).where(forgotten);
  let closed = 0;
  for (const { id, cardId } of found) {
    await db.transaction(async (tx) => {
      await tx.select().from(cards).where(eq(cards.id, cardId)).for('no key update');
      // Read again under the lock: the tap-out may have arrived in the meantime.
      const [trip] = await tx.select().from(trips).where(and(eq(trips.id, id), forgotten));
      if (trip === undefined) return;
      const table = await fareTableOf(tx, trip, fares);
      await settleTrip(tx, trip, {
        status: 'AUTO_CLOSED',
        endedAt: now,
        distanceMetres: null,
        fullFarePaisa: maxGroupFarePaisa(table, 'REGULAR', trip.groupSize),
        farePaisa: maxGroupFarePaisa(table, trip.tier, trip.groupSize),
      });
      closed += 1;
    });
  }
  return closed;
}

/** A phone's clock is wrong when we had no fares on its date, or when that date is still to come. */
function isClockWrong(
  device: ReaderDevice,
  tappedAt: Date,
  receivedAt: Date,
  fares: readonly FareTable[],
): boolean {
  return (
    findFareTable(device.fareRegion, epochSeconds(tappedAt), fares) === null ||
    tappedAt.getTime() > receivedAt.getTime() + READER_CLOCK_TOLERANCE_MS
  );
}

/** Apply one tap. Runs inside a transaction; a tap already stored returns what it got the first time. */
export async function applyEvent(
  db: Db,
  device: ReaderDevice,
  e: EventIn,
  fares: readonly FareTable[],
): Promise<{ result: TapResult; staleClosed: number }> {
  // A copy of this tap arriving at the same moment waits here, then finds it stored.
  await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${e.clientId}::uuid::text, 0))`);
  const [seen] = await db.select().from(readerEvents).where(eq(readerEvents.clientId, e.clientId));
  if (seen !== undefined) {
    return {
      result: { clientId: e.clientId, status: seen.status.toLowerCase() as TapStatus, serverFare: seen.farePaisa ?? undefined },
      staleClosed: 0,
    };
  }

  const tappedAt = new Date(e.deviceTs);
  const receivedAt = new Date();
  const clockWrong = isClockWrong(device, tappedAt, receivedAt, fares);
  const at = clockWrong ? receivedAt : tappedAt;
  const odometerMetres = Math.round(e.odometerKm * 1000);
  const stored = {
    clientId: e.clientId,
    type: e.type,
    cardUid: e.cardUid,
    deviceId: device.id,
    shiftTripId: e.tripClientId,
    odometerMetres,
    lat: e.lat,
    lng: e.lng,
    tappedAt,
    clockWrong,
    needsReview: device.revokedAt !== null,
    phoneFarePaisa: e.fare,
  };

  // Locked until this tap is committed, so one card's taps and charges happen one at a time.
  const [card] = await db
    .select()
    .from(cards)
    .where(eq(cards.tagSerial, e.cardUid))
    .for('no key update');
  // A ride starts only on a card linked to an account. One already on board may still get off.
  if (card === undefined || (card.holderId === null && e.type === 'ON')) {
    await db.insert(readerEvents).values({ ...stored, status: 'UNKNOWN_CARD' });
    return { result: { clientId: e.clientId, status: 'unknown_card' }, staleClosed: 0 };
  }

  // This phone's trip for the card on this bus run: the open one, else the latest.
  // A trip on another phone is never touched. Its own tap-out may not have synced yet.
  const [trip] = await db
    .select()
    .from(trips)
    .where(
      and(
        eq(trips.cardId, card.id),
        eq(trips.deviceId, device.id),
        eq(trips.shiftTripId, e.tripClientId),
      ),
    )
    .orderBy(desc(eq(trips.status, 'OPEN')), desc(trips.startedAt))
    .limit(1);

  if (e.type === 'ON') {
    let staleClosed = 0;
    if (trip?.status === 'OPEN') {
      // The card boards twice on the same run: the passenger forgot to tap off.
      // It is charged its minimum fare, the same as a tap-off where it began.
      const [first] = await db
        .select()
        .from(readerEvents)
        .where(and(eq(readerEvents.tripId, trip.id), eq(readerEvents.type, 'ON')));
      await closeTrip(
        db,
        trip,
        { odometerMetres: first?.odometerMetres ?? 0, lat: null, lng: null, at },
        'AUTO_CLOSED',
        true,
        fares,
      );
      staleClosed = 1;
    }
    const tripId = newId();
    const split = await ruleAt(db, device.operatorId, device.vehicleId, at);
    await db.insert(trips).values({
      id: tripId,
      cardId: card.id,
      vehicleId: device.vehicleId,
      operatorId: device.operatorId,
      routeId: device.routeId,
      deviceId: device.id,
      driverId: device.driverId,
      shiftTripId: e.tripClientId,
      tier: tierAt(card, at),
      groupSize: 1,
      startedAt: at,
      ...split,
    });
    await db.insert(readerEvents).values({ ...stored, status: 'ACCEPTED', cardId: card.id, tripId });
    return { result: { clientId: e.clientId, status: 'accepted' }, staleClosed };
  }

  // AUTO_CLOSED here means the tap-out was given up on, and this is it, late.
  if (trip?.status !== 'OPEN' && trip?.status !== 'AUTO_CLOSED') {
    await db.insert(readerEvents).values({ ...stored, status: 'NO_OPEN_TRIP', cardId: card.id });
    // The phone took a fare off its own copy of the balance. Have it fetch the real one.
    await db.update(cards).set({ updatedAt: sql`now()` }).where(eq(cards.id, card.id));
    return { result: { clientId: e.clientId, status: 'no_open_trip' }, staleClosed: 0 };
  }

  const farePaisa = await closeTrip(
    db,
    trip,
    { odometerMetres, lat: e.lat, lng: e.lng, at },
    'CLOSED',
    e.type !== 'CANCEL',
    fares,
  );
  await db
    .insert(readerEvents)
    .values({ ...stored, status: 'ACCEPTED', cardId: card.id, tripId: trip.id, farePaisa });
  return { result: { clientId: e.clientId, status: 'accepted', serverFare: farePaisa }, staleClosed: 0 };
}

/**
 * True when the database, not the tap, is the problem. The phone must keep such
 * a tap and send it again, so it may not be answered with "rejected". Postgres
 * codes starting 22 and 23 mean the data itself was refused.
 */
function isServerTrouble(error: unknown): boolean {
  const { code } = causeOf(error);
  return typeof code === 'string' && !/^2[23]/.test(code);
}

/** Keep a tap we could not use, for a person to look at, and tell the phone to forget it. */
async function rejectEvent(db: Db, device: ReaderDevice, raw: unknown, reason: string): Promise<TapResult> {
  await saveFindings(db, [rejectedTap(device.id, JSON.stringify(raw), reason)]);
  const clientId = (raw as { clientId?: unknown } | null)?.clientId;
  return { clientId: typeof clientId === 'string' ? clientId : '', status: 'rejected' };
}

/** Note that the phone was in touch, for its owner to see. */
async function saveSyncTime(db: Db, device: ReaderDevice): Promise<void> {
  await db.update(devices).set({ lastSyncAt: sql`now()` }).where(eq(devices.id, device.id));
}

function tooManyTries(): ApiProblem {
  return new ApiProblem('TOO_MANY_TRIES', 'Too many wrong codes. Wait 15 minutes and try again.');
}

/** The driver who signs in with this code, if their operator is approved. */
async function findDriver(db: Db, code: string) {
  const [driver] = await db
    .select({ id: drivers.id, operatorId: drivers.operatorId })
    .from(drivers)
    .innerJoin(operators, eq(operators.id, drivers.operatorId))
    .where(
      and(
        eq(drivers.code, code.trim().toUpperCase()),
        eq(drivers.status, 'ACTIVE'),
        eq(operators.status, 'APPROVED'),
      ),
    );
  return driver;
}

export function readerRouter(db: Db): Router {
  const router = Router();

  router.get('/auth/buses', async (req, res: Response<BusesResponse>) => {
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    if (code === '') {
      res.json([]);
      return;
    }
    const ip = String(req.ip);
    if (!(await takeTry(db, ip))) throw tooManyTries();
    const driver = await findDriver(db, code);
    if (driver === undefined) {
      res.json([]);
      return;
    }
    await giveBackTry(db, ip);
    const rows = await db
      .select({ id: vehicles.id, plate: vehicles.plate, routeName: routes.name, operatorName: operators.name })
      .from(vehicles)
      .innerJoin(operators, eq(operators.id, vehicles.operatorId))
      .innerJoin(routes, eq(routes.id, vehicles.routeId))
      .where(and(eq(vehicles.operatorId, driver.operatorId), eq(vehicles.status, 'ACTIVE')))
      .orderBy(asc(vehicles.id));
    res.json(rows);
  });

  router.post('/auth/device', async (req, res: Response<PairDeviceResponse>) => {
    const { code, busId, conductorName } = (req.body ?? {}) as Unchecked<PairDeviceRequest>;
    if (
      typeof code !== 'string' ||
      typeof busId !== 'string' ||
      typeof conductorName !== 'string' ||
      conductorName.trim() === ''
    ) {
      throw badRequest('code, busId and conductorName are all needed.');
    }
    const ip = String(req.ip);
    if (!(await takeTry(db, ip))) throw tooManyTries();
    const driver = await findDriver(db, code);
    const [bus] =
      driver === undefined
        ? []
        : await db
            .select({ id: vehicles.id, plate: vehicles.plate, routeName: routes.name })
            .from(vehicles)
            .innerJoin(routes, eq(routes.id, vehicles.routeId))
            .where(
              and(
                eq(vehicles.id, busId),
                eq(vehicles.operatorId, driver.operatorId),
                eq(vehicles.status, 'ACTIVE'),
              ),
            );
    if (driver === undefined || bus === undefined) {
      throw new ApiProblem('UNKNOWN_CODE_OR_BUS', 'This code does not work for that vehicle.');
    }
    await giveBackTry(db, ip);
    const token = randomBytes(32).toString('base64url');
    const deviceId = newId();
    await db.insert(devices).values({
      id: deviceId,
      vehicleId: bus.id,
      driverId: driver.id,
      driverName: conductorName.trim(),
      tokenHash: hashToken(token),
    });
    res.json({ token, deviceId, bus });
  });

  const paired = readerAuth(db, { lateUploads: false });
  const pairedOrUploading = readerAuth(db, { lateUploads: true });

  router.get('/sync/card/:uid', pairedOrUploading, async (req, res: Response<PhoneCard>) => {
    if ((res.locals.device as ReaderDevice).revokedAt !== null) {
      // Not 403: the app would lock itself and never upload the taps it still holds.
      throw new ApiProblem('DEVICE_REVOKED', REVOKED, 409);
    }
    const uid = normaliseCardId(String(req.params.uid));
    const [card] = isCardId(uid) ? await phoneCards(db, eq(cards.tagSerial, uid), new Date()) : [];
    if (card?.linked === false) {
      throw new ApiProblem('UNKNOWN_CARD', 'This card is not linked to an account.');
    }
    if (card === undefined) {
      // The app sends no tap for a card like this, so this is the only trace of it.
      if (isCardId(uid)) await saveUnknownCard(db, uid);
      throw new ApiProblem('UNKNOWN_CARD', 'This card is not registered.');
    }
    res.json(card);
  });

  router.get('/sync/state', paired, async (req, res: Response<StateResponse>) => {
    const device = res.locals.device as ReaderDevice;
    const now = new Date();
    const [bus] = await db
      .select({ id: vehicles.id, plate: vehicles.plate, operatorName: operators.name })
      .from(vehicles)
      .innerJoin(operators, eq(operators.id, vehicles.operatorId))
      .where(eq(vehicles.id, device.vehicleId));
    const [driver] = await db.select().from(drivers).where(eq(drivers.id, device.driverId));
    const { ownerPercent } = await ruleAt(db, device.operatorId, device.vehicleId, now);
    const today = await getDriverToday(db, device.operatorId, device.driverId);
    const [route] = await db.select().from(routes).where(eq(routes.id, device.routeId));
    const stops = await db
      .select()
      .from(routeStops)
      .where(eq(routeStops.routeId, route.id))
      .orderBy(asc(routeStops.seq));
    const table = fareTableFor(route.fareRegion, epochSeconds(now), await loadFareTables(db));
    await saveSyncTime(db, device);
    // A phone's first sync has no `since` and gets every card, so it can take fares offline.
    const since = new Date(String(req.query.since));
    const changed = Number.isNaN(since.getTime()) ? undefined : changedSince(since, now);

    res.json({
      serverTime: now.toISOString(),
      bus,
      driver: {
        name: driver.name,
        driverPercent: 100 - ownerPercent,
        today: {
          trips: today.trips,
          farePaisa: today.earningsPaisa,
          driverPaisa: today.driverPaisa,
        },
      },
      route: {
        id: route.id,
        name: route.name,
        stops: stops.map((stop) => ({
          id: `${stop.routeId}-${stop.seq}`,
          seq: stop.seq,
          name: stop.name,
          nameNe: stop.nameNe,
          lat: stop.lat,
          lng: stop.lng,
          kmFromStart: stop.metresFromStart / 1000,
        })),
      },
      fareTable: {
        slabs: [...table.slabs, { upToKm: OPEN_ENDED_SLAB_KM, farePaisa: table.aboveTopSlabPaisa }],
        studentDiscountPct: TIER_DISCOUNT_PERCENT.STUDENT,
        seniorDiscountPct: TIER_DISCOUNT_PERCENT.SENIOR,
      },
      rules: {
        negativeLimitPaisa: READER_NEGATIVE_LIMIT_PAISA,
        offlineRideCapPerDay: READER_OFFLINE_RIDE_CAP_PER_DAY,
        debounceSeconds: READER_DEBOUNCE_SECONDS,
      },
      cards: await phoneCards(db, changed, now),
    });
  });

  router.get('/sync/demo-position', paired, async (_req, res: Response<DemoPositionResponse>) => {
    const device = res.locals.device as ReaderDevice;
    const [row] = await db
      .select()
      .from(demoPositions)
      .where(eq(demoPositions.vehicleId, device.vehicleId));
    res.json({
      position:
        row === undefined
          ? null
          : {
              lat: row.lat,
              lng: row.lng,
              odometerMetres: row.odometerMetres,
              updatedAt: row.updatedAt.toISOString(),
            },
    });
  });

  router.post('/sync/events', pairedOrUploading, async (req, res: Response<SyncEventsResponse>) => {
    const device = res.locals.device as ReaderDevice;
    const raw: unknown = req.body?.events;
    if (!Array.isArray(raw) || raw.length > READER_MAX_EVENTS_PER_SYNC) {
      throw badRequest(`events must be a list of up to ${READER_MAX_EVENTS_PER_SYNC} taps.`);
    }
    await saveSyncTime(db, device);
    const fares = await loadFareTables(db);
    const results: TapResult[] = [];
    const events: { raw: unknown; e: EventIn }[] = [];
    let tapsAfterRevoked = 0;
    for (const item of raw as unknown[]) {
      const e = parseEvent(item);
      if (e === null) {
        results.push(await rejectEvent(db, device, item, 'malformed'));
      } else if (device.revokedAt !== null && Date.parse(e.deviceTs) >= device.revokedAt.getTime()) {
        tapsAfterRevoked += 1;
        results.push(await rejectEvent(db, device, item, 'made after the phone was revoked'));
      } else {
        events.push({ raw: item, e });
      }
    }
    // Oldest first, so a tap-off always follows its tap-on.
    events.sort((a, b) => Date.parse(a.e.deviceTs) - Date.parse(b.e.deviceTs));
    let staleClosed = 0;
    const saved: string[] = [];
    for (const { raw: item, e } of events) {
      try {
        const applied = await db.transaction((tx) => applyEvent(tx, device, e, fares));
        results.push(applied.result);
        staleClosed += applied.staleClosed;
        saved.push(e.clientId);
      } catch (error) {
        if (isServerTrouble(error)) throw error;
        console.error('tap rejected', error);
        results.push(await rejectEvent(db, device, item, String(causeOf(error).message)));
      }
    }
    await lookForAnomalies(db, device, saved, tapsAfterRevoked);
    res.json({ results, staleClosed });
  });

  return router;
}
