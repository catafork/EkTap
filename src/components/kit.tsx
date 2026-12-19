/** The pieces every signed-in page is made of, so that they all look and behave alike. */

import { useState } from 'react';
import type { ComponentProps, FormEvent, ReactNode } from 'react';
import { Dialog } from 'radix-ui';
import { Loader2, X } from 'lucide-react';
import { errorText } from '@/api';
import type { List } from '@/api';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { compactField } from '@/ui';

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
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
        {children && <p className="mt-1.5 text-muted-foreground">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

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
    <section
      className={cn('min-w-0 rounded-2xl border bg-card text-card-foreground shadow-xs', className)}
    >
      {(title !== undefined || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
          <div>
            {title && <h2 className="font-semibold">{title}</h2>}
            {hint && <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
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
    <div className="rounded-2xl border bg-card p-5 shadow-xs">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

const TONES = {
  neutral: 'bg-muted text-muted-foreground',
  info: 'bg-accent text-accent-foreground',
  good: 'bg-success/12 text-success',
  warning: 'bg-warning text-warning-foreground',
  bad: 'bg-destructive/10 text-destructive',
};
export type Tone = keyof typeof TONES;

export function Tag({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex h-5.5 items-center gap-1 rounded-full px-2 text-xs font-medium whitespace-nowrap',
        TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

export function Notice({ tone = 'info', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div
      role={tone === 'bad' ? 'alert' : 'status'}
      className={cn('rounded-xl px-4 py-3 text-sm', TONES[tone])}
    >
      {children}
    </div>
  );
}

// ---- Waiting, failing, empty ----

export function Loading() {
  return (
    <div aria-label="Loading" role="status" className="space-y-4">
      <div className="h-8 w-56 animate-pulse rounded-lg bg-muted" />
      <div className="h-28 animate-pulse rounded-2xl bg-muted" />
      <div className="h-64 animate-pulse rounded-2xl bg-muted" />
    </div>
  );
}

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <Notice tone="bad">
      Could not load this. Check your connection.{' '}
      <button type="button" onClick={onRetry} className="font-medium underline underline-offset-4">
        Try again
      </button>
    </Notice>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;
}

export function NotFound() {
  return <PageHeader title="Not found">There is no page at this address.</PageHeader>;
}

// ---- Tables ----

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="-mx-5 overflow-x-auto px-5">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b text-xs text-muted-foreground">
            {head.map((heading, index) => (
              <th key={index} scope="col" className="py-2 pr-4 font-medium whitespace-nowrap last:pr-0">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&>tr]:border-b [&>tr]:border-border/60 [&>tr:last-child]:border-0">
          {children}
        </tbody>
      </table>
    </div>
  );
}

export function Cell({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('py-3 pr-4 align-middle last:pr-0', className)} {...props} />;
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
        <div className="mt-4 text-center">
          <Button variant="outline" size="lg" onClick={() => void list.more()}>
            Show more
          </Button>
        </div>
      )}
    </>
  );
}

// ---- Forms ----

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
  return <input className={cn(compactField, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(compactField, 'pr-8', className)} {...props} />;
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
          <div className="flex justify-end gap-2 pt-1">
            <Dialog.Close asChild>
              <Button type="button" variant="ghost" size="lg">
                Cancel
              </Button>
            </Dialog.Close>
            <Button type="submit" size="lg" variant={danger ? 'destructive' : 'default'} disabled={busy}>
              {busy && <Loader2 className="animate-spin" />}
              {submit}
            </Button>
          </div>
        </form>
      </DialogWindow>
    </Dialog.Root>
  );
}

/** The window itself, for a Dialog.Root that brings its own content. */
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
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-open:animate-in data-open:fade-in-0" />
      <Dialog.Content
        {...(description ? {} : { 'aria-describedby': undefined })}
        className="fixed inset-x-4 top-1/2 z-50 mx-auto max-h-[90dvh] max-w-lg -translate-y-1/2 overflow-y-auto rounded-2xl border bg-popover p-6 text-popover-foreground shadow-xl data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
            {description && (
              <Dialog.Description className="mt-1 text-sm text-muted-foreground">
                {description}
              </Dialog.Description>
            )}
          </div>
          <Dialog.Close aria-label="Close" className="rounded-md p-1 text-muted-foreground hover:bg-muted">
            <X className="size-4" />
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
