/**
 * Paying owners and drivers what the ledger says they are owed.
 *
 * A payout is made in two steps. First it is saved, with the ledger entries it
 * pays, and its money leaves what is owed. Then it is sent. If the server stops
 * in between, it is still PENDING and the next run sends it. If sending fails,
 * the money goes back to being owed and its entries are free for the next payout.
 */

import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Page, Payout, PayoutLine, RunPayoutsResponse } from '../shared/api.js';
import { PAISA_PER_RUPEE } from '../shared/money.js';
import { addDays, nepalDay, nepalDayStart } from '../shared/nepalTime.js';
import type { Db } from './db/client.js';
import { drivers, ledgerTransactions, operators, payoutEntries, payouts } from './db/schema.js';
import { ApiProblem } from './errors.js';
import { hasId } from './ids.js';
import { badRequest } from './input.js';
import { postTransaction, reverseTransaction } from './ledger.js';
import { afterNewest, newestFirst, readPage, toPage } from './paging.js';
import type { PageQuery } from './paging.js';

// ---- Transfers ----

export type Transfer = { payoutId: string; amountPaisa: number; payeeName: string };

/**
 * Sends money to a bank account or wallet. It may be called again with the same
 * payoutId after a crash, and must then not send a second time. It throws when it
 * cannot tell whether the money went, and the payout stays PENDING.
 */
export type SendTransfer = (
  transfer: Transfer,
) => Promise<{ ok: true; reference: string } | { ok: false; reason: string }>;

/** Moves no money. The only one there is until EkTap has a licensed payment partner. */
export const simulatedTransfer: SendTransfer = async ({ payoutId }) => ({
  ok: true,
  reference: `SIM-${payoutId.slice(0, 8)}`,
});

// ---- What is owed ----

/**
 * Every ledger entry that is owed and not in a payout yet, for trips that began
 * before a moment. A trip that syncs after the run is simply still here for the
 * next one, and so is a correction, which can be negative.
 */
function unpaidEntries(before: Date): SQL {
  return sql`
    select e.id, e.amount_paisa, e.operator_id, coalesce(e.driver_id, device.driver_id) as driver_id
    from ledger_entries e
    join ledger_transactions t on t.id = e.transaction_id
    left join ledger_transactions reversed on reversed.id = t.reverses_id
    left join trips on trips.id = coalesce(t.trip_id, reversed.trip_id)
    left join devices device on device.id = e.device_id
    where e.account in ('OPERATOR_PAYABLE', 'DRIVER_PAYABLE')
      and t.kind <> 'PAYOUT' and (reversed.kind is null or reversed.kind <> 'PAYOUT')
      and coalesce(trips.started_at, t.created_at) < ${before.toISOString()}::timestamptz
      and not exists (
        select from payout_entries paid where paid.ledger_entry_id = e.id and paid.active
      )`;
}

type Payee = { operatorId: string; driverId: string | null };

/** Whoever is owed more than nothing. A negative sum stays, and comes off their next payout. */
async function findPayees(db: Db, before: Date): Promise<Payee[]> {
  const rows = await db
    .select({
      ownOperatorId: sql<string | null>`owed.operator_id`,
      driverId: sql<string | null>`owed.driver_id`,
      driverOperatorId: drivers.operatorId,
    })
    .from(
      sql`(
        select operator_id, driver_id from (${unpaidEntries(before)}) as entry
        group by operator_id, driver_id having sum(amount_paisa) > 0
      ) as owed`,
    )
    .leftJoin(drivers, sql`${drivers.id} = owed.driver_id`)
    .leftJoin(operators, sql`${operators.id} = owed.operator_id`)
    // An operator without an owner login has nobody to pay yet.
    .where(sql`owed.driver_id is not null or ${operators.ownerId} is not null`);
  return rows.map((row) => ({
    operatorId: (row.ownOperatorId ?? row.driverOperatorId) as string,
    driverId: row.driverId,
  }));
}

// ---- Making and sending ----

