import { useContext } from 'react';
import { Languages } from 'lucide-react';
import { applyLang, OnlyLang, useLang, type Lang } from '@/i18n/lang';
import { cn } from '@/lib/utils';

export function LanguageToggle({ className }: { className?: string }) {
  const lang = useLang();
  const isTranslated = useContext(OnlyLang) === null;
  const isNe = lang === 'ne';
  const next: Lang = isNe ? 'en' : 'ne';
  const ariaLabel = isNe ? 'EN: switch to English' : 'नेपाली भाषामा हेर्नुहोस्';

  if (!isTranslated) return null;
  return (
    <button
      type="button"
      onClick={() => applyLang(next)}
      aria-label={ariaLabel}
      aria-pressed={isNe}
      title={ariaLabel}
      lang={isNe ? 'en' : 'ne'}
      className={cn(
        'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border bg-card px-3 text-xs font-bold whitespace-nowrap text-foreground transition hover:bg-secondary active:scale-[0.97] md:h-9',
        className,
      )}
    >
      <Languages className="size-4 shrink-0 max-sm:hidden" />
      <span>{isNe ? 'EN' : 'नेपाली'}</span>
    </button>
  );
}
