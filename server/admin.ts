/** /api/admin, except cards. server/app.ts lets only an ADMIN in. */

import { and, asc, eq, gt, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { Router } from 'express';
import type { Response } from 'express';
import type {
  AdminFareTable,
  AdminOperator,
  AdminRoute,
  AdminTopUp,
  AssignOwnerRequest,
  ChangeRoleRequest,
  CheckPendingResponse,
  ClearingResponse,
  CloseForgottenTripsResponse,
  CreateFareTableRequest,
  CreateOperatorRequest,
  CreateRouteRequest,
  DailyJobResponse,
  EditFareTableRequest,
  EditOperatorRequest,
  EditRouteRequest,
  MarkPayoutFailedRequest,
  Page,
  Payout,
  PayoutLine,
  Person,
  ReplaceStopsRequest,
  RouteDetail,
  RouteStopInput,
  TripDetail,
} from '../shared/api.js';
import { metresAlongRoute } from '../shared/distance.js';
import { findFareTable } from '../shared/fares.js';
import type { FareSlab } from '../shared/fares.js';
import { PAISA_PER_RUPEE } from '../shared/money.js';
import { isRole, ROLES } from '../shared/roles.js';
import { audited, auditedJob } from './audit.js';
import {
  DEFAULT_OWNER_PERCENT,
  FARE_MAX_KM,
  FARE_MAX_PAISA,
  FARE_MAX_SLABS,
  NAME_MAX_LENGTH,
  ROUTE_MAX_KM,
  ROUTE_MAX_STOPS,
  STATUS_REASON_MAX_LENGTH,
} from './config.js';
import type { Db } from './db/client.js';
import { fareTables, operators, payouts, profiles, routes, routeStops } from './db/schema.js';
import { runDailyJob } from './dailyJob.js';
import type { Services } from './dailyJob.js';
import { ApiProblem } from './errors.js';
import { epochSeconds, loadFareTables } from './fareTables.js';
import { hasId, newShortId } from './ids.js';
import {
  badRequest,
  parseTimestamp,
  readSearch,
  requireNumber,
  requireText,
  requireWholeNumber,
} from './input.js';
import type { Unchecked } from './input.js';
import { afterId, afterNewest, idOrder, newestFirst, readPage, toPage } from './paging.js';
import {
  getPayout,
  listPayoutLines,
  listPayouts,
  markPayoutFailed,
  payoutCsv,
  payoutFileName,
} from './payouts.js';
import { closeForgottenTrips } from './reader.js';
import { getClearing, getTripDetail, readAfter } from './reports.js';
import { currentOwnerPercent, FROM_THE_START, setOwnerPercent } from './splitRules.js';
import { checkPendingTopUps, listAllTopUps, releaseTopUp } from './topups.js';

// ---- Operators ----

const requireOwnerPercent = (value: unknown) => requireWholeNumber(value, 'ownerPercent', 0, 100);

function selectOperators(db: Db, where: SQL | undefined) {
  return db
    .select({
      id: operators.id,
      name: operators.name,
      status: operators.status,
      ownerId: operators.ownerId,
      ownerEmail: profiles.email,
      ownerPercent: currentOwnerPercent(sql`${operators.id}`),
    })
    .from(operators)
    .leftJoin(profiles, eq(profiles.id, operators.ownerId))
    .where(where)
    .$dynamic();
}

async function getOperator(db: Db, id: string): Promise<AdminOperator> {
  const [operator] = await selectOperators(db, eq(operators.id, id));
  if (operator === undefined) throw new ApiProblem('UNKNOWN_OPERATOR', 'There is no such operator.');
  return operator;
}

// ---- Routes ----

async function requireFareRegion(db: Db, value: unknown): Promise<string> {
  const region = requireText(value, 'fareRegion', NAME_MAX_LENGTH);
  if (findFareTable(region, epochSeconds(new Date()), await loadFareTables(db)) === null) {
    throw badRequest(`No fares are in force for the region ${region}. Add a fare table first.`);
  }
  return region;
}

/** Check a route's whole list of stops and work out how far along each one is. */
function requireStops(value: unknown) {
  if (!Array.isArray(value) || value.length > ROUTE_MAX_STOPS) {
    throw badRequest(`stops must be a list of up to ${ROUTE_MAX_STOPS} stops.`);
  }
  const stops = value.map((raw: unknown, i) => {
    const stop = (raw ?? {}) as Unchecked<RouteStopInput>;
    const what = `Stop ${i + 1}:`;
    const manualKm = stop.manualKmFromStart ?? null;
    return {
      name: requireText(stop.name, `${what} name`, NAME_MAX_LENGTH),
      nameNe:
        (stop.nameNe ?? null) === null
          ? null
          : requireText(stop.nameNe, `${what} nameNe`, NAME_MAX_LENGTH),
      lat: requireNumber(stop.lat, `${what} lat`, -90, 90),
      lng: requireNumber(stop.lng, `${what} lng`, -180, 180),
      manualMetres:
        manualKm === null
          ? null
          : Math.round(
              requireNumber(manualKm, `${what} manualKmFromStart`, 0, ROUTE_MAX_KM) * 1000,
            ),
    };
  });
  const metres = metresAlongRoute(stops);
  return stops.map(({ manualMetres, ...stop }, i) => {
    if (i > 0 && metres[i] < metres[i - 1]) {
      throw badRequest(
        `Stop ${i + 1}: manualKmFromStart is less than the stop before it, which is at ${metres[i - 1] / 1000} km.`,
      );
    }
    return { ...stop, seq: i + 1, metresFromStart: metres[i], manualMetresFromStart: manualMetres };
  });
}

type CheckedStops = ReturnType<typeof requireStops>;

async function replaceStops(db: Db, routeId: string, stops: CheckedStops): Promise<void> {
  // Nothing refers to a stop: trips keep their own positions and distance.
  await db.delete(routeStops).where(eq(routeStops.routeId, routeId));
  if (stops.length > 0) {
    await db.insert(routeStops).values(stops.map((stop) => ({ ...stop, routeId })));
  }
}

async function getRoute(db: Db, id: string): Promise<RouteDetail> {
  const [route] = await db.select().from(routes).where(eq(routes.id, id));
  if (route === undefined) throw new ApiProblem('UNKNOWN_ROUTE', 'There is no such route.');
  const stops = await db
    .select()
    .from(routeStops)
    .where(eq(routeStops.routeId, id))
    .orderBy(asc(routeStops.seq));
  return {
    ...route,
    stops: stops.map((stop) => ({
      seq: stop.seq,
      name: stop.name,
      nameNe: stop.nameNe,
      lat: stop.lat,
      lng: stop.lng,
      kmFromStart: stop.metresFromStart / 1000,
      manualKmFromStart:
        stop.manualMetresFromStart === null ? null : stop.manualMetresFromStart / 1000,
    })),
  };
}

// ---- People ----

function person(row: typeof profiles.$inferSelect): Person {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
  };
}

