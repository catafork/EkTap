import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  AdminTopUp,
  ClaimCodeResponse,
  ClearingResponse,
  Page,
  PhoneCard,
  StartTopUpResponse,
  TopUp,
  WalletCard,
  WalletOverview,
  WalletTrip,
} from '../shared/api.js';
import { CLAIM_MAX_WRONG_TRIES, SIGN_IN_MAX_WRONG_TRIES } from './config.js';
import { DEMO_CARDS, DEMO_PAIRING_CODE } from './db/demoData.js';
import { cardClaims, cards, ledgerEntries, profiles, topups } from './db/schema.js';
import { DEMO_USERS } from './db/testDb.js';
import { encode, sign, startFakeEsewa } from './fakeEsewa.js';
import type { FakeEsewa } from './fakeEsewa.js';
import { postTransaction } from './ledger.js';
import { mockProvider, paymentProviders } from './payments.js';
import type { PaymentProviders } from './payments.js';
import {
  application,
  as,
  pair,
  startTestApi,
  sync,
  tapAt,
  unbalancedTransactions,
} from './testApi.js';
import type { TestApi } from './testApi.js';

const [REGULAR, STUDENT] = DEMO_CARDS;
const HOUR_MS = 60 * 60_000;

let api: TestApi | undefined;
let esewa: FakeEsewa;

/** The real app with the stand-in eSewa. The passenger holds the student card, with Rs 150 on it. */
async function start(extra: PaymentProviders = {}) {
  esewa = await startFakeEsewa();
  api = await startTestApi({ ESEWA: esewa.provider, ...extra });
  const { db, call } = api;
  // A second passenger, as the demo data has only one.
  await db
    .update(profiles)
    .set({ role: 'PASSENGER' })
    .where(eq(profiles.id, DEMO_USERS.tempoOwner));
  await db.update(cards).set({ holderId: DEMO_USERS.passenger }).where(eq(cards.id, STUDENT.id));
  const wallet = as(call, 'passenger', '/wallet');
  const other = as(call, 'tempoOwner', '/wallet');
  const admin = as(call, 'admin');

  const begin = async (amountPaisa: number, change: object = {}) =>
    wallet<StartTopUpResponse>('POST', '/topups', {
      cardUid: STUDENT.tagSerial,
      amountPaisa,
      provider: 'ESEWA',
      ...change,
    });
  /** The browser comes back from eSewa. */
  const comeBack = (id: string, data?: string, provider = 'esewa') =>
    call(
      `/payments/${provider}/return/${id}${data === undefined ? '' : `?data=${encodeURIComponent(data)}`}`,
      { redirect: 'manual' },
    );
  const myCard = async () => (await wallet<Page<WalletCard>>('GET', '/cards')).body.items[0];
  const topUp = async (id: string) => (await wallet<TopUp>('GET', `/topups/${id}`)).body;
  return { ...api, wallet, other, admin, begin, comeBack, myCard, topUp };
}

afterEach(async () => {
  if (api === undefined) return;
  const unbalanced = await unbalancedTransactions(api.db);
  await api.close();
  await esewa.close();
  api = undefined;
  expect(unbalanced).toEqual([]);
});

