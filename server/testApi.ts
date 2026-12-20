/** The real app on an in-memory database, and phones that talk to it over HTTP. Used by tests and check:api. */

import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { PairDeviceResponse, SyncEventsResponse, TapEvent, TapType } from '../shared/api.js';
import { createApp } from './app.js';
import type { VerifyToken } from './auth.js';
import type { Db } from './db/client.js';
import { DEMO_CARDS } from './db/demoData.js';
import { cards, devices, drivers, ledgerEntries } from './db/schema.js';
import { createTestDb, DEMO_USERS } from './db/testDb.js';
import { driverPayablePaisa } from './ledger.js';
import type { PaymentProviders } from './payments.js';
import { simulatedTransfer } from './payouts.js';
import type { SendTransfer } from './payouts.js';
import type { PhotoStore } from './photos.js';

/** Fake logins: the bearer token is the demo user's name, e.g. "admin". */
const LOGINS: Record<string, string> = DEMO_USERS;

const verifyFakeLogin: VerifyToken = async (token) =>
  token in LOGINS ? { id: LOGINS[token], email: `${token}@ektap.test` } : null;

/** `ip` is the address Vercel's proxy would say the request came from. */
type RequestOptions = RequestInit & { token?: string; ip?: string };
export type Call = (path: string, options?: RequestOptions) => Promise<Response>;

/** What the fake scheduler sends. */
export const CRON_SECRET = 'test-cron-secret';

/** Photos kept in memory. Set `isDown` to have every call fail. */
export function fakePhotoStore() {
  const files = new Map<string, Buffer>();
  const store = {
    files,
    isDown: false as boolean,
    async save(path: string, bytes: Buffer) {
      if (store.isDown) throw new Error('storage is down');
      files.set(path, bytes);
    },
    async link(path: string) {
      if (store.isDown || !files.has(path)) throw new Error('no such photo');
      return `https://storage.test/${path}?token=secret`;
    },
    async remove(path: string) {
      if (store.isDown) throw new Error('storage is down');
      files.delete(path);
    },
  } satisfies PhotoStore & { files: typeof files; isDown: boolean };
  return store;
}

export async function startTestApi(
  payments: PaymentProviders = {},
  sendTransfer: SendTransfer = simulatedTransfer,
) {
  const db = await createTestDb();
  const photos = fakePhotoStore();
  const app = createApp(db, verifyFakeLogin, {
    payments,
    sendTransfer,
    photos,
    cronSecret: CRON_SECRET,
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  const call: Call = (path, { token, ip, ...init } = {}) =>
    fetch(`http://localhost:${port}/api${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
        ...(ip === undefined ? {} : { 'X-Forwarded-For': ip }),
      },
    });
  const close = async () => {
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await db.$client.close();
  };
  return { db, call, close, photos };
}

export type TestApi = Awaited<ReturnType<typeof startTestApi>>;

/** The demo passenger holds these cards, as a phone takes rides only on a linked card. */
export async function holdCards(db: Db, tagSerials: string[]): Promise<void> {
  await db.update(cards).set({ holderId: DEMO_USERS.passenger }).where(inArray(cards.tagSerial, tagSerials));
}

export function holdDemoCards(db: Db): Promise<void> {
  return holdCards(db, DEMO_CARDS.map((card) => card.tagSerial));
}

/** A whole application for a student fare, with the smallest file that passes for a JPEG. */
export function application(cardUid: string) {
  return {
    cardUid,
    type: 'STUDENT',
    institution: 'Everest Secondary School',
    idNumber: 'ESS-2026-4417',
    photo: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64'),
  };
}

/**
 * Make requests with one login and read the JSON that comes back. The paths are
 * under /admin for "admin", and under /owner for anyone else unless given.
 */
export function as(call: Call, token: string, under = token === 'admin' ? '/admin' : '/owner') {
  return async <T = unknown>(method: string, path: string, body?: unknown) => {
    const res = await call(`${under}${path}`, { method, token, body: JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as T };
  };
}

async function jsonOf<T>(response: Response): Promise<T> {
  if (response.status !== 200) throw new Error(`${response.url} answered ${response.status}`);
  return (await response.json()) as T;
}

export async function pair(call: Call, busId: string, code: string): Promise<PairDeviceResponse> {
  return jsonOf(
    await call('/auth/device', {
      method: 'POST',
      body: JSON.stringify({ code, busId, conductorName: 'Ram' }),
    }),
  );
}

/** One tap, as the Android app writes it. */
export function tapAt(
  at: Date,
  type: TapType,
  cardUid: string,
  odometerKm: number,
  extra: Partial<TapEvent> = {},
): TapEvent {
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

export async function sync(call: Call, token: string, events: unknown[]): Promise<SyncEventsResponse> {
  return jsonOf(
    await call('/sync/events', { method: 'POST', token, body: JSON.stringify({ events }) }),
  );
}

export async function balance(call: Call, token: string, uid: string): Promise<number> {
  const card = await jsonOf<{ balancePaisa: number }>(await call(`/sync/card/${uid}`, { token }));
  return card.balancePaisa;
}

/** The id of the driver who signs in with this code. */
export async function driverIdOf(db: Db, code: string): Promise<string> {
  const [driver] = await db.select().from(drivers).where(eq(drivers.code, code));
  return driver.id;
}

/** What an operator, and the driver signed in on one of its phones, are owed so far. */
export async function earned(db: Db, operatorId: string, deviceId: string) {
  const [owner] = await db
    .select({ total: sql<string>`coalesce(sum(${ledgerEntries.amountPaisa}), 0)` })
    .from(ledgerEntries)
    .where(
      and(eq(ledgerEntries.account, 'OPERATOR_PAYABLE'), eq(ledgerEntries.operatorId, operatorId)),
    );
  const [device] = await db.select().from(devices).where(eq(devices.id, deviceId));
  return { owner: Number(owner.total), driver: await driverPayablePaisa(db, device.driverId) };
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
