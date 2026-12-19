import { useCallback, useEffect, useState } from 'react';
import { supabase } from './auth/supabase';

/** A failed API call, with the error code the server sent, such as CARD_TAKEN. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** Call our API as the signed-in user and return the JSON it answers with. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(data.session === null ? {} : { Authorization: `Bearer ${data.session.access_token}` }),
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(response.status, body.error ?? `HTTP_${response.status}`);
  }
  return (await response.json()) as T;
}

/** POST a JSON body. */
export function post<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

/** Load one API path when the page opens; reload() fetches it again after a change. */
export function useApi<T>(path: string) {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({
    data: null,
    failed: false,
  });
  const reload = useCallback(() => {
    return api<T>(path).then(
      (data) => setState({ data, failed: false }),
      () => setState((previous) => ({ ...previous, failed: true })),
    );
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { ...state, reload };
}
