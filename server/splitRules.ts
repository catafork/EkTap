/** Which split a trip uses, and the versions an owner has set. The sum itself is in shared/split.ts. */

import { and, desc, eq, gte, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AddSplitRuleRequest, Page, SplitRuleVersion } from '../shared/api.js';
import { addDays, nepalDay, nepalDayStart } from '../shared/nepalTime.js';
import type { SplitRule } from '../shared/split.js';
import { DAILY_FUEL_MAX_PAISA } from './config.js';
import type { Db } from './db/client.js';
import { splitRules, trips, vehicles } from './db/schema.js';
import { badRequest, parseTimestamp, requireWholeNumber } from './input.js';
import type { Unchecked } from './input.js';
import { afterNewest, newestFirst, readPage, toPage } from './paging.js';
import type { PageQuery } from './paging.js';

/** When an operator's first rule starts: before any trip, so that none is without a rule. */
export const FROM_THE_START = new Date(Date.UTC(2000, 0, 1));

/** With no rule at all the owner gets everything. */
const NO_RULE: SplitRule = { ownerPercent: 100, dailyFuelPaisa: 0 };

/** The split in force for a vehicle at a moment: its own rule, or else its operator's. */
export async function ruleAt(
  db: Db,
  operatorId: string,
  vehicleId: string | null,
  at: Date,
): Promise<SplitRule> {
  const rules = await db
    .select()
    .from(splitRules)
    .where(
      and(
        eq(splitRules.operatorId, operatorId),
        vehicleId === null
          ? isNull(splitRules.vehicleId)
          : or(isNull(splitRules.vehicleId), eq(splitRules.vehicleId, vehicleId)),
        lte(splitRules.startsAt, at),
      ),
    )
    .orderBy(desc(splitRules.startsAt), desc(splitRules.createdAt));
  const own = rules.find((rule) => rule.vehicleId !== null);
  const operators = rules.find((rule) => rule.vehicleId === null);
  for (const rule of [own, operators]) {
    if (rule !== undefined && rule.ownerPercent !== null) {
      return { ownerPercent: rule.ownerPercent, dailyFuelPaisa: rule.dailyFuelPaisa };
    }
  }
  return NO_RULE;
}

/** Names the kind of database lock that fuelTakenToday takes. settleTrip uses 1. */
const FUEL_LOCK = 2;

/**
 * How much fuel money a vehicle's other trips have given on the Nepal day a trip
 * began. Takes a lock until the end of the transaction, so that two trips settled
 * at once cannot both give the same money, or both leave it to the other.
 */
export async function fuelTakenToday(
  tx: Db,
  trip: { id: string; vehicleId: string; startedAt: Date },
): Promise<number> {
  const day = nepalDay(trip.startedAt);
  await tx.execute(
    sql`select pg_advisory_xact_lock(${FUEL_LOCK}, hashtext(${`${trip.vehicleId} ${day}`}))`,
  );
  const [{ taken }] = await tx
    .select({ taken: sql<number>`coalesce(sum(${trips.fuelPaisa}), 0)`.mapWith(Number) })
    .from(trips)
    .where(
      and(
        eq(trips.vehicleId, trip.vehicleId),
        gte(trips.startedAt, nepalDayStart(day) as Date),
        lt(trips.startedAt, nepalDayStart(addDays(day, 1)) as Date),
        ne(trips.id, trip.id),
      ),
    );
  return taken;
}

function version(row: typeof splitRules.$inferSelect, plate: string | null): SplitRuleVersion {
  return {
    id: row.id,
    operatorId: row.operatorId,
    vehicle: row.vehicleId === null || plate === null ? null : { id: row.vehicleId, plate },
    ownerPercent: row.ownerPercent,
    driverPercent: row.driverPercent,
    dailyFuelPaisa: row.dailyFuelPaisa,
    startsAt: row.startsAt.toISOString(),
  };
}

function selectVersions(db: Db, where: SQL | undefined) {
  return db
    .select({ rule: splitRules, plate: vehicles.plate })
    .from(splitRules)
    .leftJoin(vehicles, eq(vehicles.id, splitRules.vehicleId))
    .where(where)
    .$dynamic();
}

/** Every version ever set, the latest to start first. */
export async function listSplitRules(
  db: Db,
  where: SQL,
  query: PageQuery,
): Promise<Page<SplitRuleVersion>> {
  const { limit, after } = readPage(query);
  const { startsAt, id } = splitRules;
  const rows = await selectVersions(db, and(where, afterNewest(startsAt, id, after)))
    .orderBy(...newestFirst(startsAt, id))
    .limit(limit + 1);
  return toPage(
    rows,
    limit,
    ({ rule }) => [rule.startsAt.toISOString(), rule.id],
    ({ rule, plate }) => version(rule, plate),
  );
}

/**
 * Add a version. It may not start in the past: trips from then may be settled
 * already, and those still to sync must get the split their driver was promised.
 */
export async function addSplitRule(
  db: Db,
  operatorId: string,
  vehicleId: string | null,
  input: Unchecked<AddSplitRuleRequest>,
): Promise<SplitRuleVersion> {
  const now = new Date();
  const startsAt = input.startsAt === undefined ? now : parseTimestamp(input.startsAt);
  if (startsAt === null || startsAt < now) {
    throw badRequest('startsAt must be a time in the future, like 2027-01-01T18:15:00.000Z.');
  }

  let split = { ownerPercent: null as number | null, driverPercent: null as number | null, dailyFuelPaisa: 0 };
  if (input.useOperatorDefault === true) {
    if (vehicleId === null) throw badRequest('useOperatorDefault is only for a vehicle.');
  } else {
    const ownerPercent = requireWholeNumber(input.ownerPercent, 'ownerPercent', 0, 100);
    const driverPercent = requireWholeNumber(input.driverPercent, 'driverPercent', 0, 100);
    if (ownerPercent + driverPercent !== 100) {
      throw badRequest('ownerPercent and driverPercent must add up to 100.');
    }
    const dailyFuelPaisa = requireWholeNumber(
      input.dailyFuelPaisa ?? 0,
      'dailyFuelPaisa',
      0,
      DAILY_FUEL_MAX_PAISA,
    );
    split = { ownerPercent, driverPercent, dailyFuelPaisa };
  }
  const [{ id }] = await db
    .insert(splitRules)
    .values({ operatorId, vehicleId, startsAt, ...split })
    .returning({ id: splitRules.id });
  const [row] = await selectVersions(db, eq(splitRules.id, id));
  return version(row.rule, row.plate);
}

/** Change only an operator's default percentage, as an admin does. Its fuel amount stays. */
export async function setOwnerPercent(
  db: Db,
  operatorId: string,
  ownerPercent: number,
  startsAt: Date,
): Promise<void> {
  const { dailyFuelPaisa } = await ruleAt(db, operatorId, null, startsAt);
  await db.insert(splitRules).values({
    operatorId,
    ownerPercent,
    driverPercent: 100 - ownerPercent,
    dailyFuelPaisa,
    startsAt,
  });
}

/** The default percentage in force now, for use inside a query over operators. */
export function currentOwnerPercent(operatorId: SQL): SQL<number> {
  return sql<number>`coalesce((
    select r.owner_percent from split_rules r
    where r.operator_id = ${operatorId} and r.vehicle_id is null and r.starts_at <= ${new Date().toISOString()}::timestamptz
    order by r.starts_at desc, r.created_at desc limit 1
  ), 100)`;
}
