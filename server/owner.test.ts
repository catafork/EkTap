import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_CARDS, DEMO_PAIRING_CODE } from './db/demoData.js';
import { pair, startTestApi, sync, tapAt } from './testApi.js';
import type { TestApi } from './testApi.js';

const [REGULAR] = DEMO_CARDS;

let api: TestApi;

beforeEach(async () => {
  api = await startTestApi();
});

afterEach(async () => {
  await api.close();
});

type Operator = {
  id: string;
  name: string;
  pairingCode: string;
  split: { ownerPercent: number; driverPercent: number };
  earnings: { todayPaisa: number; last7DaysPaisa: number; totalPaisa: number; unpaidPaisa: number };
  daily: { day: string; paisa: number }[];
  buses: { id: string; tripsToday: number; faresTodayPaisa: number }[];
  conductors: { id: string; name: string; busId: string; active: boolean; earnedPaisa: number }[];
  recentTrips: { busId: string; conductor: string; farePaisa: number }[];
};

async function operatorsOf(token: string): Promise<Operator[]> {
  const res = await api.call('/owner', { token });
  expect(res.status).toBe(200);
  return ((await res.json()) as { operators: Operator[] }).operators;
}

/** One 3 km ride on DEMO-BUS-1, ending a minute ago: Rs 24. */
async function rideOnBus1() {
  const phone = await pair(api.call, 'DEMO-BUS-1', DEMO_PAIRING_CODE);
  const end = new Date(Date.now() - 60_000);
  await sync(api.call, phone.token, [
    tapAt(new Date(end.getTime() - 15 * 60_000), 'ON', REGULAR.tagSerial, 0),
    tapAt(end, 'OFF', REGULAR.tagSerial, 3),
  ]);
  return phone;
}

describe('owner', () => {
  it('is for owners only', async () => {
    expect((await api.call('/owner', { token: 'passenger' })).status).toBe(403);
  });

  it('shows each owner only their own operator, before any ride', async () => {
    const [koshi] = await operatorsOf('koshiOwner');
    expect(koshi).toMatchObject({
      name: 'Koshi Fleet',
      pairingCode: DEMO_PAIRING_CODE,
      split: { ownerPercent: 70, driverPercent: 30 },
      earnings: { todayPaisa: 0, totalPaisa: 0 },
    });
    expect(koshi.buses.map((bus) => bus.id)).toEqual(['DEMO-BUS-1', 'DEMO-BUS-2']);
    expect(koshi.daily).toHaveLength(14);
    const tempo = await operatorsOf('tempoOwner');
    expect(tempo.map((operator) => operator.id)).not.toContain(koshi.id);
  });

  it('counts a fare as the owner’s share, the bus’s fares and the conductor’s share', async () => {
    const phone = await rideOnBus1();
    const [koshi] = await operatorsOf('koshiOwner');
    // Rs 24: 70% (Rs 16.80) to the owner, 30% (Rs 7.20) to the driver.
    expect(koshi.earnings).toEqual({
      todayPaisa: 1680,
      last7DaysPaisa: 1680,
      totalPaisa: 1680,
      unpaidPaisa: 1680,
    });
    expect(koshi.daily.at(-1)?.paisa).toBe(1680);
    expect(koshi.buses[0]).toMatchObject({
      id: 'DEMO-BUS-1',
      tripsToday: 1,
      faresTodayPaisa: 2400,
    });
    expect(koshi.conductors).toEqual([
      expect.objectContaining({
        id: phone.deviceId,
        name: 'Ram',
        busId: 'DEMO-BUS-1',
        active: true,
        earnedPaisa: 720,
      }),
    ]);
    expect(koshi.recentTrips[0]).toMatchObject({
      busId: 'DEMO-BUS-1',
      conductor: 'Ram',
      farePaisa: 2400,
    });
  });

  it('lets an owner revoke their own conductor’s phone, and nobody else’s', async () => {
    const phone = await rideOnBus1();
    const revoke = (token: string) =>
      api.call(`/owner/devices/${phone.deviceId}/revoke`, { method: 'POST', token });
    expect((await revoke('tempoOwner')).status).toBe(404);
    expect((await revoke('koshiOwner')).status).toBe(200);
    expect((await api.call('/sync/state', { token: phone.token })).status).toBe(403);
    const [koshi] = await operatorsOf('koshiOwner');
    expect(koshi.conductors[0].active).toBe(false);
  });
});
