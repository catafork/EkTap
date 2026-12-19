// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DotmQuoteResponse, DotmRatesResponse } from '../../shared/api';
import { computeDotmFormulaStats, quoteDotmFare } from '../../shared/dotm';
import {
  DOTM_SNAPSHOT_CARGO_ROUTES,
  DOTM_SNAPSHOT_FETCHED_AT,
  DOTM_SNAPSHOT_NOTICE,
  DOTM_SNAPSHOT_PASSENGER_ROUTES,
} from '../../shared/dotmSnapshot';
import { applyLang } from '@/i18n/lang';
vi.mock('@/auth/supabase', () => ({ supabase: {} }));
import { FareCheck } from './FareCheck';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const SAMPLE_RATES: DotmRatesResponse = {
  source: 'LIVE',
  sourceUrl: 'https://dotm.gov.np/pages/find-rental-rates/',
  fetchedAt: DOTM_SNAPSHOT_FETCHED_AT,
  effectiveNotice: DOTM_SNAPSHOT_NOTICE,
  checksum: 'abcdef1234567890',
  formula: computeDotmFormulaStats(
    DOTM_SNAPSHOT_PASSENGER_ROUTES.slice(0, 10),
    DOTM_SNAPSHOT_CARGO_ROUTES.length,
  ),
  passengerRoutes: DOTM_SNAPSHOT_PASSENGER_ROUTES.slice(0, 10),
  cargoRoutes: DOTM_SNAPSHOT_CARGO_ROUTES.slice(0, 5),
};

function mockFetch(impl?: (url: string) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (impl) return impl(url);
      if (url.startsWith('/api/dotm/rates')) {
        return new Response(JSON.stringify(SAMPLE_RATES), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.startsWith('/api/dotm/quote')) {
        const parsed = new URL(url, 'http://localhost');
        const distanceMetres = Number(parsed.searchParams.get('distanceMetres') ?? '0');
        const quotedPaisaRaw = parsed.searchParams.get('quotedPaisa');
        const routeIdRaw = parsed.searchParams.get('routeId');
        const route = routeIdRaw
          ? (SAMPLE_RATES.passengerRoutes.find((r) => r.id === Number(routeIdRaw)) ?? null)
          : null;
        const quote = quoteDotmFare({
          distanceMetres,
          tier: (parsed.searchParams.get('tier') as 'REGULAR' | 'STUDENT' | 'SENIOR') ?? 'REGULAR',
          busClass:
            (parsed.searchParams.get('busClass') as 'NORMAL' | 'DELUXE' | 'SUPER_DELUXE') ??
            'NORMAL',
          mode: (parsed.searchParams.get('mode') as 'AUTO' | 'VALLEY' | 'ROUTE' | 'FORMULA') ?? 'AUTO',
          route,
          formula: SAMPLE_RATES.formula,
          quotedFarePaisa: quotedPaisaRaw === null ? null : Number(quotedPaisaRaw),
        });
        const response: DotmQuoteResponse = {
          ...quote,
          source: 'LIVE',
          fetchedAt: SAMPLE_RATES.fetchedAt,
          sourceUrl: SAMPLE_RATES.sourceUrl,
          checksum: SAMPLE_RATES.checksum,
          effectiveNotice: SAMPLE_RATES.effectiveNotice,
          distanceSource: 'ODOMETER',
        };
        return new Response(JSON.stringify(response), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    }),
  );
}

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(() => {
  applyLang('en', false);
  localStorage.clear();
  document.documentElement.lang = 'en';
  delete document.documentElement.dataset.lang;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  mockFetch();
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});

describe('FareCheck page', () => {
  it('loads live DoTM rates and flags overcharging in English', async () => {
    await act(async () => {
      root.render(<FareCheck />);
    });
    await flush();

    expect(host.textContent).toContain('Live fare check');
    expect(host.textContent).toContain('Live DoTM');
    expect(host.textContent).toContain('Rs 33');

    const quoteInput = [...host.querySelectorAll('input')].find(
      (input) => input.placeholder.includes('40'),
    );
    if (!quoteInput) throw new Error('Quoted fare input missing');
    await act(async () => {
      setInputValue(quoteInput, '50');
    });

    expect(host.textContent).toContain('Overcharged by Rs 17');

    await act(async () => {
      setInputValue(quoteInput, '33');
    });

    expect(host.textContent).toContain('Fair fare');
  });

  it('filters passenger routes and translates UI to Nepali', async () => {
    applyLang('ne', false);
    await act(async () => {
      root.render(<FareCheck />);
    });
    await flush();

    expect(host.textContent).toContain('लाइभ भाडा जाँच');
    expect(host.textContent).toContain('लाइभ DoTM');

    const searchInput = host.querySelector('input[type="search"]') as HTMLInputElement | null;
    if (!searchInput) throw new Error('Search input missing');
    await act(async () => {
      setInputValue(searchInput, 'Rajbiraj');
    });

    const tableText = host.querySelector('table')?.textContent ?? '';
    expect(tableText).toContain('Rajbiraj');
    expect(tableText).not.toContain('Palpa');
  });

  it('handles offline API failure gracefully using the bundled snapshot', async () => {
    mockFetch(() => new Response('fail', { status: 502 }));
    await act(async () => {
      root.render(<FareCheck />);
    });
    await flush();

    expect(host.textContent).toContain('Offline snapshot');
    expect(host.textContent).toContain('Could not reach the live DoTM server endpoint.');
  });

  it('auto-flips Rajviraj to Itahari when origin city is Itahari', async () => {
    const itahariRoute = DOTM_SNAPSHOT_PASSENGER_ROUTES.find(
      (r) => /rajviraj/i.test(r.origin) && /itahari/i.test(r.destination),
    );
    if (!itahariRoute) throw new Error('Itahari route missing in snapshot');
    const ratesWithItahari: DotmRatesResponse = {
      ...SAMPLE_RATES,
      passengerRoutes: [itahariRoute, ...SAMPLE_RATES.passengerRoutes],
    };
    mockFetch((url) => {
      if (url.startsWith('/api/dotm/rates')) {
        return new Response(JSON.stringify(ratesWithItahari), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });

    await act(async () => {
      root.render(<FareCheck />);
    });
    await flush();

    const originSelect = host.querySelector('select') as HTMLSelectElement | null;
    if (!originSelect) throw new Error('Origin select missing');
    await act(async () => {
      originSelect.value = 'Itahari';
      originSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const rows = [...host.querySelectorAll('tbody tr')].map((row) => row.textContent ?? '');
    expect(rows[0]).toContain('Itahari');
    expect(rows[0]).toContain('Reversed');
    expect(rows[0]).toContain('Kakadbhitta');
    expect(rows.some((text) => text.includes('Itahari') && text.includes('Reversed') && text.includes('Rajviraj'))).toBe(true);
  });

  it('shows Koshi routes from Biratnagar including Dharan and Kakadbhitta flipped outward', async () => {
    await act(async () => {
      root.render(<FareCheck />);
    });
    await flush();

    const originSelect = host.querySelector('select') as HTMLSelectElement | null;
    if (!originSelect) throw new Error('Origin select missing');
    await act(async () => {
      originSelect.value = 'Biratnagar';
      originSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(host.textContent).toContain('Your origin: Biratnagar');
    const tableText = host.querySelector('table')?.textContent ?? '';
    expect(tableText).toContain('Dharan');
    expect(tableText).toContain('Rs 149');
    expect(tableText).toContain('Kakadbhitta');
    expect(tableText).toContain('Rs 421');
  });
});
