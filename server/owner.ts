/**
 * /api/owner. server/app.ts lets only an OWNER in.
 *
 * Every query here goes through `mine`, so an owner only ever reaches their own
 * operators. Someone else's item is answered exactly like one that does not
 * exist, so nobody can find out what other operators have.
 */

import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { Column, SQL } from 'drizzle-orm';
import { Router } from 'express';
import type { Response } from 'express';
import type {
  AddDriverRequest,
  AddSplitRuleRequest,
  AddVehicleRequest,
  BriefingResponse,
  EditVehicleRequest,
  LeaseComparisonResponse,
  OwnerDriver,
  OwnerOperator,
  OwnerPhone,
  OwnerRoute,
  OwnerSummary,
  OwnerVehicle,
  Page,
  Payout,
  PayoutLine,
  SetLeaseRequest,
  SplitRuleVersion,
  TripRecord,
} from '../shared/api.js';
import { DAILY_LEASE_MAX_PAISA, NAME_MAX_LENGTH, PLATE_MAX_LENGTH } from './config.js';
import type { Db } from './db/client.js';
import {
  devices,
  drivers,
  operators,
  payouts,
  routes,
  splitRules,
  trips,
  vehicleKindEnum,
  vehicles,
} from './db/schema.js';
import { ApiProblem, causeOf } from './errors.js';
import { hasId, newCode, newShortId } from './ids.js';
import { badRequest, readDays, requireOneOf, requireText, requireWholeNumber } from './input.js';
import type { Unchecked } from './input.js';
import { afterId, afterNewest, idOrder, newestFirst, readPage, toPage } from './paging.js';
import {
  getPayout,
  listPayoutLines,
  listPayouts,
  payoutCsv,
  payoutFileName,
} from './payouts.js';
import { compareLeases, getBriefing, getSummary, selectTrips, tripRecord } from './reports.js';
import { addSplitRule, currentOwnerPercent, listSplitRules } from './splitRules.js';

const UNIQUE_VIOLATION = '23505';

function plateTaken(plate: string): ApiProblem {
  return new ApiProblem('PLATE_TAKEN', `You already have a vehicle with the plate ${plate}.`);
}

