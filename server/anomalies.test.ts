import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { AdminCard, Anomaly, AnomalyKind, Page, TapEvent } from '../shared/api.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import { anomalies, auditLog, cards, devices, ledgerEntries, readerEvents } from './db/schema.js';
import { postTransaction } from './ledger.js';
import {
  as,
  balance,
  holdCards,
  holdDemoCards,
  pair,
  startTestApi,
  sync,
  tapAt,
} from './testApi.js';
import type { TestApi } from './testApi.js';

const [REGULAR, STUDENT] = DEMO_CARDS;
const MINUTE_MS = 60_000;
const BIRATNAGAR = { lat: 26.45, lng: 87.27 };

let api: TestApi;

/** Two phones that were paired a week ago, the second in another city when asked. */
async function start() {
  api = await startTestApi();
  await holdDemoCards(api.db);
  const { db, call } = api;
  const bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
  const tempo = await pair(call, 'DEMO-TEMPO-1', DEMO_TEMPO_PAIRING_CODE);
  await db.update(devices).set({ createdAt: new Date(Date.now() - 7 * 24 * 60 * MINUTE_MS) });
  const admin = as(call, 'admin');
  const found = async (kind: AnomalyKind) =>
    (await admin<Page<Anomaly>>('GET', `/anomalies?kind=${kind}`)).body.items;
  return { ...api, bus, tempo, admin, found };
}

afterEach(() => api.close());

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MINUTE_MS);

