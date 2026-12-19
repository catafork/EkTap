import { Languages } from 'lucide-react';
import { applyLang, useLang, type Lang } from '@/i18n/lang';
import { cn } from '@/lib/utils';

export function LanguageToggle({ className }: { className?: string }) {
  const lang = useLang();
  const isNe = lang === 'ne';
  const next: Lang = isNe ? 'en' : 'ne';
  const ariaLabel = isNe ? 'Switch to English' : 'नेपाली भाषामा हेर्नुहोस्';

  return (
    <button
      type="button"
      onClick={() => applyLang(next)}
      aria-label={ariaLabel}
      aria-pressed={isNe}
      title={ariaLabel}
      lang={isNe ? 'en' : 'ne'}
      className={cn(
        'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold whitespace-nowrap text-foreground transition hover:bg-secondary active:scale-[0.96] md:h-9',
        className,
      )}
    >
      <Languages className="size-4 shrink-0" />
      <span>{isNe ? 'EN' : 'नेपाली'}</span>
    </button>
  );
}
