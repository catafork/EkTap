/** Class names shared by pages that are not yet built from shadcn components, so they match them. */
import { buttonVariants } from '@/components/ui/button';

export const filledButton = buttonVariants({ size: 'lg' });
export const tonalButton = buttonVariants({ variant: 'secondary', size: 'lg' });
export const outlinedButton = buttonVariants({ variant: 'outline', size: 'lg' });

/** A rounded panel with no colour of its own, for panels that bring their own. */
export const panel = 'rounded-2xl p-6';
export const card = `${panel} border bg-card text-card-foreground shadow-xs`;

const fieldBase =
  'w-full rounded-lg border border-input bg-transparent px-3 text-base shadow-xs transition ' +
  'placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 ' +
  'focus-visible:ring-ring/30 focus-visible:outline-none';
export const field = `${fieldBase} h-11`;
/** The same field at button height, for a field and a button on one line. */
export const compactField = `${fieldBase} h-10`;

export const pageTitle = 'text-3xl font-semibold tracking-tight sm:text-4xl';
