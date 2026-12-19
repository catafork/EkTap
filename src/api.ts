import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError, ErrorCode, Page } from '../shared/api';
import { supabase } from './auth/supabase';
import { useLang } from './i18n/lang';
import type { Lang } from './i18n/lang';

/** A problem whose message can be shown to a person: the server's own words, or a page's. */
export class ShownError extends Error {
  readonly code: ErrorCode | undefined;

  constructor(message: string, code?: ErrorCode) {
    super(message);
    this.code = code;
  }
}

/** The server answers in English. These are the refusals a passenger or an owner can meet. */
const IN_NEPALI: Partial<Record<ErrorCode, string>> = {
  SERVER_ERROR: 'सर्भरमा समस्या आयो। फेरि प्रयास गर्नुहोस्।',
  NOT_SIGNED_IN: 'पहिले साइन इन गर्नुहोस्।',
  WRONG_ROLE: 'तपाईंको खाताबाट यो काम गर्न मिल्दैन।',
  TOO_LARGE: 'एकै पटक पठाउन यो धेरै ठूलो भयो।',
  TOO_MANY_TRIES: 'धेरै पटक प्रयास भयो। १५ मिनेटपछि फेरि प्रयास गर्नुहोस्।',
  INVALID_CARD_ID: 'कार्ड नम्बर मिलेन। कार्डमा भएको पूरा नम्बर लेख्नुहोस्।',
  INVALID_AMOUNT: 'यो रकम मिल्दैन। अर्को रकम लेख्नुहोस्।',
  BALANCE_CAP_EXCEEDED: 'कार्डमा यति रकम अटाउँदैन। कम रकम लेख्नुहोस्।',
  CARD_BLOCKED: 'यो कार्ड ब्लक छ, त्यसैले यसमा रकम थप्न मिल्दैन।',
  CARD_TAKEN: 'यो कार्ड पहिलेदेखि प्रयोगमा छ। EkTap सँग यसको लिङ्क कोड माग्नुहोस्।',
  UNKNOWN_CARD: 'यो कार्ड दर्ता भएको छैन।',
  UNKNOWN_CARD_OR_CODE: 'कार्ड र कोड मिलेन, वा कोड पुरानो भयो। नयाँ कोड माग्नुहोस्।',
  PROVIDER_NOT_AVAILABLE: 'यो तरिकाबाट अहिले भुक्तानी गर्न मिल्दैन।',
  PROVIDER_UNREACHABLE: 'भुक्तानी सेवाले जवाफ दिएन। एकछिनपछि फेरि प्रयास गर्नुहोस्।',
  INVALID_PHOTO: 'यो फोटो मिलेन। अर्को फोटो छान्नुहोस्।',
  PHOTOS_NOT_AVAILABLE: 'अहिले फोटो राख्न सकिएन। एकछिनपछि फेरि प्रयास गर्नुहोस्।',
  ALREADY_APPLIED: 'यो कार्डका लागि पहिले नै आवेदन दिइसकेको छ।',
  PLATE_TAKEN: 'यो नम्बर प्लेटको गाडी पहिले नै छ।',
  VEHICLE_RETIRED: 'यो गाडी हटाइसकिएको छ। चलाउन फेरि थप्नुहोस्।',
  DRIVER_DISABLED: 'यो चालकलाई बन्द गरिएको छ, त्यसैले कोडले काम गर्दैन।',
};

/** What to show a person when a call failed. */
export function errorText(error: unknown, lang: Lang = 'en'): string {
  if (!(error instanceof ShownError)) {
    return lang === 'ne'
      ? 'सर्भरसँग सम्पर्क हुन सकेन। इन्टरनेट जाँच्नुहोस्।'
      : 'Could not reach the server. Check your connection.';
  }
  return (lang === 'ne' && error.code && IN_NEPALI[error.code]) || error.message;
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
    throw new ShownError(refusal.message ?? 'Something went wrong. Try again.', refusal.error ?? 'SERVER_ERROR');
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

/** What became of something a person did. */
export type Result = { ok: boolean; text: string };

/** Runs one change, reloads the page's data when it succeeds, and says how it went. */
export function useAction(reload?: () => Promise<void>) {
  const lang = useLang();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  async function run(action: () => Promise<unknown>, done = ''): Promise<boolean> {
    setBusy(true);
    setResult(null);
    try {
      await action();
      await reload?.();
      if (done !== '') setResult({ ok: true, text: done });
      return true;
    } catch (error) {
      setResult({ ok: false, text: errorText(error, lang) });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, result, run };
}
