/** Lost cards, the concession record and the audit log. */

import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  AdminCard,
  AuditEntry,
  CardReplacement,
  ClaimCodeResponse,
  ConcessionsResponse,
  ConcessionTrip,
  DailyJobResponse,
  OwnerDriver,
  Page,
  TripDetail,
  WalletCard,
} from '../shared/api.js';
import { addDays, nepalDay, nepalDayStart } from '../shared/nepalTime.js';
import { runCardCommand } from './cardCommands.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE, DEMO_TEMPO_PAIRING_CODE } from './db/demoData.js';
import {
  auditLog,
  cardReplacements,
  cards,
  ledgerTransactions,
  trips,
  verifications,
} from './db/schema.js';
import { DEMO_USERS } from './db/testDb.js';
import { postTransaction, reverseTransaction } from './ledger.js';
import {
  application,
  as,
  holdDemoCards,
  pair,
  startTestApi,
  sync,
  tapAt,
  unbalancedTransactions,
} from './testApi.js';
import type { TestApi } from './testApi.js';

const [REGULAR, STUDENT, SENIOR] = DEMO_CARDS;
const MINUTE_MS = 60_000;
const NEW_UID = '04CC000000000001';

let api: TestApi;

async function start() {
  api = await startTestApi();
  await holdDemoCards(api.db);
  const { call } = api;
  const admin = as(call, 'admin');
  const bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
  const card = async (uid: string) => (await admin<AdminCard>('GET', `/cards/${uid}`)).body;
  return { ...api, admin, bus, card, koshi: as(call, 'koshiOwner') };
}

afterEach(() => api.close());