describe('the rules', () => {
  it('say nothing about ordinary rides', async () => {
    const { db, call, bus, tempo } = await start();
    await sync(call, bus.token, [
      tapAt(minutesAgo(60), 'ON', REGULAR.tagSerial, 0, { fare: null }),
      tapAt(minutesAgo(40), 'OFF', REGULAR.tagSerial, 4, { fare: 2400, lat: 27.72, lng: 85.32 }),
    ]);
    await sync(call, tempo.token, [tapAt(minutesAgo(35), 'ON', REGULAR.tagSerial, 0)]);
    expect(await db.select().from(anomalies)).toEqual([]);
  });

  it('notice one card in two cities, whichever phone syncs first', async () => {
    const { call, bus, tempo, found } = await start();
    const here = tapAt(minutesAgo(50), 'ON', REGULAR.tagSerial, 0);
    const there = tapAt(minutesAgo(60), 'ON', REGULAR.tagSerial, 0, BIRATNAGAR);
    await sync(call, bus.token, [here]);
    expect(await found('CARD_IN_TWO_PLACES')).toEqual([]);
    // The earlier tap arrives later, twice.
    await sync(call, tempo.token, [there]);
    await sync(call, tempo.token, [there]);
    await sync(call, bus.token, [here]);
    const [flag, ...more] = await found('CARD_IN_TWO_PLACES');
    expect(more).toEqual([]);
    expect(flag).toMatchObject({
      severity: 'HIGH',
      status: 'OPEN',
      card: { uid: REGULAR.tagSerial, status: 'ACTIVE' },
      evidence: { minutes: 10, taps: [{ at: there.deviceTs }, { at: here.deviceTs }] },
    });
    expect(flag.summary).toMatch(/two places 2\d\d(\.\d)? km apart, 10 min from each other/);
  });

  it('do not blame a card for where the driver ended the trip', async () => {
    const { call, bus, tempo, found } = await start();
    await sync(call, bus.token, [
      tapAt(minutesAgo(50), 'ON', REGULAR.tagSerial, 0),
      tapAt(minutesAgo(5), 'END', REGULAR.tagSerial, 9, BIRATNAGAR),
    ]);
    await sync(call, tempo.token, [tapAt(minutesAgo(4), 'ON', REGULAR.tagSerial, 0)]);
    expect(await found('CARD_IN_TWO_PLACES')).toEqual([]);
  });

  it('notice a phone that showed another fare, and charge the server’s', async () => {
    const { call, bus, found } = await start();
    await sync(call, bus.token, [
      tapAt(minutesAgo(30), 'ON', REGULAR.tagSerial, 0),
      tapAt(minutesAgo(10), 'OFF', REGULAR.tagSerial, 4, { fare: 9900 }),
    ]);
    expect(await found('FARE_DIFFERS')).toMatchObject([
      {
        severity: 'LOW',
        summary: 'The phone showed Rs 99 and the server charged Rs 24.',
        evidence: { phoneFarePaisa: 9900, serverFarePaisa: 2400 },
      },
    ]);
    expect(await balance(call, bus.token, REGULAR.tagSerial)).toBe(20_000 - 2400);
  });

  it.each([1.5, -1, '2400', {}, 1e300])('take a tap whose fare is %s', async (fare) => {
    const { call, bus } = await start();
    const { results } = await sync(call, bus.token, [
      tapAt(minutesAgo(30), 'ON', REGULAR.tagSerial, 0),
      tapAt(minutesAgo(10), 'OFF', REGULAR.tagSerial, 4, { fare } as Partial<TapEvent>),
    ]);
    expect(results.map(({ status }) => status)).toEqual(['accepted', 'accepted']);
  });

  it('notice a balance far below the limit, once a day', async () => {
    const { db, call, bus, found } = await start();
    const take = (key: string, amountPaisa: number) =>
      postTransaction(db, {
        kind: 'TOP_UP',
        idempotencyKey: key,
        entries: [
          { account: 'CARD_FLOAT', cardId: REGULAR.id, amountPaisa: -amountPaisa },
          { account: 'EXTERNAL_CASH', amountPaisa },
        ],
      });
    await take('to-minus-76', 27_600);
    await sync(call, bus.token, [tapAt(minutesAgo(30), 'ON', REGULAR.tagSerial, 0)]);
    expect(await found('BALANCE_FAR_BELOW')).toEqual([]);
    await take('to-minus-90', 1_400);
    const off = tapAt(minutesAgo(20), 'OFF', REGULAR.tagSerial, 4);
    await sync(call, bus.token, [off]);
    await sync(call, bus.token, [off]);
    expect(await found('BALANCE_FAR_BELOW')).toMatchObject([
      {
        severity: 'MEDIUM',
        summary: `Card ${REGULAR.tagSerial} is at -Rs 114. Phones should stop it at -Rs 50.`,
      },
    ]);
  });

  it.each([
    ['far in the future', 24 * 60 * MINUTE_MS],
    ['before the phone was even paired', -30 * 24 * 60 * MINUTE_MS],
  ])('notice a clock that is %s', async (_what, off) => {
    const { call, bus, found } = await start();
    const at = new Date(Date.now() + off);
    await sync(call, bus.token, [
      tapAt(at, 'ON', REGULAR.tagSerial, 0),
      tapAt(new Date(at.getTime() + MINUTE_MS), 'OFF', REGULAR.tagSerial, 4),
    ]);
    expect(await found('PHONE_CLOCK')).toMatchObject([
      { severity: 'MEDIUM', phone: { id: bus.deviceId }, evidence: { taps: 2 } },
    ]);
  });

  it('do not take a phone that was offline for days for a wrong clock', async () => {
    const { call, bus, found } = await start();
    await sync(call, bus.token, [tapAt(minutesAgo(6 * 24 * 60), 'ON', REGULAR.tagSerial, 0)]);
    expect(await found('PHONE_CLOCK')).toEqual([]);
  });

  it('notice a revoked phone, and tell old taps from new ones', async () => {
    const { db, call, bus, found } = await start();
    await db.update(devices).set({ status: 'REVOKED' }).where(eq(devices.id, bus.deviceId));
    await sync(call, bus.token, [tapAt(minutesAgo(30), 'ON', REGULAR.tagSerial, 0)]);
    expect(await found('REVOKED_PHONE')).toMatchObject([
      { severity: 'MEDIUM', phone: { status: 'REVOKED' }, evidence: { tapsBefore: 1, tapsAfter: 0 } },
    ]);
    await sync(call, bus.token, [tapAt(new Date(), 'ON', STUDENT.tagSerial, 0)]);
    expect((await found('REVOKED_PHONE')).map(({ severity }) => severity).sort()).toEqual([
      'HIGH',
      'MEDIUM',
    ]);
    expect(await found('REJECTED_TAP')).toMatchObject([
      { severity: 'LOW', evidence: { reason: 'made after the phone was revoked' } },
    ]);
  });

  it('notice a driver who often ends trips with many riders on board', async () => {
    const { db, call, bus, admin, found } = await start();
    const riders = Array.from({ length: 5 }, (_, i) => `04BB00000000000${i}`);
    for (const uid of riders) {
      await admin('POST', '/cards', { uid, tier: 'REGULAR', openingBalancePaisa: 50_000 });
    }
    await holdCards(db, riders);
    const run = (number: number, count: number) =>
      sync(
        call,
        bus.token,
        riders.slice(0, count).flatMap((uid) => {
          const tripClientId = `run-${number}`;
          const at = minutesAgo(600 - number * 60);
          return [
            tapAt(at, 'ON', uid, number * 10, { tripClientId }),
            tapAt(new Date(at.getTime() + 20 * MINUTE_MS), 'END', uid, number * 10 + 4, { tripClientId }),
          ];
        }),
      );
    await run(1, 5);
    await run(2, 5);
    await run(3, 4);
    expect(await found('RIDERS_LEFT_OPEN')).toEqual([]);
    await run(4, 5);
    const flags = await found('RIDERS_LEFT_OPEN');
    expect(flags).toHaveLength(1);
    expect(flags[0].summary).toMatch(/ended 3 trips in 7 days with 5 or more riders/);
    expect(flags[0].evidence.runs).toHaveLength(3);
    expect(await db.$count(readerEvents, eq(readerEvents.type, 'END'))).toBe(19);
  });

  it('never keep a phone from getting its answer', async () => {
    const { db, call, bus } = await start();
    await db.execute('alter table anomalies rename to anomalies_gone');
    const { results } = await sync(call, bus.token, [
      tapAt(minutesAgo(30), 'ON', REGULAR.tagSerial, 0),
      tapAt(minutesAgo(10), 'OFF', REGULAR.tagSerial, 4, { fare: 1 }),
    ]);
    expect(results.map(({ status }) => status)).toEqual(['accepted', 'accepted']);
  });
});

