import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_CARDS } from './db/demoData.js';
import { cards, payments } from './db/schema.js';
import { DEMO_USERS } from './db/testDb.js';
import { startTestApi, unbalancedTransactions } from './testApi.js';
import type { TestApi } from './testApi.js';

const [CARD, , , BLOCKED] = DEMO_CARDS;

let api: TestApi;

beforeEach(async () => {
  api = await startTestApi();
  await api.db.update(cards).set({ holderId: DEMO_USERS.passenger }).where(eq(cards.id, CARD.id));
});

afterEach(async () => {
  await api.close();
});

type Started = { id: string; url: string };
type Status = { status: string; amountPaisa: number; balancePaisa: number };

function start(body: Record<string, unknown>, token = 'passenger') {
  return api.call('/wallet/payments', { method: 'POST', token, body: JSON.stringify(body) });
}

async function started(provider: string, amountPaisa = 20_000): Promise<Started> {
  const res = await start({ cardId: CARD.id, amountPaisa, provider });
  expect(res.status).toBe(200);
  return (await res.json()) as Started;
}

async function status(id: string): Promise<Status> {
  const res = await api.call(`/wallet/payments/${id}`, { token: 'passenger' });
  expect(res.status).toBe(200);
  return (await res.json()) as Status;
}

async function balance(): Promise<number> {
  const res = await api.call('/wallet', { token: 'passenger' });
  const wallet = (await res.json()) as { cards: { id: string; balancePaisa: number }[] };
  return wallet.cards.find((card) => card.id === CARD.id)!.balancePaisa;
}

describe('starting a payment', () => {
  it('sends Khalti payers to Khalti and eSewa payers to our form page', async () => {
    const khalti = await started('KHALTI');
    expect(khalti.url).toBe(`https://khalti.test/pay/${khalti.id}`);
    const [row] = await api.db.select().from(payments).where(eq(payments.id, khalti.id));
    expect(row.providerRef).toBe(`pidx-${khalti.id}`);

    const esewa = await started('ESEWA');
    expect(esewa.url).toMatch(new RegExp(`/api/pay/${esewa.id}$`));
    const form = await (await fetch(esewa.url)).text();
    expect(form).toContain('action="https://esewa.test/form"');
    expect(form).toContain(`value="${esewa.id}"`);
  });

  it('takes whole rupees within the limits, for your own card only', async () => {
    const bad = [
      { cardId: CARD.id, amountPaisa: 20_050, provider: 'ESEWA' },
      { cardId: CARD.id, amountPaisa: 500, provider: 'ESEWA' },
      { cardId: CARD.id, amountPaisa: 600_000, provider: 'KHALTI' },
      { cardId: CARD.id, amountPaisa: 20_000, provider: 'PAYPAL' },
    ];
    for (const body of bad) expect((await start(body)).status).toBe(400);
    expect((await start({ cardId: 'nobody', amountPaisa: 20_000, provider: 'ESEWA' })).status).toBe(404);
    await api.db.update(cards).set({ holderId: DEMO_USERS.passenger }).where(eq(cards.id, BLOCKED.id));
    expect((await start({ cardId: BLOCKED.id, amountPaisa: 20_000, provider: 'ESEWA' })).status).toBe(409);
    expect((await start({ cardId: CARD.id, amountPaisa: 20_000, provider: 'ESEWA' }, 'admin')).status).toBe(403);
  });
});

describe('settling a payment', () => {
  it('adds the money once the gateway says paid, and only once', async () => {
    const before = await balance();
    const { id, url } = await started('ESEWA');
    expect((await status(id)).status).toBe('PENDING');
    expect(await balance()).toBe(before);

    api.gateway.answer(id, 'PAID');
    // The browser comes back and the app asks, at the same moment.
    const [page] = await Promise.all([fetch(`${url}/return`), status(id)]);
    expect(await page.text()).toContain('Rs 200 added');
    expect(await status(id)).toMatchObject({ status: 'PAID', amountPaisa: 20_000, balancePaisa: before + 20_000 });
    expect(await balance()).toBe(before + 20_000);
    expect(await unbalancedTransactions(api.db)).toEqual([]);
  });

  it('adds nothing when the gateway says it failed', async () => {
    const before = await balance();
    const { id } = await started('KHALTI');
    api.gateway.answer(id, 'FAILED');
    expect((await status(id)).status).toBe('FAILED');
    api.gateway.answer(id, 'PAID');
    expect((await status(id)).status).toBe('FAILED');
    expect(await balance()).toBe(before);
  });

  it('gives up on a payment nobody started paying after half an hour', async () => {
    const { id } = await started('ESEWA');
    expect((await status(id)).status).toBe('PENDING');
    await api.db
      .update(payments)
      .set({ createdAt: new Date(Date.now() - 31 * 60_000) })
      .where(eq(payments.id, id));
    expect((await status(id)).status).toBe('FAILED');
  });

  it('shows a passenger only their own payments', async () => {
    const { id } = await started('ESEWA');
    expect((await api.call(`/wallet/payments/${id}`, { token: 'admin' })).status).toBe(403);
    expect((await api.call('/wallet/payments/not-a-uuid', { token: 'passenger' })).status).toBe(404);
  });
});
