/**
 * The concession record: the discounts students and seniors were given, by month,
 * operator and tier, down to each trip.
 *
 * It records what was given and nothing more. Nobody has agreed to repay it, so
 * nothing here may call it a subsidy, a claim or money owed.
 */

import { and, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { ConcessionsResponse, ConcessionTrip, Page } from '../shared/api.js';
import { nepalDay, nepalDayStart } from '../shared/nepalTime.js';
import { CONCESSION_MAX_MONTHS, CSV_MAX_ROWS } from './config.js';
import { csvFile, csvRupees, csvText, nepalClock } from './csv.js';
import type { Db } from './db/client.js';
import { operators, trips } from './db/schema.js';
import { ApiProblem } from './errors.js';
import { badRequest, requireOneOf } from './input.js';
import { afterNewest, newestFirst, readPage, toPage } from './paging.js';
import type { PageQuery } from './paging.js';
import { paidRides } from './reports.js';

export const CONCESSION_TITLE = 'Concession record';
export const CONCESSION_NOTE =
  'Discounts given to students and seniors. This is a record only: nobody has agreed to repay them.';

export type ConcessionQuery = {
  from?: unknown;
  to?: unknown;
  operatorId?: unknown;
  tier?: unknown;
};

/** Months since year 0, so that they can be counted. */
function monthNumber(value: unknown, what: string): number {
  if (typeof value !== 'string' || nepalDayStart(`${value}-01`) === null) {
    throw badRequest(`${what} must be a month like 2026-12.`);
  }
  return Number(value.slice(0, 4)) * 12 + Number(value.slice(5)) - 1;
}

function monthText(number: number): string {
  return `${String(Math.floor(number / 12)).padStart(4, '0')}-${String((number % 12) + 1).padStart(2, '0')}`;
}

/** Discounted trips in some months, and for one operator or tier when asked. */
async function readFilter(db: Db, query: ConcessionQuery) {
  const thisMonth = nepalDay(new Date()).slice(0, 7);
  const last = monthNumber(query.to ?? thisMonth, 'to');
  const first = query.from === undefined ? last : monthNumber(query.from, 'from');
  if (first > last) throw badRequest('from must not be after to.');
  if (last - first >= CONCESSION_MAX_MONTHS) {
    throw badRequest(`A record covers up to ${CONCESSION_MAX_MONTHS} months.`);
  }
  const startOf = (month: number) => (nepalDayStart(`${monthText(month)}-01`) as Date).toISOString();
  const operatorId = query.operatorId === undefined ? null : String(query.operatorId);
  if (operatorId !== null && (await db.$count(operators, eq(operators.id, operatorId))) === 0) {
    throw new ApiProblem('UNKNOWN_OPERATOR', 'There is no such operator.');
  }
  const tier =
    query.tier === undefined
      ? null
      : requireOneOf(query.tier, 'tier', ['STUDENT', 'SENIOR'] as const);
  return {
    from: monthText(first),
    to: monthText(last),
    where: and(
      sql`${trips.discountPaisa} > 0`,
      sql`${trips.startedAt} >= ${startOf(first)}::timestamptz`,
      sql`${trips.startedAt} < ${startOf(last + 1)}::timestamptz`,
      operatorId === null ? undefined : eq(trips.operatorId, operatorId),
      tier === null ? undefined : eq(trips.tier, tier),
    ) as SQL,
  };
}

const sum = (name: string) => sql<number>`sum(${sql.raw(name)})`.mapWith(Number);

export async function getConcessions(db: Db, query: ConcessionQuery): Promise<ConcessionsResponse> {
  const { from, to, where } = await readFilter(db, query);
  const rows = await db
    .select({
      month: sql<string>`month`,
      operatorId: sql<string>`operator_id`,
      operatorName: sql<string>`operator_name`,
      tier: sql<'STUDENT' | 'SENIOR'>`tier`,
      trips: sql<number>`count(*)`.mapWith(Number),
      fullFarePaisa: sum('full_fare_paisa'),
      discountPaisa: sum('discount_paisa'),
      farePaisa: sum('fare'),
    })
    .from(sql`(${paidRides(where)}) as paid`)
    .groupBy(sql`month, operator_id, operator_name, tier`)
    .orderBy(sql`month desc, operator_name, tier`);
  return {
    title: CONCESSION_TITLE,
    note: CONCESSION_NOTE,
    from,
    to,
    rows: rows.map(({ operatorId, operatorName, ...row }) => ({
      ...row,
      operator: { id: operatorId, name: operatorName },
    })),
    totalDiscountPaisa: rows.reduce((total, row) => total + row.discountPaisa, 0),
  };
}

function selectTrips(db: Db, where: SQL) {
  return db
    .select({
      id: sql<string>`id`,
      month: sql<string>`month`,
      operatorId: sql<string>`operator_id`,
      operatorName: sql<string>`operator_name`,
      tier: sql<'STUDENT' | 'SENIOR'>`tier`,
      startedAt: sql<Date>`started_at`.mapWith(trips.startedAt),
      plate: sql<string>`plate`,
      routeName: sql<string>`route_name`,
      distanceMetres: sql<number | null>`distance_metres`,
      fullFarePaisa: sql<number>`full_fare_paisa`.mapWith(Number),
      discountPaisa: sql<number>`discount_paisa`.mapWith(Number),
      farePaisa: sql<number>`fare`.mapWith(Number),
    })
    .from(sql`(${paidRides(where)}) as paid`)
    .$dynamic();
}

const TIME = sql`started_at`;
const ID = sql`id`;

/** The trips behind any part of the record, with the same filters. */
export async function listConcessionTrips(
  db: Db,
  query: ConcessionQuery & PageQuery,
): Promise<Page<ConcessionTrip>> {
  const { limit, after } = readPage(query);
  const { where } = await readFilter(db, query);
  const rows = await selectTrips(db, where)
    .where(afterNewest(TIME, ID, after))
    .orderBy(...newestFirst(TIME, ID))
    .limit(limit + 1);
  return toPage(
    rows,
    limit,
    (row) => [row.startedAt.toISOString(), row.id],
    ({ id, operatorId, operatorName, startedAt, ...row }) => ({
      ...row,
      tripId: id,
      operator: { id: operatorId, name: operatorName },
      startedAt: startedAt.toISOString(),
    }),
  );
}

/** Every trip of the record, the earliest first, with what it is and is not written on top. */
export async function concessionCsv(
  db: Db,
  query: ConcessionQuery,
): Promise<{ name: string; text: string }> {
  const { from, to, where } = await readFilter(db, query);
  const rows = await selectTrips(db, where)
    .orderBy(TIME, ID)
    .limit(CSV_MAX_ROWS + 1);
  if (rows.length > CSV_MAX_ROWS) {
    throw badRequest('That is too much for one file. Choose fewer months, one operator or one tier.');
  }
  const total = rows.reduce((paisa, row) => paisa + row.discountPaisa, 0);
  const lines = [
    csvText(`${CONCESSION_TITLE}, ${from} to ${to}`),
    csvText(CONCESSION_NOTE),
    'Month,Operator,Tier,Trip,Began (Nepal time),Plate,Route,Distance (km),Full fare (Rs),Discount (Rs),Fare paid (Rs)',
    ...rows.map((row) =>
      [
        row.month,
        csvText(row.operatorName),
        row.tier,
        csvText(row.id),
        nepalClock(row.startedAt),
        csvText(row.plate),
        csvText(row.routeName),
        row.distanceMetres === null ? '' : (row.distanceMetres / 1000).toFixed(3),
        csvRupees(row.fullFarePaisa),
        csvRupees(row.discountPaisa),
        csvRupees(row.farePaisa),
      ].join(','),
    ),
    `"Total",,,,,,,,,${csvRupees(total)},`,
  ];
  return { name: `ektap-concession-record-${from}-to-${to}.csv`, text: csvFile(lines) };
}
