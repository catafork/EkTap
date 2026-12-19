// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RequireRole } from './RequireRole';
import { fetchRole } from './clerk';

vi.mock('./clerk', () => ({ fetchRole: vi.fn() }));
vi.mock('@clerk/react', () => ({ useAuth: () => ({ isLoaded: true, userId: 'user_1' }) }));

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
  });

  it('sends a signed-out visitor to the login page', async () => {
    vi.mocked(fetchRole).mockResolvedValue(null);
    expect(await openOwnerPage()).toBe('login page');
  });

  it('stays closed when the role cannot be loaded', async () => {
    vi.mocked(fetchRole).mockRejectedValue(new Error('offline'));
    expect(await openOwnerPage()).toContain('Could not load your account');
  });
});
