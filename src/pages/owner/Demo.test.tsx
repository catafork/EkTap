// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, listOf } from '@/api';
import { Demo } from './Demo';

vi.mock('@/api', async () => {
  const { useLoad } = await vi.importActual<typeof import('@/api')>('@/api');
  return { api: vi.fn(), listOf: vi.fn(), useLoad };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BUS = { operatorId: 'KOSHI-FLEET', kind: 'BUS', status: 'ACTIVE', dailyLeasePaisa: null };
const VEHICLES = [
  { ...BUS, id: 'DEMO-BUS-1', plate: 'Ba 0 Kha 2001', routeId: 'DEMO-R1', routeName: 'Kalanki to Ratnapark' },
  { ...BUS, id: 'DEMO-BUS-2', plate: 'Ba 0 Kha 2002', routeId: 'DEMO-R2', routeName: 'Ratnapark to Kalanki' },
];

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  vi.mocked(listOf).mockImplementation(async (path: string) =>
    path === '/owner/vehicles' ? VEHICLES : [],
  );
  vi.mocked(api).mockResolvedValue({});
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.mocked(api).mockReset();
});

const text = () => container.textContent ?? '';
const busButton = (plate: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((button) =>
    button.textContent?.includes(plate),
  ) as HTMLButtonElement;

it('lists every bus, and the one picked is the one on the map', async () => {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <Demo />
      </MemoryRouter>,
    );
  });
  expect(busButton('Ba 0 Kha 2001').getAttribute('aria-checked')).toBe('true');
  expect(busButton('Ba 0 Kha 2002').getAttribute('aria-checked')).toBe('false');
  expect(text()).toContain('2. Drag Ba 0 Kha 2001 on the map');

  await act(async () => busButton('Ba 0 Kha 2002').click());
  expect(busButton('Ba 0 Kha 2002').getAttribute('aria-checked')).toBe('true');
  expect(text()).toContain('2. Drag Ba 0 Kha 2002 on the map');
  // The second bus runs the other way, so it starts at Ratnapark.
  expect(text()).toContain('At Ratnapark');
});

it('tells the phone where the bus went, once a second at most', async () => {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <Demo />
      </MemoryRouter>,
    );
  });
  const next = container.querySelector<HTMLButtonElement>('[aria-label="On to the next stop"]')!;
  await act(async () => next.click());
  await act(async () => next.click());
  expect(text()).toContain('At Ekantakuna');

  await act(async () => vi.advanceTimersByTime(1000));
  expect(api).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith(
    '/owner/vehicles/DEMO-BUS-1/demo-position',
    'PUT',
    expect.objectContaining({ lat: 27.6683, lng: 85.3077 }),
  );
  const { odometerMetres } = vi.mocked(api).mock.calls[0][2] as { odometerMetres: number };
  expect(odometerMetres).toBeGreaterThan(2500);

  await act(async () => vi.advanceTimersByTime(3000));
  expect(api).toHaveBeenCalledTimes(1);
});
