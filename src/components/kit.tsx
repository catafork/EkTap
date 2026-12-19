/** The pieces every page is made of, so that they all look and behave alike. DESIGN.md has the rules. */

import { useLayoutEffect, useRef, useState } from 'react';
import type { ComponentProps, FormEvent, ReactNode } from 'react';
import { Dialog, RadioGroup } from 'radix-ui';
import { ArrowLeft, Check, Loader2, SlidersHorizontal, TriangleAlert, X } from 'lucide-react';
import { Link } from 'react-router';
import { errorText, useAction } from '@/api';
import type { List, Result } from '@/api';
import { Button } from '@/components/Button';
import { useLocale } from '@/i18n/lang';
import { cn } from '@/lib/utils';

// ---- Page ----

/** The page's name on a number plate, with what can be done here next to it. */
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
    <header>
      <title>{`${title} · EkTap`}</title>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="sign lettering-title max-w-full px-5 py-3.5 text-balance break-words sm:px-6 ne:py-2">
          {title}
        </h1>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <p className="mt-3 max-w-2xl text-muted-foreground">{children}</p>}
    </header>
  );
}

/** The one figure a page is about, as large as a bus's number. */
export function Board({
  label,
  value,
  children,
}: {
  label: ReactNode;
  value: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="sign px-6 py-6 sm:px-8 sm:py-7">
      <p className="font-medium text-muted-foreground">{label}</p>
      <p className="lettering-figure mt-1.5 break-words">{value}</p>
      {children && <div className="mt-3 space-y-1 text-muted-foreground">{children}</div>}
    </section>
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
            {title && <h2 className="text-xl font-bold">{title}</h2>}
            {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="rounded-2xl bg-card p-4 text-card-foreground sm:p-5">{children}</div>
    </section>
  );
}

/** Figures that belong together, side by side on one sheet. */
export function Stats({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 rounded-2xl bg-card p-4 sm:p-5 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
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
      <dd className="mt-0.5 font-display text-xl font-bold tabular-nums">{value}</dd>
      {note && <dd className="text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

const TONES = {
  neutral: 'bg-muted text-muted-foreground',
  info: 'bg-foreground text-background',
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
        'inline-flex h-6 items-center gap-1 rounded-md text-xs font-semibold whitespace-nowrap',
        TONES[tone],
        tone !== 'good' && 'px-2',
      )}
    >
      {tone === 'good' && <Check className="size-3.5" />}
      {children}
    </span>
  );
}

/** Something to know before going on. Give `isLive={false}` inside an area that is announced already. */
export function Notice({
  tone = 'info',
  isLive = true,
  children,
}: {
  tone?: Tone;
  isLive?: boolean;
  children: ReactNode;
}) {
  const needsLook = tone === 'bad' || tone === 'warning';
  return (
    <div
      role={isLive ? (tone === 'bad' ? 'alert' : 'status') : undefined}
      className={cn(
        'flex gap-2.5 rounded-xl px-4 py-3 text-sm',
        needsLook ? TONES[tone] : 'bg-secondary text-foreground',
        tone === 'bad' && 'font-medium',
      )}
    >
      {needsLook && <TriangleAlert className="mt-0.5 size-4 shrink-0" />}
      {tone === 'good' && <Check className="mt-0.5 size-4 shrink-0" />}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** How something a person did went: never the same look for a failure as for a success. */
export function Outcome({ result }: { result: Result | null }) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {result && (
        <div className="animate-fade">
          <Notice tone={result.ok ? 'good' : 'bad'} isLive={false}>
            {result.text}
          </Notice>
        </div>
      )}
    </div>
  );
}

/** A vehicle's number, as it is on the vehicle: white on black, like every public one in Nepal. */
export function Plate({ children }: { children: string }) {
  return (
    <span className="inline-block rounded-md bg-sign p-[2px] align-middle">
      <span className="block rounded-[2px] border border-white/75 px-1.5 font-display text-sm leading-5 font-bold whitespace-nowrap text-white">
        {children}
      </span>
    </span>
  );
}

/** A link in a table or beside a title, tall enough for a thumb. */
export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        'inline-flex min-h-11 items-center gap-1 font-semibold text-primary underline-offset-4 hover:underline md:min-h-7',
        className,
      )}
      {...props}
    />
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <TextLink to={to} className="text-sm">
      <ArrowLeft className="size-4" />
      {children}
    </TextLink>
  );
}

// ---- Waiting, failing, empty ----

export function Loading() {
  const { t } = useLocale();
  return (
    <div aria-label={t('Loading', 'लोड हुँदैछ')} role="status" className="space-y-6">
      <div className="h-14 w-56 animate-pulse rounded-2xl bg-secondary" />
      <div className="h-32 animate-pulse rounded-2xl bg-card" />
      <div className="h-72 animate-pulse rounded-2xl bg-card" />
    </div>
  );
}

/** Something that did not load. Say what, when the rest of the page is there. */
export function LoadFailed({ what, onRetry }: { what?: string; onRetry: () => void }) {
  const { t } = useLocale();
  return (
    <Notice tone="bad">
      {what ?? t('Could not load this.', 'यो लोड भएन।')}{' '}
      {t('Check your connection.', 'इन्टरनेट जाँच्नुहोस्।')}{' '}
      <button
        type="button"
        onClick={onRetry}
        className="-my-3 inline-flex min-h-11 items-center font-bold underline underline-offset-4"
      >
        {t('Try again', 'फेरि प्रयास गर्नुहोस्')}
      </button>
    </Notice>
  );
}

