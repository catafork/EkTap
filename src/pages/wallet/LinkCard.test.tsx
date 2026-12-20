// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { post } from '@/api';
import { LinkCard } from './LinkCard';

vi.mock('@/api', () => ({ post: vi.fn(), errorText: () => 'This card is in use already.' }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.mocked(post).mockReset();
});

async function open(path: string) {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <LinkCard />
      </MemoryRouter>,
    );
  });
}

async function submit(code: string) {
  const input = container.querySelector<HTMLInputElement>('input[name="code"]')!;
  input.value = code;
  await act(async () => container.querySelector('form')!.requestSubmit());
}

it('links the card the app sent, with the code, and goes back to the app', async () => {
  vi.mocked(post).mockResolvedValue({});
  await open('/wallet/link?card=04AB0000000001&from=app');
  expect(container.querySelector<HTMLInputElement>('input[name="number"]')!.value).toBe('04AB0000000001');
  await submit('K7Q2');
  expect(post).toHaveBeenCalledWith('/wallet/cards', { cardUid: '04AB0000000001', code: 'K7Q2' });
  expect(container.textContent).toContain('The card is linked to your account.');
  expect(container.querySelector('a[href="np.ektap.customer://card-linked"]')?.textContent).toBe(
    'Back to the EkTap app',
  );
});

it('stays on the website when it was not opened from the app', async () => {
  vi.mocked(post).mockResolvedValue({});
  await open('/wallet/link');
  container.querySelector<HTMLInputElement>('input[name="number"]')!.value = '04AB0000000001';
  await submit('K7Q2');
  expect(container.querySelector('a[href="np.ektap.customer://card-linked"]')).toBeNull();
  expect(container.querySelector('a[href="/wallet"]')?.textContent).toBe('See my cards');
});

it('says what went wrong, and lets the passenger try again', async () => {
  vi.mocked(post).mockRejectedValue(new Error('CARD_TAKEN'));
  await open('/wallet/link?card=04AB0000000001&from=app');
  await submit('WRONG');
  expect(container.textContent).toContain('This card is in use already.');
  expect(container.querySelector('form')).not.toBeNull();
});
