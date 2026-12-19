import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError, Page } from '../shared/api';
import { supabase } from './auth/supabase';

/** A problem whose message can be shown to a person: the server's own words, or a page's. */
export class ShownError extends Error {}

/** What to show a person when a call failed. */
export function errorText(error: unknown): string {
  return error instanceof ShownError ? error.message : 'Could not reach the server.';
}

async function call(path: string, method: string, body?: unknown): Promise<Response> {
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
  return response;
}

/** Call our API as the signed-in user and return the JSON it answers with. */
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  return (await (await call(path, method, body)).json()) as T;
}

export function post<T>(path: string, body?: unknown): Promise<T> {
  return api<T>(path, 'POST', body);
}

/** Save a file the API makes. A plain link cannot: it would not be signed in. */
export async function download(path: string, name: string): Promise<void> {
  const url = URL.createObjectURL(await (await call(path, 'GET')).blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** A path with the filters that are set. */
export function withQuery(path: string, query: Record<string, string | number | undefined>): string {
  const set = Object.entries(query).filter(([, value]) => value !== undefined && value !== '');
  const text = new URLSearchParams(set.map(([key, value]) => [key, String(value)])).toString();
  return text === '' ? path : `${path}?${text}`;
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
  const latest = useRef(0);
  const reload = useCallback(async () => {
    latest.current += 1;
    const mine = latest.current;
    try {
      const data = await load();
      // A slow answer to an earlier question must not replace a newer one.
      if (mine === latest.current) setState({ data, failed: false });
    } catch {
      if (mine === latest.current) setState((previous) => ({ ...previous, failed: true }));
    }
  }, [load]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { ...state, reload };
}

/** Load the JSON at one path. */
export function useApi<T>(path: string) {
  return useLoad(useCallback(() => api<T>(path), [path]));
}

export type List<T> = {
  /** Null until the first page is here. */
  items: T[] | null;
  failed: boolean;
  hasMore: boolean;
  more: () => Promise<void>;
  reload: () => Promise<void>;
};

/** A list in pages. more() adds the next one, and reload() starts again from the first. */
export function useList<T>(path: string): List<T> {
  const load = useCallback(() => api<Page<T>>(path), [path]);
  const { data, failed, reload } = useLoad(load);
  const [later, setLater] = useState<{ after: Page<T> | null; pages: Page<T>[] }>({
    after: null,
    pages: [],
  });
  // Pages that were added belong to the first page they followed, not to a newer one.
  const pages = data === null ? [] : [data, ...(later.after === data ? later.pages : [])];
  const cursor = pages.at(-1)?.nextCursor ?? null;
  return {
    items: data === null ? null : pages.flatMap((page) => page.items),
    failed,
    hasMore: cursor !== null,
    reload,
    async more() {
      if (cursor === null) return;
      const join = path.includes('?') ? '&' : '?';
      const next = await api<Page<T>>(`${path}${join}cursor=${encodeURIComponent(cursor)}`);
      setLater({ after: data, pages: [...pages.slice(1), next] });
    },
  };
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
