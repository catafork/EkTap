/**
 * What the dashboards read. Nothing here writes.
 *
 * Money comes from the ledger. A trip's money is the sum of its fare entries and
 * of their reversals, so a charge that was reversed takes itself off again. Only
 * the discount is read from the trip, as nobody is owed it and the ledger has no
 * entry for it.
 */

import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { Column, SQL, SQLWrapper } from 'drizzle-orm';
import type {
  BriefingResponse,
  ClearingResponse,
  Figures,
  LeaseComparison,
  LeaseComparisonResponse,
  OwnerSummary,
  SilentPhone,
  TripDetail,
  TripRecord,
} from '../shared/api.js';
import { addDays, nepalDay } from '../shared/nepalTime.js';
import { briefingText, nepaliDigits } from '../shared/nepali.js';
import { LEASE_COMPARISON_DAYS, PHONE_SILENT_MS, SUMMARY_MAX_DAYS } from './config.js';
import type { Db } from './db/client.js';
import {
  cards,
  devices,
  drivers,
  ledgerEntries,
  ledgerTransactions,
  operators,
  readerEvents,
  routes,
  trips,
  vehicles,
} from './db/schema.js';
import { ApiProblem } from './errors.js';
import { badRequest, readDays } from './input.js';
import type { DayRange } from './input.js';

