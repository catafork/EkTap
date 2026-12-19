import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_CARDS, DEMO_PAIRING_CODE } from './db/demoData.js';
import { profiles, cards } from './db/schema.js';
import { pair, startTestApi, sync, tapAt, unbalancedTransactions } from './testApi.js';
import type { TestApi } from './testApi.js';
import { eq } from 'drizzle-orm';
import { normalizeCardNumber } from './wallet.js';

const [REGULAR, , , BLOCKED] = DEMO_CARDS;

let api: TestApi;

beforeEach(async () => {
  api = await startTestApi();
});

afterEach(async () => {
  await api.close();
});

type Wallet = {
  cards: { id: string; number: string; tier: string; blocked: boolean; balancePaisa: number }[];
  trips: { cardId: string; farePaisa: number | null; status: string; routeName: string }[];
  topUps: { cardId: string; amountPaisa: number }[];
};

async function wallet(): Promise<Wallet> {
  const res = await api.call('/wallet', { token: 'passenger' });
  expect(res.status).toBe(200);
  return (await res.json()) as Wallet;
}

function link(number: string) {
  return api.call('/wallet/cards', {
    method: 'POST',
    token: 'passenger',
    body: JSON.stringify({ number }),
  });
}

function topUp(cardId: string, amountPaisa: number, requestId: string = randomUUID()) {
  return api.call('/wallet/topups', {
    method: 'POST',
    token: 'passenger',
    body: JSON.stringify({ cardId, amountPaisa, requestId }),
  });
}

describe('card numbers', () => {
  it('accepts the number however it is spaced or cased', () => {
    expect(normalizeCardNumber('04:de 00-00 0000 0001')).toBe('04DE000000000001');
    expect(normalizeCardNumber('not hex')).toBeNull();
    expect(normalizeCardNumber(42)).toBeNull();
  });
});

describe('wallet', () => {
  it('is for passengers only', async () => {
    expect((await api.call('/wallet')).status).toBe(401);
    expect((await api.call('/wallet', { token: 'koshiOwner' })).status).toBe(403);
  });

  it('starts empty and shows a card once it is linked', async () => {
    expect((await wallet()).cards).toEqual([]);
    const res = await link('04de 0000 0000 0001');
    expect(res.status).toBe(200);
    expect((await wallet()).cards).toEqual([
      {
        id: REGULAR.id,
        number: REGULAR.tagSerial,
        tier: 'REGULAR',
        blocked: false,
        balancePaisa: 20000,
      },
    ]);
  });

  it('refuses an unknown card and one that is somebody else’s', async () => {
    expect((await link('FFFFFFFF')).status).toBe(404);
    expect((await link('zz')).status).toBe(400);
    const other = randomUUID();
    await api.db.insert(profiles).values({ id: other });
    await api.db.update(cards).set({ holderId: other }).where(eq(cards.id, REGULAR.id));
    expect((await link(REGULAR.tagSerial)).status).toBe(409);
  });

  it('tops up a linked card once per request id, inside the limits', async () => {
    await link(REGULAR.tagSerial);
    const requestId = randomUUID();
    const first = await topUp(REGULAR.id, 50000, requestId);
    expect(await first.json()).toEqual({ balancePaisa: 70000 });
    const again = await topUp(REGULAR.id, 50000, requestId);
    expect(await again.json()).toEqual({ balancePaisa: 70000 });

    expect((await topUp(REGULAR.id, 500)).status).toBe(400); // under Rs 10
    expect((await topUp(REGULAR.id, 600000)).status).toBe(400); // over Rs 5,000
    expect((await topUp(REGULAR.id, 1050.5)).status).toBe(400); // not whole paisa

    const { topUps } = await wallet();
    expect(topUps[0]).toMatchObject({ cardId: REGULAR.id, amountPaisa: 50000 });
    expect(await unbalancedTransactions(api.db)).toEqual([]);
  });

  it('will not top up a card that is not linked, or a blocked one', async () => {
    expect((await topUp(REGULAR.id, 10000)).status).toBe(404);
    await link(BLOCKED.tagSerial);
    expect((await topUp(BLOCKED.id, 10000)).status).toBe(409);
  });

  it('lists the trips taken on the conductor’s phone', async () => {
    await link(REGULAR.tagSerial);
    const phone = await pair(api.call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
    const start = new Date(Date.now() - 30 * 60_000);
    await sync(api.call, phone.token, [
      tapAt(start, 'ON', REGULAR.tagSerial, 0),
      tapAt(new Date(start.getTime() + 20 * 60_000), 'OFF', REGULAR.tagSerial, 3),
    ]);
    const { trips, cards: held } = await wallet();
    expect(trips).toHaveLength(1);
    expect(trips[0]).toMatchObject({ cardId: REGULAR.id, status: 'CLOSED', farePaisa: 2400 });
    expect(held[0].balancePaisa).toBe(20000 - 2400);
  });
});
