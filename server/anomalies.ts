/**
 * Things worth a person's look, found by fixed rules. No rule guesses, and none
 * changes a fare, a balance or a card: an admin decides what to do.
 *
 * The rules look at taps after they have been saved. They may see the same taps
 * again, as phones resend, so everything found has an id made from what it is
 * about, and is saved once.
 */

import { createHash } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Anomaly, AnomalyKind, AnomalySeverity, NoteRequest, Page } from '../shared/api.js';
import { isImpossibleMove, straightLineMetres } from '../shared/distance.js';
import { PAISA_PER_RUPEE } from '../shared/money.js';
import { nepalDay } from '../shared/nepalTime.js';
import type { Change } from './audit.js';
import { changeCardStatus, selectCards } from './cards.js';
import {
  BALANCE_ALARM_PAISA,
  LEFT_OPEN_DAYS,
  LEFT_OPEN_RIDERS,
  LEFT_OPEN_RUNS,
  PHONE_CLOCK_FAR_MS,
  READER_NEGATIVE_LIMIT_PAISA,
  STATUS_REASON_MAX_LENGTH,
} from './config.js';
import { nepalClock } from './csv.js';
import type { Db } from './db/client.js';
import {
  anomalies,
  anomalySeverityEnum,
  anomalyStatusEnum,
  cards,
  devices,
  drivers,
  profiles,
  readerEvents,
  vehicles,
} from './db/schema.js';
import { ApiProblem } from './errors.js';
import { hasId } from './ids.js';
import { badRequest, requireOneOf, requireText } from './input.js';
import type { Unchecked } from './input.js';
import { afterNewest, newestFirst, readPage, toPage } from './paging.js';
import type { PageQuery } from './paging.js';

const DAY_MS = 24 * 60 * 60_000;

const KINDS: readonly AnomalyKind[] = [
  'CARD_IN_TWO_PLACES',
  'FARE_DIFFERS',
  'BALANCE_FAR_BELOW',
  'PHONE_CLOCK',
  'REVOKED_PHONE',
  'REJECTED_TAP',
  'RIDERS_LEFT_OPEN',
];

type Finding = {
  kind: AnomalyKind;
  /** What it is about. The same kind and key is the same finding. */
  key: string;
  severity: AnomalySeverity;
  summary: string;
  evidence: Record<string, unknown>;
  cardId?: string | null;
  deviceId?: string | null;
};

export async function saveFindings(db: Db, findings: Finding[]): Promise<void> {
  if (findings.length === 0) return;
  await db
    .insert(anomalies)
    .values(
      findings.map(({ kind, key, evidence, ...finding }) => ({
        ...finding,
        id: createHash('sha256').update(`${kind}:${key}`).digest('hex').slice(0, 32),
        kind,
        details: evidence,
      })),
    )
    .onConflictDoNothing();
}

function rupees(paisa: number): string {
  return `${paisa < 0 ? '-' : ''}Rs ${Math.abs(paisa) / PAISA_PER_RUPEE}`;
}

/** Keep a tap the server could not use, exactly as it was sent. */
export function rejectedTap(deviceId: string, event: string, reason: string): Finding {
  return {
    kind: 'REJECTED_TAP',
    key: `${deviceId}:${event}`,
    severity: 'LOW',
    summary: 'The server could not use a tap from this phone, so nobody was charged for it.',
    // The tap as text: jsonb refuses some strings that JSON allows.
    evidence: { event, reason },
    deviceId,
  };
}

// ---- The rules ----

type Tap = typeof readerEvents.$inferSelect;
type Phone = {
  id: string;
  driverId: string;
  createdAt: Date;
  revokedAt: Date | null;
  plate: string;
  driverName: string;
};

/**
 * One card tapped on two phones, too far apart for the time between. A card's id
 * can be copied to another card, and this is how it shows.
 *
 * Only ON and OFF count, as someone held the card to the phone for those. END is
 * the driver closing a trip, wherever the rider may be by then.
 */
