import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useLang } from '@/i18n/lang';
import { cn } from '@/lib/utils';

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'ektap.theme';

const THEME_COLORS: Record<Theme, string> = {
  light: '#f2f5f3',
  dark: '#090e0c',
};

const listeners = new Set<(theme: Theme) => void>();

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

export function getInitialTheme(): Theme {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (isTheme(attr)) return attr;
  }
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (isTheme(saved)) return saved;
    } catch {}
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  }
  return 'light';
}

export function applyTheme(theme: Theme, persist = true): void {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_COLORS[theme]);
  }
  if (persist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {}
  }
  for (const listener of listeners) listener(theme);
}

export function ThemeToggle({ className }: { className?: string }) {
  const lang = useLang();
  const [theme, setTheme] = useState<Theme>(() => getInitialTheme());

  useEffect(() => {
    const current = getInitialTheme();
    applyTheme(current, false);
    setTheme(current);
    listeners.add(setTheme);

    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY && isTheme(event.newValue)) {
        applyTheme(event.newValue, false);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(setTheme);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const isDark = theme === 'dark';
  const next: Theme = isDark ? 'light' : 'dark';
  const label =
    lang === 'ne'
      ? isDark
        ? 'लाइट मोडमा बदल्नुहोस्'
        : 'डार्क मोडमा बदल्नुहोस्'
      : isDark
        ? 'Switch to light mode'
        : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={() => applyTheme(next)}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      className={cn(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground transition hover:bg-secondary active:scale-[0.96] md:size-9',
        className,
      )}
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}
