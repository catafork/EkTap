/**
 * The conductor phone's API. The phone reads a card's tag serial only; the
 * balance is the card's CARD_FLOAT account in the ledger, and every fare is
 * worked out here with shared/fares.ts before it is posted.
 *
 *   GET  /api/auth/buses?code=X     buses of the operator whose pairing code is X
 *   POST /api/auth/device           pair a phone with a bus, returns its token
 *   POST /api/sync/events           upload taps, each processed at most once
 *   GET  /api/sync/card/:uid        one card, for a card the phone has not seen
 *   GET  /api/sync/state            route, fares, rules and every card
 */

import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { Router } from 'express';
import type { RequestHandler } from 'express';
import { effectiveTier } from '../shared/cardRecord.js';
import type { Tier } from '../shared/cardRecord.js';
import { tripDistanceMetres } from '../shared/distance.js';
import { fareTableFor, passengerFarePaisa, TIER_DISCOUNT_PERCENT } from '../shared/fares.js';
import {
  READER_DEBOUNCE_SECONDS,
  READER_MAX_EVENTS_PER_SYNC,
  READER_NEGATIVE_LIMIT_PAISA,
  READER_OFFLINE_RIDE_CAP_PER_DAY,
} from './config.js';
import type { Db } from './db/client.js';
import {
  cards,
  devices,
  ledgerEntries,
  operators,
  readerEvents,
  routes,
  routeStops,
  splitRules,
  trips,
  vehicles,
} from './db/schema.js';
import { postTransaction } from './ledger.js';

/** The phone's fare table has no "above the top slab" field, so that fare becomes a last slab this far out. */
const OPEN_ENDED_SLAB_KM = 1_000_000;

type ReaderDevice = { id: string; vehicleId: string; operatorId: string; routeId: string };

type EventIn = {
  clientId: string;
  type: 'ON' | 'OFF' | 'END' | 'CANCEL';
  cardUid: string;
  tripClientId: string;
  odometerKm: number;
  lat: number | null;
  lng: number | null;
  deviceTs: string;
};

export type EventResult = { clientId: string; status: string; serverFare?: number };

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** 16 random bytes as base64url: 22 characters, inside every id length limit. */
function newId(): string {
  return randomBytes(16).toString('base64url');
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
  const e = raw as Record<string, unknown>;
  const lat = optionalCoordinate(e.lat, 90);
  const lng = optionalCoordinate(e.lng, 180);
  if (
    typeof e.clientId !== 'string' ||
    !UUID.test(e.clientId) ||
    typeof e.type !== 'string' ||
    !EVENT_TYPES.has(e.type) ||
    typeof e.cardUid !== 'string' ||
    e.cardUid.length === 0 ||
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
    cardUid: e.cardUid,
    tripClientId: e.tripClientId,
    odometerKm: e.odometerKm,
    lat,
    lng,
    deviceTs: e.deviceTs,
  };
}

async function balancePaisa(db: Db, cardId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<string>`coalesce(sum(${ledgerEntries.amountPaisa}), 0)` })
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.account, 'CARD_FLOAT'), eq(ledgerEntries.cardId, cardId)));
  return Number(row.total);
}

function tierAt(card: typeof cards.$inferSelect, at: Date): Tier {
  return effectiveTier(card.tier, Math.floor(card.tierExpiry.getTime() / 1000), Math.floor(at.getTime() / 1000));
}

async function cardDto(db: Db, card: typeof cards.$inferSelect, now: Date) {
  return {
    uid: card.tagSerial,
    passengerType: tierAt(card, now).toLowerCase(),
    passengerName: null,
    balancePaisa: await balancePaisa(db, card.id),
    blocked: card.status === 'BLOCKED',
    updatedAt: now.toISOString(),
  };
}

/** Bearer token of a paired phone. 401 for an unknown token, 403 once the phone is revoked. */
function readerAuth(db: Db): RequestHandler {
  return async (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (token === undefined) {
      res.status(401).json({ error: 'NOT_PAIRED' });
      return;
    }
    const [row] = await db
      .select({
        id: devices.id,
        status: devices.status,
        vehicleId: vehicles.id,
        operatorId: vehicles.operatorId,
        routeId: vehicles.routeId,
      })
      .from(devices)
      .innerJoin(vehicles, eq(vehicles.id, devices.vehicleId))
      .where(eq(devices.tokenHash, hashToken(token)));
    if (row === undefined) {
      res.status(401).json({ error: 'NOT_PAIRED' });
      return;
    }
    if (row.status !== 'ACTIVE') {
      res.status(403).json({ error: 'DEVICE_REVOKED' });
      return;
    }
    res.locals.device = {
      id: row.id,
      vehicleId: row.vehicleId,
      operatorId: row.operatorId,
      routeId: row.routeId,
    } satisfies ReaderDevice;
    next();
  };
}