async function cardInTwoPlaces(db: Db, taps: Tap[], phone: Phone): Promise<Finding[]> {
  const placed = taps.filter(
    (tap) =>
      tap.cardId !== null &&
      tap.lat !== null &&
      tap.lng !== null &&
      !tap.clockWrong &&
      (tap.type === 'ON' || tap.type === 'OFF'),
  );
  if (placed.length === 0) return [];
  const ids = sql.join(placed.map((tap) => sql`${tap.clientId}::uuid`), sql`, `);
  const neighbour = (side: SQL, order: SQL) => sql`(
    select client_id, device_id, type, tapped_at, lat, lng from reader_events other
    where other.card_id = tap.card_id and other.device_id <> tap.device_id
      and other.type in ('ON', 'OFF') and other.lat is not null and other.lng is not null
      and not other.clock_wrong and ${side}
    order by ${order} limit 1
  )`;
  // The nearest tap before and after on any other phone. Either may have synced first.
  const pairs = await db
    .select({
      clientId: sql<string>`pair.tap_id`,
      otherId: sql<string>`pair.client_id`,
      otherType: sql<string>`pair.type`,
      otherAt: sql<Date>`pair.tapped_at`.mapWith(readerEvents.tappedAt),
      otherLat: sql<number>`pair.lat`,
      otherLng: sql<number>`pair.lng`,
      otherPhone: sql<string>`pair.device_id`,
      otherPlate: vehicles.plate,
      cardUid: cards.tagSerial,
    })
    .from(
      sql`(
        select tap.client_id as tap_id, tap.card_id, near.*
        from reader_events tap cross join lateral (
          ${neighbour(sql`other.tapped_at <= tap.tapped_at`, sql`other.tapped_at desc`)}
          union all
          ${neighbour(sql`other.tapped_at > tap.tapped_at`, sql`other.tapped_at asc`)}
        ) as near
        where tap.client_id in (${ids})
      ) as pair`,
    )
    .innerJoin(devices, sql`${devices.id} = pair.device_id`)
    .innerJoin(vehicles, eq(vehicles.id, devices.vehicleId))
    .innerJoin(cards, sql`${cards.id} = pair.card_id`);

  return pairs.flatMap((pair): Finding[] => {
    const tap = placed.find((candidate) => candidate.clientId === pair.clientId) as Tap;
    const here = { lat: tap.lat as number, lng: tap.lng as number };
    const there = { lat: pair.otherLat, lng: pair.otherLng };
    const seconds = Math.abs(tap.tappedAt.getTime() - pair.otherAt.getTime()) / 1000;
    if (!isImpossibleMove(here, there, seconds)) return [];
    const km = Math.round(straightLineMetres(here, there) / 100) / 10;
    const minutes = Math.round(seconds / 60);
    return [
      {
        kind: 'CARD_IN_TWO_PLACES',
        key: [tap.clientId, pair.otherId].sort().join(':'),
        severity: 'HIGH',
        summary: `Card ${pair.cardUid} was used in two places ${km} km apart, ${minutes} min from each other. Someone may have copied it.`,
        evidence: {
          km,
          minutes,
          taps: [
            { at: tap.tappedAt, type: tap.type, ...here, plate: phone.plate, phoneId: phone.id },
            {
              at: pair.otherAt,
              type: pair.otherType,
              ...there,
              plate: pair.otherPlate,
              phoneId: pair.otherPhone,
            },
          ].sort((a, b) => a.at.getTime() - b.at.getTime()),
        },
        cardId: tap.cardId,
        deviceId: phone.id,
      },
    ];
  });
}