/** Why there is nothing here, and what to do about it. */
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-4 py-8 text-center text-muted-foreground">
      <p>{children}</p>
      {action}
    </div>
  );
}

export function NotFound() {
  const { t } = useLocale();
  return (
    <div className="space-y-6 py-4">
      <PageHeader title={t('Not found', 'फेला परेन')}>
        {t('There is no page at this address.', 'यो ठेगानामा कुनै पेज छैन।')}
      </PageHeader>
      <Button asChild size="lg">
        <Link to="/">{t('Go to the home page', 'गृहपृष्ठमा जानुहोस्')}</Link>
      </Button>
    </div>
  );
}

// ---- Tables ----

/**
 * A table, which turns into a list on a narrow screen: there each cell carries its heading.
 * `numeric` names the columns, from 0, that hold figures to compare. They line up on the right.
 */
export function Table({
  head,
  numeric = [],
  children,
}: {
  /** An empty heading is for a column of buttons. */
  head: string[];
  numeric?: number[];
  children: ReactNode;
}) {
  const { t } = useLocale();
  const body = useRef<HTMLTableSectionElement>(null);
  useLayoutEffect(() => {
    for (const row of body.current?.rows ?? []) {
      let column = 0;
      for (const cell of row.cells) {
        cell.dataset.label = head[column];
        cell.toggleAttribute('data-numeric', numeric.includes(column) && cell.colSpan === 1);
        column += cell.colSpan;
      }
    }
  });
  return (
    <div className="scroll-hint">
      <table className="stack w-full text-left text-sm">
        <thead>
          <tr className="border-b-2 border-foreground text-xs">
            {head.map((heading, index) => (
              <th
                key={index}
                scope="col"
                className={cn(
                  'pr-5 pb-2 font-semibold whitespace-nowrap last:pr-0',
                  numeric.includes(index) && 'text-right',
                )}
              >
                {heading || <span className="sr-only">{t('Actions', 'कार्यहरू')}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={body} className="[&>tr]:border-b [&>tr:last-child]:border-0">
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
  action,
  children,
}: {
  list: List<T>;
  empty: ReactNode;
  /** What to do when there is nothing yet. */
  action?: ReactNode;
  children: (items: T[]) => ReactNode;
}) {
  const { t } = useLocale();
  const { busy, result, run } = useAction();
  if (list.items === null) {
    return list.failed ? (
      <LoadFailed onRetry={() => void list.reload()} />
    ) : (
      <div
        className="h-40 animate-pulse rounded-xl bg-muted"
        role="status"
        aria-label={t('Loading', 'लोड हुँदैछ')}
      />
    );
  }
  if (list.items.length === 0) return <Empty action={action}>{empty}</Empty>;
  return (
    <>
      {children(list.items)}
      {list.hasMore && (
        <div className="mt-5 space-y-3 text-center">
          <Outcome result={result} />
          <Button variant="outline" disabled={busy} onClick={() => void run(list.more)}>
            {t('Show more', 'थप देखाउनुहोस्')}
          </Button>
        </div>
      )}
    </>
  );
}

// ---- Choosing ----

/** One of a few equal choices, all in view. The arrow keys move between them. */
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
    <RadioGroup.Root
      aria-label={label}
      value={value}
      onValueChange={(next) => onChange(next as T)}
      orientation="horizontal"
      className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-secondary p-1 [scrollbar-width:none]"
    >
      {options.map(([option, name]) => (
        <RadioGroup.Item
          key={option}
          value={option}
          className="h-9 shrink-0 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap text-muted-foreground transition-colors aria-checked:bg-primary aria-checked:text-primary-foreground md:h-8"
        >
          {name}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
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
      <span className="text-sm font-semibold">{label}</span>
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

/** The fields that narrow a list. On a phone they wait behind a button, so that the list comes first. */
export function Filters({
  inUse,
  className,
  children,
}: {
  /** How many are set. */
  inUse: number;
  /** The columns they stand in. */
  className: string;
  children: ReactNode;
}) {
  const { t, number } = useLocale();
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-5 space-y-3">
      <Button
        type="button"
        variant="secondary"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="w-full md:hidden"
      >
        <SlidersHorizontal />
        {t('Filters', 'फिल्टर')}
        {inUse > 0 && ` (${number(inUse)})`}
      </Button>
      <div className={cn('grid gap-3', className, !open && 'max-md:hidden')}>{children}</div>
    </div>
  );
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
  const { lang, t } = useLocale();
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
      setProblem(errorText(error, lang));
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
                {t('Cancel', 'रद्द गर्नुहोस्')}
              </Button>
            </Dialog.Close>
            <Button type="submit" size="lg" disabled={busy} variant={danger ? 'danger' : 'default'}>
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
  const { lang, t } = useLocale();
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 animate-fade bg-black/55 data-[state=closed]:animate-fade-out" />
      <Dialog.Content
        lang={lang}
        {...(description ? {} : { 'aria-describedby': undefined })}
        className="fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] animate-rise overflow-y-auto rounded-t-2xl bg-popover p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-popover-foreground data-[state=closed]:animate-sink md:inset-x-4 md:top-1/2 md:bottom-auto md:mx-auto md:max-w-lg md:-translate-y-1/2 md:rounded-2xl md:pb-6"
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
            aria-label={t('Close', 'बन्द गर्नुहोस्')}
            className="-mt-1.5 -mr-1.5 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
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
