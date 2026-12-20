// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequireRole } from './RequireRole';
import { fetchRole } from './supabase';

vi.mock('./supabase', () => ({ fetchRole: vi.fn(), supabase: {} }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
});

async function openOwnerPage(): Promise<string | null> {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/owner']}>
        <Routes>
          <Route path="/owner" element={<RequireRole role="OWNER">owner page</RequireRole>} />
          <Route path="/login" element="login page" />
        </Routes>
      </MemoryRouter>,
    );
  });
  return container.textContent;
}

describe('RequireRole', () => {
  it('shows the page to the right role', async () => {
    vi.mocked(fetchRole).mockResolvedValue('OWNER');
    expect(await openOwnerPage()).toContain('owner page');
  });

  it('hides it from another role', async () => {
    vi.mocked(fetchRole).mockResolvedValue('PASSENGER');
    expect(await openOwnerPage()).toContain('Your account cannot open this page.');
    expect(container.textContent).not.toContain('owner page');
    expect(container.querySelector('a[href="/wallet"]')?.textContent).toBe('Go to My cards');
    expect(container.textContent).toContain('Sign out');
  });

  it('sends a signed-out visitor to the login page', async () => {
    vi.mocked(fetchRole).mockResolvedValue(null);
    expect(await openOwnerPage()).toBe('login page');
  });

  it('comes back to the same page after signing in', async () => {
    vi.mocked(fetchRole).mockResolvedValue(null);
    function LoginPage() {
      return `login ${useLocation().search}`;
    }
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/wallet/link?card=04AB&from=app']}>
          <Routes>
            <Route path="/wallet/link" element={<RequireRole role="PASSENGER">link page</RequireRole>} />
            <Route path="/login" element={<LoginPage />} />
          </Routes>
        </MemoryRouter>,
      );
    });
    expect(container.textContent).toBe(`login ?next=${encodeURIComponent('/wallet/link?card=04AB&from=app')}`);
  });

  it('stays closed when the role cannot be loaded', async () => {
    vi.mocked(fetchRole).mockRejectedValue(new Error('offline'));
    expect(await openOwnerPage()).toContain('Could not load your account');
  });

  it('loads the account again when asked to', async () => {
    vi.mocked(fetchRole).mockRejectedValueOnce(new Error('offline')).mockResolvedValue('OWNER');
    await openOwnerPage();
    const again = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Try again',
    );
    await act(async () => again?.click());
    expect(container.textContent).toContain('owner page');
  });
});