// ---- Fare tables ----

function requireFare(value: unknown, what: string): number {
  const paisa = requireWholeNumber(value, what, PAISA_PER_RUPEE, FARE_MAX_PAISA);
  // Every fare is rounded to a whole rupee, so anything else would not be what is charged.
  if (paisa % PAISA_PER_RUPEE !== 0) {
    throw badRequest(`${what} must be whole rupees, in paisa: Rs 24 is 2400.`);
  }
  return paisa;
}

function requireFares(input: Unchecked<EditFareTableRequest>) {
  if (
    !Array.isArray(input.slabs) ||
    input.slabs.length === 0 ||
    input.slabs.length > FARE_MAX_SLABS
  ) {
    throw badRequest(`slabs must be a list of 1 to ${FARE_MAX_SLABS} slabs.`);
  }
  const slabs = input.slabs.map((raw: unknown, i): FareSlab => {
    const slab = (raw ?? {}) as Unchecked<FareSlab>;
    return {
      upToKm: requireNumber(slab.upToKm, `Slab ${i + 1}: upToKm`, 0.1, FARE_MAX_KM),
      farePaisa: requireFare(slab.farePaisa, `Slab ${i + 1}: farePaisa`),
    };
  });
  slabs.forEach((slab, i) => {
    if (i > 0 && slab.upToKm <= slabs[i - 1].upToKm) {
      throw badRequest(`Slab ${i + 1}: upToKm must be more than the slab before it.`);
    }
  });
  return { slabs, aboveTopSlabPaisa: requireFare(input.aboveTopSlabPaisa, 'aboveTopSlabPaisa') };
}

function adminFareTable(row: typeof fareTables.$inferSelect): AdminFareTable {
  return {
    id: row.id,
    region: row.region,
    effectiveFrom: row.effectiveFrom.toISOString(),
    started: row.effectiveFrom.getTime() <= Date.now(),
    slabs: row.slabs,
    aboveTopSlabPaisa: row.aboveTopSlabPaisa,
  };
}