describe('linking a card', () => {
  async function startWithCode() {
    const started = await start();
    const path = `/cards/${REGULAR.tagSerial}/claim-code`;
    const { status, body } = await started.admin<ClaimCodeResponse>('POST', path);
    expect(status).toBe(201);
    const link = (who: ReturnType<typeof as>, code: string, cardUid: string = REGULAR.tagSerial) =>
      who('POST', '/cards', { cardUid, code });
    return { ...started, path, code: body.code, expiresAt: body.expiresAt, link };
  }
  const NO = { status: 404, body: { error: 'UNKNOWN_CARD_OR_CODE' } };

  it('works once, with the card id and its code', async () => {
    const { db, wallet, other, code, expiresAt, link } = await startWithCode();
    expect((Date.parse(expiresAt) - Date.now()) / HOUR_MS).toBeCloseTo(24, 1);
    const linked = await link(wallet, ` ${code.toLowerCase()} `, '04:de:00:00:00:00:00:01');
    expect(linked).toMatchObject({
      status: 201,
      body: { uid: REGULAR.tagSerial, balancePaisa: 20_000, status: 'ACTIVE' },
    });
    expect(await link(other, code)).toMatchObject(NO);
    expect(await link(wallet, code)).toMatchObject(NO);
    expect(await db.$count(cardClaims)).toBe(0);
  });

  it('gives a card to one of two people who try at once', async () => {
    const { wallet, other, code, link } = await startWithCode();
    const answers = await Promise.all([link(wallet, code), link(other, code)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 404]);
  });

  it('refuses an old code, a replaced one, and one for another card, all alike', async () => {
    const { db, wallet, admin, path, code, link } = await startWithCode();
    const refused = await link(wallet, 'WRONG234');
    expect(refused).toMatchObject(NO);
    expect(await link(wallet, code, DEMO_CARDS[2].tagSerial)).toEqual(refused);
    expect(await link(wallet, code, '04FFFFFFFFFFFF')).toEqual(refused);
    const { body } = await admin<ClaimCodeResponse>('POST', path);
    expect(await link(wallet, code)).toEqual(refused);
    await db.update(cardClaims).set({ expiresAt: new Date(Date.now() - 1000) });
    expect(await link(wallet, body.code)).toEqual(refused);
  });

  it('stops a code after a few wrong tries, whoever makes them', async () => {
    const { wallet, other, admin, path, code, link } = await startWithCode();
    await Promise.all(
      Array.from({ length: CLAIM_MAX_WRONG_TRIES }, (_, i) => link(i % 2 ? wallet : other, `BAD${i}`)),
    );
    expect(await link(wallet, code)).toMatchObject(NO);
    const { body } = await admin<ClaimCodeResponse>('POST', path);
    expect((await link(wallet, body.code)).status).toBe(201);
  });

  it('stops a person who tries many cards', async () => {
    const { wallet, other, code, link } = await startWithCode();
    for (let i = 0; i < 10; i += 1) await link(other, 'BAD', `04FFFFFFFFFF0${i}`);
    expect(await link(other, code)).toMatchObject({
      status: 429,
      body: { error: 'TOO_MANY_TRIES' },
    });
    expect((await link(wallet, code)).status).toBe(201);
  });

  it('gives no code for a card that someone holds', async () => {
    const { admin } = await start();
    const path = `/cards/${STUDENT.tagSerial}`;
    expect(await admin('POST', `${path}/claim-code`)).toMatchObject({
      status: 409,
      body: { error: 'CARD_HAS_HOLDER' },
    });
    expect((await admin('POST', `${path}/unlink`)).body).toMatchObject({ linked: false });
    expect((await admin('POST', `${path}/claim-code`)).status).toBe(201);
    expect((await admin('POST', '/cards/04FFFFFF/claim-code')).status).toBe(404);
  });

  it('shows the next holder nothing from before', async () => {
    const { call, wallet, other, admin, comeBack, begin } = await start();
    const uid = STUDENT.tagSerial;
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    await sync(call, token, [tapAt(ago(60), 'ON', uid, 0), tapAt(ago(30), 'OFF', uid, 4)]);
    const { body } = await begin(10_000);
    await comeBack(body.topUp.id, esewa.pay(body.checkout));
    expect((await wallet<Page<WalletTrip>>('GET', '/trips')).body.items).toHaveLength(1);

    expect((await wallet('POST', `/cards/${uid}/unlink`)).body).toEqual({ uid });
    expect((await wallet<Page<WalletCard>>('GET', '/cards')).body.items).toEqual([]);
    expect((await wallet<Page<WalletTrip>>('GET', '/trips')).body.items).toEqual([]);
    const { body: claim } = await admin<ClaimCodeResponse>('POST', `/cards/${uid}/claim-code`);
    await other('POST', '/cards', { cardUid: uid, code: claim.code });
    expect((await other<Page<WalletCard>>('GET', '/cards')).body.items).toHaveLength(1);
    expect((await other<Page<WalletTrip>>('GET', '/trips')).body.items).toEqual([]);
    expect((await other<Page<TopUp>>('GET', '/topups')).body.items).toEqual([]);
    // The one who paid still sees the payment.
    expect((await wallet<Page<TopUp>>('GET', '/topups')).body.items).toHaveLength(1);
  });

  it('blocks a card reported lost, on phones too, and only an admin can undo it', async () => {
    const { call, wallet, admin } = await start();
    const uid = STUDENT.tagSerial;
    const lost = await wallet('POST', `/cards/${uid}/report-lost`);
    expect(lost.body).toMatchObject({ uid, status: 'BLOCKED', balancePaisa: 15_000 });
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const seen = (await (await call(`/sync/card/${uid}`, { token })).json()) as PhoneCard;
    expect(seen.blocked).toBe(true);
    const input = { cardUid: uid, amountPaisa: 10_000, provider: 'ESEWA' };
    expect(await wallet('POST', '/topups', input)).toMatchObject({
      status: 409,
      body: { error: 'CARD_BLOCKED' },
    });

    await admin('POST', `/cards/${uid}/block`, { reason: 'Stolen, police informed' });
    await wallet('POST', `/cards/${uid}/report-lost`);
    expect((await admin('GET', `/cards/${uid}`)).body).toMatchObject({
      statusReason: 'Stolen, police informed',
    });
  });
});

