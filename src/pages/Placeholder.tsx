import { card, pageTitle } from '../ui';

/** A page whose feature is not built yet: its name, what it will do, and that it is coming. */
export function Placeholder({ title, purpose }: { title: string; purpose: string }) {
  return (
    <div className="space-y-6">
      <h1 className={pageTitle}>{title}</h1>
      <div className={`${card} flex flex-col items-start gap-3`}>
        <span className="rounded-lg bg-warning-container px-3 py-1 text-sm font-medium text-warning">
          Coming soon
        </span>
        <p className="max-w-2xl text-lg text-on-surface-variant">{purpose}</p>
      </div>
    </div>
  );
}