describe('what an admin does about one', () => {
  /** A flag about a card and a phone. */
  async function startFlagged() {
    const all = await start();
    await sync(all.call, all.bus.token, [
      tapAt(minutesAgo(30), 'ON', REGULAR.tagSerial, 0),
      tapAt(minutesAgo(10), 'OFF', REGULAR.tagSerial, 4, { fare: 9900 }),
    ]);
    const [flag] = await all.found('FARE_DIFFERS');
    const act = (action: string, body: object = { note: 'Checked with the driver' }) =>
      all.admin<Anomaly>('POST', `/anomalies/${flag.id}/${action}`, body);
    return { ...all, flag, act };
  }

  it('dismisses it with a note, which changes nothing else', async () => {
    const { db, admin, act, flag } = await startFlagged();
    const money = await db.select().from(ledgerEntries);
    expect((await act('dismiss', {})).body).toMatchObject({ error: 'BAD_REQUEST' });
    expect((await act('dismiss')).body).toMatchObject({
      status: 'DISMISSED',
      note: 'Checked with the driver',
      closedByEmail: 'admin@ektap.test',
      card: { status: 'ACTIVE' },
      phone: { status: 'ACTIVE' },
    });
    expect(await db.select().from(ledgerEntries)).toEqual(money);
    expect(await act('block-card')).toMatchObject({ status: 409, body: { error: 'ANOMALY_CLOSED' } });
    expect((await admin<Page<Anomaly>>('GET', '/anomalies?status=OPEN')).body.items).toEqual([]);
    expect((await admin<Anomaly>('GET', `/anomalies/${flag.id}`)).body.status).toBe('DISMISSED');
  });

  it('blocks the card, with the note as the reason', async () => {
    const { db, admin, act } = await startFlagged();
    expect((await act('block-card')).body).toMatchObject({
      status: 'RESOLVED',
      card: { status: 'BLOCKED' },
      phone: { status: 'ACTIVE' },
    });
    expect((await admin<AdminCard>('GET', `/cards/${REGULAR.tagSerial}`)).body).toMatchObject({
      status: 'BLOCKED',
      statusReason: 'Checked with the driver',
    });
    expect((await db.select().from(auditLog)).at(-1)).toMatchObject({
      action: 'anomaly.blockCard',
      target: REGULAR.tagSerial,
      before: { card: { status: 'ACTIVE' } },
    });
  });

  it('revokes the phone', async () => {
    const { db, act, bus, call } = await startFlagged();
    expect((await act('revoke-phone')).body).toMatchObject({
      status: 'RESOLVED',
      phone: { status: 'REVOKED' },
    });
    expect((await db.select().from(cards).where(eq(cards.id, REGULAR.id)))[0].status).toBe('ACTIVE');
    expect((await call('/sync/state', { token: bus.token })).status).toBe(403);
  });

  it('cannot block a card that the flag is not about', async () => {
    const { call, bus, admin, found } = await start();
    await sync(call, bus.token, [{ nonsense: true }]);
    const [flag] = await found('REJECTED_TAP');
    expect(flag.card).toBeNull();
    const { status, body } = await admin('POST', `/anomalies/${flag.id}/block-card`, { note: 'x' });
    expect([status, body]).toMatchObject([400, { error: 'BAD_REQUEST' }]);
    const missing = await admin('GET', '/anomalies/00000000-0000-4000-8000-000000000099');
    expect(missing).toMatchObject({ status: 404, body: { error: 'UNKNOWN_ANOMALY' } });
  });
});
