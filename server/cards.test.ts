import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { AdminCard, CardsResponse, PhoneCard, UnknownCardsResponse } from '../shared/api.js';
import { runCardCommand } from './cardCommands.js';
import { CARDS_PAGE_SIZE } from './config.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE } from './db/demoData.js';
import { cards, ledgerTransactions, unknownCards } from './db/schema.js';
import { pair, startTestApi, unbalancedTransactions } from './testApi.js';
import type { TestApi } from './testApi.js';

const UID = '04A22B1C5D8001';
const [REGULAR] = DEMO_CARDS;

let api: TestApi;

async function start() {
  api = await startTestApi();
  const admin = async <T>(method: string, path: string, body?: unknown) => {
    const res = await api.call(`/admin/cards${path}`, {
      method,
      token: 'admin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as T };
  };
  return { ...api, admin };
}

afterEach(async () => {
  const unbalanced = await unbalancedTransactions(api.db);
  await api.close();
  expect(unbalanced).toEqual([]);
});

const NEW_CARD = { uid: UID, tier: 'STUDENT', openingBalancePaisa: 10_000 };

describe('registering a card', () => {
  it('normalises the id, and saves the balance as cash', async () => {
    const { call, admin } = await start();
    const tierExpiry = '2030-06-01T00:00:00.000Z';
    const created = await admin<AdminCard>('POST', '', {
      ...NEW_CARD,
      uid: '04:a2:2b:1c:5d:80:01',
      tierExpiry,
    });
    expect(created).toEqual({
      status: 201,
      body: {
        uid: UID,
        tier: 'STUDENT',
        tierExpiry,
        balancePaisa: 10_000,
        status: 'ACTIVE',
        statusReason: null,
        updatedAt: expect.any(String),
      },
    });
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const seen = (await (await call(`/sync/card/${UID}`, { token })).json()) as PhoneCard;
    expect(seen).toMatchObject({ uid: UID, passengerType: 'student', balancePaisa: 10_000 });
  });

  it('keeps the tier for a year when no expiry is given, and allows an empty card', async () => {
    const { admin } = await start();
    const { body } = await admin<AdminCard>('POST', '', { ...NEW_CARD, openingBalancePaisa: 0 });
    const days = (Date.parse(body.tierExpiry) - Date.now()) / (24 * 60 * 60_000);
    expect(Math.round(days)).toBe(365);
    expect(body.balancePaisa).toBe(0);
  });

  it('refuses a card that is already registered, even when sent twice at once', async () => {
    const { admin } = await start();
    const answers = await Promise.all([1, 2, 3].map(() => admin('POST', '', NEW_CARD)));
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409, 409]);
    const again = await admin('POST', '', { ...NEW_CARD, uid: UID.toLowerCase() });
    expect(again).toEqual({ status: 409, body: { error: 'CARD_ALREADY_REGISTERED' } });
    expect((await admin<AdminCard>('GET', `/${UID}`)).body.balancePaisa).toBe(10_000);
  });

  it.each([
    ['INVALID_CARD_ID', { uid: 'hello' }],
    ['INVALID_CARD_ID', { uid: undefined }],
    ['INVALID_TIER', { tier: 'VIP' }],
    ['INVALID_TIER_EXPIRY', { tierExpiry: '2020-01-01T00:00:00.000Z' }],
    ['INVALID_TIER_EXPIRY', { tierExpiry: 'next year' }],
    ['INVALID_AMOUNT', { openingBalancePaisa: -1 }],
    ['INVALID_AMOUNT', { openingBalancePaisa: 10.5 }],
    ['INVALID_AMOUNT', { openingBalancePaisa: '100' }],
    ['BALANCE_CAP_EXCEEDED', { openingBalancePaisa: 200_001 }],
  ])('answers %s for %o and saves nothing', async (error, change) => {
    const { db, admin } = await start();
    expect(await admin('POST', '', { ...NEW_CARD, ...change })).toEqual({
      status: 400,
      body: { error },
    });
    expect(await db.$count(cards)).toBe(DEMO_CARDS.length);
  });

  it('saves no card when its ledger entry fails', async () => {
    const { db, admin } = await start();
    await db.execute(`create function refuse() returns trigger language plpgsql as
      $$ begin raise exception 'ledger is down'; end $$`);
    await db.execute(`create trigger refuse before insert on ledger_entries
      for each row execute function refuse()`);
    const res = await api.call('/admin/cards', {
      method: 'POST',
      token: 'admin',
      body: JSON.stringify(NEW_CARD),
    });
    expect(res.status).toBe(500);
    expect((await admin('GET', `/${UID}`)).status).toBe(404);
    expect(await db.$count(ledgerTransactions)).toBe(DEMO_CARDS.length);
  });
});