/** What the rider was shown is not what they paid. */
function fareDiffers(taps: Tap[], phone: Phone): Finding[] {
  return taps.flatMap((tap): Finding[] => {
    const { farePaisa, phoneFarePaisa } = tap;
    if (farePaisa === null || phoneFarePaisa === null || farePaisa === phoneFarePaisa) return [];
    return [
      {
        kind: 'FARE_DIFFERS',
        key: tap.clientId,
        severity: 'LOW',
        summary: `The phone showed ${rupees(phoneFarePaisa)} and the server charged ${rupees(farePaisa)}.`,
        evidence: { phoneFarePaisa, serverFarePaisa: farePaisa, tripId: tap.tripId, at: tap.tappedAt },
        cardId: tap.cardId,
        deviceId: phone.id,
      },
    ];
  });
}

/** Phones stop boarding a card at the limit, so far below it several must have missed it. */
async function balanceFarBelow(db: Db, taps: Tap[]): Promise<Finding[]> {
  const ids = [...new Set(taps.flatMap((tap) => (tap.cardId === null ? [] : [tap.cardId])))];
  if (ids.length === 0) return [];
  const rows = await selectCards(db, inArray(cards.id, ids));
  return rows
    .filter(({ balancePaisa }) => balancePaisa < BALANCE_ALARM_PAISA)
    .map(({ card, balancePaisa }) => ({
      kind: 'BALANCE_FAR_BELOW',
      // Once a day for as long as it lasts.
      key: `${card.id}:${nepalDay(new Date())}`,
      severity: 'MEDIUM',
      summary: `Card ${card.tagSerial} is at ${rupees(balancePaisa)}. Phones should stop it at ${rupees(-READER_NEGATIVE_LIMIT_PAISA)}.`,
      evidence: { balancePaisa, limitPaisa: -READER_NEGATIVE_LIMIT_PAISA },
      cardId: card.id,
    }));
}

/** A tap from the future, from before there were fares, or from before the phone was paired. */
function phoneClock(taps: Tap[], phone: Phone): Finding[] {
  const earliest = phone.createdAt.getTime() - PHONE_CLOCK_FAR_MS;
  const wrong = taps.filter((tap) => tap.clockWrong || tap.tappedAt.getTime() < earliest);
  if (wrong.length === 0) return [];
  const [{ tappedAt, receivedAt }] = wrong;
  return [
    {
      kind: 'PHONE_CLOCK',
      key: `${phone.id}:${nepalDay(receivedAt)}`,
      severity: 'MEDIUM',
      summary: `This phone's clock is wrong. It dated a tap ${nepalClock(tappedAt)}, which cannot be right.`,
      evidence: {
        phoneSaid: tappedAt,
        serverReceivedAt: receivedAt,
        phonePairedAt: phone.createdAt,
        taps: wrong.length,
      },
      deviceId: phone.id,
    },
  ];
}

/** The driver often presses End trip with many passengers who never tapped out. */
async function ridersLeftOpen(db: Db, taps: Tap[], phone: Phone): Promise<Finding[]> {
  if (!taps.some((tap) => tap.type === 'END')) return [];
  // By driver, as the app makes a new phone of itself for every shift.
  const runs = await db
    .select({
      run: readerEvents.shiftTripId,
      phoneId: readerEvents.deviceId,
      riders: sql<number>`count(*)`.mapWith(Number),
      endedAt: sql<Date>`max(${readerEvents.tappedAt})`.mapWith(readerEvents.tappedAt),
    })
    .from(readerEvents)
    .innerJoin(devices, eq(devices.id, readerEvents.deviceId))
    .where(
      and(
        eq(devices.driverId, phone.driverId),
        eq(readerEvents.type, 'END'),
        eq(readerEvents.status, 'ACCEPTED'),
        sql`${readerEvents.receivedAt} > ${new Date(Date.now() - LEFT_OPEN_DAYS * DAY_MS).toISOString()}::timestamptz`,
      ),
    )
    .groupBy(readerEvents.shiftTripId, readerEvents.deviceId)
    .having(sql`count(*) >= ${LEFT_OPEN_RIDERS}`);
  if (runs.length < LEFT_OPEN_RUNS) return [];
  return [
    {
      kind: 'RIDERS_LEFT_OPEN',
      key: `${phone.driverId}:${nepalDay(new Date())}`,
      severity: 'MEDIUM',
      summary: `Driver ${phone.driverName} ended ${runs.length} trips in ${LEFT_OPEN_DAYS} days with ${LEFT_OPEN_RIDERS} or more riders who had not tapped out.`,
      evidence: { runs },
      deviceId: phone.id,
    },
  ];
}

