import { createContext, useContext, useEffect, useState } from 'react';
import { nepaliDigits, nepaliRupees } from '../../shared/nepali';
import { count, dateTime, dayOf, fullDate, km, lastDay, rupees, tierName } from '@/format';

export type Lang = 'en' | 'ne';

export const LANG_STORAGE_KEY = 'ektap.lang';

const listeners = new Set<(lang: Lang) => void>();

function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'ne';
}

export function getInitialLang(): Lang {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.lang;
    if (isLang(attr)) return attr;
  }
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (isLang(saved)) return saved;
    } catch {}
  }
  return 'en';
}

export function applyLang(lang: Lang, persist = true): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    document.documentElement.dataset.lang = lang;
  }
  if (persist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {}
  }
  for (const listener of listeners) listener(lang);
}

/** The one language of pages that are not translated, whatever the visitor chose. */
export const OnlyLang = createContext<Lang | null>(null);

export function useLang(): Lang {
  const only = useContext(OnlyLang);
  const [lang, setLang] = useState<Lang>(() => getInitialLang());

  useEffect(() => {
    const current = getInitialLang();
    if (typeof document !== 'undefined') {
      document.documentElement.lang = current;
      document.documentElement.dataset.lang = current;
    }
    setLang(current);
    listeners.add(setLang);

    const onStorage = (event: StorageEvent) => {
      if (event.key === LANG_STORAGE_KEY && isLang(event.newValue)) {
        applyLang(event.newValue, false);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(setLang);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return only ?? lang;
}

export function formatMoney(paisa: number, lang: Lang): string {
  if (lang === 'en') return rupees(paisa);
  if (paisa < 0) return `-${nepaliRupees(-paisa)}`;
  return nepaliRupees(paisa);
}

export function formatDistance(metres: number | null, lang: Lang): string {
  if (lang === 'en') return km(metres);
  if (metres === null) return '—';
  return `${nepaliDigits((metres / 1000).toFixed(1))} कि.मि.`;
}

export function formatNumber(value: number | string, lang: Lang): string {
  const text = String(value);
  return lang === 'ne' ? nepaliDigits(text) : text;
}

/** Words, money, numbers and dates in the language of the page. */
export function useLocale() {
  const lang = useLang();
  const t = (en: string, ne: string) => (lang === 'ne' ? ne : en);
  return {
    lang,
    t,
    money: (paisa: number) => formatMoney(paisa, lang),
    distance: (metres: number | null) => formatDistance(metres, lang),
    number: (value: number | string) => formatNumber(value, lang),
    /** "1 trip", "2 trips" or "२ यात्रा". Nepali nouns stay as they are after a number. */
    count: (number: number, one: string, ne: string) =>
      t(count(number, one), `${formatNumber(number, lang)} ${ne}`),
    dateTime: (iso: string) => dateTime(iso, lang),
    dayOf: (date: string) => dayOf(date, lang),
    fullDate: (iso: string) => fullDate(iso, lang),
    lastDay: (expiry: string) => lastDay(expiry, lang),
    tierName: (tier: string) => tierName(tier, lang),
  };
}