describe('managing cards', () => {
  it('is for admins only', async () => {
    const { call } = await start();
    for (const path of ['', '/unknown', `/${UID}`]) {
      expect((await call(`/admin/cards${path}`)).status).toBe(401);
      expect((await call(`/admin/cards${path}`, { token: 'koshiOwner' })).status).toBe(403);
    }
  });

  it('lists cards page by page', async () => {
    const { db, admin } = await start();
    await db.insert(cards).values(
      Array.from({ length: CARDS_PAGE_SIZE }, (_, i) => ({
        id: `P${i}`,
        tagSerial: `08${i.toString(16).toUpperCase().padStart(6, '0')}`,
        tier: 'REGULAR' as const,
        tierExpiry: new Date(),
      })),
    );
    const total = CARDS_PAGE_SIZE + DEMO_CARDS.length;
    const first = (await admin<CardsResponse>('GET', '')).body;
    const second = (await admin<CardsResponse>('GET', '?page=2')).body;
    expect(first).toMatchObject({ page: 1, pageSize: CARDS_PAGE_SIZE, total });
    expect(second).toMatchObject({ page: 2, total });
    const uids = [...first.cards, ...second.cards].map((card) => card.uid);
    expect(first.cards).toHaveLength(CARDS_PAGE_SIZE);
    expect(new Set(uids).size).toBe(total);
    expect(uids).toEqual([...uids].sort());
    expect((await admin('GET', '?page=0')).body).toEqual({ error: 'INVALID_PAGE' });
  });

  it('finds cards by any part of the id', async () => {
    const { admin } = await start();
    await admin('POST', '', NEW_CARD);
    const search = async (text: string) => {
      const { body } = await admin<CardsResponse>('GET', `?search=${encodeURIComponent(text)}`);
      expect(body.total).toBe(body.cards.length);
      return body.cards.map((card) => card.uid);
    };
    expect(await search('2b:1c')).toEqual([UID]);
    expect(await search('04DE')).toHaveLength(DEMO_CARDS.length);
    expect(await search('%')).toEqual([]);
    expect(await search('FFFF')).toEqual([]);
  });

  it('views a card, and says when there is none', async () => {
    const { admin } = await start();
    expect((await admin<AdminCard>('GET', `/${REGULAR.tagSerial.toLowerCase()}`)).body).toMatchObject(
      { uid: REGULAR.tagSerial, tier: 'REGULAR', balancePaisa: 20_000 },
    );
    expect(await admin('GET', `/${UID}`)).toEqual({ status: 404, body: { error: 'UNKNOWN_CARD' } });
    expect((await admin('GET', '/nonsense')).body).toEqual({ error: 'INVALID_CARD_ID' });
  });

  it('changes the tier', async () => {
    const { admin } = await start();
    const path = `/${REGULAR.tagSerial}/tier`;
    const tierExpiry = '2031-01-01T00:00:00.000Z';
    expect((await admin<AdminCard>('PATCH', path, { tier: 'SENIOR', tierExpiry })).body).toMatchObject(
      { tier: 'SENIOR', tierExpiry, balancePaisa: 20_000 },
    );
    expect((await admin('PATCH', path, { tier: 'VIP' })).body).toEqual({ error: 'INVALID_TIER' });
    expect((await admin('PATCH', `/${UID}/tier`, { tier: 'SENIOR' })).status).toBe(404);
  });

  it('blocks and unblocks with a reason, and tells phones', async () => {
    const { db, call, admin } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    await db.update(cards).set({ updatedAt: new Date('2026-01-01') });
    const since = new Date().toISOString();

    const path = `/${REGULAR.tagSerial}`;
    for (const reason of [undefined, '  ', 'x'.repeat(201), 'a\0b']) {
      expect((await admin('POST', `${path}/block`, { reason })).body).toEqual({
        error: 'INVALID_REASON',
      });
    }
    expect((await admin<AdminCard>('POST', `${path}/block`, { reason: ' Lost ' })).body).toMatchObject(
      { status: 'BLOCKED', statusReason: 'Lost' },
    );
    const state = (await (await call(`/sync/state?since=${since}`, { token })).json()) as {
      cards: PhoneCard[];
    };
    expect(state.cards).toMatchObject([{ uid: REGULAR.tagSerial, blocked: true }]);

    expect((await admin<AdminCard>('POST', `${path}/unblock`, { reason: 'Found' })).body).toMatchObject(
      { status: 'ACTIVE', statusReason: 'Found' },
    );
  });
});

