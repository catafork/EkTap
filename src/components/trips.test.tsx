// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripRecord } from '../../shared/api';
import { applyLang } from '@/i18n/lang';
vi.mock('@/auth/supabase', () => ({ supabase: {} }));
import { TripTable } from './trips';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SAMPLE_TRIP: TripRecord = {
  id: 'trip-1',
  status: 'CLOSED',
  startedAt: '2026-12-20T01:00:00.000Z',
  endedAt: '2026-12-20T01:20:00.000Z',
  settledAt: '2026-12-20T01:20:05.000Z',
  operator: { id: 'op-1', name: 'Koshi Express' },
  vehicle: { id: 'v-1', plate: 'Ko 1 Kha 1234' },
  driver: { id: 'd-1', name: 'Ram' },
  route: { id: 'r-1', name: 'Biratnagar - Dharan' },
  distanceMetres: 41_000,
  fullFarePaisa: 14_900,
  discountPaisa: 0,
  ownerPercent: 70,
  fuelPaisa: 0,
  farePaisa: 14_900,
  ownerPaisa: 10_430,
  driverPaisa: 4_470,
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  applyLang('en', false);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
});

describe('TripTable Company column', () => {
  it('shows Company on desktop and phone when showCompany is true', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <TripTable trips={[SAMPLE_TRIP]} link={(id) => `/admin/trips/${id}`} showCompany />
        </MemoryRouter>,
      );
    });

    const headerText = host.querySelector('thead')?.textContent ?? '';
    const phoneListText = host.querySelector('ul')?.textContent ?? '';
    const desktopRowText = host.querySelector('tbody tr')?.textContent ?? '';
    expect(headerText).toContain('Company');
    expect(phoneListText).toContain('Koshi Express');
    expect(desktopRowText).toContain('Koshi Express');
  });

  it('hides Company by default for owner pages', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <TripTable trips={[SAMPLE_TRIP]} />
        </MemoryRouter>,
      );
    });

    const headerText = host.querySelector('thead')?.textContent ?? '';
    const phoneListText = host.querySelector('ul')?.textContent ?? '';
    expect(headerText).not.toContain('Company');
    expect(phoneListText).not.toContain('Koshi Express');
  });
});