/** A phone that was shut out is still in use, or still had taps to hand in. */
function revokedPhone(tapsBefore: number, tapsAfter: number, phone: Phone): Finding[] {
  if (phone.revokedAt === null || tapsBefore + tapsAfter === 0) return [];
  const isInUse = tapsAfter > 0;
  return [
    {
      kind: 'REVOKED_PHONE',
      key: `${phone.id}:${isInUse ? 'after' : 'before'}:${nepalDay(new Date())}`,
      severity: isInUse ? 'HIGH' : 'MEDIUM',
      summary: isInUse
        ? 'This phone was revoked and is still being used. Nobody was charged for the taps it made after that.'
        : 'This phone uploaded taps after it was revoked. They were made before that, so they were charged.',
      evidence: { revokedAt: phone.revokedAt, tapsBefore, tapsAfter },
      deviceId: phone.id,
    },
  ];
}

/**
 * Look at the taps of one upload. Whatever goes wrong here is only logged: the taps
 * are saved and charged already, and the phone must get its answer.
 */
export async function lookForAnomalies(
  db: Db,
  device: { id: string },
  clientIds: string[],
  tapsAfterRevoked: number,
): Promise<void> {
  try {
    const [phone] = await db
      .select({
        id: devices.id,
        driverId: devices.driverId,
        createdAt: devices.createdAt,
        revokedAt: devices.revokedAt,
        plate: vehicles.plate,
        driverName: drivers.name,
      })
      .from(devices)
      .innerJoin(vehicles, eq(vehicles.id, devices.vehicleId))
      .innerJoin(drivers, eq(drivers.id, devices.driverId))
      .where(eq(devices.id, device.id));
    const taps =
      clientIds.length === 0
        ? []
        : await db.select().from(readerEvents).where(inArray(readerEvents.clientId, clientIds));
    await saveFindings(db, [
      ...(await cardInTwoPlaces(db, taps, phone)),
      ...fareDiffers(taps, phone),
      ...(await balanceFarBelow(db, taps)),
      ...phoneClock(taps, phone),
      ...(await ridersLeftOpen(db, taps, phone)),
      ...revokedPhone(taps.length, tapsAfterRevoked, phone),
    ]);
  } catch (error) {
    console.error('looking for anomalies', error);
  }
}

// ---- For the admin ----

function selectAnomalies(db: Db, where: SQL | undefined) {
  return db
    .select({
      anomaly: anomalies,
      cardUid: cards.tagSerial,
      cardStatus: cards.status,
      phoneStatus: devices.status,
      plate: vehicles.plate,
      driverName: drivers.name,
      closedByEmail: profiles.email,
    })
    .from(anomalies)
    .leftJoin(cards, eq(cards.id, anomalies.cardId))
    .leftJoin(devices, eq(devices.id, anomalies.deviceId))
    .leftJoin(vehicles, eq(vehicles.id, devices.vehicleId))
    .leftJoin(drivers, eq(drivers.id, devices.driverId))
    .leftJoin(profiles, eq(profiles.id, anomalies.closedBy))
    .where(where)
    .$dynamic();
}

type Row = Awaited<ReturnType<typeof selectAnomalies>>[number];

