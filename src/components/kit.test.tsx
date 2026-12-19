// @vitest-environment jsdom
import { act, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorText, ShownError } from '@/api';
import type { List } from '@/api';
import { BarChart } from '@/components/BarChart';
import { Cell, ListBody, Outcome, Segmented, Table } from '@/components/kit';
import { LanguageToggle } from '@/components/LanguageToggle';
import { dateTime, fullDate } from '@/format';
import { applyLang, OnlyLang, useLocale } from '@/i18n/lang';

vi.mock('@/auth/supabase', () => ({ fetchRole: vi.fn(), supabase: {} }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  applyLang('en', false);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  applyLang('en', false);
});

const show = (node: ReactNode) =>
  act(async () => root.render(<MemoryRouter>{node}</MemoryRouter>));

describe('Segmented', () => {
  function Choice() {
    const [value, setValue] = useState<'a' | 'b'>('a');
    const options = [['a', 'First'], ['b', 'Second']] as const;
    return <Segmented label="Which" options={options} value={value} onChange={setValue} />;
  }

  it('moves with the arrow keys and is one stop for the Tab key', async () => {
    await show(<Choice />);
    const [first, second] = container.querySelectorAll<HTMLButtonElement>('[role=radio]');
    await act(async () => first.focus());
    expect([first.tabIndex, second.tabIndex]).toEqual([0, -1]);
    await act(async () => {
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      // Radix moves the focus a moment later.
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(second.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(second);
  });
});

describe('BarChart', () => {
  const bars = [
    { key: 'mon', label: 'Mon', value: 2 },
    { key: 'tue', label: 'Tue', value: 9 },
    { key: 'wed', label: 'Wed', value: 4 },
  ];

  it('starts at the highest bar and says the chosen one', async () => {
    await show(<BarChart caption="Trips" bars={bars} format={(value) => `${value} trips`} />);
    const slider = container.querySelector('input') as HTMLInputElement;
    expect(slider.getAttribute('aria-valuetext')).toBe('Tue: 9 trips');
    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setValue?.call(slider, '2');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(slider.getAttribute('aria-valuetext')).toBe('Wed: 4 trips');
    expect(container.querySelector('figure > p')?.textContent).toBe('4 tripsWed');
  });

  it('shows nothing when there are no bars', async () => {
    await show(<BarChart caption="Trips" bars={[]} format={String} />);
    expect(container.querySelector('figure')).toBeNull();
  });
});

describe('Table', () => {
  it('names each cell, marks the figures and names the column of buttons', async () => {
    await show(
      <Table head={['Bus', 'Fare', '']} numeric={[1]}>
        <tr>
          <Cell>Ba 1</Cell>
          <Cell>Rs 24</Cell>
          <Cell>Edit</Cell>
        </tr>
      </Table>,
    );
    const cells = [...container.querySelectorAll('td')];
    expect(cells.map((cell) => cell.dataset.label)).toEqual(['Bus', 'Fare', '']);
    expect(cells.map((cell) => cell.hasAttribute('data-numeric'))).toEqual([false, true, false]);
    expect([...container.querySelectorAll('th')].at(-1)?.textContent).toBe('Actions');
  });
});

describe('what went wrong', () => {
  it('never looks like what went well', async () => {
    await show(<Outcome result={{ ok: false, text: 'No' }} />);
    expect(container.innerHTML).toContain('text-destructive');
    await show(<Outcome result={{ ok: true, text: 'Yes' }} />);
    expect(container.innerHTML).not.toContain('text-destructive');
  });

  it('is said when more of a list does not load', async () => {
    const list: List<string> = {
      items: ['one'],
      failed: false,
      hasMore: true,
      more: () => Promise.reject(new Error('offline')),
      reload: async () => {},
    };
    await show(<ListBody list={list} empty="None">{(items) => items.join()}</ListBody>);
    await act(async () => container.querySelector('button')?.click());
    expect(container.textContent).toContain('Could not reach the server.');
  });

  it('is in the language of the page', () => {
    const refusal = new ShownError('This card is blocked.', 'CARD_BLOCKED');
    expect(errorText(refusal, 'en')).toBe('This card is blocked.');
    expect(errorText(refusal, 'ne')).toContain('ब्लक');
    // Better the server's English than nothing.
    expect(errorText(new ShownError('Odd.', 'TOO_EARLY'), 'ne')).toBe('Odd.');
    expect(errorText(new Error('x'), 'ne')).toContain('सर्भर');
  });
});

describe('Nepali', () => {
  it('writes dates with Nepali months and digits, in Nepal time', () => {
    expect(dateTime('2026-12-19T20:30:00Z', 'en')).toBe('20 Dec, 02:15');
    expect(dateTime('2026-12-19T20:30:00Z', 'ne')).toBe('२० डिसेम्बर, ०२:१५');
    const months = Array.from({ length: 12 }, (_, month) =>
      fullDate(new Date(Date.UTC(2026, month, 5)).toISOString(), 'ne'),
    );
    expect(months.filter((text) => text.includes('undefined'))).toEqual([]);
  });

  it('is left out of pages that are in English only', async () => {
    function Word() {
      return <p>{useLocale().t('Trips', 'यात्रा')}</p>;
    }
    applyLang('ne', false);
    await show(<Word />);
    expect(container.textContent).toBe('यात्रा');
    await show(
      <OnlyLang value="en">
        <Word />
        <LanguageToggle />
      </OnlyLang>,
    );
    expect(container.textContent).toBe('Trips');
  });
});
