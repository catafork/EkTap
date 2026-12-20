// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminFareTable } from '../../../shared/api';
import type { FareProposal } from '@/data/fareProposals';

const mockPost = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({}));
const mockReload = vi.fn(async () => {});
let mockTables: AdminFareTable[] = [];

vi.mock('@/api', () => ({
  api: vi.fn(async () => ({})),
  post: (...args: unknown[]) => mockPost(...args),
  errorText: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  useAction: () => ({
    busy: false,
    result: null,
    run: (fn: () => Promise<unknown>) => fn(),
  }),
  useList: () => ({
    items: mockTables,
    failed: false,
    hasMore: false,
    reload: mockReload,
    more: async () => {},
  }),
}));

import { Fares } from './Fares';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  mockPost.mockClear();
  mockReload.mockClear();
  mockTables = [
    {
      id: 'existing-1',
      region: 'KOSHI_BIRATNAGAR_DHARAN',
      effectiveFrom: '2026-01-01T00:00:00.000Z',
      started: true,
      slabs: [{ upToKm: 41, farePaisa: 14_000 }],
      aboveTopSlabPaisa: 14_000,
    },
  ];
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

describe('Admin Fares Proposed fares section', () => {
  it('shows diffs against fares in force and submits only after confirmation', async () => {
    await act(async () => {
      root.render(<Fares />);
    });

    expect(host.textContent).toContain('Proposed fares');
    expect(host.textContent).toContain('Koshi Local');
    expect(host.textContent).toContain('Koshi Biratnagar Dharan');
    expect(host.textContent).toContain('CALCULATED');
    expect(host.textContent).toContain('+Rs 9');
    expect(host.textContent).toContain('Official notice');
    expect(host.textContent).toContain('Only the full 41 km fare');
    expect(mockPost).not.toHaveBeenCalled();

    const approveButtons = [...host.querySelectorAll('button')].filter(
      (btn) => btn.textContent === 'Approve',
    );
    expect(approveButtons).toHaveLength(2);

    await act(async () => {
      approveButtons[1].click();
    });

    expect(mockPost).not.toHaveBeenCalled();
    const confirmButton = [...document.body.querySelectorAll('button')].find(
      (btn) => btn.textContent?.includes('Confirm approval'),
    );
    if (!confirmButton) throw new Error('Confirm approval button missing');

    await act(async () => {
      confirmButton.click();
    });

    expect(mockPost).toHaveBeenCalledTimes(1);
    expect(mockPost).toHaveBeenCalledWith(
      '/admin/fare-tables',
      expect.objectContaining({
        region: 'KOSHI_BIRATNAGAR_DHARAN',
        aboveTopSlabPaisa: 14_900,
      }),
    );
    const submitted = mockPost.mock.calls[0]?.[1] as { slabs: { upToKm: number; farePaisa: number }[] };
    expect(submitted.slabs).toHaveLength(41);
    expect(submitted.slabs[0]).toEqual({ upToKm: 1, farePaisa: 400 });
    expect(submitted.slabs[39]).toEqual({ upToKm: 40, farePaisa: 14_400 });
    expect(submitted.slabs[40]).toEqual({ upToKm: 41, farePaisa: 14_900 });
    expect(mockReload).toHaveBeenCalledTimes(1);
  });

  it('hides Approve button for ESTIMATED fares', async () => {
    const estimated: FareProposal = {
      id: 'est-1',
      region: 'EXAMPLE_ESTIMATED',
      title: 'Example rough guess',
      label: 'ESTIMATED',
      effectiveFrom: '2026-12-21T00:00:00.000Z',
      noticeDate: '2083/03/23 BS',
      noticeUrl: 'https://moial.koshi.gov.np/content/647/very-important-notice-of-the-ministry-of/',
      pdfUrl: null,
      slabs: [{ upToKm: 10, farePaisa: 3_500 }],
      aboveTopSlabPaisa: 3_500,
      notes: [],
      unconfirmed: [],
    };

    await act(async () => {
      root.render(<Fares proposals={[estimated]} />);
    });

    expect(host.textContent).toContain('ESTIMATED');
    expect(host.textContent).toContain('Estimated fares cannot be approved for charging.');
    const approveButtons = [...host.querySelectorAll('button')].filter(
      (btn) => btn.textContent === 'Approve',
    );
    expect(approveButtons).toHaveLength(0);
  });
});
