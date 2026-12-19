import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { DEMO_EMAILS } from './db/demoData.js';
import { createTestDb, DEMO_USERS } from './db/testDb.js';
import { fakeGateways, fakeLogins } from './testApi.js';

const LOGINS = fakeLogins({
  owner: DEMO_EMAILS.koshiOwner,
  passenger: DEMO_EMAILS.passenger,
  admin: DEMO_EMAILS.admin,
  newcomer: 'newcomer@x.test',
  oldPassenger: 'PASSENGER+clerk_test@EXAMPLE.com',
  unverified: null,
});

let server: Server;

beforeAll(async () => {
  const app = createApp(await createTestDb(), LOGINS, fakeGateways().gateways);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
});

afterAll(() => {
  server.close();
});

function request(path: string, token?: string, init: RequestInit = {}) {
  const { port } = server.address() as AddressInfo;
  return fetch(`http://localhost:${port}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
  });
}

type Me = { id: string; role: string };

async function me(token: string): Promise<Me> {
  return (await request('/api/me', token)).json() as Promise<Me>;
}

function setRole(id: string, role: string, token: string) {
  return request(`/api/admin/profiles/${id}`, token, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

describe('login', () => {
  it('answers /api/health without one', async () => {
    expect((await request('/api/health')).status).toBe(200);
  });

  it.each(['/api/me', '/api/wallet', '/api/owner', '/api/admin'])('%s needs one', async (path) => {
    expect((await request(path)).status).toBe(401);
    expect((await request(path, 'forged')).status).toBe(401);
  });
});

describe('first Clerk login', () => {
  it('keeps the account that has its email, in any case', async () => {
    expect(await me('oldPassenger')).toEqual({ id: DEMO_USERS.passenger, role: 'PASSENGER' });
  });

  it('gives a login without a verified email an account of its own, once', async () => {
    const first = await me('unverified');
    expect(first.id).not.toBe(DEMO_USERS.passenger);
    expect(await me('unverified')).toEqual(first);
  });
});

describe('app ticket', () => {
  const STATE = 'state-from-the-app-0123456789';
  const leave = (token: string | undefined, state: unknown) =>
    request('/api/app-ticket', token, { method: 'POST', body: JSON.stringify({ state }) });
  const collect = (state: string) => request(`/api/app-ticket/${state}`);

  it('hands the same login to the app once, under its state', async () => {
    expect((await collect(STATE)).status).toBe(404);
    expect((await leave('passenger', STATE)).status).toBe(200);
    expect(await (await collect(STATE)).json()).toEqual({ ticket: 'ticket_for_passenger' });
    expect((await collect(STATE)).status).toBe(404);
  });

  it('needs a login and a proper state', async () => {
    expect((await leave(undefined, STATE)).status).toBe(401);
    expect((await leave('passenger', 'short')).status).toBe(400);
    expect((await leave('passenger', undefined)).status).toBe(400);
  });
});

describe('roles', () => {
  // 200 means the role check let the request through.
  it.each([
    ['passenger', { wallet: 200, owner: 403, admin: 403 }],
    ['owner', { wallet: 403, owner: 200, admin: 403 }],
    ['admin', { wallet: 403, owner: 403, admin: 200 }],
  ])('%s reaches only their own area', async (token, expected) => {
    for (const [area, status] of Object.entries(expected)) {
      expect((await request(`/api/${area}`, token)).status, area).toBe(status);
    }
  });

  it('makes a new user a PASSENGER, until an admin changes it', async () => {
    const { id: NEW_USER } = await me('newcomer');
    expect(await me('newcomer')).toEqual({ id: NEW_USER, role: 'PASSENGER' });

    for (const token of ['newcomer', 'owner']) {
      expect((await setRole(NEW_USER, 'ADMIN', token)).status).toBe(403);
    }
    expect(await me('newcomer')).toEqual({ id: NEW_USER, role: 'PASSENGER' });

    expect((await setRole(NEW_USER, 'OWNER', 'admin')).status).toBe(200);
    expect(await me('newcomer')).toEqual({ id: NEW_USER, role: 'OWNER' });
  });

  it('refuses an unknown role or profile', async () => {
    const { id: NEW_USER } = await me('newcomer');
    expect((await setRole(NEW_USER, 'ROOT', 'admin')).status).toBe(400);
    expect((await setRole('not-a-uuid', 'OWNER', 'admin')).status).toBe(404);
  });
});
