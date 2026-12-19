/** Tailwind class names shared by every page, so buttons, cards and fields look the same everywhere. */

const button =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-6 text-sm font-medium transition ' +
  'disabled:cursor-not-allowed disabled:opacity-40';

export const filledButton = `${button} bg-primary text-on-primary shadow-sm hover:shadow-md hover:brightness-110`;
export const tonalButton = `${button} bg-primary-container text-on-primary-container hover:brightness-95`;
export const outlinedButton = `${button} border border-outline text-primary hover:bg-primary/8`;

/** A rounded panel with no colour of its own, for panels that bring their own. */
export const panel = 'rounded-3xl p-6';
export const card = `${panel} bg-surface shadow-sm ring-1 ring-outline-variant/60`;

const fieldBase =
  'w-full rounded-lg border border-outline bg-transparent px-4 text-base text-on-surface ' +
  'placeholder:text-on-surface-variant focus:border-2 focus:border-primary focus:outline-none';
export const field = `${fieldBase} h-14`;
/** The same field at button height, for a field and a button on one line. */
export const compactField = `${fieldBase} h-10`;

export const pageTitle = 'text-3xl font-normal tracking-tight sm:text-4xl';
