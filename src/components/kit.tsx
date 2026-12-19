/** The pieces every page is made of, so that they all look and behave alike. */

import { useEffect, useRef, useState } from 'react';
import type { ComponentProps, FormEvent, ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { Check, Loader2, TriangleAlert, X } from 'lucide-react';
import { errorText } from '@/api';
import type { List } from '@/api';
import { Button } from '@/components/Button';
import { useLang } from '@/i18n/lang';
import { cn } from '@/lib/utils';

// ---- Page ----

export function PageHeader({
  title,
  children,
  actions,
}: {
  title: string;
  /** One sentence on what the page is for. */
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <title>{`${title} · EkTap`}</title>
      <div className="max-w-2xl">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        {children && <p className="mt-1 text-muted-foreground">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A group of related things on a sheet of its own. Its title sits above it. */
export function Panel({
  title,
  hint,
  actions,
  className,
  children,
}: {
  title?: string;
  hint?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn('min-w-0', className)}>
      {(title !== undefined || actions) && (
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            {title && <h2 className="text-lg font-semibold">{title}</h2>}
            {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="rounded-2xl bg-card p-5 text-card-foreground">{children}</div>
    </section>
  );
}

/** Figures that belong together, side by side on one sheet. */
export function Stats({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 rounded-2xl bg-card p-5 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
      {children}
    </dl>
  );
}

export function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-display text-xl font-semibold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

const TONES = {
  neutral: 'bg-muted text-muted-foreground',
  info: 'bg-accent text-accent-foreground',
  good: 'text-muted-foreground',
  warning: 'bg-warning text-warning-foreground',
  bad: 'bg-destructive/10 text-destructive',
};
export type Tone = keyof typeof TONES;

/** What is fine is only a tick in plain grey: colour is for what needs someone. */
export function Tag({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1 rounded-full text-xs font-medium whitespace-nowrap',
        TONES[tone],
        tone !== 'good' && 'px-2.5',
      )}
    >
      {tone === 'good' && <Check className="size-3.5" />}
      {children}
    </span>
  );
}

export function Notice({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  const needsLook = tone === 'bad' || tone === 'warning';
  return (
    <div
      role={tone === 'bad' ? 'alert' : 'status'}
      className={cn(
        'flex gap-2.5 rounded-xl px-4 py-3 text-sm',
        TONES[tone === 'good' ? 'info' : tone],
      )}
    >
      {needsLook && <TriangleAlert className="mt-0.5 size-4 shrink-0" />}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A vehicle's number, as it is on the vehicle: white on black, like every public one in Nepal. */
export function Plate({ children }: { children: string }) {
  return (
    <span className="inline-block rounded-[5px] bg-[#111] p-[2px] align-middle dark:bg-black">
      <span className="block rounded-[3px] border border-white/70 px-1.5 font-display text-sm leading-5 font-semibold whitespace-nowrap text-white">
        {children}
      </span>
    </span>
  );
}

// ---- Waiting, failing, empty ----

export function Loading() {
  const ne = useLang() === 'ne';
  return (
    <div aria-label={ne ? 'लोड हुँदैछ' : 'Loading'} role="status" className="space-y-6">
      <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
      <div className="h-24 animate-pulse rounded-2xl bg-card" />
      <div className="h-72 animate-pulse rounded-2xl bg-card" />
    </div>
  );
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <Notice tone="bad">
      Could not load this. Check your connection.{' '}
      <button type="button" onClick={onRetry} className="font-semibold underline underline-offset-4">
        Try again
      </button>
    </Notice>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;
}

export function NotFound() {
  const ne = useLang() === 'ne';
  return (
    <PageHeader title={ne ? 'फेला परेन' : 'Not found'}>
      {ne ? 'यो ठेगानामा कुनै पेज छैन।' : 'There is no page at this address.'}
    </PageHeader>
  );
}

// ---- Tables ----

/** A table, which turns into a list on a narrow screen: there each cell carries its heading. */
export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  const body = useRef<HTMLTableSectionElement>(null);
  useEffect(() => {
    for (const row of body.current?.rows ?? []) {
      let column = 0;
      for (const cell of row.cells) {
        if (head[column]) cell.dataset.label = head[column];
        column += cell.colSpan;
      }
    }
  });
  return (
    <div className="overflow-x-auto">
      <table className="stack w-full text-left text-sm">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            {head.map((heading, index) => (
              <th key={index} scope="col" className="pr-5 pb-2 font-medium whitespace-nowrap last:pr-0">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody
          ref={body}
          className="[&>tr]:border-b [&>tr:last-child]:border-0"
        >
          {children}
        </tbody>
      </table>
    </div>
  );
}

export function Cell({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('py-3 pr-5 align-middle last:pr-0', className)} {...props} />;
}

/** A list that comes in pages: its rows, or why there are none, and a button for more. */
export function ListBody<T>({
  list,
  empty,
  children,
}: {
  list: List<T>;
  empty: ReactNode;
  children: (items: T[]) => ReactNode;
}) {
  if (list.items === null) {
    return list.failed ? (
      <LoadFailed onRetry={() => void list.reload()} />
    ) : (
      <div className="h-40 animate-pulse rounded-xl bg-muted" role="status" aria-label="Loading" />
    );
  }
  if (list.items.length === 0) return <Empty>{empty}</Empty>;
  return (
    <>
      {children(list.items)}
      {list.hasMore && (
        <div className="mt-5 text-center">
          <Button variant="outline" onClick={() => void list.more()}>
            Show more
          </Button>
        </div>
      )}
    </>
  );
}

// ---- Choosing ----

/** One of a few equal choices, all in view. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-full bg-secondary p-1 [scrollbar-width:none]"
    >
      {options.map(([option, name]) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === value}
          onClick={() => onChange(option)}
          className="h-9 shrink-0 rounded-full px-4 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors aria-checked:bg-card aria-checked:text-foreground aria-checked:shadow-sm md:h-8"
        >
          {name}
        </button>
      ))}
    </div>
  );
}

// ---- Forms ----

const FIELD =
  'h-11 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-base text-foreground placeholder:text-muted-foreground md:h-10 md:text-sm';

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function TextInput({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(FIELD, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(FIELD, 'pr-8', className)} {...props} />;
}

/**
 * A button that asks for something in a window and then does one thing. The window
 * stays open and says why when the server refuses.
 */
export function ActionDialog({
  trigger,
  title,
  description,
  submit,
  danger = false,
  onSubmit,
  children,
}: {
  trigger: ReactNode;
  title: string;
  description?: ReactNode;
  /** What the button that does it says. */
  submit: string;
  danger?: boolean;
  onSubmit: (form: FormData) => Promise<unknown>;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    try {
      await onSubmit(new FormData(event.currentTarget));
      setOpen(false);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setProblem('');
      }}
    >
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <DialogWindow title={title} description={description}>
        <form onSubmit={run} className="space-y-4">
          {children}
          {problem !== '' && <Notice tone="bad">{problem}</Notice>}
          <div className="flex justify-end gap-2 pt-2 max-md:[&>button]:flex-1">
            <Dialog.Close asChild>
              <Button type="button" variant="secondary" size="lg">
                Cancel
              </Button>
            </Dialog.Close>
            <Button
              type="submit"
              size="lg"
              disabled={busy}
              className={danger ? 'bg-destructive text-white hover:bg-destructive/90 dark:text-black' : ''}
            >
              {busy && <Loader2 className="animate-spin" />}
              {submit}
            </Button>
          </div>
        </form>
      </DialogWindow>
    </Dialog.Root>
  );
}

/** The window itself: a sheet from the bottom on a phone, in the middle on a wide screen. */
export function DialogWindow({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 animate-fade bg-black/45" />
      <Dialog.Content
        {...(description ? {} : { 'aria-describedby': undefined })}
        className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] animate-rise overflow-y-auto rounded-t-[1.75rem] bg-popover p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-popover-foreground md:inset-x-4 md:top-1/2 md:bottom-auto md:mx-auto md:max-w-lg md:-translate-y-1/2 md:rounded-[1.75rem] md:pb-6"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <Dialog.Title className="text-xl font-bold">{title}</Dialog.Title>
            {description && (
              <Dialog.Description className="mt-1 text-sm text-muted-foreground">
                {description}
              </Dialog.Description>
            )}
          </div>
          <Dialog.Close
            aria-label="Close"
            className="-mt-1.5 -mr-1.5 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
          >
            <X className="size-5" />
          </Dialog.Close>
        </div>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  );
}

/** The text of one field of a submitted form. */
export function textOf(form: FormData, name: string): string {
  return String(form.get(name) ?? '').trim();
}
