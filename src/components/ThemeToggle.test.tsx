// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY, ThemeToggle } from './ThemeToggle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

function mockColorScheme(prefersDark: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)' ? prefersDark : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.head.innerHTML = '<meta name="theme-color" content="#f2f5f3" />';
  mockColorScheme(false);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe('ThemeToggle', () => {
  it('uses the saved theme from localStorage on mount', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    await act(async () => {
      root.render(<ThemeToggle />);
    });
    const button = container.querySelector('button');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(button?.getAttribute('aria-pressed')).toBe('true');
    expect(button?.getAttribute('aria-label')).toBe('Switch to light mode');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      '#090e0c',
    );
  });

  it('falls back to prefers-color-scheme when localStorage is empty', async () => {
    mockColorScheme(true);
    await act(async () => {
      root.render(<ThemeToggle />);
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('toggles theme, persists to localStorage, and updates meta theme-color', async () => {
    await act(async () => {
      root.render(<ThemeToggle />);
    });
    const button = container.querySelector('button') as HTMLButtonElement;
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(button.getAttribute('aria-pressed')).toBe('false');

    await act(async () => {
      button.click();
    });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Switch to light mode');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      '#090e0c',
    );

    await act(async () => {
      button.click();
    });
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      '#f2f5f3',
    );
  });

  it('keeps multiple mounted toggles in sync', async () => {
    await act(async () => {
      root.render(
        <>
          <ThemeToggle />
          <ThemeToggle />
        </>,
      );
    });
    const buttons = container.querySelectorAll('button');
    expect(buttons).toHaveLength(2);
    await act(async () => {
      buttons[0].click();
    });
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
  });
});
