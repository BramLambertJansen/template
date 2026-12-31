import { cva } from 'class-variance-authority';

// Recipe (framework §7): a base with 44 px and focus ring, and a variant map that an app can derive in src/web/ui.
// A new variant gets a row in the contrast test (test/ui/contrast.test.ts).
export const buttonBase =
  'inline-flex min-h-control items-center justify-center gap-2 rounded-button px-button-x text-base font-button case-button ' +
  // A long label wraps when it does not fit, also with large text on a phone (spec screen-check).
  // `anywhere` only with large text on a phone: it lowers the smallest width to one letter, so elsewhere a button next
  // to text would break its label. `break-word` alone does not break the text of a flex box.
  'py-1 text-center large-text:wrap-anywhere ' +
  'transition-button motion-safe:active:press-button focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background [&_svg]:size-4 [&_svg]:shrink-0 ' +
  // Disabled and busy (aria-disabled): one flat look for every variant, without hover, press or lowered opacity. The
  // inset line sets it apart from `secondary` without a change in size, and replaces the shadow.
  'disabled:pointer-events-none disabled:border-transparent disabled:bg-secondary disabled:bg-none ' +
  'disabled:text-muted-foreground disabled:inset-ring disabled:inset-ring-input ' +
  'aria-disabled:border-transparent aria-disabled:bg-secondary aria-disabled:bg-none ' +
  'aria-disabled:text-muted-foreground aria-disabled:inset-ring aria-disabled:inset-ring-input aria-disabled:active:scale-100';

export const buttonVariantMap = {
  variant: {
    primary: 'bg-primary bg-button-image text-primary-foreground shadow-button hover:bg-primary/90 hover:bg-none',
    secondary: 'bg-secondary text-secondary-foreground hover:bg-accent hover:text-accent-foreground',
    outline: 'border-button border-input bg-transparent text-foreground hover:bg-accent hover:text-accent-foreground',
    ghost: 'bg-transparent text-foreground hover:bg-accent hover:text-accent-foreground',
    destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
  },
  size: {
    md: '',
    icon: 'min-w-control px-0 motion-safe:active:press-button-icon',
  },
} as const;

export const buttonVariants = cva(buttonBase, {
  variants: buttonVariantMap,
  defaultVariants: { variant: 'primary', size: 'md' },
});
