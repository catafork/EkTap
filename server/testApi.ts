/** The real app on an in-memory database, and phones that talk to it over HTTP. Used by tests and check:api. */

import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { and, eq, or, sql } from 'drizzle-orm';
import { createApp } from './app.js';
import type { VerifyToken } from './auth.js';
import type { GatewayStatus, Gateways } from './gateways.js';
import { DEMO_EMAILS } from './db/demoData.js';
import type { Db } from './db/client.js';
import { ledgerEntries } from './db/schema.js';
import { createTestDb } from './db/testDb.js';

/** Fake logins: a token is a name, e.g. "admin", and a known name has that demo login's email. */
export function fakeLogins(emails: Record<string, string | null>): VerifyToken {
  return async (token) =>
    token in emails
      ? {
          clerkId: `user_${token}`,
          email: async () => emails[token],
          appTicket: async () => `ticket_for_${token}`,
        }
      : null;
}

/** eSewa and Khalti stand-ins. Each payment is NOT_STARTED until a test says what the gateway answers. */
export function fakeGateways() {
  const answers = new Map<string, GatewayStatus>();
  const gateways: Gateways = {
    startKhalti: async (payment) => ({ ref: `pidx-${payment.id}`, url: `https://khalti.test/pay/${payment.id}` }),
    esewaForm: (payment) => ({ action: 'https://esewa.test/form', fields: { transaction_uuid: payment.id } }),
    status: async (payment) => answers.get(payment.id) ?? 'NOT_STARTED',
  };
  return { gateways, answer: (paymentId: string, status: GatewayStatus) => answers.set(paymentId, status) };
}

type RequestOptions = RequestInit & { token?: string };
export type Call = (path: string, options?: RequestOptions) => Promise<Response>;

export async function startTestApi() {
  const db = await createTestDb();
  const gateway = fakeGateways();
  const app = createApp(db, fakeLogins(DEMO_EMAILS), gateway.gateways);
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const call: Call = (path, { token, ...init } = {}) =>
    fetch(`http://localhost:${port}/api${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
      },
    });
  const close = async () => {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await db.$client.close();
  };
  return { db, call, close, gateway };
}

export type TestApi = Awaited<ReturnType<typeof startTestApi>>;

async function jsonOf<T>(response: Response): Promise<T> {
  if (response.status !== 200) throw new Error(`${response.url} answered ${response.status}`);
  return (await response.json()) as T;
}

export type Phone = { token: string; deviceId: string; bus: { id: string } };

export async function pair(call: Call, busId: string, code: string): Promise<Phone> {
  return jsonOf(
    await call('/auth/device', {
      method: 'POST',
      body: JSON.stringify({ code, busId, conductorName: 'Ram' }),
    }),
  );
}

export type TapType = 'ON' | 'OFF' | 'END' | 'CANCEL';

/** One tap, as the Android app writes it. */
export function tapAt(
  at: Date,
  type: TapType,
  cardUid: string,
  odometerKm: number,
  extra: Record<string, unknown> = {},
) {
  return {
    clientId: randomUUID(),
    type,
    cardUid,
    tripClientId: 'shift-trip-1',
    odometerKm,
    lat: 27.7,
    lng: 85.3,
    deviceTs: at.toISOString(),
    ts: at.getTime(),
    ...extra,
  };
}

export type SyncResponse = {
  results: { clientId: string; status: string; serverFare?: number }[];
  staleClosed: number;
};

export async function sync(call: Call, token: string, events: unknown[]): Promise<SyncResponse> {
  return jsonOf(
    await call('/sync/events', { method: 'POST', token, body: JSON.stringify({ events }) }),
  );
}

export async function balance(call: Call, token: string, uid: string): Promise<number> {
  const card = await jsonOf<{ balancePaisa: number }>(await call(`/sync/card/${uid}`, { token }));
  return card.balancePaisa;
}

/** What an operator and one of its drivers are owed so far. */
export async function earned(db: Db, operatorId: string, deviceId: string) {
  const rows = await db
    .select({
      account: ledgerEntries.account,
      total: sql<string>`sum(${ledgerEntries.amountPaisa})`,
    })
    .from(ledgerEntries)
    .where(
      or(
        and(
          eq(ledgerEntries.account, 'OPERATOR_PAYABLE'),
          eq(ledgerEntries.operatorId, operatorId),
        ),
        and(eq(ledgerEntries.account, 'DRIVER_PAYABLE'), eq(ledgerEntries.deviceId, deviceId)),
      ),
    )
    .groupBy(ledgerEntries.account);
  const total = (account: string) =>
    Number(rows.find((row) => row.account === account)?.total ?? 0);
  return { owner: total('OPERATOR_PAYABLE'), driver: total('DRIVER_PAYABLE') };
}

/** Ledger transactions that do not add up to zero. There must never be any. */
export async function unbalancedTransactions(db: Db): Promise<string[]> {
  const rows = await db
    .select({ id: ledgerEntries.transactionId })
    .from(ledgerEntries)
    .groupBy(ledgerEntries.transactionId)
    .having(sql`sum(${ledgerEntries.amountPaisa}) <> 0`);
  return rows.map((row) => row.id);
}
