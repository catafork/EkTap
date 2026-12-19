import { useLocale } from '@/i18n/lang';

/** The longest ride that still makes the line longer. Most are well under it. */
const FULL_LINE_METRES = 25_000;

/**
 * A ride drawn as its stretch of road: a dot where the rider tapped on, a ring where
 * they tapped off, and the line as long as the ride. Without a tap-off the end is open.
 */
export function RideLine({ metres }: { metres: number | null }) {
  const { distance } = useLocale();
  const share = metres === null ? 1 : Math.min(1, Math.max(0.06, metres / FULL_LINE_METRES));
  return (
    <span className="inline-flex items-center gap-3">
      <svg viewBox="0 0 100 12" className="h-3 w-25 shrink-0 overflow-visible" aria-hidden="true">
        <line x1="5" y1="6" x2="95" y2="6" className="stroke-border" strokeWidth="2" strokeLinecap="round" />
        {metres === null ? (
          <line
            x1="5"
            y1="6"
            x2="95"
            y2="6"
            className="stroke-foreground"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="1 7"
          />
        ) : (
          <>
            <line
              x1="5"
              y1="6"
              x2={5 + 90 * share}
              y2="6"
              className="stroke-foreground"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <circle cx={5 + 90 * share} cy="6" r="4" className="fill-card stroke-foreground" strokeWidth="3" />
          </>
        )}
        <circle cx="5" cy="6" r="4.5" className="fill-foreground" />
      </svg>
      <span className="tabular-nums">{distance(metres)}</span>
    </span>
  );
}
