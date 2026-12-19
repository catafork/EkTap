import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { createTestDb, DEMO_USERS } from './db/testDb.js';
import { simulatedTransfer } from './payouts.js';

const NEW_USER = '00000000-0000-4000-8000-000000000099';

/** Stands in for Supabase Auth. */
const TOKENS: Record<string, string> = {
  owner: DEMO_USERS.koshiOwner,
  passenger: DEMO_USERS.passenger,
  admin: DEMO_USERS.admin,
  newcomer: NEW_USER,
};

let server: Server;

beforeAll(async () => {
  const app = createApp(await createTestDb(), async (token) =>
    token in TOKENS ? { id: TOKENS[token], email: null } : null,
    { payments: {}, sendTransfer: simulatedTransfer, photos: null, cronSecret: undefined },
  );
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

describe('roles', () => {
  // 404 means the role check let the request through: these two have no page of their own.
  it.each([
    ['passenger', { wallet: 200, owner: 403, admin: 403 }],
    ['owner', { wallet: 403, owner: 404, admin: 403 }],
    ['admin', { wallet: 403, owner: 403, admin: 404 }],
  ])('%s reaches only their own area', async (token, expected) => {
    for (const [area, status] of Object.entries(expected)) {
      expect((await request(`/api/${area}`, token)).status, area).toBe(status);
    }
  });

  it('makes a new user a PASSENGER, until an admin changes it', async () => {
    const me = async () => (await request('/api/me', 'newcomer')).json();
    expect(await me()).toEqual({ id: NEW_USER, role: 'PASSENGER' });

    for (const token of ['newcomer', 'owner']) {
      expect((await setRole(NEW_USER, 'ADMIN', token)).status).toBe(403);
    }
    expect(await me()).toEqual({ id: NEW_USER, role: 'PASSENGER' });

    expect((await setRole(NEW_USER, 'OWNER', 'admin')).status).toBe(200);
    expect(await me()).toEqual({ id: NEW_USER, role: 'OWNER' });
  });

  it('refuses an unknown role or profile', async () => {
    expect((await setRole(NEW_USER, 'ROOT', 'admin')).status).toBe(400);
    expect((await setRole('not-a-uuid', 'OWNER', 'admin')).status).toBe(404);
  });
});
