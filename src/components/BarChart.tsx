import { useState } from 'react';
import type { PointerEvent } from 'react';

/** How many of the bars have their name under them. */
const NAMED = 5;

/**
 * Bars of one measure over time. One bar is always chosen, the highest to begin with,
 * and its figure stands above the chart. Point, tap or use the arrow keys to choose another.
 * The same numbers are in a table for screen readers.
 */
export function BarChart({
  caption,
  bars,
  format,
}: {
  caption: string;
  bars: { key: string; label: string; value: number }[];
  format: (value: number) => string;
}) {
  const [chosenKey, setChosenKey] = useState('');
  const max = Math.max(...bars.map((bar) => bar.value), 0);
  const found = bars.findIndex((bar) => bar.key === chosenKey);
  const chosen = found === -1 ? bars.findIndex((bar) => bar.value === max) : found;
  const step = Math.ceil(bars.length / NAMED);

  function choose(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const index = Math.floor(((event.clientX - left) / width) * bars.length);
    setChosenKey(bars[Math.min(bars.length - 1, Math.max(0, index))].key);
  }

  if (bars.length === 0) return null;
  return (
    <figure>
      <p className="flex items-baseline gap-2">
        <span className="font-display text-2xl font-bold tabular-nums">
          {format(bars[chosen].value)}
        </span>
        <span className="text-sm text-muted-foreground">{bars[chosen].label}</span>
      </p>
      <div
        onPointerMove={choose}
        onPointerDown={choose}
        className="relative mt-3 flex h-40 cursor-pointer touch-pan-y items-end border-b border-foreground has-focus-visible:outline-3 has-focus-visible:outline-offset-4 has-focus-visible:outline-primary"
      >
        <input
          type="range"
          min={0}
          max={bars.length - 1}
          value={chosen}
          onChange={(event) => setChosenKey(bars[Number(event.target.value)].key)}
          aria-label={caption}
          aria-valuetext={`${bars[chosen].label}: ${format(bars[chosen].value)}`}
          className="pointer-events-none absolute inset-0 size-full opacity-0"
        />
        {bars.map((bar, index) => (
          <div key={bar.key} aria-hidden="true" className="flex h-full flex-1 items-end justify-center px-px">
            <div
              className={`w-full max-w-6 rounded-t-md transition-colors duration-100 ${
                index === chosen ? 'bg-primary' : 'bg-foreground/75'
              }`}
              style={{
                height: max === 0 ? 0 : `${(bar.value / max) * 100}%`,
                // A day with a little money must not look like a day with none.
                minHeight: bar.value > 0 ? 3 : 0,
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex text-xs text-muted-foreground" aria-hidden="true">
        {bars.map((bar, index) => (
          <span key={bar.key} className="relative h-5 flex-1">
            {index % step === 0 && (
              <span
                className={`absolute whitespace-nowrap ${index === 0 ? 'left-0' : 'left-1/2 -translate-x-1/2'}`}
              >
                {bar.label}
              </span>
            )}
          </span>
        ))}
      </div>
      <div className="sr-only">
        <table>
          <caption>{caption}</caption>
        <tbody>
          {bars.map((bar) => (
            <tr key={bar.key}>
              <th scope="row">{bar.label}</th>
              <td>{format(bar.value)}</td>
            </tr>
          ))}
        </tbody>
        </table>
      </div>
    </figure>
  );
}