/** Save one payee's payout for a day. False when there is nothing to pay, or it was made already. */
async function createPayout(db: Db, payee: Payee, day: string, before: Date): Promise<boolean> {
  const { operatorId, driverId } = payee;
  return db.transaction(async (tx) => {
    // Two runs at once take turns here, for each payee.
    if (driverId === null) {
      await tx.select().from(operators).where(eq(operators.id, operatorId)).for('no key update');
    } else {
      await tx.select().from(drivers).where(eq(drivers.id, driverId)).for('no key update');
    }
    const id = randomUUID();
    const isTheirs =
      driverId === null ? sql`operator_id = ${operatorId}` : sql`driver_id = ${driverId}::uuid`;
    // One statement, so that the amount is the sum of exactly the entries saved with it.
    await tx.execute(sql`
      with entry as (
        select id, amount_paisa from (${unpaidEntries(before)}) as unpaid where ${isTheirs}
      ), made as (
        insert into payouts (id, day, operator_id, driver_id, amount_paisa)
        select ${id}::uuid, ${day}::date, ${operatorId}, ${driverId}::uuid, sum(amount_paisa)
        from entry having sum(amount_paisa) > 0
        on conflict do nothing
        returning id
      )
      insert into payout_entries (payout_id, ledger_entry_id)
      select made.id, entry.id from made, entry`);
    const [made] = await tx.select().from(payouts).where(eq(payouts.id, id));
    if (made === undefined) return false;

    await postTransaction(tx, {
      kind: 'PAYOUT',
      idempotencyKey: `payout:${id}`,
      entries: [
        driverId === null
          ? { account: 'OPERATOR_PAYABLE', operatorId, amountPaisa: -made.amountPaisa }
          : { account: 'DRIVER_PAYABLE', driverId, amountPaisa: -made.amountPaisa },
        { account: 'PAYOUTS', amountPaisa: made.amountPaisa },
      ],
    });
    return true;
  });
}

/** Give a payout's money back to what is owed. The caller holds a lock on the payout. */
async function failPayout(tx: Db, id: string, reason: string): Promise<void> {
  const [posted] = await tx
    .select({ id: ledgerTransactions.id })
    .from(ledgerTransactions)
    .where(eq(ledgerTransactions.idempotencyKey, `payout:${id}`));
  await reverseTransaction(tx, posted.id);
  await tx.update(payoutEntries).set({ active: false }).where(eq(payoutEntries.payoutId, id));
  await tx
    .update(payouts)
    .set({ status: 'FAILED', failureReason: reason, paidAt: null })
    .where(eq(payouts.id, id));
}

/** Send one PENDING payout. The lock keeps any other run from sending it too. */
async function sendPayout(db: Db, send: SendTransfer, id: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [payout] = await tx
      .select()
      .from(payouts)
      .where(and(eq(payouts.id, id), eq(payouts.status, 'PENDING')))
      .for('update', { skipLocked: true });
    if (payout === undefined) return;
    const { payee } = await getPayout(tx, eq(payouts.id, id));
    const result = await send({ payoutId: id, amountPaisa: payout.amountPaisa, payeeName: payee.name });
    if (!result.ok) {
      await failPayout(tx, id, result.reason);
      return;
    }
    await tx
      .update(payouts)
      .set({ status: 'SENT', transferReference: result.reference, paidAt: sql`now()` })
      .where(eq(payouts.id, id));
  });
}

/**
 * Pay everyone what they are owed for a Nepal day, and for any earlier day that
 * was missed. Safe to run again, and at the same time as another run.
 *
 * One payee's trouble does not stop the others.
 */