/** Post a fare: the card pays, the operator and the driver's device share it by the split rule. */
async function postFare(db: Db, tripId: string, cardId: string, device: ReaderDevice, farePaisa: number) {
  if (farePaisa === 0) return;
  const [split] = await db
    .select()
    .from(splitRules)
    .where(eq(splitRules.operatorId, device.operatorId));
  const driverPaisa = split === undefined ? 0 : Math.floor((farePaisa * split.driverPercent) / 100);
  const ownerPaisa = farePaisa - driverPaisa;
  await postTransaction(db, {
    kind: 'FARE',
    idempotencyKey: `fare:${tripId}`,
    entries: [
      { account: 'CARD_FLOAT', cardId, amountPaisa: -farePaisa },
      ...(ownerPaisa > 0 ? [{ account: 'OPERATOR_PAYABLE' as const, operatorId: device.operatorId, amountPaisa: ownerPaisa }] : []),
      ...(driverPaisa > 0 ? [{ account: 'DRIVER_PAYABLE' as const, deviceId: device.id, amountPaisa: driverPaisa }] : []),
    ],
  });
}

/** Close an open trip at this tap's odometer and position, charge it, and return the fare. */
async function closeTrip(
  db: Db,
  trip: typeof trips.$inferSelect,
  card: typeof cards.$inferSelect,
  device: ReaderDevice,
  closing: { odometerMetres: number; lat: number | null; lng: number | null; at: Date },
  status: 'CLOSED' | 'AUTO_CLOSED',
  charge: boolean,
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

  const [route] = await db.select().from(routes).where(eq(routes.id, trip.routeId));
  const table = fareTableFor(route.fareRegion, Math.floor(trip.startedAt.getTime() / 1000));
  // The tier the passenger boarded with, so a tier expiring mid-trip changes nothing.
  const tier = tierAt(card, trip.startedAt);
  const fullFarePaisa = charge ? passengerFarePaisa(table, 'REGULAR', distanceMetres) : 0;
  const farePaisa = charge ? passengerFarePaisa(table, tier, distanceMetres) : 0;

  await db
    .update(trips)
    .set({
      status,
      endedAt: closing.at,
      distanceMetres,
      fullFarePaisa,
      discountPaisa: fullFarePaisa - farePaisa,
      farePaisa,
    })
    .where(eq(trips.id, trip.id));
  await postFare(db, trip.id, card.id, device, farePaisa);
  return farePaisa;
}

/** Apply one tap. Runs inside a transaction; a tap already stored returns what it got the first time. */
export async function applyEvent(
  db: Db,
  device: ReaderDevice,
  e: EventIn,
): Promise<{ result: EventResult; staleClosed: number }> {
  const [seen] = await db.select().from(readerEvents).where(eq(readerEvents.clientId, e.clientId));
  if (seen !== undefined) {
    return {
      result: { clientId: e.clientId, status: seen.status.toLowerCase(), serverFare: seen.farePaisa ?? undefined },
      staleClosed: 0,
    };
  }

  const at = new Date(e.deviceTs);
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
    tappedAt: at,
  };

  const [card] = await db.select().from(cards).where(eq(cards.tagSerial, e.cardUid));
  if (card === undefined) {
    await db.insert(readerEvents).values({ ...stored, status: 'UNKNOWN_CARD' });
    return { result: { clientId: e.clientId, status: 'unknown_card' }, staleClosed: 0 };
  }

  const [open] = await db
    .select()
    .from(trips)
    .where(and(eq(trips.cardId, card.id), eq(trips.status, 'OPEN')));

  if (e.type === 'ON') {
    let staleClosed = 0;
    if (open !== undefined) {
      // A trip left open, here or on another bus: the passenger forgot to tap off.
      // It is charged its minimum fare, the same as a tap-off where it began.
      const [first] = await db
        .select()
        .from(readerEvents)
        .where(and(eq(readerEvents.tripId, open.id), eq(readerEvents.type, 'ON')));
      await closeTrip(
        db,
        open,
        card,
        device,
        { odometerMetres: first?.odometerMetres ?? 0, lat: null, lng: null, at },
        'AUTO_CLOSED',
        true,
      );
      staleClosed = 1;
    }
    const tripId = newId();
    await db.insert(trips).values({
      id: tripId,
      cardId: card.id,
      vehicleId: device.vehicleId,
      operatorId: device.operatorId,
      routeId: device.routeId,
      groupSize: 1,
      startedAt: at,
    });
    await db.insert(readerEvents).values({ ...stored, status: 'ACCEPTED', cardId: card.id, tripId });
    return { result: { clientId: e.clientId, status: 'accepted' }, staleClosed };
  }

  if (open === undefined) {
    await db.insert(readerEvents).values({ ...stored, status: 'NO_OPEN_TRIP', cardId: card.id });
    return { result: { clientId: e.clientId, status: 'no_open_trip' }, staleClosed: 0 };
  }

  const farePaisa = await closeTrip(
    db,
    open,
    card,
    device,
    { odometerMetres, lat: e.lat, lng: e.lng, at },
    'CLOSED',
    e.type !== 'CANCEL',
  );
  await db
    .insert(readerEvents)
    .values({ ...stored, status: 'ACCEPTED', cardId: card.id, tripId: open.id, farePaisa });
  return { result: { clientId: e.clientId, status: 'accepted', serverFare: farePaisa }, staleClosed: 0 };
}