/** Run several reads on one unchanging view of the database, so their numbers agree. */
function snapshot<T>(db: Db, read: (tx: Db) => Promise<T>): Promise<T> {
  return db.transaction(read, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

// ---- Money ----

/** The three sums every report needs, over whichever ledger entries are in the group. */
const MONEY = sql`
  coalesce(-sum(e.amount_paisa) filter (where e.account = 'CARD_FLOAT'), 0) as fare,
  coalesce(sum(e.amount_paisa) filter (where e.account = 'OPERATOR_PAYABLE'), 0) as owner,
  coalesce(sum(e.amount_paisa) filter (where e.account = 'DRIVER_PAYABLE'), 0) as driver`;

/** The ids of one trip's ledger transactions: its charges, and the reversals of those. */
function tripTransactionIds(tripId: SQLWrapper | string): SQL {
  return sql`
    select charge.id from ledger_transactions charge where charge.trip_id = ${tripId}
    union all
    select reversal.id from ledger_transactions charge
    join ledger_transactions reversal on reversal.reverses_id = charge.id
    where charge.trip_id = ${tripId}`;
}

const paisa = (name: string) => sql<number>`${sql.raw(name)}`.mapWith(Number);

// ---- Trips ----

/** The trips whose ids a subquery gives, each with its names and its money. */
export function selectTrips(db: Db, ids: SQLWrapper | string[]) {
  return db
    .select({
      trip: trips,
      operatorName: operators.name,
      plate: vehicles.plate,
      driverName: drivers.name,
      routeName: routes.name,
      cardUid: cards.tagSerial,
      fare: paisa('money.fare'),
      owner: paisa('money.owner'),
      driver: paisa('money.driver'),
    })
    .from(trips)
    .innerJoin(operators, eq(operators.id, trips.operatorId))
    .innerJoin(vehicles, eq(vehicles.id, trips.vehicleId))
    .innerJoin(drivers, eq(drivers.id, trips.driverId))
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(cards, eq(cards.id, trips.cardId))
    .innerJoin(
      sql`lateral (
        select ${MONEY} from ledger_entries e
        where e.transaction_id in (${tripTransactionIds(trips.id)})
      ) as money`,
      sql`true`,
    )
    .where(inArray(trips.id, ids))
    .$dynamic();
}

type TripRow = Awaited<ReturnType<typeof selectTrips>>[number];

export function tripRecord(row: TripRow): TripRecord {
  const { trip } = row;
  const settled = trip.status !== 'OPEN';
  return {
    id: trip.id,
    status: trip.status,
    startedAt: trip.startedAt.toISOString(),
    endedAt: trip.endedAt?.toISOString() ?? null,
    settledAt: trip.settledAt?.toISOString() ?? null,
    operator: { id: trip.operatorId, name: row.operatorName },
    vehicle: { id: trip.vehicleId, plate: row.plate },
    driver: { id: trip.driverId, name: row.driverName },
    route: { id: trip.routeId, name: row.routeName },
    distanceMetres: trip.distanceMetres,
    fullFarePaisa: trip.fullFarePaisa,
    discountPaisa: trip.discountPaisa,
    ownerPercent: trip.ownerPercent,
    fuelPaisa: trip.fuelPaisa,
    farePaisa: settled ? row.fare : null,
    ownerPaisa: settled ? row.owner : null,
    driverPaisa: settled ? row.driver : null,
  };
}

export async function getTripDetail(db: Db, id: string): Promise<TripDetail> {
  return snapshot(db, async (tx) => {
    const [row] = await selectTrips(tx, [id]);
    if (row === undefined) throw new ApiProblem('UNKNOWN_TRIP', 'There is no such trip.');
    const taps = await tx
      .select()
      .from(readerEvents)
      .where(eq(readerEvents.tripId, id))
      .orderBy(asc(readerEvents.tappedAt));
    const entries = await tx
      .select({
        transaction: ledgerTransactions,
        account: ledgerEntries.account,
        amountPaisa: ledgerEntries.amountPaisa,
        operatorName: operators.name,
        driverName: drivers.name,
      })
      .from(ledgerTransactions)
      .innerJoin(ledgerEntries, eq(ledgerEntries.transactionId, ledgerTransactions.id))
      .leftJoin(operators, eq(operators.id, ledgerEntries.operatorId))
      .leftJoin(devices, eq(devices.id, ledgerEntries.deviceId))
      .leftJoin(drivers, or(eq(drivers.id, ledgerEntries.driverId), eq(drivers.id, devices.driverId)))
      .where(sql`${ledgerTransactions.id} in (${tripTransactionIds(id)})`)
      // A reversal and the charge that replaces it are saved at the same moment.
      .orderBy(
        asc(ledgerTransactions.createdAt),
        desc(eq(ledgerTransactions.kind, 'REVERSAL')),
        asc(ledgerEntries.account),
      );

    const ledger: TripDetail['ledger'] = [];
    for (const { transaction, account, amountPaisa, operatorName, driverName } of entries) {
      if (ledger.at(-1)?.id !== transaction.id) {
        ledger.push({
          id: transaction.id,
          kind: transaction.kind as 'FARE' | 'REVERSAL',
          reversesId: transaction.reversesId,
          createdAt: transaction.createdAt.toISOString(),
          entries: [],
        });
      }
      ledger[ledger.length - 1].entries.push({
        account: account as 'CARD_FLOAT' | 'OPERATOR_PAYABLE' | 'DRIVER_PAYABLE',
        holder: operatorName ?? driverName ?? row.cardUid,
        amountPaisa,
      });
    }

    return {
      ...tripRecord(row),
      cardUid: row.cardUid,
      tier: row.trip.tier,
      groupSize: row.trip.groupSize,
      taps: taps.map((tap) => ({
        clientId: tap.clientId,
        type: tap.type,
        phoneId: tap.deviceId,
        odometerKm: tap.odometerMetres / 1000,
        lat: tap.lat,
        lng: tap.lng,
        tappedAt: tap.tappedAt.toISOString(),
        receivedAt: tap.receivedAt.toISOString(),
        clockWrong: tap.clockWrong,
        needsReview: tap.needsReview,
      })),
      ledger,
    };
  });
}

// ---- Clearing ----

/** A place in the order trips were settled in, from ?after=. */
export function readAfter(value: unknown): number | null {
  if (value === undefined) return null;
  if (typeof value !== 'string' || !/^\d{1,15}$/.test(value)) {
    throw badRequest('after must be the nextAfter of the answer before.');
  }
  return Number(value);
}

/**
 * The latest settled trips and what everyone is owed. With `after`, only the
 * trips settled since, the oldest of them first in line, so that a page that
 * falls behind catches up and never misses one.
 */
export async function getClearing(
  db: Db,
  after: number | null,
  limit: number,
): Promise<ClearingResponse> {
  return snapshot(db, async (tx) => {
    const number = trips.settleNumber;
    const ids = tx
      .select({ id: trips.id })
      .from(trips)
      .where(after === null ? isNotNull(number) : gt(number, after))
      .orderBy(after === null ? desc(number) : asc(number))
      .limit(limit);
    const rows = await selectTrips(tx, ids).orderBy(desc(number));

    // One pass over the whole ledger gives every total, and the check that they cancel out.
    const accounts = await tx
      .select({
        account: sql<string>`a.account`,
        operatorId: sql<string | null>`a.operator_id`,
        driverId: sql<string | null>`coalesce(a.driver_id, ${devices.driverId})`,
        total: sql<number>`sum(a.total)`.mapWith(Number),
      })
      .from(
        sql`(
          select account, operator_id, driver_id, device_id, sum(amount_paisa) as total
          from ledger_entries group by account, operator_id, driver_id, device_id
        ) as a`,
      )
      .leftJoin(devices, sql`${devices.id} = a.device_id`)
      .groupBy(sql`1, 2, 3`);
    const sumOf = (wanted: typeof accounts) => wanted.reduce((sum, row) => sum + row.total, 0);
    const owed = (key: 'operatorId' | 'driverId') =>
      new Map(accounts.filter((row) => row[key] !== null).map((row) => [row[key], row.total]));
    const owedToOperators = owed('operatorId');
    const owedToDrivers = owed('driverId');
    const sumPaisa = sumOf(accounts);

    const operatorRows = await tx.select().from(operators).orderBy(asc(operators.name));
    const driverRows = await tx.select().from(drivers).orderBy(asc(drivers.name));
    return {
      trips: rows.map(tripRecord),
      nextAfter: String(rows[0]?.trip.settleNumber ?? after ?? 0),
      totals: {
        cardMoneyPaisa: sumOf(accounts.filter((row) => row.account === 'CARD_FLOAT')),
        heldTopUpsPaisa: sumOf(accounts.filter((row) => row.account === 'HELD_TOP_UPS')),
        operators: operatorRows.map(({ id, name }) => ({
          id,
          name,
          owedPaisa: owedToOperators.get(id) ?? 0,
        })),
        drivers: driverRows.map(({ id, name, operatorId }) => ({
          id,
          name,
          operatorId,
          owedPaisa: owedToDrivers.get(id) ?? 0,
        })),
      },
      ledger: { sumPaisa, balanced: sumPaisa === 0 },
    };
  });
}

// ---- Owner ----

const NO_FIGURES: Figures = {
  earningsPaisa: 0,
  ownerPaisa: 0,
  driverPaisa: 0,
  discountPaisa: 0,
  trips: 0,
  riders: 0,
};

/**
 * A query for the trips that were paid for, with their names, their money from the
 * ledger, and the day, hour and month in Nepal they began in.
 */
export function paidRides(where: SQL): SQL {
  return sql`
    with ride as (
      select ${trips.id} as id, ${trips.cardId} as card_id, ${trips.tier} as tier,
        ${trips.fullFarePaisa} as full_fare_paisa, ${trips.discountPaisa} as discount_paisa,
        ${trips.fuelPaisa} as fuel_paisa, ${trips.distanceMetres} as distance_metres,
        ${trips.operatorId} as operator_id, ${operators.name} as operator_name,
        ${trips.vehicleId} as vehicle_id, ${vehicles.plate} as plate,
        ${trips.driverId} as driver_id, ${drivers.name} as driver_name,
        ${routes.name} as route_name, ${trips.startedAt} as started_at,
        ${trips.startedAt} at time zone 'Asia/Kathmandu' as began
      from ${trips}
      join ${operators} on ${operators.id} = ${trips.operatorId}
      join ${vehicles} on ${vehicles.id} = ${trips.vehicleId}
      join ${drivers} on ${drivers.id} = ${trips.driverId}
      join ${routes} on ${routes.id} = ${trips.routeId}
      where ${where}
    ), charge as (
      select ride.id as ride_id, t.id as transaction_id
      from ride join ledger_transactions t on t.trip_id = ride.id
    ), posted as (
      select ride_id, transaction_id from charge
      union all
      select charge.ride_id, reversal.id
      from charge join ledger_transactions reversal on reversal.reverses_id = charge.transaction_id
    ), money as (
      select posted.ride_id, ${MONEY}
      from posted join ledger_entries e on e.transaction_id = posted.transaction_id
      group by posted.ride_id
    )
    select ride.*, money.fare, money.owner, money.driver, to_char(began, 'YYYY-MM') as month,
      to_char(began, 'YYYY-MM-DD') as day, extract(hour from began)::int as hour
    from ride join money on money.ride_id = ride.id
    -- Cancelled, or reversed and never charged again: nobody paid, so it does not count.
    where money.fare > 0`;
}

/** Limits a query to the operators of one owner, or to one driver of an operator. */
type Mine = (operatorId: Column) => SQL;

/**
 * Figures for the whole range and for each day, hour, vehicle and driver in it.
 * A trip belongs to the Nepal day and hour it began in, however late it synced.
 * One query, so the parts always add up to the whole.
 */
async function selectFigures(db: Db, mine: Mine, { start, end }: DayRange) {
  const inRange = and(
    mine(trips.operatorId),
    sql`${trips.startedAt} >= ${start.toISOString()}::timestamptz`,
    sql`${trips.startedAt} < ${end.toISOString()}::timestamptz`,
  ) as SQL;
  return db
    .select({
      day: sql<string | null>`day`,
      hour: sql<number | null>`hour`,
      vehicleId: sql<string | null>`vehicle_id`,
      plate: sql<string>`plate`,
      driverId: sql<string | null>`driver_id`,
      driverName: sql<string>`driver_name`,
      earningsPaisa: paisa('coalesce(sum(fare), 0)'),
      ownerPaisa: paisa('coalesce(sum(owner), 0)'),
      driverPaisa: paisa('coalesce(sum(driver), 0)'),
      discountPaisa: paisa('coalesce(sum(discount_paisa), 0)'),
      trips: paisa('count(*)'),
      riders: paisa('count(distinct card_id)'),
      fuelPaisa: paisa('coalesce(sum(fuel_paisa), 0)'),
      daysWithTrips: paisa('count(distinct day)'),
    })
    .from(
      sql`(${paidRides(inRange)}) as paid`,
    )
    .groupBy(
      sql`grouping sets ((), (day), (hour), (vehicle_id, plate), (driver_id, driver_name))`,
    );
}

type FiguresRow = Awaited<ReturnType<typeof selectFigures>>[number];

function figures(row: FiguresRow | undefined): Figures {
  if (row === undefined) return NO_FIGURES;
  const { earningsPaisa, ownerPaisa, driverPaisa, discountPaisa, trips: count, riders } = row;
  return { earningsPaisa, ownerPaisa, driverPaisa, discountPaisa, trips: count, riders };
}

function isTotal(row: FiguresRow): boolean {
  return (
    row.day === null && row.hour === null && row.vehicleId === null && row.driverId === null
  );
}

/**
 * Phones in use that have gone quiet. The app pairs a new phone for each shift
 * and never says when one ends, so only a driver's latest phone is listed, and
 * any other that still has a passenger on board.
 */
async function selectSilentPhones(db: Db, mine: Mine): Promise<SilentPhone[]> {
  const now = new Date();
  const lastHeard = sql`coalesce(${devices.lastSyncAt}, ${devices.createdAt})`;
  const rows = await db
    .select({
      device: devices,
      driverName: drivers.name,
      plate: vehicles.plate,
      openTrips: sql<number>`(
        select count(*) from trips open_trip
        where open_trip.device_id = ${devices.id} and open_trip.status = 'OPEN'
      )`.mapWith(Number),
      isLatest: sql<boolean>`not exists (
        select from devices newer
        where newer.driver_id = ${devices.driverId} and newer.created_at > ${devices.createdAt}
      )`,
    })
    .from(devices)
    .innerJoin(drivers, eq(drivers.id, devices.driverId))
    .innerJoin(vehicles, eq(vehicles.id, devices.vehicleId))
    .where(
      and(
        mine(vehicles.operatorId),
        isNull(devices.revokedAt),
        lt(lastHeard, sql`${new Date(now.getTime() - PHONE_SILENT_MS).toISOString()}::timestamptz`),
      ),
    )
    .orderBy(asc(lastHeard));
  return rows
    .filter((row) => row.isLatest || row.openTrips > 0)
    .map(({ device, driverName, plate, openTrips }) => ({
      id: device.id,
      driver: { id: device.driverId, name: driverName },
      vehicle: { id: device.vehicleId, plate },
      lastSyncAt: device.lastSyncAt?.toISOString() ?? null,
      silentMinutes: Math.floor(
        (now.getTime() - (device.lastSyncAt ?? device.createdAt).getTime()) / 60_000,
      ),
      openTrips,
    }));
}

export async function getSummary(db: Db, mine: Mine, range: DayRange): Promise<OwnerSummary> {
  const days: string[] = [];
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
    if (days.push(day) > SUMMARY_MAX_DAYS) {
      throw badRequest(`A summary covers up to ${SUMMARY_MAX_DAYS} days.`);
    }
  }
  return snapshot(db, async (tx) => {
    const rows = await selectFigures(tx, mine, range);
    const byEarnings = (a: Figures, b: Figures) => b.earningsPaisa - a.earningsPaisa;
    return {
      from: range.from,
      to: range.to,
      totals: figures(rows.find(isTotal)),
      byDay: days.map((day) => ({ day, ...figures(rows.find((row) => row.day === day)) })),
      byHour: Array.from({ length: 24 }, (_, hour) => ({
        hour,
        ...figures(rows.find((row) => row.hour === hour)),
      })),
      byVehicle: rows
        .flatMap((row) =>
          row.vehicleId === null ? [] : [{ id: row.vehicleId, plate: row.plate, ...figures(row) }],
        )
        .sort(byEarnings),
      byDriver: rows
        .flatMap((row) =>
          row.driverId === null
            ? []
            : [{ id: row.driverId, name: row.driverName, ...figures(row) }],
        )
        .sort(byEarnings),
      silentPhones: await selectSilentPhones(tx, mine),
    };
  });
}

/** A driver's figures for today on every phone, as `byDriver` has them in the owner's summary. */
export async function getDriverToday(
  db: Db,
  operatorId: string,
  driverId: string,
): Promise<Figures> {
  const driversOwn: Mine = (column) =>
    and(eq(column, operatorId), eq(trips.driverId, driverId)) as SQL;
  return figures((await selectFigures(db, driversOwn, readDays({}))).find(isTotal));
}

/** One day in a Nepali sentence, filled in with the same totals the summary gives. */
export async function getBriefing(
  db: Db,
  mine: Mine,
  range: DayRange,
): Promise<BriefingResponse> {
  const date = range.from;
  const today = nepalDay(new Date());
  const when =
    date === today ? 'आज' : date === addDays(today, -1) ? 'हिजो' : `${nepaliDigits(date)} मा`;
  const totals = figures((await selectFigures(db, mine, range)).find(isTotal));
  return { date, text: briefingText(when, totals) };
}

/**
 * A fixed daily lease (thekka) next to EkTap, over the last 7 and 30 whole days.
 *
 * Only days a vehicle took fares on count, for both sides. Under a lease the
 * driver keeps all fares, pays the owner the lease and buys the fuel. With EkTap
 * the owner buys the fuel, with the money set aside for it. Fuel is taken off in
 * both, so that owner and driver together always have the same to share.
 */
export async function compareLeases(db: Db, mine: Mine): Promise<LeaseComparisonResponse> {
  const yesterday = addDays(nepalDay(new Date()), -1);
  return snapshot(db, async (tx) => {
    const leased = await tx
      .select()
      .from(vehicles)
      .where(and(mine(vehicles.operatorId), isNotNull(vehicles.dailyLeasePaisa)))
      .orderBy(asc(vehicles.plate));
    const periods: LeaseComparisonResponse['periods'] = [];
    for (const days of LEASE_COMPARISON_DAYS) {
      const range = readDays({ from: addDays(yesterday, 1 - days), to: yesterday });
      const rows = await selectFigures(tx, mine, range);
      const perVehicle = leased.map((vehicle): LeaseComparison['vehicles'][number] => {
        const row = rows.find((candidate) => candidate.vehicleId === vehicle.id);
        const dailyLeasePaisa = vehicle.dailyLeasePaisa as number;
        const daysWithData = row?.daysWithTrips ?? 0;
        const incomePaisa = row?.earningsPaisa ?? 0;
        const fuelPaisa = row?.fuelPaisa ?? 0;
        const leasePaisa = dailyLeasePaisa * daysWithData;
        return {
          id: vehicle.id,
          plate: vehicle.plate,
          dailyLeasePaisa,
          daysWithData,
          incomePaisa,
          fuelPaisa,
          lease: { ownerPaisa: leasePaisa, driverPaisa: incomePaisa - fuelPaisa - leasePaisa },
          ektap: {
            ownerPaisa: (row?.ownerPaisa ?? 0) - fuelPaisa,
            driverPaisa: row?.driverPaisa ?? 0,
          },
        };
      });
      const total = (pick: (vehicle: (typeof perVehicle)[number]) => number) =>
        perVehicle.reduce((sum, vehicle) => sum + pick(vehicle), 0);
      periods.push({
        days,
        from: range.from,
        to: range.to,
        totals: {
          incomePaisa: total((vehicle) => vehicle.incomePaisa),
          fuelPaisa: total((vehicle) => vehicle.fuelPaisa),
          lease: {
            ownerPaisa: total((vehicle) => vehicle.lease.ownerPaisa),
            driverPaisa: total((vehicle) => vehicle.lease.driverPaisa),
          },
          ektap: {
            ownerPaisa: total((vehicle) => vehicle.ektap.ownerPaisa),
            driverPaisa: total((vehicle) => vehicle.ektap.driverPaisa),
          },
        },
        vehicles: perVehicle,
      });
    }
    return { periods };
  });
}