describe('the passenger app', () => {
  const NEW_CARD = '04AB12CD34EF80';

  it('links a new card by tapping it, adds demo money, and shows the wallet', async () => {
    const { db, wallet } = await start({ MOCK: mockProvider });
    const linked = await wallet('POST', '/cards', { number: NEW_CARD });
    expect(linked).toMatchObject({ status: 201, body: { id: NEW_CARD, number: NEW_CARD } });
    const request = { cardId: NEW_CARD, amountPaisa: 20_000, requestId: randomUUID() };
    // Sent three times, as after a lost answer: added once.
    const answers = await Promise.all([1, 2, 3].map(() => wallet('POST', '/topups', request)));
    expect(answers.map(({ body }) => body)).toEqual(Array(3).fill({ balancePaisa: 20_000 }));
    const changed = await wallet('POST', '/topups', { ...request, amountPaisa: 30_000 });
    expect(changed.body).toMatchObject({ error: 'BAD_REQUEST' });

    const { body } = await wallet<WalletOverview>('GET', '/');
    expect(body.topUpLimits).toEqual({ minPaisa: 1000, maxPaisa: 200_000 });
    expect(body.providers).toContain('MOCK');
    expect(body.cards.find((card) => card.id === NEW_CARD)).toMatchObject({
      number: NEW_CARD,
      tier: 'REGULAR',
      blocked: false,
      balancePaisa: 20_000,
    });
    expect(body.topUps).toMatchObject([{ cardId: NEW_CARD, amountPaisa: 20_000, at: expect.any(String) }]);
    expect(await unbalancedTransactions(db)).toEqual([]);
  });

  it('gets no free money outside demo mode', async () => {
    const { db, wallet } = await start();
    const request = { cardId: STUDENT.tagSerial, amountPaisa: 20_000, requestId: randomUUID() };
    expect((await wallet('POST', '/topups', request)).body).toMatchObject({ error: 'PROVIDER_NOT_AVAILABLE' });
    expect(await db.select().from(topups)).toEqual([]);
    expect((await wallet<WalletOverview>('GET', '/')).body.providers).toEqual(['ESEWA']);
  });

  it('shows rides with the names the app reads, and a discount that ran out as regular', async () => {
    const { db, call, wallet } = await start();
    const bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const now = Date.now();
    await sync(call, bus.token, [
      tapAt(new Date(now - HOUR_MS), 'ON', STUDENT.tagSerial, 0),
      tapAt(new Date(now - HOUR_MS / 2), 'OFF', STUDENT.tagSerial, 4),
    ]);
    await db.update(cards).set({ tierExpiry: new Date(now - 1000) }).where(eq(cards.id, STUDENT.id));
    const { body } = await wallet<WalletOverview>('GET', '/');
    expect(body.cards[0].tier).toBe('REGULAR');
    expect(body.trips).toMatchObject([
      { cardId: STUDENT.tagSerial, status: 'CLOSED', routeName: expect.any(String), operatorName: 'Ring Road Fleet' },
    ]);
  });

  it('needs the code for a card that has been used by anyone', async () => {
    const { db, call, wallet, other, admin } = await start();
    const link = (as: typeof wallet, number: string) => as('POST', '/cards', { number });
    // With money on it, held by someone, and let go of by someone.
    expect((await link(other, REGULAR.tagSerial)).body).toMatchObject({ error: 'CARD_TAKEN' });
    expect((await link(other, STUDENT.tagSerial)).body).toMatchObject({ error: 'CARD_TAKEN' });
    await wallet('POST', `/cards/${STUDENT.tagSerial}/unlink`);
    expect((await link(other, STUDENT.tagSerial)).body).toMatchObject({ error: 'CARD_TAKEN' });

    const register = (uid: string) =>
      admin('POST', '/cards', { uid, tier: 'REGULAR', openingBalancePaisa: 0 });
    // A card nobody holds takes no ride, so it is still new.
    await register('04AB000000000001');
    const bus = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const { results } = await sync(call, bus.token, [tapAt(new Date(), 'ON', '04AB000000000001', 0)]);
    expect(results.map((result) => result.status)).toEqual(['unknown_card']);
    // A code was made for someone, and a lost card's balance is on its way.
    await register('04AB000000000002');
    await admin('POST', '/cards/04AB000000000002/claim-code');
    expect((await link(other, '04AB000000000002')).body).toMatchObject({ error: 'CARD_TAKEN' });
    await admin('POST', `/cards/${REGULAR.tagSerial}/replace`, { newCardUid: '04AB000000000003' });
    expect((await link(other, '04AB000000000003')).body).toMatchObject({ error: 'CARD_TAKEN' });

    // A fresh one is fine, and linking it again changes nothing.
    await register('04AB000000000004');
    expect((await link(other, '04ab 0000 0000 0004')).status).toBe(201);
    expect((await link(other, '04AB000000000004')).status).toBe(201);
    expect((await link(wallet, '04AB000000000004')).body).toMatchObject({ error: 'CARD_TAKEN' });
    const held = await db.select().from(cards).where(eq(cards.holderId, DEMO_USERS.tempoOwner));
    expect(held.map((card) => card.tagSerial)).toEqual(['04AB000000000004']);
  });

  it('gives a card to one of two people who tap it at the same moment', async () => {
    const { wallet, other } = await start();
    const answers = await Promise.all([wallet, other].map((as) => as('POST', '/cards', { number: NEW_CARD })));
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
  });

  it('cannot go through card numbers to see which are in use', async () => {
    const { other } = await start();
    for (let i = 0; i < SIGN_IN_MAX_WRONG_TRIES; i += 1) {
      expect((await other('POST', '/cards', { number: REGULAR.tagSerial })).status).toBe(409);
    }
    expect((await other('POST', '/cards', { number: REGULAR.tagSerial })).body).toMatchObject({ error: 'TOO_MANY_TRIES' });
  });
});

