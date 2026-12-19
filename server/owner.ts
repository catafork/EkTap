/**
 * A bus owner's view, under /api/owner (app.ts lets in OWNERs only).
 *
 *   GET  /api/owner                       each of the owner's operators: earnings, buses,
 *                                          conductor phones and recent trips
 *   POST /api/owner/devices/:id/revoke    sign a conductor phone out for good
 *
 * "Your share" is the operator's OPERATOR_PAYABLE money from fares (corrections
 * included). "Fares" are what passengers paid, before the driver's share.
 */

import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Router } from 'express';
import { lastNepalDays, nepalDay } from './accounts.js';
import type { Db } from './db/client.js';
import {
  devices,
  ledgerEntries,
  ledgerTransactions,
  operators,
  routes,
  splitRules,
  trips,
  vehicles,
} from './db/schema.js';

/** How many days the earnings chart shows. */
const OWNER_CHART_DAYS = 14;
/** How many recent trips each operator lists. */
const OWNER_RECENT_TRIPS = 25;

export function ownerRouter(db: Db): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const userId: string = res.locals.user.id;
    const now = new Date();
    const days = lastNepalDays(OWNER_CHART_DAYS, now);
    const today = days.at(-1)!;
    const weekStart = days.at(-7)!;

    const owned = await db
      .select({
        id: operators.id,
        name: operators.name,
        pairingCode: operators.pairingCode,
        ownerPercent: splitRules.ownerPercent,
        driverPercent: splitRules.driverPercent,
      })
      .from(operators)
      .leftJoin(splitRules, eq(splitRules.operatorId, operators.id))
      .where(eq(operators.ownerId, userId))
      .orderBy(operators.name);

    const result = [];
    for (const operator of owned) {
      const shareDay = nepalDay(ledgerTransactions.createdAt);
      const share = await db
        .select({
          day: shareDay,
          kind: ledgerTransactions.kind,
          total: sql<string>`sum(${ledgerEntries.amountPaisa})`,
        })
        .from(ledgerEntries)
        .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.transactionId))
        .where(
          and(
            eq(ledgerEntries.account, 'OPERATOR_PAYABLE'),
            eq(ledgerEntries.operatorId, operator.id),
          ),
        )
        .groupBy(shareDay, ledgerTransactions.kind);

      const earnedOn = new Map<string, number>();
      let totalPaisa = 0;
      let unpaidPaisa = 0;
      for (const row of share) {
        const amount = Number(row.total);
        unpaidPaisa += amount;
        if (row.kind === 'PAYOUT') continue;
        totalPaisa += amount;
        earnedOn.set(row.day, (earnedOn.get(row.day) ?? 0) + amount);
      }
      const daily = days.map((day) => ({ day, paisa: earnedOn.get(day) ?? 0 }));

      const tripDay = nepalDay(trips.endedAt);
      const buses = await db
        .select({
          id: vehicles.id,
          routeName: routes.name,
          tripsToday: sql<number>`count(${trips.id}) filter (where ${tripDay} = ${today})::int`,
          faresTodayPaisa: sql<number>`coalesce(sum(${trips.farePaisa}) filter (where ${tripDay} = ${today}), 0)::int`,
        })
        .from(vehicles)
        .innerJoin(routes, eq(routes.id, vehicles.routeId))
        .leftJoin(trips, eq(trips.vehicleId, vehicles.id))
        .where(eq(vehicles.operatorId, operator.id))
        .groupBy(vehicles.id, routes.name)
        .orderBy(vehicles.id);

      const phones = await db
        .select({
          id: devices.id,
          name: devices.driverName,
          busId: devices.vehicleId,
          status: devices.status,
        })
        .from(devices)
        .innerJoin(vehicles, eq(vehicles.id, devices.vehicleId))
        .where(eq(vehicles.operatorId, operator.id))
        .orderBy(devices.driverName);
      const phoneIds = phones.map((phone) => phone.id);
      const driverShares =
        phoneIds.length === 0
          ? []
          : await db
              .select({
                deviceId: ledgerEntries.deviceId,
                total: sql<string>`sum(${ledgerEntries.amountPaisa}) filter (where ${ledgerTransactions.kind} <> 'PAYOUT')`,
              })
              .from(ledgerEntries)
              .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, ledgerEntries.transactionId))
              .where(
                and(
                  eq(ledgerEntries.account, 'DRIVER_PAYABLE'),
                  inArray(ledgerEntries.deviceId, phoneIds),
                ),
              )
              .groupBy(ledgerEntries.deviceId);
      const lastTrips =
        phoneIds.length === 0
          ? []
          : await db
              .select({ deviceId: trips.deviceId, at: sql<string>`max(${trips.startedAt})` })
              .from(trips)
              .where(inArray(trips.deviceId, phoneIds))
              .groupBy(trips.deviceId);

      const recentTrips = await db
        .select({
          id: trips.id,
          busId: trips.vehicleId,
          routeName: routes.name,
          conductor: devices.driverName,
          status: trips.status,
          startedAt: trips.startedAt,
          distanceMetres: trips.distanceMetres,
          farePaisa: trips.farePaisa,
        })
        .from(trips)
        .innerJoin(routes, eq(routes.id, trips.routeId))
        .innerJoin(devices, eq(devices.id, trips.deviceId))
        .where(eq(trips.operatorId, operator.id))
        .orderBy(desc(trips.startedAt))
        .limit(OWNER_RECENT_TRIPS);

      result.push({
        id: operator.id,
        name: operator.name,
        pairingCode: operator.pairingCode,
        split:
          operator.ownerPercent === null
            ? null
            : { ownerPercent: operator.ownerPercent, driverPercent: operator.driverPercent },
        earnings: {
          todayPaisa: earnedOn.get(today) ?? 0,
          last7DaysPaisa: daily
            .filter((entry) => entry.day >= weekStart)
            .reduce((sum, entry) => sum + entry.paisa, 0),
          totalPaisa,
          unpaidPaisa,
        },
        daily,
        buses,
        conductors: phones.map((phone) => ({
          ...phone,
          active: phone.status === 'ACTIVE',
          earnedPaisa: Number(driverShares.find((row) => row.deviceId === phone.id)?.total ?? 0),
          lastTripAt: lastTrips.find((row) => row.deviceId === phone.id)?.at ?? null,
        })),
        recentTrips,
      });
    }
    res.json({ operators: result });
  });

  router.post('/devices/:id/revoke', async (req, res) => {
    const userId: string = res.locals.user.id;
    const [phone] = await db
      .select({ id: devices.id })
      .from(devices)
      .innerJoin(vehicles, eq(vehicles.id, devices.vehicleId))
      .innerJoin(operators, eq(operators.id, vehicles.operatorId))
      .where(and(eq(devices.id, String(req.params.id)), eq(operators.ownerId, userId)));
    if (phone === undefined) {
      res.status(404).json({ error: 'NOT_YOUR_DEVICE' });
      return;
    }
    await db.update(devices).set({ status: 'REVOKED' }).where(eq(devices.id, phone.id));
    res.json({ id: phone.id, active: false });
  });

  return router;
}