describe('a lost card', () => {
  /** The passenger's student card, with Rs 150 on it, is lost and replaced. */
  async function startReplaced() {
    const all = await start();
    const { db, admin } = all;
    await db.update(cards).set({ holderId: DEMO_USERS.passenger }).where(eq(cards.id, STUDENT.id));
    const replaced = await admin<CardReplacement>('POST', `/cards/${STUDENT.tagSerial}/replace`, {
      newCardUid: NEW_UID,
    });
    expect(replaced.status).toBe(201);
    const { id } = replaced.body;
    /** As if the 48 hours were over. */
    const wait = () =>
      db.update(cardReplacements).set({ moveAfter: new Date(Date.now() - MINUTE_MS) });
    const move = () => admin<CardReplacement>('POST', `/replacements/${id}/move-balance`);
    const daily = async () => (await admin<DailyJobResponse>('POST', '/daily-job')).body.movedBalances;
    return { ...all, replacement: replaced.body, wait, move, daily };
  }

  it('is blocked at once, and the new one is for the same person and fare', async () => {
    const { call, card, replacement, move, daily } = await startReplaced();
    expect(await card(STUDENT.tagSerial)).toMatchObject({ status: 'BLOCKED', balancePaisa: 15_000 });
    expect(await card(NEW_UID)).toMatchObject({ status: 'ACTIVE', tier: 'STUDENT', linked: true, balancePaisa: 0 });
    expect(replacement).toMatchObject({ oldUid: STUDENT.tagSerial, newUid: NEW_UID, movedAt: null, movedPaisa: 0 });
    const waits = Date.parse(replacement.moveAfter) - Date.parse(replacement.createdAt);
    expect(Math.round(waits / 3_600_000)).toBe(48);
    const mine = await as(call, 'passenger', '/wallet')<Page<WalletCard>>('GET', '/cards');
    expect(mine.body.items.map(({ uid }) => uid)).toEqual(expect.arrayContaining([STUDENT.tagSerial, NEW_UID]));
    // Not before the 48 hours are over.
    expect(await move()).toMatchObject({ status: 409, body: { error: 'TOO_EARLY' } });
    expect(await daily()).toBe(0);
  });

  it('gives its balance to the new card, less a trip that synced late', async () => {
    const { db, call, bus, card, wait, daily, admin } = await startReplaced();
    const at = Date.now() - 60 * MINUTE_MS;
    await sync(call, bus.token, [
      tapAt(new Date(at), 'ON', STUDENT.tagSerial, 0),
      tapAt(new Date(at + 20 * MINUTE_MS), 'OFF', STUDENT.tagSerial, 4),
    ]);
    const left = (await card(STUDENT.tagSerial)).balancePaisa;
    expect(left).toBeLessThan(15_000);
    await wait();
    expect(await daily()).toBe(1);
    expect((await card(STUDENT.tagSerial)).balancePaisa).toBe(0);
    expect((await card(NEW_UID)).balancePaisa).toBe(left);
    expect((await admin<Page<CardReplacement>>('GET', '/replacements')).body.items).toMatchObject([
      { movedPaisa: left, movedAt: expect.any(String) },
    ]);
    const [posted] = await db.select().from(ledgerTransactions).where(eq(ledgerTransactions.kind, 'TRANSFER'));
    expect(posted).toBeDefined();
    expect(await unbalancedTransactions(db)).toEqual([]);

    // A trip that arrives after even that is taken from the new card the next day.
    await sync(call, bus.token, [
      tapAt(new Date(at + 30 * MINUTE_MS), 'ON', STUDENT.tagSerial, 4),
      tapAt(new Date(at + 40 * MINUTE_MS), 'OFF', STUDENT.tagSerial, 8),
    ]);
    const owed = (await card(STUDENT.tagSerial)).balancePaisa;
    expect(owed).toBeLessThan(0);
    expect(await daily()).toBe(1);
    expect((await card(NEW_UID)).balancePaisa).toBe(left + owed);
    expect((await card(STUDENT.tagSerial)).balancePaisa).toBe(0);
    expect(await daily()).toBe(0);
  });

  it('moves its balance once, even when two admins press at the same moment', async () => {
    const { db, card, wait, move } = await startReplaced();
    await wait();
    const answers = await Promise.all([move(), move()]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    expect((await card(NEW_UID)).balancePaisa).toBe(15_000);
    expect(await db.$count(ledgerTransactions, eq(ledgerTransactions.kind, 'TRANSFER'))).toBe(1);
  });

  it('waits when the new card is too full, and nothing is lost', async () => {
    const { db, card, wait, move, daily } = await startReplaced();
    const [created] = await db.select().from(cards).where(eq(cards.tagSerial, NEW_UID));
    await postTransaction(db, {
      kind: 'TOP_UP',
      idempotencyKey: 'fill',
      entries: [
        { account: 'EXTERNAL_CASH', amountPaisa: -190_000 },
        { account: 'CARD_FLOAT', cardId: created.id, amountPaisa: 190_000 },
      ],
    });
    await wait();
    expect(await move()).toMatchObject({ body: { error: 'BALANCE_CAP_EXCEEDED' } });
    expect(await daily()).toBe(0);
    expect((await card(STUDENT.tagSerial)).balancePaisa).toBe(15_000);
  });

  it('stays blocked, and is replaced only once', async () => {
    const { admin } = await startReplaced();
    const old = `/cards/${STUDENT.tagSerial}`;
    expect((await admin('POST', `${old}/unblock`, { reason: 'Found' })).body).toMatchObject({ error: 'CARD_REPLACED' });
    expect((await admin('POST', `${old}/replace`, { newCardUid: '04CC000000000002' })).body).toMatchObject({ error: 'CARD_REPLACED' });
    const taken = await admin('POST', `/cards/${REGULAR.tagSerial}/replace`, { newCardUid: NEW_UID });
    expect(taken.body).toMatchObject({ error: 'CARD_ALREADY_REGISTERED' });
    expect((await admin<AdminCard>('GET', `/cards/${REGULAR.tagSerial}`)).body.status).toBe('ACTIVE');
  });

  it('hands over an application that still waits', async () => {
    const { db, call, admin, card } = await start();
    await db.update(cards).set({ holderId: DEMO_USERS.passenger }).where(eq(cards.id, REGULAR.id));
    await as(call, 'passenger', '/wallet')('POST', '/verifications', application(REGULAR.tagSerial));
    await admin('POST', `/cards/${REGULAR.tagSerial}/replace`, { newCardUid: NEW_UID });
    const [{ id }] = await db.select().from(verifications);
    const approved = await admin('POST', `/verifications/${id}/approve`, { tierExpiry: '2030-01-01T00:00:00.000Z' });
    expect(approved.status).toBe(200);
    expect((await card(NEW_UID)).tier).toBe('STUDENT');
  });
});

describe('the concession record', () => {
  const MONTH = nepalDay(new Date()).slice(0, 7);
  const LAST_MONTH = addDays(`${MONTH}-01`, -1).slice(0, 7);
  const during = (day: number, hour: number) =>
    new Date(nepalDayStart(`${LAST_MONTH}-01`)!.getTime() + ((day - 1) * 24 + hour) * 60 * MINUTE_MS);

  /** Last month: two student trips and a senior one with Koshi, a student one with Tempo, and one at full fare. */
  async function startWithTrips() {
    const all = await start();
    const { call, bus, admin } = all;
    const tempo = await pair(call, 'DEMO-TEMPO-1', DEMO_TEMPO_PAIRING_CODE);
    const ride = (token: string, uid: string, at: Date) =>
      sync(call, token, [
        tapAt(at, 'ON', uid, 0),
        tapAt(new Date(at.getTime() + 20 * MINUTE_MS), 'OFF', uid, 4),
      ]);
    // The first moment of the month in Nepal is still the month before in UTC.
    await ride(bus.token, STUDENT.tagSerial, during(1, 0));
    await ride(bus.token, STUDENT.tagSerial, during(5, 9));
    await ride(bus.token, SENIOR.tagSerial, during(5, 10));
    await ride(tempo.token, STUDENT.tagSerial, during(6, 9));
    await ride(bus.token, REGULAR.tagSerial, during(5, 9));
    const record = async (query = `from=${LAST_MONTH}&to=${LAST_MONTH}`) =>
      (await admin<ConcessionsResponse>('GET', `/concessions?${query}`)).body;
    const list = async (query: string) =>
      (await admin<Page<ConcessionTrip>>('GET', `/concessions/trips?${query}`)).body;
    return { ...all, record, list };
  }

  it('adds up discounts by month, operator and tier, and each figure is its trips', async () => {
    const { admin, record, list } = await startWithTrips();
    const { rows, totalDiscountPaisa, title } = await record();
    expect(title).toBe('Concession record');
    expect(rows.map((row) => [row.month, row.operator.id, row.tier, row.trips])).toEqual([
      [LAST_MONTH, 'BRT-TEMPO', 'STUDENT', 1],
      [LAST_MONTH, 'KOSHI-FLEET', 'STUDENT', 2],
      [LAST_MONTH, 'KOSHI-FLEET', 'SENIOR', 1],
    ]);
    for (const row of rows) {
      expect(row.fullFarePaisa - row.discountPaisa).toBe(row.farePaisa);
      const { items } = await list(
        `from=${row.month}&to=${row.month}&operatorId=${row.operator.id}&tier=${row.tier}`,
      );
      expect(items).toHaveLength(row.trips);
      expect(items.reduce((sum, trip) => sum + trip.discountPaisa, 0)).toBe(row.discountPaisa);
      for (const trip of items) {
        const { body } = await admin<TripDetail>('GET', `/trips/${trip.tripId}`);
        expect(body.discountPaisa).toBe(trip.discountPaisa);
      }
    }
    expect(totalDiscountPaisa).toBe(rows.reduce((sum, row) => sum + row.discountPaisa, 0));
    expect((await record('')).rows).toEqual([]);
  });

  it('pages through the trips', async () => {
    const { list } = await startWithTrips();
    const range = `from=${LAST_MONTH}&to=${MONTH}`;
    const all = (await list(range)).items;
    expect(all).toHaveLength(4);
    const first = await list(`${range}&limit=3`);
    const second = await list(`${range}&limit=3&cursor=${first.nextCursor}`);
    expect([...first.items, ...second.items]).toEqual(all);
    expect(second.nextCursor).toBeNull();
  });

  it('leaves out a trip nobody paid for', async () => {
    const { db, record } = await startWithTrips();
    const [trip] = await db.select().from(trips).where(eq(trips.tier, 'SENIOR'));
    const [charge] = await db.select().from(ledgerTransactions).where(eq(ledgerTransactions.idempotencyKey, `fare:${trip.id}`));
    await reverseTransaction(db, charge.id);
    expect((await record()).rows.map(({ tier }) => tier)).toEqual(['STUDENT', 'STUDENT']);
  });

  it('comes as a CSV with the same total, and promises nothing', async () => {
    const { call, record } = await startWithTrips();
    const { totalDiscountPaisa, note } = await record();
    const res = await call(`/admin/concessions/csv?from=${LAST_MONTH}&to=${LAST_MONTH}`, { token: 'admin' });
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain('ektap-concession-record-');
    const lines = (await res.text()).trimEnd().split('\r\n');
    expect(lines).toHaveLength(3 + 4 + 1);
    expect(lines[0]).toContain('Concession record');
    expect(lines[1]).toContain('nobody has agreed to repay');
    expect(note).toContain('nobody has agreed to repay');
    expect(lines.at(-1)).toContain((totalDiscountPaisa / 100).toFixed(2));
    expect(lines.join()).not.toMatch(/subsid|reimburs|claim|government/i);
  });

  it.each([
    ['from=2026-13', 'BAD_REQUEST'],
    ['from=last', 'BAD_REQUEST'],
    ['from=2026-05&to=2026-04', 'BAD_REQUEST'],
    ['from=2020-01&to=2026-04', 'BAD_REQUEST'],
    ['tier=REGULAR', 'BAD_REQUEST'],
    ['operatorId=NOBODY', 'UNKNOWN_OPERATOR'],
  ])('refuses %s', async (query, error) => {
    const { admin } = await start();
    for (const path of ['/concessions', '/concessions/trips', '/concessions/csv']) {
      expect((await admin('GET', `${path}?${query}`)).body, path).toMatchObject({ error });
    }
  });
});

describe('the audit log', () => {
  it('says who changed what, when, from what and to what', async () => {
    const { admin, koshi } = await start();
    await admin('PATCH', `/cards/${REGULAR.tagSerial}/tier`, { tier: 'SENIOR' });
    await koshi('POST', '/vehicles/DEMO-BUS-1/retire');
    const { body } = await admin<Page<AuditEntry>>('GET', '/audit');
    expect(body.items).toMatchObject([
      {
        actor: { id: DEMO_USERS.koshiOwner, email: 'koshiOwner@ektap.test' },
        role: 'OWNER',
        action: 'vehicle.retire',
        target: 'DEMO-BUS-1',
        before: { status: 'ACTIVE' },
        input: { id: 'DEMO-BUS-1' },
      },
      {
        actor: { id: DEMO_USERS.admin },
        role: 'ADMIN',
        action: 'card.changeTier',
        target: REGULAR.tagSerial,
        before: { tier: 'REGULAR' },
        input: { tier: 'SENIOR' },
      },
    ]);
    expect(Math.abs(Date.now() - Date.parse(body.items[0].at))).toBeLessThan(60_000);
    const only = async (query: string) =>
      (await admin<Page<AuditEntry>>('GET', `/audit?${query}`)).body.items.map(({ action }) => action);
    expect(await only(`target=${REGULAR.tagSerial}`)).toEqual(['card.changeTier']);
    expect(await only(`actorId=${DEMO_USERS.koshiOwner}`)).toEqual(['vehicle.retire']);
    expect(await only('actorId=nobody')).toEqual([]);
    expect((await koshi('GET', '/audit')).status).toBe(404);
  });

  it('has no line for a change that was refused, and no change without its line', async () => {
    const { db, admin, card } = await start();
    await admin('PATCH', `/cards/${REGULAR.tagSerial}/tier`, { tier: 'KING' });
    await admin('POST', `/cards/${REGULAR.tagSerial}/block`, {});
    expect(await db.select().from(auditLog)).toEqual([]);
    const bad = await admin('POST', `/cards/${REGULAR.tagSerial}/block`, { reason: 'Lost', extra: 'a\u0000b' });
    expect(bad).toMatchObject({ status: 400, body: { error: 'BAD_REQUEST' } });
    await db.execute('alter table audit_log rename to audit_gone');
    expect((await admin('POST', `/cards/${REGULAR.tagSerial}/block`, { reason: 'Lost' })).status).toBe(500);
    expect((await card(REGULAR.tagSerial)).status).toBe('ACTIVE');
  });

  it('never holds a code that would let someone in', async () => {
    const { db, admin, koshi } = await start();
    // A code is only made for a card nobody holds.
    await db.update(cards).set({ holderId: null }).where(eq(cards.id, REGULAR.id));
    const { code } = (await admin<ClaimCodeResponse>('POST', `/cards/${REGULAR.tagSerial}/claim-code`)).body;
    const added = (await koshi<OwnerDriver>('POST', '/drivers', { operatorId: 'KOSHI-FLEET', name: 'Sita' })).body;
    const renewed = (await koshi<OwnerDriver>('POST', `/drivers/${added.id}/new-code`)).body;
    await koshi('POST', `/drivers/${added.id}/disable`);
    const log = await db.select().from(auditLog);
    expect(log).toHaveLength(4);
    for (const secret of [code, added.code, renewed.code]) {
      expect(JSON.stringify(log)).not.toContain(secret);
    }
  });

  it('cannot be changed or emptied, even by the server', async () => {
    const { db, admin } = await start();
    await admin('POST', `/cards/${REGULAR.tagSerial}/block`, { reason: 'Lost' });
    for (const statement of [
      "update audit_log set action = 'nothing'",
      'delete from audit_log',
      'truncate audit_log',
    ]) {
      await expect(db.execute(statement), statement).rejects.toMatchObject({
        cause: { message: expect.stringContaining('append-only') },
      });
    }
    expect(await db.select().from(auditLog)).toHaveLength(1);
  });

  it('has the jobs an admin starts, and the cards added from the command line', async () => {
    const { db, admin } = await start();
    await admin('POST', '/daily-job');
    await runCardCommand(db, ['add', NEW_UID, 'REGULAR', '100']);
    const log = await db.select().from(auditLog).orderBy(auditLog.at);
    expect(log).toMatchObject([
      { action: 'job.daily', actorRole: 'ADMIN' },
      { action: 'card.register', actorRole: 'COMMAND', actorId: null, target: NEW_UID },
    ]);
  });
});