describe('unknown cards', () => {
  it('are saved when a phone asks, listed newest first, and leave once registered', async () => {
    const { db, call, admin } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const ask = async (uid: string) => (await call(`/sync/card/${uid}`, { token })).status;
    const listed = async () =>
      (await admin<UnknownCardsResponse>('GET', '/unknown')).body.cards.map((card) => [
        card.uid,
        card.timesSeen,
      ]);

    expect(await listed()).toEqual([]);
    expect(await ask('04A22B1C')).toBe(404);
    expect(await ask('08FFEE11')).toBe(404);
    expect(await ask('not-a-card')).toBe(404);
    expect(await ask(REGULAR.tagSerial)).toBe(200);
    expect(await listed()).toEqual([['08FFEE11', 1], ['04A22B1C', 1]]);

    expect(await ask('04:a2:2b:1c')).toBe(404);
    expect(await listed()).toEqual([['04A22B1C', 2], ['08FFEE11', 1]]);

    await admin('POST', '', { ...NEW_CARD, uid: '04A22B1C' });
    expect(await ask('04A22B1C')).toBe(200);
    expect(await listed()).toEqual([['08FFEE11', 1]]);
    expect(await db.$count(unknownCards)).toBe(2);
  });
});

describe('card commands', () => {
  it('list unknown cards and register one', async () => {
    const { db, call } = await start();
    expect(await runCardCommand(db, ['unknown'])).toMatch(/No unregistered cards/);
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    await call(`/sync/card/${UID}`, { token });
    expect(await runCardCommand(db, ['unknown'])).toMatch(new RegExp(`^${UID}  seen 1x`));

    const said = await runCardCommand(db, ['add', '04:A2:2B:1C:5D:80:01', 'student', '150.50']);
    expect(said).toMatch(new RegExp(`^Registered ${UID}: STUDENT until .*, Rs 150.5\\.$`));
    const [card] = await db.select().from(cards).where(eq(cards.tagSerial, UID));
    expect(card.tier).toBe('STUDENT');
    expect(await runCardCommand(db, ['unknown'])).toMatch(/No unregistered cards/);
  });

  it.each([
    [['add'], /Usage/],
    [['add', UID, 'STUDENT'], /Usage/],
    [['add', UID, 'STUDENT', '100', 'extra'], /Usage/],
    [['add', UID, 'STUDENT', 'lots'], /not an amount/],
    [['add', UID, 'STUDENT', '-5'], /not an amount/],
    [['add', UID, 'VIP', '100'], /REGULAR, STUDENT/],
    [['add', 'hello', 'STUDENT', '100'], /hex digits/],
    [['add', REGULAR.tagSerial, 'STUDENT', '100'], /already registered/],
  ])('explain what is wrong with %j', async (args, message) => {
    const { db } = await start();
    await expect(runCardCommand(db, args)).rejects.toThrow(message);
  });
});
