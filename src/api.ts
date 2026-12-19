import { useCallback, useEffect, useState } from 'react';
import type { ApiError, Page } from '../shared/api';
import { supabase } from './auth/supabase';

/** A problem whose message can be shown to a person: the server's own words, or a page's. */
export class ShownError extends Error {}

/** What to show a person when a call failed. */
export function errorText(error: unknown): string {
  return error instanceof ShownError ? error.message : 'Could not reach the server.';
}

/** Call our API as the signed-in user and return the JSON it answers with. */
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const response = await fetch(`/api${path}`, {
    method,
    body: JSON.stringify(body),
    headers: {
      'Content-Type': 'application/json',
      ...(data.session === null ? {} : { Authorization: `Bearer ${data.session.access_token}` }),
    },
  });
  if (!response.ok) {
    const refusal = (await response.json().catch(() => ({}))) as Partial<ApiError>;
    throw new ShownError(refusal.message ?? 'Something went wrong. Try again.');
  }
  return (await response.json()) as T;
}

export function post<T>(path: string, body?: unknown): Promise<T> {
  return api<T>(path, 'POST', body);
}

/** The first 100 of a list, which is the most the server sends at once. */
export async function listOf<T>(path: string): Promise<T[]> {
  const page = await api<Page<T>>(`${path}${path.includes('?') ? '&' : '?'}limit=100`);
  return page.items;
}

/** Load a page's data when it opens; reload() fetches it again after a change. */
export function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({
    data: null,
    failed: false,
  });
  const reload = useCallback(
    () =>
      load().then(
        (data) => setState({ data, failed: false }),
        () => setState((previous) => ({ ...previous, failed: true })),
      ),
    [load],
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  return { ...state, reload };
}

/** Runs one change, shows its error if it fails, and reloads the page's data when it succeeds. */
export function useAction(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function run(action: () => Promise<unknown>, done = ''): Promise<boolean> {
    setBusy(true);
    setMessage('');
    try {
      await action();
      await reload();
      setMessage(done);
      return true;
    } catch (error) {
      setMessage(errorText(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, run };
}
