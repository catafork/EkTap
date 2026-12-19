import type { ComponentProps } from 'react';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';

const VARIANTS = {
  /** The one thing to do here. At most one or two in view. */
  default: 'bg-primary text-primary-foreground hover:bg-primary/88',
  secondary: 'bg-secondary text-foreground hover:bg-secondary/70',
  outline: 'bg-accent text-accent-foreground hover:bg-accent/70',
  ghost: 'text-accent-foreground hover:bg-accent dark:text-primary',
  destructive: 'bg-destructive/10 text-destructive hover:bg-destructive/18',
  /** The last step of something that cannot be undone. */
  danger: 'bg-destructive text-destructive-foreground hover:bg-destructive/88',
};

const SIZES = {
  default: 'h-11 px-3.5 text-sm md:h-9',
  lg: 'h-11 px-5 text-sm md:h-10',
  /** For the main button of a public page. */
  xl: 'h-13 px-7 text-base',
  icon: 'size-11 md:size-9',
};

export function Button({
  variant = 'default',
  size = 'default',
  asChild = false,
  className,
  ...props
}: ComponentProps<'button'> & {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  /** Give the look of a button to the one child, such as a link. */
  asChild?: boolean;
}) {
  const Tag = asChild ? Slot.Root : 'button';
  return (
    <Tag
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl font-bold whitespace-nowrap transition duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
}