export function ownerRouter(db: Db): Router {
  const router = Router();

  /** True for rows whose operator belongs to the person signed in. */
  const mine = (res: Response, operatorId: Column): SQL =>
    inArray(
      operatorId,
      db
        .select({ id: operators.id })
        .from(operators)
        .where(eq(operators.ownerId, res.locals.user.id)),
    );

  async function requireOwnOperator(res: Response, value: unknown): Promise<string> {
    const id = requireText(value, 'operatorId', NAME_MAX_LENGTH);
    const [operator] = await db
      .select({ id: operators.id })
      .from(operators)
      .where(and(eq(operators.id, id), mine(res, operators.id)));
    if (operator === undefined) {
      throw new ApiProblem('UNKNOWN_OPERATOR', 'You have no such operator.');
    }
    return operator.id;
  }

  async function requireRoute(value: unknown): Promise<string> {
    const id = requireText(value, 'routeId', NAME_MAX_LENGTH);
    if ((await db.$count(routes, eq(routes.id, id))) === 0) {
      throw new ApiProblem('UNKNOWN_ROUTE', 'There is no such route.');
    }
    return id;
  }

  router.get('/operators', async (req, res: Response<Page<OwnerOperator>>) => {
    const { limit, after } = readPage(req.query);
    const rows = await db
      .select({
        id: operators.id,
        name: operators.name,
        status: operators.status,
        ownerPercent: currentOwnerPercent(sql`${operators.id}`),
      })
      .from(operators)
      .where(and(mine(res, operators.id), afterId(operators.id, after)))
      .orderBy(idOrder(operators.id))
      .limit(limit + 1);
    res.json(toPage(rows, limit, (row) => [row.id], (row) => row));
  });

  // Routes belong to nobody. An owner picks one for each vehicle.
  router.get('/routes', async (req, res: Response<Page<OwnerRoute>>) => {
    const { limit, after } = readPage(req.query);
    const rows = await db
      .select({ id: routes.id, name: routes.name })
      .from(routes)
      .where(afterId(routes.id, after))
      .orderBy(idOrder(routes.id))
      .limit(limit + 1);
    res.json(toPage(rows, limit, (row) => [row.id], (row) => row));
  });

  // ---- Vehicles ----

  const selectVehicles = (res: Response, where: SQL | undefined) =>
    db
      .select({
        id: vehicles.id,
        operatorId: vehicles.operatorId,
        plate: vehicles.plate,
        kind: vehicles.kind,
        routeId: vehicles.routeId,
        routeName: routes.name,
        status: vehicles.status,
        dailyLeasePaisa: vehicles.dailyLeasePaisa,
      })
      .from(vehicles)
      .innerJoin(routes, eq(routes.id, vehicles.routeId))
      .where(and(mine(res, vehicles.operatorId), where))
      .$dynamic();

  async function getVehicle(res: Response, id: string): Promise<OwnerVehicle> {
    const [vehicle] = await selectVehicles(res, eq(vehicles.id, id));
    if (vehicle === undefined) {
      throw new ApiProblem('UNKNOWN_VEHICLE', 'You have no such vehicle.');
    }
    return vehicle;
  }

  router.get('/vehicles', async (req, res: Response<Page<OwnerVehicle>>) => {
    const { limit, after } = readPage(req.query);
    const rows = await selectVehicles(res, afterId(vehicles.id, after))
      .orderBy(idOrder(vehicles.id))
      .limit(limit + 1);
    res.json(toPage(rows, limit, (row) => [row.id], (row) => row));
  });

  router.post('/vehicles', async (req, res: Response<OwnerVehicle>) => {
    const input = (req.body ?? {}) as Unchecked<AddVehicleRequest>;
    const plate = requireText(input.plate, 'plate', PLATE_MAX_LENGTH);
    const kind = requireOneOf(input.kind, 'kind', vehicleKindEnum.enumValues);
    const operatorId = await requireOwnOperator(res, input.operatorId);
    const routeId = await requireRoute(input.routeId);
    const [created] = await db
      .insert(vehicles)
      .values({ id: newShortId(), operatorId, plate, routeId, kind })
      .onConflictDoNothing()
      .returning({ id: vehicles.id });
    if (created === undefined) throw plateTaken(plate);
    res.status(201).json(await getVehicle(res, created.id));
  });

  router.patch('/vehicles/:id', async (req, res: Response<OwnerVehicle>) => {
    const input = (req.body ?? {}) as Unchecked<EditVehicleRequest>;
    if (input.plate === undefined && input.routeId === undefined) {
      throw badRequest('Give a plate or a routeId to change.');
    }
    const { id, status } = await getVehicle(res, req.params.id);
    if (status === 'RETIRED') {
      throw new ApiProblem('VEHICLE_RETIRED', 'This vehicle is retired. Add it again to use it.');
    }
    const plate =
      input.plate === undefined ? undefined : requireText(input.plate, 'plate', PLATE_MAX_LENGTH);
    const routeId = input.routeId === undefined ? undefined : await requireRoute(input.routeId);
    try {
      await db.update(vehicles).set({ plate, routeId }).where(eq(vehicles.id, id));
    } catch (error) {
      if (causeOf(error).code === UNIQUE_VIOLATION) throw plateTaken(String(plate));
      throw error;
    }
    res.json(await getVehicle(res, id));
  });

  router.post('/vehicles/:id/retire', async (req, res: Response<OwnerVehicle>) => {
    const { id } = await getVehicle(res, req.params.id);
    await db.update(vehicles).set({ status: 'RETIRED' }).where(eq(vehicles.id, id));
    res.json(await getVehicle(res, id));
  });

  router.put('/vehicles/:id/lease', async (req, res: Response<OwnerVehicle>) => {
    const input = (req.body ?? {}) as Unchecked<SetLeaseRequest>;
    const dailyLeasePaisa =
      input.dailyLeasePaisa === null
        ? null
        : requireWholeNumber(input.dailyLeasePaisa, 'dailyLeasePaisa', 1, DAILY_LEASE_MAX_PAISA);
    const { id } = await getVehicle(res, req.params.id);
    await db.update(vehicles).set({ dailyLeasePaisa }).where(eq(vehicles.id, id));
    res.json(await getVehicle(res, id));
  });

  // ---- Split rules ----

  router.get('/split-rules', async (req, res: Response<Page<SplitRuleVersion>>) => {
    res.json(await listSplitRules(db, mine(res, splitRules.operatorId), req.query));
  });

  router.post('/split-rules', async (req, res: Response<SplitRuleVersion>) => {
    const input = (req.body ?? {}) as Unchecked<AddSplitRuleRequest>;
    const operatorId = await requireOwnOperator(res, input.operatorId);
    const vehicleId = input.vehicleId ?? null;
    if (vehicleId !== null) {
      const vehicle = await getVehicle(res, String(vehicleId));
      if (vehicle.operatorId !== operatorId) {
        throw badRequest('That vehicle belongs to another of your operators.');
      }
    }
    const added = await addSplitRule(db, operatorId, vehicleId === null ? null : String(vehicleId), input);
    res.status(201).json(added);
  });

  // ---- Drivers ----

  const selectDrivers = (res: Response, where: SQL | undefined) =>
    db
      .select()
      .from(drivers)
      .where(and(mine(res, drivers.operatorId), where))
      .$dynamic();

  async function getDriver(res: Response, id: string): Promise<OwnerDriver> {
    const [driver] = await selectDrivers(res, hasId(drivers.id, id));
    if (driver === undefined) throw new ApiProblem('UNKNOWN_DRIVER', 'You have no such driver.');
    return driver;
  }

  router.get('/drivers', async (req, res: Response<Page<OwnerDriver>>) => {
    const { limit, after } = readPage(req.query);
    const rows = await selectDrivers(res, afterId(drivers.id, after))
      .orderBy(idOrder(drivers.id))
      .limit(limit + 1);
    res.json(toPage(rows, limit, (row) => [row.id], (row) => row));
  });

  router.post('/drivers', async (req, res: Response<OwnerDriver>) => {
    const input = (req.body ?? {}) as Unchecked<AddDriverRequest>;
    const name = requireText(input.name, 'name', NAME_MAX_LENGTH);
    const operatorId = await requireOwnOperator(res, input.operatorId);
    const [created] = await db
      .insert(drivers)
      .values({ operatorId, name, code: newCode() })
      .returning();
    res.status(201).json(created);
  });

  router.post('/drivers/:id/disable', async (req, res: Response<OwnerDriver>) => {
    const { id } = await getDriver(res, req.params.id);
    await db.update(drivers).set({ status: 'DISABLED' }).where(eq(drivers.id, id));
    res.json(await getDriver(res, id));
  });

  router.post('/drivers/:id/new-code', async (req, res: Response<OwnerDriver>) => {
    const { id, status } = await getDriver(res, req.params.id);
    if (status === 'DISABLED') {
      throw new ApiProblem('DRIVER_DISABLED', 'This driver is disabled, so a code would not work.');
    }
    await db.update(drivers).set({ code: newCode() }).where(eq(drivers.id, id));
    res.json(await getDriver(res, id));
  });

  // ---- Phones ----

  const selectPhones = (res: Response, where: SQL | undefined) =>
    db
      .select({ device: devices, driver: drivers, vehicle: vehicles })
      .from(devices)
      .innerJoin(drivers, eq(drivers.id, devices.driverId))
      .innerJoin(vehicles, eq(vehicles.id, devices.vehicleId))
      .where(and(mine(res, vehicles.operatorId), where))
      .$dynamic();

  type PhoneRow = Awaited<ReturnType<typeof selectPhones>>[number];

  const ownerPhone = ({ device, driver, vehicle }: PhoneRow): OwnerPhone => ({
    id: device.id,
    driver: { id: driver.id, name: driver.name },
    vehicle: { id: vehicle.id, plate: vehicle.plate },
    status: device.status,
    pairedAt: device.createdAt.toISOString(),
    lastSyncAt: device.lastSyncAt?.toISOString() ?? null,
    revokedAt: device.revokedAt?.toISOString() ?? null,
  });

  async function getPhone(res: Response, id: string): Promise<OwnerPhone> {
    const [row] = await selectPhones(res, eq(devices.id, id));
    if (row === undefined) throw new ApiProblem('UNKNOWN_PHONE', 'You have no such phone.');
    return ownerPhone(row);
  }

  router.get('/phones', async (req, res: Response<Page<OwnerPhone>>) => {
    const { limit, after } = readPage(req.query);
    const rows = await selectPhones(res, afterNewest(devices.createdAt, devices.id, after))
      .orderBy(...newestFirst(devices.createdAt, devices.id))
      .limit(limit + 1);
    res.json(
      toPage(
        rows,
        limit,
        ({ device }) => [device.createdAt.toISOString(), device.id],
        ownerPhone,
      ),
    );
  });

  router.post('/phones/:id/revoke', async (req, res: Response<OwnerPhone>) => {
    const { id } = await getPhone(res, req.params.id);
    await db.update(devices).set({ status: 'REVOKED' }).where(eq(devices.id, id));
    res.json(await getPhone(res, id));
  });

  // ---- Reports ----

  router.get('/summary', async (req, res: Response<OwnerSummary>) => {
    res.json(await getSummary(db, (id) => mine(res, id), readDays(req.query)));
  });

  router.get('/briefing', async (req, res: Response<BriefingResponse>) => {
    const { date } = req.query;
    res.json(await getBriefing(db, (id) => mine(res, id), readDays({ from: date, to: date })));
  });

  router.get('/lease-comparison', async (_req, res: Response<LeaseComparisonResponse>) => {
    res.json(await compareLeases(db, (id) => mine(res, id)));
  });

  // ---- Payouts, of the operators and of their drivers ----

  const myPayout = (res: Response, id: string) =>
    getPayout(db, and(hasId(payouts.id, id), mine(res, payouts.operatorId)));

  router.get('/payouts', async (req, res: Response<Page<Payout>>) => {
    res.json(await listPayouts(db, mine(res, payouts.operatorId), req.query));
  });

  router.get('/payouts/:id', async (req, res: Response<Payout>) => {
    res.json(await myPayout(res, req.params.id));
  });

  router.get('/payouts/:id/trips', async (req, res: Response<Page<PayoutLine>>) => {
    const { id } = await myPayout(res, req.params.id);
    res.json(await listPayoutLines(db, id, req.query));
  });

  router.get('/payouts/:id/csv', async (req, res) => {
    const payout = await myPayout(res, req.params.id);
    res.type('text/csv').attachment(payoutFileName(payout)).send(await payoutCsv(db, payout));
  });

  router.get('/trips', async (req, res: Response<Page<TripRecord>>) => {
    const { limit, after } = readPage(req.query);
    const { from, to, vehicleId, driverId } = req.query;
    const days = from === undefined && to === undefined ? null : readDays({ from, to });
    const vehicle = vehicleId === undefined ? null : await getVehicle(res, String(vehicleId));
    const driver = driverId === undefined ? null : await getDriver(res, String(driverId));
    const order = newestFirst(trips.startedAt, trips.id);
    const ids = db
      .select({ id: trips.id })
      .from(trips)
      .where(
        and(
          mine(res, trips.operatorId),
          days === null ? undefined : gte(trips.startedAt, days.start),
          days === null ? undefined : lt(trips.startedAt, days.end),
          vehicle === null ? undefined : eq(trips.vehicleId, vehicle.id),
          driver === null ? undefined : eq(trips.driverId, driver.id),
          afterNewest(trips.startedAt, trips.id, after),
        ),
      )
      .orderBy(...order)
      .limit(limit + 1);
    const rows = await selectTrips(db, ids).orderBy(...order);
    res.json(
      toPage(rows, limit, ({ trip }) => [trip.startedAt.toISOString(), trip.id], tripRecord),
    );
  });

  return router;
}
