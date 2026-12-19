/** Class names for the few plain elements that are not made of the components in src/components. */

export const card = 'rounded-2xl bg-card p-5 text-card-foreground';

const button =
  'inline-flex h-11 items-center justify-center rounded-full px-5 text-sm font-semibold transition ' +
  'active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45';
export const filledButton = `${button} bg-primary text-primary-foreground`;
export const outlinedButton = `${button} bg-accent text-accent-foreground`;

export const pageTitle = 'text-3xl font-bold tracking-tight';