describe('one passenger and another passenger’s card', () => {
  /** Every wallet route, aimed at the first passenger's card and top-up. null: a list. */
  const ATTEMPTS: Record<string, null | [path: string, body?: object, error?: string]> = {
    'GET /': null,
    'GET /cards': null,
    'GET /trips': null,
    'GET /topups': null,
    'GET /verifications': null,
    'POST /verifications': ['/verifications', application(STUDENT.tagSerial)],
    'POST /cards': ['/cards', { cardUid: STUDENT.tagSerial, code: 'GUESS234' }, 'UNKNOWN_CARD_OR_CODE'],
    'POST /cards/:uid/unlink': [`/cards/${STUDENT.tagSerial}/unlink`],
    'POST /cards/:uid/report-lost': [`/cards/${STUDENT.tagSerial}/report-lost`],
    'POST /topups': [
      '/topups',
      { cardUid: STUDENT.tagSerial, amountPaisa: 10_000, provider: 'ESEWA' },
    ],
    'GET /topups/:id': ['/topups/ID', undefined, 'UNKNOWN_TOP_UP'],
    'POST /topups/:id/check': ['/topups/ID/check', undefined, 'UNKNOWN_TOP_UP'],
  };

  it('is checked for every route there is', () => {
    const source = readFileSync('server/wallet.ts', 'utf8');
    const routes = [...source.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'/g)];
    expect(Object.keys(ATTEMPTS).sort()).toEqual(
      routes.map(([, method, path]) => `${method.toUpperCase()} ${path}`).sort(),
    );
  });

  it('reads and changes nothing', async () => {
    const { db, call, other, begin } = await start();
    const { id } = (await begin(10_000)).body.topUp;
    const everything = async () => [await db.select().from(cards), await db.select().from(topups)];
    const before = await everything();
    const asked = esewa.state.asked;
    for (const [route, attempt] of Object.entries(ATTEMPTS)) {
      const [method, listPath] = route.split(' ');
      if (attempt === null) {
        const { body } = await other<Partial<Page<object> & WalletOverview>>(method, listPath);
        expect(body.items ?? [body.cards, body.trips, body.topUps].flat(), route).toEqual([]);
        continue;
      }
      const [path, body, error = 'UNKNOWN_CARD'] = attempt;
      const answer = await other(method, path.replace('ID', id), body);
      expect(answer, route).toMatchObject({ status: 404, body: { error } });
      expect((await as(call, 'admin', '/wallet')(method, path, body)).status, route).toBe(403);
    }
    expect((await other('GET', `/trips?cardUid=${STUDENT.tagSerial}`)).status).toBe(404);
    expect(await everything()).toEqual(before);
    expect(esewa.state.asked).toBe(asked);
  });
});

describe('reading', () => {
  it('shows the balance, when it changed, and the trips', async () => {
    const { call, myCard, wallet } = await start();
    const before = await myCard();
    expect(before).toMatchObject({
      uid: STUDENT.tagSerial,
      tier: 'STUDENT',
      tierExpiry: '2030-01-01T00:00:00.000Z',
      status: 'ACTIVE',
      balancePaisa: 15_000,
      pendingTopUpsPaisa: 0,
    });
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    const ride = [
      tapAt(ago(600), 'ON', STUDENT.tagSerial, 0),
      tapAt(ago(580), 'OFF', STUDENT.tagSerial, 7),
    ];
    await sync(call, token, ride);
    const after = await myCard();
    expect(after.balancePaisa).toBe(15_000 - 1800);
    // Ridden ten hours ago, taken off now.
    expect(Date.now() - Date.parse(after.balanceUpdatedAt!)).toBeLessThan(60_000);
    expect(Date.parse(after.balanceUpdatedAt!)).toBeGreaterThan(Date.parse(before.balanceUpdatedAt!));

    const { body } = await wallet<Page<WalletTrip>>('GET', `/trips?cardUid=${STUDENT.tagSerial}`);
    expect(body.items).toEqual([
      {
        id: expect.any(String),
        cardUid: STUDENT.tagSerial,
        status: 'CLOSED',
        startedAt: ride[0].deviceTs,
        endedAt: ride[1].deviceTs,
        route: { id: 'DEMO-R1', name: 'Kalanki to Ratnapark' },
        plate: 'Ba 0 Kha 2001',
        distanceMetres: 7000,
        fullFarePaisa: 3300,
        discountPaisa: 1500,
        farePaisa: 1800,
      },
    ]);
  });
});

describe('an eSewa top-up', () => {
  it('sends the browser to eSewa with a signed form', async () => {
    const { begin, myCard } = await start();
    const { status, body } = await begin(150_000);
    expect(status).toBe(201);
    expect(body.topUp).toMatchObject({ status: 'PENDING', provider: 'ESEWA', paidAt: null });
    const { url, method, fields } = body.checkout;
    expect([url, method]).toEqual([
      'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
      'POST',
    ]);
    const { signature, success_url: successUrl, failure_url: failureUrl, ...rest } = fields;
    expect(rest).toEqual({
      amount: '1500',
      tax_amount: '0',
      product_service_charge: '0',
      product_delivery_charge: '0',
      total_amount: '1500',
      transaction_uuid: body.topUp.id,
      product_code: 'EPAYTEST',
      signed_field_names: 'total_amount,transaction_uuid,product_code',
    });
    expect(signature).toBe(sign('total_amount,transaction_uuid,product_code', fields));
    expect(successUrl).toMatch(
      new RegExp(`^http://localhost:\\d+/api/payments/esewa/return/${body.topUp.id}$`),
    );
    expect(failureUrl).toBe(successUrl);
    expect(await myCard()).toMatchObject({ balancePaisa: 15_000, pendingTopUpsPaisa: 150_000 });
  });

  it('adds the money once eSewa confirms it, and phones get it', async () => {
    const { call, begin, comeBack, topUp, myCard } = await start();
    const { token } = await pair(call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const { body } = await begin(150_000);
    const since = new Date(Date.now() + 61_000).toISOString();
    const res = await comeBack(body.topUp.id, esewa.pay(body.checkout));
    expect([res.status, res.headers.get('location')]).toEqual([303, `/wallet?topup=${body.topUp.id}`]);
    expect(await topUp(body.topUp.id)).toMatchObject({
      status: 'PAID',
      held: false,
      providerReference: `REF${body.topUp.id.slice(0, 6)}`,
      paidAt: expect.any(String),
    });
    expect(await myCard()).toMatchObject({ balancePaisa: 165_000, pendingTopUpsPaisa: 0 });
    const changed = async (from: string) => {
      const state = await call(`/sync/state?since=${from}`, { token });
      return ((await state.json()) as { cards: PhoneCard[] }).cards.find(
        (card) => card.uid === STUDENT.tagSerial,
      )?.balancePaisa;
    };
    expect(await changed(since)).toBeUndefined();
    expect(await changed(new Date().toISOString())).toBe(165_000);
  });

  it('adds it once, however many times and ways the news arrives', async () => {
    const { db, wallet, admin, begin, comeBack, myCard } = await start();
    const { body } = await begin(20_000);
    const { id } = body.topUp;
    const data = esewa.pay(body.checkout);
    await Promise.all([
      ...Array.from({ length: 6 }, () => comeBack(id, data)),
      wallet('POST', `/topups/${id}/check`),
      wallet('POST', `/topups/${id}/check`),
      admin('POST', '/topups/check-pending'),
    ]);
    await comeBack(id, data);
    expect((await myCard()).balancePaisa).toBe(35_000);
    const entries = await db.select().from(ledgerEntries).where(eq(ledgerEntries.amountPaisa, 20_000));
    expect(entries.filter((entry) => entry.cardId === STUDENT.id)).toHaveLength(1);
  });

  it.each([
    ['a changed amount', (data: Record<string, unknown>) => ({ ...data, total_amount: '2,000.0' })],
    ['a changed status', (data: Record<string, unknown>) => ({ ...data, status: 'PENDING' })],
    ['a made-up signature', (data: Record<string, unknown>) => ({ ...data, signature: 'AAAA' })],
    ['no signature', ({ signature: _signature, ...data }: Record<string, unknown>) => data],
    [
      // The passenger has this signature: it is in the form they were given.
      'the checkout’s own signature',
      (data: Record<string, unknown>) => {
        const names = 'total_amount,transaction_uuid,product_code';
        const total_amount = String(data.total_amount).replace('.0', '');
        const forged = { ...data, total_amount, signed_field_names: names };
        return { ...forged, signature: sign(names, forged) };
      },
    ],
  ])('ignores a return with %s, and does not even ask eSewa', async (_what, change) => {
    const { begin, comeBack, topUp, myCard } = await start();
    const { body } = await begin(20_000);
    const real = JSON.parse(Buffer.from(esewa.pay(body.checkout), 'base64').toString());
    expect((await comeBack(body.topUp.id, encode(change(real)))).status).toBe(303);
    expect((await topUp(body.topUp.id)).status).toBe('PENDING');
    expect((await myCard()).balancePaisa).toBe(15_000);
    expect(esewa.state.asked).toBe(0);
  });

  it('ignores junk, and the return of another payment', async () => {
    const { begin, comeBack, topUp } = await start();
    const first = (await begin(10_000)).body;
    const second = (await begin(10_000)).body;
    const paid = esewa.pay(first.checkout);
    for (const data of ['junk', encode([]), encode({}), 'bnVsbA==', paid]) {
      expect((await comeBack(second.topUp.id, data)).status).toBe(303);
    }
    expect((await topUp(second.topUp.id)).status).toBe('PENDING');
    expect(esewa.state.asked).toBe(0);
  });

  it('does not believe a good signature when eSewa says otherwise', async () => {
    const { begin, comeBack, topUp, myCard } = await start();
    const { body } = await begin(20_000);
    const data = esewa.pay(body.checkout);
    esewa.payments.set(body.topUp.id, { status: 'PENDING', total_amount: 200, ref_id: null });
    await comeBack(body.topUp.id, data);
    expect((await topUp(body.topUp.id)).status).toBe('PENDING');
    expect((await myCard()).balancePaisa).toBe(15_000);
  });

  it('flags a payment of another amount, and adds nothing', async () => {
    const { admin, begin, comeBack, topUp, myCard } = await start();
    const { body } = await begin(20_000);
    const data = esewa.pay(body.checkout);
    esewa.payments.set(body.topUp.id, { status: 'COMPLETE', total_amount: '1.0', ref_id: 'X1' });
    await comeBack(body.topUp.id, data);
    expect((await topUp(body.topUp.id)).status).toBe('PENDING');
    expect((await myCard()).balancePaisa).toBe(15_000);
    const { body: flagged } = await admin<Page<AdminTopUp>>('GET', '/topups?review=true');
    expect(flagged.items).toMatchObject([
      {
        id: body.topUp.id,
        review: 'AMOUNT_DIFFERS',
        providerReference: 'X1',
        createdByEmail: 'passenger@ektap.test',
      },
    ]);
  });

  it('can be checked later, when the browser never came back', async () => {
    const { wallet, admin, begin, topUp, myCard } = await start();
    const check = async (id: string) =>
      (await wallet<TopUp>('POST', `/topups/${id}/check`)).body.status;
    const first = (await begin(10_000)).body;
    expect(await check(first.topUp.id)).toBe('PENDING');
    esewa.pay(first.checkout);
    expect(await check(first.topUp.id)).toBe('PAID');

    const second = (await begin(10_000)).body;
    const third = (await begin(10_000)).body;
    esewa.pay(second.checkout);
    const { body } = await admin('POST', '/topups/check-pending');
    expect(body).toEqual({ checked: 2, paid: 1, failed: 0, notAnswered: 0 });
    expect((await topUp(third.topUp.id)).status).toBe('PENDING');
    expect((await myCard()).balancePaisa).toBe(35_000);
  });

  it('fails when given up, cancelled or expired, but still takes money that comes late', async () => {
    const { db, wallet, begin, comeBack, topUp, myCard } = await start();
    const back = (await begin(10_000)).body;
    await comeBack(back.topUp.id);
    expect((await topUp(back.topUp.id)).status).toBe('FAILED');

    const cancelled = (await begin(10_000)).body;
    esewa.payments.set(cancelled.topUp.id, { status: 'CANCELED', total_amount: 100, ref_id: 'C' });
    await wallet('POST', `/topups/${cancelled.topUp.id}/check`);
    expect((await topUp(cancelled.topUp.id)).status).toBe('FAILED');

    const old = (await begin(10_000)).body;
    await db
      .update(topups)
      .set({ createdAt: new Date(Date.now() - 31 * 60_000) })
      .where(eq(topups.id, old.topUp.id));
    await wallet('POST', `/topups/${old.topUp.id}/check`);
    expect((await topUp(old.topUp.id)).status).toBe('FAILED');

    await comeBack(old.topUp.id, esewa.pay(old.checkout));
    expect((await topUp(old.topUp.id)).status).toBe('PAID');
    expect((await myCard()).balancePaisa).toBe(25_000);
  });

  it('stays pending while eSewa is down', async () => {
    const { wallet, admin, begin, comeBack, topUp } = await start();
    const { body } = await begin(10_000);
    const data = esewa.pay(body.checkout);
    esewa.state.isDown = true;
    expect((await comeBack(body.topUp.id, data)).status).toBe(303);
    expect(await wallet('POST', `/topups/${body.topUp.id}/check`)).toMatchObject({
      status: 502,
      body: { error: 'PROVIDER_UNREACHABLE' },
    });
    expect((await admin('POST', '/topups/check-pending')).body).toMatchObject({ notAnswered: 1 });
    expect((await topUp(body.topUp.id)).status).toBe('PENDING');
    esewa.state.isDown = false;
    await comeBack(body.topUp.id, data);
    expect((await topUp(body.topUp.id)).status).toBe('PAID');
  });
});

describe('the Rs 2,000 limit', () => {
  it('counts what is on its way, also when started at the same moment', async () => {
    const { begin } = await start();
    // Rs 150 is on the card, so there is room for Rs 1,850.
    expect(await begin(190_000)).toMatchObject({
      status: 400,
      body: { error: 'BALANCE_CAP_EXCEEDED', message: expect.stringMatching(/room for Rs 1850/) },
    });
    const answers = await Promise.all([begin(100_000), begin(100_000), begin(85_000)]);
    expect(answers.filter((answer) => answer.status === 201)).toHaveLength(2);
    expect((await begin(100_000)).status).toBe(400);
  });

  it('holds money that no longer fits, until an admin releases it', async () => {
    const { db, admin, begin, comeBack, topUp, myCard } = await start();
    const { body } = await begin(150_000);
    const { id } = body.topUp;
    // Something else fills the card in the meantime.
    const move = (key: string, amountPaisa: number) =>
      postTransaction(db, {
        kind: 'TOP_UP',
        idempotencyKey: key,
        entries: [
          { account: 'EXTERNAL_CASH', amountPaisa: -amountPaisa },
          { account: 'CARD_FLOAT', cardId: STUDENT.id, amountPaisa },
        ],
      });
    await move('filler', 100_000);
    await comeBack(id, esewa.pay(body.checkout));
    expect(await topUp(id)).toMatchObject({ status: 'PAID', held: true });
    expect((await myCard()).balancePaisa).toBe(115_000);

    const clearing = async () => (await admin<ClearingResponse>('GET', '/clearing')).body;
    expect(await clearing()).toMatchObject({
      totals: { heldTopUpsPaisa: 150_000 },
      ledger: { balanced: true },
    });
    const { body: flagged } = await admin<Page<AdminTopUp>>('GET', '/topups?review=true');
    expect(flagged.items).toMatchObject([{ id, review: 'OVER_LIMIT' }]);

    const release = () => admin('POST', `/topups/${id}/release`);
    expect(await release()).toMatchObject({ status: 400, body: { error: 'BALANCE_CAP_EXCEEDED' } });
    await move('spent', -100_000);
    const answers = await Promise.all([release(), release()]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect((await myCard()).balancePaisa).toBe(165_000);
    expect(await topUp(id)).toMatchObject({ status: 'PAID', held: false });
    expect((await clearing()).totals.heldTopUpsPaisa).toBe(0);
  });

  it.each([999, 1050, 200_100, 0, -5000, 10.5, '10000', null])('refuses an amount of %j', async (amount) => {
    const { wallet } = await start();
    const input = { cardUid: STUDENT.tagSerial, amountPaisa: amount, provider: 'ESEWA' };
    expect(await wallet('POST', '/topups', input)).toMatchObject({
      status: 400,
      body: { error: 'BAD_REQUEST' },
    });
  });
});

describe('the mock provider', () => {
  it('is refused unless the server was started with it', async () => {
    const { db, wallet, begin, comeBack, myCard } = await start();
    const refused = { status: 400, body: { error: 'PROVIDER_NOT_AVAILABLE' } };
    expect(await begin(10_000, { provider: 'MOCK' })).toMatchObject(refused);
    // Nor can one left over from a demo be finished.
    const [{ id }] = await db
      .insert(topups)
      .values({
        cardId: STUDENT.id,
        createdBy: DEMO_USERS.passenger,
        provider: 'MOCK',
        amountPaisa: 10_000,
      })
      .returning();
    expect((await comeBack(id, undefined, 'mock')).status).toBe(400);
    expect(await wallet('POST', `/topups/${id}/check`)).toMatchObject(refused);
    expect((await myCard()).balancePaisa).toBe(15_000);
  });

  it('is there only when DEMO_MODE is exactly true', () => {
    expect(Object.keys(paymentProviders('true'))).toEqual(['ESEWA', 'MOCK']);
    for (const off of [undefined, '', 'false', 'TRUE', '1', 'yes']) {
      expect(Object.keys(paymentProviders(off)), String(off)).toEqual(['ESEWA']);
    }
  });

  it('pays at once', async () => {
    const { begin, call, topUp, myCard } = await start({ MOCK: mockProvider });
    const { body } = await begin(10_000, { provider: 'MOCK' });
    expect(body.checkout).toMatchObject({ method: 'GET', fields: {} });
    const path = new URL(body.checkout.url).pathname.replace('/api', '');
    expect((await call(path, { redirect: 'manual' })).status).toBe(303);
    expect(await topUp(body.topUp.id)).toMatchObject({ status: 'PAID', provider: 'MOCK' });
    expect((await myCard()).balancePaisa).toBe(25_000);
  });

  it('cannot finish an eSewa top-up', async () => {
    const { begin, comeBack, topUp } = await start({ MOCK: mockProvider });
    const { body } = await begin(10_000);
    expect((await comeBack(body.topUp.id, undefined, 'mock')).status).toBe(404);
    expect((await topUp(body.topUp.id)).status).toBe('PENDING');
  });
});

describe('a cash top-up', () => {
  it('is paid at once, with a receipt number, and once for each request', async () => {
    const { admin, wallet, myCard } = await start();
    const path = `/cards/${STUDENT.tagSerial}/cash-top-up`;
    const input = { amountPaisa: 50_000, requestId: randomUUID() };
    const answers = await Promise.all([1, 2, 3].map(() => admin<AdminTopUp>('POST', path, input)));
    expect(answers[0]).toMatchObject({
      status: 201,
      body: {
        provider: 'CASH',
        status: 'PAID',
        receiptNumber: expect.stringMatching(/^EK-\d{6}$/),
        createdByEmail: 'admin@ektap.test',
      },
    });
    for (const answer of answers) expect(answer.body).toEqual(answers[0].body);
    expect((await myCard()).balancePaisa).toBe(65_000);

    const next = await admin<AdminTopUp>('POST', path, { ...input, requestId: randomUUID() });
    expect(next.body.receiptNumber).not.toBe(answers[0].body.receiptNumber);
    expect((await wallet<Page<TopUp>>('GET', '/topups')).body.items).toHaveLength(2);
    const changed = { ...input, amountPaisa: 60_000 };
    expect((await admin('POST', path, changed)).status).toBe(400);
  });

  it('keeps to the same limit, and needs a card and a requestId', async () => {
    const { admin, begin } = await start();
    await begin(100_000);
    const cash = (uid: string, amountPaisa: number, requestId: unknown = randomUUID()) =>
      admin('POST', `/cards/${uid}/cash-top-up`, { amountPaisa, requestId });
    expect((await cash(STUDENT.tagSerial, 90_000)).body).toMatchObject({
      error: 'BALANCE_CAP_EXCEEDED',
    });
    expect((await cash('04FFFFFF', 10_000)).status).toBe(404);
    expect((await cash(STUDENT.tagSerial, 10_000, 'x')).status).toBe(400);
    expect((await cash(DEMO_CARDS[3].tagSerial, 10_000)).body).toMatchObject({
      error: 'CARD_BLOCKED',
    });
  });
});

it('keeps paid_at and the status in step', async () => {
  const { db, begin } = await start();
  await begin(10_000);
  await expect(db.update(topups).set({ status: sql`'PAID'` })).rejects.toMatchObject({
    cause: { constraint: 'topups_paid_at' },
  });
});