export async function runPayouts(
  db: Db,
  send: SendTransfer,
  day: string,
): Promise<RunPayoutsResponse> {
  if (day >= nepalDay(new Date())) throw badRequest('That day is not over yet.');
  const before = nepalDayStart(addDays(day, 1)) as Date;
  let errors = 0;
  const attempt = async (what: () => Promise<unknown>): Promise<boolean> => {
    try {
      return (await what()) !== false;
    } catch (error) {
      console.error('payout', error);
      errors += 1;
      return false;
    }
  };

  let created = 0;
  for (const payee of await findPayees(db, before)) {
    if (await attempt(() => createPayout(db, payee, day, before))) created += 1;
  }
  // Also those that an earlier run saved and never got to send.
  const waiting = await db
    .select({ id: payouts.id })
    .from(payouts)
    .where(eq(payouts.status, 'PENDING'));
  for (const { id } of waiting) await attempt(() => sendPayout(db, send, id));

  const ofThisDay = (status: 'PENDING' | 'SENT' | 'FAILED') =>
    db.$count(payouts, and(eq(payouts.day, day), eq(payouts.status, status)));
  return {
    day,
    simulated: true,
    created,
    sent: await ofThisDay('SENT'),
    failed: await ofThisDay('FAILED'),
    pending: await ofThisDay('PENDING'),
    errors,
  };
}

/** For a transfer that bounced after it was sent. Its money is owed again, and goes into the next payout. */
export async function markPayoutFailed(db: Db, id: string, reason: string): Promise<Payout> {
  return db.transaction(async (tx) => {
    const [payout] = await tx.select().from(payouts).where(hasId(payouts.id, id)).for('update');
    if (payout === undefined) throw unknownPayout();
    if (payout.status === 'FAILED') {
      throw new ApiProblem('PAYOUT_FAILED', 'This payout has failed already.');
    }
    await failPayout(tx, payout.id, reason);
    return getPayout(tx, eq(payouts.id, payout.id));
  });
}

// ---- Reading ----

function unknownPayout(): ApiProblem {
  return new ApiProblem('UNKNOWN_PAYOUT', 'There is no such payout.');
}

function selectPayouts(db: Db, where: SQL | undefined) {
  return db
    .select({ payout: payouts, operatorName: operators.name, driverName: drivers.name })
    .from(payouts)
    .innerJoin(operators, eq(operators.id, payouts.operatorId))
    .leftJoin(drivers, eq(drivers.id, payouts.driverId))
    .where(where)
    .$dynamic();
}

type PayoutRow = Awaited<ReturnType<typeof selectPayouts>>[number];

function toPayout({ payout, operatorName, driverName }: PayoutRow): Payout {
  return {
    id: payout.id,
    day: payout.day,
    payee:
      payout.driverId === null
        ? { type: 'OWNER', id: payout.operatorId, name: operatorName }
        : { type: 'DRIVER', id: payout.driverId, name: driverName as string },
    operator: { id: payout.operatorId, name: operatorName },
    amountPaisa: payout.amountPaisa,
    status: payout.status,
    simulated: true,
    transferReference: payout.transferReference,
    failureReason: payout.failureReason,
    createdAt: payout.createdAt.toISOString(),
    sentAt: payout.paidAt?.toISOString() ?? null,
  };
}

export async function listPayouts(
  db: Db,
  where: SQL | undefined,
  query: PageQuery,
): Promise<Page<Payout>> {
  const { limit, after } = readPage(query);
  const rows = await selectPayouts(db, and(where, afterNewest(payouts.createdAt, payouts.id, after)))
    .orderBy(...newestFirst(payouts.createdAt, payouts.id))
    .limit(limit + 1);
  return toPage(rows, limit, ({ payout }) => [payout.createdAt.toISOString(), payout.id], toPayout);
}

export async function getPayout(db: Db, where: SQL | undefined): Promise<Payout> {
  const [row] = await selectPayouts(db, where);
  if (row === undefined) throw unknownPayout();
  return toPayout(row);
}

/**
 * The trips a payout pays for, with what it pays for each. A trip corrected after
 * it was paid is in two payouts: once as it was, and once with the difference.
 */
