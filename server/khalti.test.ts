import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { Page, StartTopUpResponse, TopUp, WalletCard } from '../shared/api.js';
import { DEMO_CARDS } from './db/demoData.js';
import { cards } from './db/schema.js';
import { DEMO_USERS } from './db/testDb.js';
import { khaltiProvider, paymentProviders } from './payments.js';
import { as, startTestApi, unbalancedTransactions } from './testApi.js';
import type { TestApi } from './testApi.js';

const [, STUDENT] = DEMO_CARDS;
const KEY = 'test-khalti-key';

/** A stand-in for Khalti's ePayment API: initiate and lookup, as its docs describe. */
async function startFakeKhalti() {
  const lookups = new Map<string, Record<string, unknown>>();
  const state = { refuses: false, keys: [] as (string | undefined)[] };
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      state.keys.push(req.headers.authorization);
      const body = JSON.parse(raw) as Record<string, unknown>;
      const send = (status: number, answer: object) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(answer));
      };
      if (req.url === '/epayment/initiate/') {
        if (state.refuses) return send(401, { detail: 'Invalid token.' });
        const pidx = `pidx-${String(body.purchase_order_id).slice(0, 8)}`;
        lookups.set(pidx, { pidx, status: 'Initiated', total_amount: body.amount, transaction_id: null });
        return send(200, { pidx, payment_url: `https://pay.khalti.test/?pidx=${pidx}` });
      }
      const found = lookups.get(String(body.pidx));
      return found === undefined ? send(404, { detail: 'Not found.' }) : send(200, found);
    });
  });
  server.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    state,
    provider: khaltiProvider(`http://localhost:${port}/`, KEY),
    /** What the passenger does on Khalti's page. */
    set: (pidx: string, change: Record<string, unknown>) =>
      lookups.set(pidx, { ...lookups.get(pidx), ...change }),
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}

let api: TestApi | undefined;
let khalti: Awaited<ReturnType<typeof startFakeKhalti>>;

async function start() {
  khalti = await startFakeKhalti();
  api = await startTestApi({ KHALTI: khalti.provider });
  const { db, call } = api;
  await db.update(cards).set({ holderId: DEMO_USERS.passenger }).where(eq(cards.id, STUDENT.id));
  const wallet = as(call, 'passenger', '/wallet');
  const begin = () =>
    wallet<StartTopUpResponse>('POST', '/topups', {
      cardUid: STUDENT.tagSerial,
      amountPaisa: 10_000,
      provider: 'KHALTI',
    });
  /** The browser comes back from Khalti with what Khalti puts on the return address. */
  const comeBack = (id: string, query: Record<string, string>) =>
    call(`/payments/khalti/return/${id}?${new URLSearchParams(query)}`, { redirect: 'manual' });
  const balance = async () => (await wallet<Page<WalletCard>>('GET', '/cards')).body.items[0].balancePaisa;
  const topUp = async (id: string) => (await wallet<TopUp>('GET', `/topups/${id}`)).body;
  return { wallet, begin, comeBack, balance, topUp };
}

afterEach(async () => {
  if (api === undefined) return;
  const unbalanced = await unbalancedTransactions(api.db);
  await api.close();
  await khalti.close();
  api = undefined;
  expect(unbalanced).toEqual([]);
});

describe('a Khalti top-up', () => {
  it("opens Khalti's page and adds the money once Khalti says it is paid", async () => {
    const { begin, comeBack, balance, topUp } = await start();
    const before = await balance();
    const { status, body } = await begin();
    expect(status).toBe(201);
    const pidx = body.topUp.providerReference!;
    expect(body.checkout).toEqual({ url: `https://pay.khalti.test/?pidx=${pidx}`, method: 'GET', fields: {} });
    expect(khalti.state.keys).toEqual([`Key ${KEY}`]);

    // Not paid yet: asking changes nothing.
    expect((await topUp(body.topUp.id)).status).toBe('PENDING');

    khalti.set(pidx, { status: 'Completed', transaction_id: 'KTX1' });
    const back = await comeBack(body.topUp.id, { pidx, status: 'Completed' });
    expect(back.status).toBe(303);
    expect(await topUp(body.topUp.id)).toMatchObject({ status: 'PAID', providerReference: 'KTX1' });
    expect(await balance()).toBe(before + 10_000);

    // Coming back again adds nothing more.
    await comeBack(body.topUp.id, { pidx, status: 'Completed' });
    expect(await balance()).toBe(before + 10_000);
  });

  it('believes only Khalti, not the browser', async () => {
    const { begin, comeBack, balance, topUp } = await start();
    const before = await balance();
    const { body } = await begin();
    const pidx = body.topUp.providerReference!;
    await comeBack(body.topUp.id, { pidx, status: 'Completed' });
    await comeBack(body.topUp.id, { pidx: 'someone-elses', status: 'Completed' });
    expect((await topUp(body.topUp.id)).status).toBe('PENDING');
    expect(await balance()).toBe(before);
  });

  it('fails when the passenger cancels on Khalti', async () => {
    const { begin, comeBack, topUp } = await start();
    const { body } = await begin();
    const pidx = body.topUp.providerReference!;
    khalti.set(pidx, { status: 'User canceled' });
    await comeBack(body.topUp.id, { pidx, status: 'User canceled' });
    expect((await topUp(body.topUp.id)).status).toBe('FAILED');
  });

  it('fails at once when Khalti makes no page, so it holds no room on the card', async () => {
    const { begin, wallet } = await start();
    khalti.state.refuses = true;
    const { status, body } = await begin();
    expect(status).toBe(502);
    expect(body).toMatchObject({ error: 'PROVIDER_UNREACHABLE' });
    const list = await wallet<Page<TopUp>>('GET', '/topups');
    expect(list.body.items.map((item) => item.status)).toEqual(['FAILED']);
  });

  it('is offered only with a Khalti key', () => {
    expect(Object.keys(paymentProviders(undefined, 'key'))).toEqual(['ESEWA', 'KHALTI']);
    expect(Object.keys(paymentProviders(undefined, ''))).toEqual(['ESEWA']);
  });
});