function toAnomaly(row: Row): Anomaly {
  const { anomaly } = row;
  return {
    id: anomaly.id,
    kind: anomaly.kind as AnomalyKind,
    severity: anomaly.severity,
    status: anomaly.status,
    summary: anomaly.summary,
    evidence: anomaly.details as Record<string, unknown>,
    card:
      row.cardUid === null
        ? null
        : { uid: row.cardUid, status: row.cardStatus as 'ACTIVE' | 'BLOCKED' },
    phone:
      anomaly.deviceId === null
        ? null
        : {
            id: anomaly.deviceId,
            status: row.phoneStatus as 'ACTIVE' | 'REVOKED',
            plate: row.plate as string,
            driverName: row.driverName as string,
          },
    createdAt: anomaly.createdAt.toISOString(),
    note: anomaly.note,
    closedAt: anomaly.closedAt?.toISOString() ?? null,
    closedByEmail: row.closedByEmail,
  };
}

/** Filters are optional: ?status=OPEN, ?kind= and ?severity=. */
export async function listAnomalies(
  db: Db,
  query: PageQuery & { status?: unknown; kind?: unknown; severity?: unknown },
): Promise<Page<Anomaly>> {
  const { limit, after } = readPage(query);
  const { status, kind, severity } = query;
  const rows = await selectAnomalies(
    db,
    and(
      status === undefined
        ? undefined
        : eq(anomalies.status, requireOneOf(status, 'status', anomalyStatusEnum.enumValues)),
      kind === undefined ? undefined : eq(anomalies.kind, requireOneOf(kind, 'kind', KINDS)),
      severity === undefined
        ? undefined
        : eq(anomalies.severity, requireOneOf(severity, 'severity', anomalySeverityEnum.enumValues)),
      afterNewest(anomalies.createdAt, anomalies.id, after),
    ),
  )
    .orderBy(...newestFirst(anomalies.createdAt, anomalies.id))
    .limit(limit + 1);
  return toPage(
    rows,
    limit,
    ({ anomaly }) => [anomaly.createdAt.toISOString(), anomaly.id],
    toAnomaly,
  );
}

export async function getAnomaly(db: Db, id: string): Promise<Anomaly> {
  const [row] = await selectAnomalies(db, hasId(anomalies.id, id));
  if (row === undefined) throw new ApiProblem('UNKNOWN_ANOMALY', 'There is no such anomaly.');
  return toAnomaly(row);
}

/** What an admin can do about one. Each closes it, with a note that says why. */
const ACTIONS = {
  dismiss: async (_tx: Db, { id }: Anomaly) => ({ status: 'DISMISSED' as const, target: id }),
  blockCard: async (tx: Db, { card }: Anomaly, note: string) => {
    if (card === null) throw badRequest('This is not about a card.');
    await changeCardStatus(tx, card.uid, 'BLOCKED', { reason: note });
    return { status: 'RESOLVED' as const, target: card.uid };
  },
  revokePhone: async (tx: Db, { phone }: Anomaly) => {
    if (phone === null) throw badRequest('This is not about a phone.');
    await tx.update(devices).set({ status: 'REVOKED' }).where(eq(devices.id, phone.id));
    return { status: 'RESOLVED' as const, target: phone.id };
  },
};

export type AnomalyAction = keyof typeof ACTIONS;

export async function closeAnomaly(
  tx: Db,
  adminId: string,
  id: string,
  action: AnomalyAction,
  input: Unchecked<NoteRequest>,
): Promise<Change<Anomaly>> {
  const note = requireText(input.note, 'note', STATUS_REASON_MAX_LENGTH);
  await tx.select().from(anomalies).where(hasId(anomalies.id, id)).for('update');
  const before = await getAnomaly(tx, id);
  if (before.status !== 'OPEN') {
    throw new ApiProblem('ANOMALY_CLOSED', 'Someone has dealt with this already.');
  }
  const { status, target } = await ACTIONS[action](tx, before, note);
  await tx
    .update(anomalies)
    .set({ status, note, closedBy: adminId, closedAt: sql`now()` })
    .where(eq(anomalies.id, before.id));
  return {
    body: await getAnomaly(tx, before.id),
    target,
    before: { status: before.status, card: before.card, phone: before.phone },
  };
}