function selectLines(db: Db, payoutId: string) {
  return db
    .select({
      key: sql<string>`line.key`,
      time: sql<Date>`line.time`.mapWith(payouts.createdAt),
      tripId: sql<string | null>`line.trip_id`,
      plate: sql<string | null>`line.plate`,
      routeName: sql<string | null>`line.route_name`,
      distanceMetres: sql<number | null>`line.distance_metres`,
      farePaisa: sql<number | null>`line.fare_paisa`.mapWith(Number),
      sharePaisa: sql<number>`line.share_paisa`.mapWith(Number),
    })
    .from(
      sql`(
        select coalesce(trips.id, t.id::text) as key, coalesce(trips.started_at, t.created_at) as time,
          trips.id as trip_id, vehicles.plate, routes.name as route_name, trips.distance_metres,
          trips.fare_paisa, sum(e.amount_paisa) as share_paisa
        from payout_entries paid
        join ledger_entries e on e.id = paid.ledger_entry_id
        join ledger_transactions t on t.id = e.transaction_id
        left join ledger_transactions reversed on reversed.id = t.reverses_id
        left join trips on trips.id = coalesce(t.trip_id, reversed.trip_id)
        left join vehicles on vehicles.id = trips.vehicle_id
        left join routes on routes.id = trips.route_id
        where paid.payout_id = ${payoutId}::uuid
        group by 1, 2, 3, 4, 5, 6, 7
      ) as line`,
    )
    .$dynamic();
}

type LineRow = Awaited<ReturnType<typeof selectLines>>[number];

function toLine(row: LineRow): PayoutLine {
  return {
    tripId: row.tripId,
    startedAt: row.time.toISOString(),
    plate: row.plate,
    routeName: row.routeName,
    distanceMetres: row.distanceMetres,
    farePaisa: row.farePaisa,
    sharePaisa: row.sharePaisa,
  };
}

const LINE_TIME = sql`line.time`;
const LINE_KEY = sql`line.key`;

export async function listPayoutLines(
  db: Db,
  payoutId: string,
  query: PageQuery,
): Promise<Page<PayoutLine>> {
  const { limit, after } = readPage(query);
  const rows = await selectLines(db, payoutId)
    .where(afterNewest(LINE_TIME, LINE_KEY, after))
    .orderBy(...newestFirst(LINE_TIME, LINE_KEY))
    .limit(limit + 1);
  return toPage(rows, limit, (row) => [row.time.toISOString(), row.key], toLine);
}

// ---- CSV ----

/** A text cell. A leading = + - or @ would make a spreadsheet run it as a formula. */
function csvText(text: string | null): string {
  const safe = /^[=+\-@\t\r]/.test(text ?? '') ? `'${text}` : (text ?? '');
  return `"${safe.replaceAll('"', '""')}"`;
}

/** Paisa as rupees with two decimals, worked out without ever dividing into a fraction. */
function csvRupees(paisa: number | null): string {
  if (paisa === null) return '';
  const whole = Math.abs(paisa);
  const rupees = Math.floor(whole / PAISA_PER_RUPEE);
  return `${paisa < 0 ? '-' : ''}${rupees}.${String(whole % PAISA_PER_RUPEE).padStart(2, '0')}`;
}

/** The time in Nepal, as 2026-12-19 08:15. */
function nepalClock(at: Date): string {
  const day = nepalDay(at);
  const minutes = Math.floor((at.getTime() - (nepalDayStart(day) as Date).getTime()) / 60_000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${day} ${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/** A whole statement for a spreadsheet, the earliest trip first and the total last. */
export async function payoutCsv(db: Db, payout: Payout): Promise<string> {
  const rows = await selectLines(db, payout.id).orderBy(LINE_TIME, LINE_KEY);
  const lines = [
    'Trip,Began (Nepal time),Plate,Route,Distance (km),Fare (Rs),Share (Rs)',
    ...rows.map((row) =>
      [
        csvText(row.tripId ?? 'Adjustment'),
        nepalClock(row.time),
        csvText(row.plate),
        csvText(row.routeName),
        row.distanceMetres === null ? '' : (row.distanceMetres / 1000).toFixed(3),
        csvRupees(row.farePaisa),
        csvRupees(row.sharePaisa),
      ].join(','),
    ),
    `"Total",,,,,,${csvRupees(payout.amountPaisa)}`,
  ];
  // The mark at the start tells Excel that this is UTF-8, for names in Nepali.
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function payoutFileName(payout: Payout): string {
  return `ektap-payout-${payout.day}-${payout.id.slice(0, 8)}.csv`;
}