export function adminRouter(db: Db, services: Services): Router {
  const router = Router();

  router.get('/clearing', async (req, res: Response<ClearingResponse>) => {
    const { limit } = readPage({ limit: req.query.limit });
    res.json(await getClearing(db, readAfter(req.query.after), limit));
  });

  router.get('/trips/:id', async (req, res: Response<TripDetail>) => {
    res.json(await getTripDetail(db, req.params.id));
  });

  router.get('/topups', async (req, res: Response<Page<AdminTopUp>>) => {
    res.json(await listAllTopUps(db, req.query));
  });

  router.post(
    '/topups/check-pending',
    auditedJob<CheckPendingResponse>(db, 'job.checkPendingTopUps', () =>
      checkPendingTopUps(db, services.payments),
    ),
  );

  router.post(
    '/topups/:id/release',
    audited<AdminTopUp>(db, 'topUp.release', async (tx, req) => {
      const body = await releaseTopUp(tx, req.params.id);
      return { body, target: body.id };
    }),
  );

  router.post(
    '/daily-job',
    auditedJob<DailyJobResponse>(db, 'job.daily', () => runDailyJob(db, services, new Date())),
  );

  router.post(
    '/close-forgotten-trips',
    auditedJob<CloseForgottenTripsResponse>(db, 'job.closeForgottenTrips', async () => ({
      closed: await closeForgottenTrips(db, new Date()),
    })),
  );

  router.get('/payouts', async (req, res: Response<Page<Payout>>) => {
    res.json(await listPayouts(db, undefined, req.query));
  });

  router.get('/payouts/:id', async (req, res: Response<Payout>) => {
    res.json(await getPayout(db, hasId(payouts.id, req.params.id)));
  });

  router.get('/payouts/:id/trips', async (req, res: Response<Page<PayoutLine>>) => {
    const { id } = await getPayout(db, hasId(payouts.id, req.params.id));
    res.json(await listPayoutLines(db, id, req.query));
  });

  router.get('/payouts/:id/csv', async (req, res) => {
    const payout = await getPayout(db, hasId(payouts.id, req.params.id));
    res.type('text/csv').attachment(payoutFileName(payout)).send(await payoutCsv(db, payout));
  });

  router.post(
    '/payouts/:id/fail',
    audited<Payout>(db, 'payout.fail', async (tx, req) => {
      const { reason } = (req.body ?? {}) as Unchecked<MarkPayoutFailedRequest>;
      const why = requireText(reason, 'reason', STATUS_REASON_MAX_LENGTH);
      const body = await markPayoutFailed(tx, req.params.id, why);
      return { body, target: body.id };
    }),
  );

  router.get('/operators', async (req, res: Response<Page<AdminOperator>>) => {
    const { limit, after } = readPage(req.query);
    const rows = await selectOperators(db, afterId(operators.id, after))
      .orderBy(idOrder(operators.id))
      .limit(limit + 1);
    res.json(toPage(rows, limit, (row) => [row.id], (row) => row));
  });

  router.post(
    '/operators',
    audited<AdminOperator>(db, 'operator.create', async (tx, req) => {
      const input = (req.body ?? {}) as Unchecked<CreateOperatorRequest>;
      const name = requireText(input.name, 'name', NAME_MAX_LENGTH);
      const ownerPercent = requireOwnerPercent(input.ownerPercent ?? DEFAULT_OWNER_PERCENT);
      const id = newShortId();
      await tx.insert(operators).values({ id, name });
      await setOwnerPercent(tx, id, ownerPercent, FROM_THE_START);
      return { status: 201, body: await getOperator(tx, id), target: id };
    }),
  );

  router.patch(
    '/operators/:id',
    audited<AdminOperator>(db, 'operator.edit', async (tx, req) => {
      const input = (req.body ?? {}) as Unchecked<EditOperatorRequest>;
      if (input.name === undefined && input.ownerPercent === undefined) {
        throw badRequest('Give a name or an ownerPercent to change.');
      }
      const name =
        input.name === undefined ? undefined : requireText(input.name, 'name', NAME_MAX_LENGTH);
      const ownerPercent =
        input.ownerPercent === undefined ? undefined : requireOwnerPercent(input.ownerPercent);
      const before = await getOperator(tx, req.params.id);
      const { id } = before;
      if (name !== undefined) await tx.update(operators).set({ name }).where(eq(operators.id, id));
      if (ownerPercent !== undefined) await setOwnerPercent(tx, id, ownerPercent, new Date());
      return { body: await getOperator(tx, id), target: id, before };
    }),
  );

  router.post(
    '/operators/:id/approve',
    audited<AdminOperator>(db, 'operator.approve', async (tx, req) => {
      const before = await getOperator(tx, req.params.id);
      const { id } = before;
      await tx.update(operators).set({ status: 'APPROVED' }).where(eq(operators.id, id));
      return { body: await getOperator(tx, id), target: id, before };
    }),
  );

  router.put(
    '/operators/:id/owner',
    audited<AdminOperator>(db, 'operator.setOwner', async (tx, req) => {
      const { profileId } = (req.body ?? {}) as Unchecked<AssignOwnerRequest>;
      const before = await getOperator(tx, req.params.id);
      const { id } = before;
      const [owner] = await tx
        .select()
        .from(profiles)
        .where(hasId(profiles.id, requireText(profileId, 'profileId', NAME_MAX_LENGTH)));
      if (owner === undefined) throw new ApiProblem('NO_SUCH_PROFILE', 'There is no such person.');
      if (owner.role !== 'OWNER') {
        throw new ApiProblem('NOT_AN_OWNER', 'Give this person the role OWNER first.');
      }
      await tx.update(operators).set({ ownerId: owner.id }).where(eq(operators.id, id));
      return { body: await getOperator(tx, id), target: id, before };
    }),
  );

  router.get('/routes', async (req, res: Response<Page<AdminRoute>>) => {
    const { limit, after } = readPage(req.query);
    const rows = await db
      .select()
      .from(routes)
      .where(afterId(routes.id, after))
      .orderBy(idOrder(routes.id))
      .limit(limit + 1);
    res.json(toPage(rows, limit, (row) => [row.id], (row) => row));
  });

  router.post(
    '/routes',
    audited<RouteDetail>(db, 'route.create', async (tx, req) => {
      const input = (req.body ?? {}) as Unchecked<CreateRouteRequest>;
      const name = requireText(input.name, 'name', NAME_MAX_LENGTH);
      const stops = requireStops(input.stops ?? []);
      const fareRegion = await requireFareRegion(tx, input.fareRegion);
      const id = newShortId();
      await tx.insert(routes).values({ id, name, fareRegion });
      await replaceStops(tx, id, stops);
      return { status: 201, body: await getRoute(tx, id), target: id };
    }),
  );

  router.get('/routes/:id', async (req, res: Response<RouteDetail>) => {
    res.json(await getRoute(db, req.params.id));
  });

  router.patch(
    '/routes/:id',
    audited<RouteDetail>(db, 'route.edit', async (tx, req) => {
      const input = (req.body ?? {}) as Unchecked<EditRouteRequest>;
      if (input.name === undefined && input.fareRegion === undefined) {
        throw badRequest('Give a name or a fareRegion to change.');
      }
      const { id, name, fareRegion } = await getRoute(tx, req.params.id);
      await tx
        .update(routes)
        .set({
          name:
            input.name === undefined ? undefined : requireText(input.name, 'name', NAME_MAX_LENGTH),
          fareRegion:
            input.fareRegion === undefined
              ? undefined
              : await requireFareRegion(tx, input.fareRegion),
        })
        .where(eq(routes.id, id));
      return { body: await getRoute(tx, id), target: id, before: { name, fareRegion } };
    }),
  );

  router.put(
    '/routes/:id/stops',
    audited<RouteDetail>(db, 'route.replaceStops', async (tx, req) => {
      const input = (req.body ?? {}) as Unchecked<ReplaceStopsRequest>;
      const stops = requireStops(input.stops);
      // Two admins saving at once take turns, instead of mixing their stops.
      await tx.select().from(routes).where(eq(routes.id, req.params.id)).for('no key update');
      const { id, stops: before } = await getRoute(tx, req.params.id);
      await replaceStops(tx, id, stops);
      return { body: await getRoute(tx, id), target: id, before: { stops: before } };
    }),
  );

  router.get('/profiles', async (req, res: Response<Page<Person>>) => {
    const { limit, after } = readPage(req.query);
    const search = readSearch(req.query.search).toLowerCase();
    const rows = await db
      .select()
      .from(profiles)
      .where(
        and(
          sql`strpos(lower(coalesce(${profiles.email}, '')), ${search}) > 0`,
          afterNewest(profiles.createdAt, profiles.id, after),
        ),
      )
      .orderBy(...newestFirst(profiles.createdAt, profiles.id))
      .limit(limit + 1);
    res.json(toPage(rows, limit, (row) => [row.createdAt.toISOString(), row.id], person));
  });

  router.patch(
    '/profiles/:id',
    audited<Person>(db, 'profile.changeRole', async (tx, req) => {
      const { role } = (req.body ?? {}) as Unchecked<ChangeRoleRequest>;
      if (!isRole(role)) {
        throw new ApiProblem('UNKNOWN_ROLE', `role must be ${ROLES.join(' or ')}.`);
      }
      const id = req.params.id.toLowerCase();
      // Locked, so two admins cannot remove each other at the same moment.
      const admins = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(eq(profiles.role, 'ADMIN'))
        .orderBy(profiles.id)
        .for('update');
      if (role !== 'ADMIN' && admins.length === 1 && admins[0].id === id) {
        throw new ApiProblem(
          'LAST_ADMIN',
          'This is the only admin. Make someone else an admin first.',
        );
      }
      const [before] = await tx.select().from(profiles).where(hasId(profiles.id, id));
      if (before === undefined) {
        throw new ApiProblem('NO_SUCH_PROFILE', 'There is no such person.');
      }
      const [updated] = await tx
        .update(profiles)
        .set({ role })
        .where(eq(profiles.id, before.id))
        .returning();
      return { body: person(updated), target: updated.id, before: { role: before.role } };
    }),
  );

  router.get('/fare-tables', async (req, res: Response<Page<AdminFareTable>>) => {
    const { limit, after } = readPage(req.query);
    const { effectiveFrom, id } = fareTables;
    const rows = await db
      .select()
      .from(fareTables)
      .where(afterNewest(effectiveFrom, id, after))
      .orderBy(...newestFirst(effectiveFrom, id))
      .limit(limit + 1);
    res.json(toPage(rows, limit, (row) => [row.effectiveFrom.toISOString(), row.id], adminFareTable));
  });

  router.post(
    '/fare-tables',
    audited<AdminFareTable>(db, 'fareTable.create', async (tx, req) => {
      const input = (req.body ?? {}) as Unchecked<CreateFareTableRequest>;
      const fares = requireFares(input);
      if (typeof input.region !== 'string' || !/^[A-Z][A-Z0-9_]{1,49}$/.test(input.region)) {
        throw badRequest('region must be capitals, digits and _, like KATHMANDU_VALLEY.');
      }
      const { region } = input as { region: string };
      const start = parseTimestamp(input.effectiveFrom);
      if (start === null) {
        throw badRequest('effectiveFrom must be a full time, like 2027-01-01T00:00:00.000Z.');
      }
      // Fares work in whole seconds.
      const effectiveFrom = new Date(epochSeconds(start) * 1000);
      // A start in the past would change what trips that have not synced yet are charged.
      // A region with no fares has no trips, so its first table may start at any time.
      if (
        effectiveFrom.getTime() <= Date.now() &&
        (await tx.$count(fareTables, eq(fareTables.region, region))) > 0
      ) {
        throw badRequest(`effectiveFrom must be in the future: ${region} already has fares.`);
      }
      const [created] = await tx
        .insert(fareTables)
        .values({ region, effectiveFrom, ...fares })
        .onConflictDoNothing()
        .returning();
      if (created === undefined) {
        throw new ApiProblem('FARE_DATE_TAKEN', `${region} already has fares that start then.`);
      }
      return { status: 201, body: adminFareTable(created), target: created.id };
    }),
  );

  router.put(
    '/fare-tables/:id',
    audited<AdminFareTable>(db, 'fareTable.edit', async (tx, req) => {
      const fares = requireFares((req.body ?? {}) as Unchecked<EditFareTableRequest>);
      const thisOne = hasId(fareTables.id, req.params.id);
      const [before] = await tx.select().from(fareTables).where(thisOne).for('update');
      if (before === undefined) {
        throw new ApiProblem('UNKNOWN_FARE_TABLE', 'There is no such fare table.');
      }
      const [updated] = await tx
        .update(fareTables)
        .set(fares)
        // Not now(), which is when the transaction began: it may have waited since.
        .where(and(thisOne, gt(fareTables.effectiveFrom, sql`clock_timestamp()`)))
        .returning();
      if (updated === undefined) {
        throw new ApiProblem(
          'FARE_TABLE_IN_USE',
          'These fares have already started. Add a new table with a later start instead.',
        );
      }
      return { body: adminFareTable(updated), target: updated.id, before: adminFareTable(before) };
    }),
  );

  return router;
}