export function readerRouter(db: Db): Router {
  const router = Router();

  router.get('/auth/buses', async (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code.trim().toUpperCase() : '';
    if (code === '') {
      res.json([]);
      return;
    }
    const rows = await db
      .select({ id: vehicles.id, routeName: routes.name, operatorName: operators.name })
      .from(vehicles)
      .innerJoin(operators, eq(operators.id, vehicles.operatorId))
      .innerJoin(routes, eq(routes.id, vehicles.routeId))
      .where(and(eq(operators.pairingCode, code), eq(vehicles.kind, 'BUS')))
      .orderBy(asc(vehicles.id));
    res.json(rows.map((row) => ({ ...row, plate: row.id })));
  });

  router.post('/auth/device', async (req, res) => {
    const { code, busId, conductorName } = (req.body ?? {}) as Record<string, unknown>;
    if (
      typeof code !== 'string' ||
      typeof busId !== 'string' ||
      typeof conductorName !== 'string' ||
      conductorName.trim() === ''
    ) {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    const [bus] = await db
      .select({ id: vehicles.id, routeName: routes.name })
      .from(vehicles)
      .innerJoin(operators, eq(operators.id, vehicles.operatorId))
      .innerJoin(routes, eq(routes.id, vehicles.routeId))
      .where(and(eq(vehicles.id, busId), eq(operators.pairingCode, code.trim().toUpperCase())));
    if (bus === undefined) {
      res.status(401).json({ error: 'UNKNOWN_CODE_OR_BUS' });
      return;
    }
    const token = randomBytes(32).toString('base64url');
    const deviceId = newId();
    await db.insert(devices).values({
      id: deviceId,
      vehicleId: bus.id,
      driverName: conductorName.trim(),
      tokenHash: hashToken(token),
    });
    res.json({ token, deviceId, bus: { id: bus.id, plate: bus.id, routeName: bus.routeName } });
  });

  const paired = readerAuth(db);

  router.get('/sync/card/:uid', paired, async (req, res) => {
    const [card] = await db.select().from(cards).where(eq(cards.tagSerial, String(req.params.uid)));
    if (card === undefined) {
      res.status(404).json({ error: 'UNKNOWN_CARD' });
      return;
    }
    res.json(await cardDto(db, card, new Date()));
  });

  router.get('/sync/state', paired, async (_req, res) => {
    const device = res.locals.device as ReaderDevice;
    const now = new Date();
    const [bus] = await db
      .select({ id: vehicles.id, operatorName: operators.name })
      .from(vehicles)
      .innerJoin(operators, eq(operators.id, vehicles.operatorId))
      .where(eq(vehicles.id, device.vehicleId));
    const [route] = await db.select().from(routes).where(eq(routes.id, device.routeId));
    const stops = await db
      .select()
      .from(routeStops)
      .where(eq(routeStops.routeId, route.id))
      .orderBy(asc(routeStops.seq));
    const table = fareTableFor(route.fareRegion, Math.floor(now.getTime() / 1000));
    // Every card, so the phone can take fares offline. Fine at demo scale; filter by `since` once it is not.
    const allCards = await db.select().from(cards);

    res.json({
      serverTime: now.toISOString(),
      bus: { id: bus.id, plate: bus.id, operatorName: bus.operatorName },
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
      cards: await Promise.all(allCards.map((card) => cardDto(db, card, now))),
    });
  });

  router.post('/sync/events', paired, async (req, res) => {
    const device = res.locals.device as ReaderDevice;
    const raw: unknown = req.body?.events;
    if (!Array.isArray(raw) || raw.length > READER_MAX_EVENTS_PER_SYNC) {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    const events = raw.map(parseEvent);
    if (events.some((e) => e === null)) {
      res.status(400).json({ error: 'BAD_EVENT' });
      return;
    }
    // Oldest first, so a tap-off always follows its tap-on.
    const ordered = (events as EventIn[]).sort((a, b) => Date.parse(a.deviceTs) - Date.parse(b.deviceTs));
    const results: EventResult[] = [];
    let staleClosed = 0;
    for (const e of ordered) {
      const applied = await db.transaction((tx) => applyEvent(tx, device, e));
      results.push(applied.result);
      staleClosed += applied.staleClosed;
    }
    res.json({ results, staleClosed });
  });

  return router;
}
