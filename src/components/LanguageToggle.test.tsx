// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyLang,
  formatDistance,
  formatMoney,
  formatNumber,
  LANG_STORAGE_KEY,
} from '@/i18n/lang';
import { Reader } from '@/pages/Reader';
import { LanguageToggle } from './LanguageToggle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  applyLang('en', false);
  localStorage.clear();
  document.documentElement.lang = 'en';
  delete document.documentElement.dataset.lang;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('i18n formatting with shared/nepali', () => {
  it('formats money in English and Nepali including negative amounts and paisa', () => {
    expect(formatMoney(123450, 'en')).toBe('Rs 1,234.50');
    expect(formatMoney(123450, 'ne')).toBe('रु. १,२३४.५०');
    expect(formatMoney(2000, 'ne')).toBe('रु. २०');
    expect(formatMoney(-2500, 'ne')).toBe('-रु. २५');
  });

  it('formats distance and digits for both languages', () => {
    expect(formatDistance(4200, 'en')).toBe('4.2 km');
    expect(formatDistance(4200, 'ne')).toBe('४.२ कि.मि.');
    expect(formatDistance(null, 'ne')).toBe('—');
    expect(formatNumber('1.1.0', 'ne')).toBe('१.१.०');
    expect(formatNumber('1.1.0', 'en')).toBe('1.1.0');
  });
});

describe('LanguageToggle', () => {
  it('switches language, updates html lang, persists to localStorage, and translates public copy', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <LanguageToggle />
          <Reader />
        </MemoryRouter>,
      );
    });
    const button = container.querySelector('button') as HTMLButtonElement;
    expect(button.textContent).toBe('नेपाली');
    expect(container.textContent).toContain('Your phone takes the fares');

    await act(async () => {
      button.click();
    });
    expect(localStorage.getItem(LANG_STORAGE_KEY)).toBe('ne');
    expect(document.documentElement.lang).toBe('ne');
    expect(button.textContent).toBe('EN');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(container.textContent).toContain('तपाईंको फोनले भाडा लिन्छ');
    expect(container.textContent).toContain('संस्करण १.४.०');
    expect(container.textContent).not.toContain('Your phone takes the fares');

    await act(async () => {
      button.click();
    });
    expect(localStorage.getItem(LANG_STORAGE_KEY)).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(container.textContent).toContain('Your phone takes the fares');
  });

  it('restores saved Nepali language from localStorage and syncs multiple toggles', async () => {
    localStorage.setItem(LANG_STORAGE_KEY, 'ne');
    await act(async () => {
      root.render(
        <>
          <LanguageToggle />
          <LanguageToggle />
        </>,
      );
    });
    const buttons = container.querySelectorAll('button');
    expect(buttons[0].textContent).toBe('EN');
    expect(buttons[1].textContent).toBe('EN');
    await act(async () => {
      buttons[0].click();
    });
    expect(buttons[0].textContent).toBe('नेपाली');
    expect(buttons[1].textContent).toBe('नेपाली');
  });
});
