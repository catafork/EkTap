import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { normalizePlate } from './admin.js';
import { DEMO_CARDS } from './db/demoData.js';
import { DEMO_USERS } from './db/testDb.js';
import { pair, startTestApi } from './testApi.js';
import type { TestApi } from './testApi.js';

let api: TestApi;

/** Supabase's login table, which only exists on Supabase, with the demo logins in it. */
async function addAuthUsers() {
  await api.db.execute(sql`create schema auth`);
  await api.db.execute(sql`create table auth.users (id uuid primary key, email text)`);
  for (const [name, id] of Object.entries(DEMO_USERS)) {
    await api.db.execute(sql`insert into auth.users values (${id}, ${`${name}@ektap.test`})`);
  }
}

beforeEach(async () => {
  api = await startTestApi();
  await addAuthUsers();
});

afterEach(async () => {
  await api.close();
});

type Overview = {
  totals: { cardBalancesPaisa: number; ridesToday: number; activePhones: number };
  companies: {
    id: string;
    name: string;
    ownerEmail: string | null;
    pairingCode: string;
    ownerPercent: number;
    buses: { id: string }[];
  }[];
  routes: { id: string; name: string }[];
  cards: { id: string; number: string; blocked: boolean; holderEmail: string | null }[];
};

async function overview(): Promise<Overview> {
  const res = await api.call('/admin', { token: 'admin' });
  expect(res.status).toBe(200);
  return (await res.json()) as Overview;
}

function send(method: string, path: string, body: unknown, token = 'admin') {
  return api.call(path, { method, token, body: JSON.stringify(body) });
}

describe('admin', () => {
  it('is for admins only', async () => {
    expect((await api.call('/admin', { token: 'koshiOwner' })).status).toBe(403);
  });

  it('shows totals, companies with their owners, routes and cards', async () => {
    const data = await overview();
    // The demo cards are topped up Rs 200 + 150 + 30 + 50.
    expect(data.totals.cardBalancesPaisa).toBe(43000);
    const koshi = data.companies.find((company) => company.name === 'Koshi Fleet');
    expect(koshi).toMatchObject({ ownerEmail: 'koshiOwner@ektap.test', ownerPercent: 70 });
    expect(koshi?.buses.map((bus) => bus.id)).toEqual(['DEMO-BUS-1', 'DEMO-BUS-2']);
    expect(data.routes.length).toBeGreaterThan(0);
    expect(data.cards.map((card) => card.number)).toEqual(
      expect.arrayContaining(DEMO_CARDS.map((card) => card.tagSerial)),
    );
  });

  it('sets up a company for a login, adds a bus, and a conductor can pair with it', async () => {
    expect(
      (await send('POST', '/admin/operators', { ownerEmail: 'nobody@x.test', name: 'X' })).status,
    ).toBe(404);

    const created = await send('POST', '/admin/operators', {
      ownerEmail: 'PASSENGER@ektap.test',
      name: 'Sajha Yatayat',
      ownerPercent: 60,
    });
    expect(created.status).toBe(200);
    const { id, pairingCode } = (await created.json()) as { id: string; pairingCode: string };
    // Cut to the 16-character id limit, with a random tail.
    expect(id).toMatch(/^SAJHA-YATAY-[0-9A-F]{4}$/);
    expect(pairingCode).toMatch(/^[A-Z2-9]{6}$/);

    const [route] = (await overview()).routes;
    const bus = await send('POST', `/admin/operators/${id}/buses`, {
      plate: 'Ba 2 Kha 4567',
      routeId: route.id,
    });
    expect(await bus.json()).toEqual({ id: 'BA2KHA4567' });
    expect(
      (
        await send('POST', `/admin/operators/${id}/buses`, {
          plate: 'BA2KHA4567',
          routeId: route.id,
        })
      ).status,
    ).toBe(409);

    // The login is an owner now, and sees the new company.
    const owner = await api.call('/owner', { token: 'passenger' });
    const { operators } = (await owner.json()) as { operators: { id: string; split: unknown }[] };
    expect(operators).toEqual([
      expect.objectContaining({ id, split: { ownerPercent: 60, driverPercent: 40 } }),
    ]);

    const buses = await (await api.call(`/auth/buses?code=${pairingCode}`)).json();
    expect(buses).toEqual([
      expect.objectContaining({ id: 'BA2KHA4567', operatorName: 'Sajha Yatayat' }),
    ]);
    expect((await pair(api.call, 'BA2KHA4567', pairingCode)).bus.id).toBe('BA2KHA4567');
  });

  it('changes a split and issues a new conductor code', async () => {
    const before = (await overview()).companies.find((company) => company.name === 'Koshi Fleet')!;
    const res = await send('PATCH', `/admin/operators/${before.id}`, {
      ownerPercent: 80,
      newPairingCode: true,
    });
    const after = (await res.json()) as { pairingCode: string; ownerPercent: number };
    expect(after.ownerPercent).toBe(80);
    expect(after.pairingCode).not.toBe(before.pairingCode);
    expect(
      (await send('PATCH', `/admin/operators/${before.id}`, { ownerPercent: 101 })).status,
    ).toBe(400);
  });

  it('issues a card a passenger can link, and blocks it', async () => {
    const issued = await send('POST', '/admin/cards', {
      number: '04 AA BB CC DD EE FF',
      tier: 'STUDENT',
    });
    const card = (await issued.json()) as { id: string; number: string };
    expect(card.number).toBe('04AABBCCDDEEFF');
    expect(
      (await send('POST', '/admin/cards', { number: '04AABBCCDDEEFF', tier: 'REGULAR' })).status,
    ).toBe(409);

    expect((await send('POST', '/wallet/cards', { number: card.number }, 'passenger')).status).toBe(
      200,
    );
    expect((await send('PATCH', `/admin/cards/${card.id}`, { blocked: true })).status).toBe(200);
    const topUp = await send(
      'POST',
      '/wallet/topups',
      { cardId: card.id, amountPaisa: 10000, requestId: randomUUID() },
      'passenger',
    );
    expect(topUp.status).toBe(409);
    const listed = (await overview()).cards.find((row) => row.id === card.id);
    expect(listed).toMatchObject({ blocked: true, holderEmail: 'passenger@ektap.test' });
  });

  it('reads a number plate in any spacing or case', () => {
    expect(normalizePlate('ba 2 kha-4567')).toBe('BA2KHA4567');
    expect(normalizePlate('?')).toBeNull();
  });
});
