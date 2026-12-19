/** Bars of one measure over time, in one colour. The same numbers are in a table for screen readers. */
export function BarChart({
  caption,
  bars,
  format,
}: {
  caption: string;
  bars: { key: string; label: string; value: number }[];
  format: (value: number) => string;
}) {
  const max = Math.max(...bars.map((bar) => bar.value), 0);
  return (
    <figure>
      <div className="relative pt-6">
        {max > 0 && (
          <span className="absolute top-0 left-0 text-xs text-muted-foreground tabular-nums">
            {format(max)}
          </span>
        )}
        <div
          className="flex h-40 items-end gap-[2px] border-t border-b border-t-border/50"
          aria-hidden="true"
        >
          {bars.map((bar, index) => (
            <div key={bar.key} className="group relative flex h-full flex-1 items-end justify-center">
              <div
                className="w-full max-w-6 rounded-t-[4px] bg-chart-1 transition-opacity group-hover:opacity-75"
                style={{
                  height: max === 0 ? 0 : `${(bar.value / max) * 100}%`,
                  // A day with a little money must not look like a day with none.
                  minHeight: bar.value > 0 ? 3 : 0,
                }}
              />
              <div
                className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-lg bg-foreground px-2.5 py-1.5 text-xs whitespace-nowrap text-background shadow-lg group-hover:block ${
                  index < bars.length / 4 ? 'left-0' : index > (bars.length * 3) / 4 ? 'right-0' : ''
                }`}
              >
                {bar.label}: <span className="font-medium tabular-nums">{format(bar.value)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex justify-between text-xs text-muted-foreground" aria-hidden="true">
        <span>{bars[0]?.label}</span>
        <span>{bars.at(-1)?.label}</span>
      </div>
      <table className="sr-only">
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
    </figure>
  );
}
