import { cva } from 'class-variance-authority';

// Recipe (framework §7): a base with 44 px and focus ring, and a variant map that an app can derive in src/web/ui.
// A new variant gets a row in the contrast test (test/ui/contrast.test.ts).
export const buttonBase =
  'inline-flex min-h-control items-center justify-center gap-2 rounded-button px-button-x text-sm font-button case-button ' +
  // A long label wraps when it does not fit, also with large text on a phone (spec screen-check).
  'shadow-button py-1 text-center ' +
  'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ' +
  'focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0';

export const buttonVariantMap = {
  variant: {
    primary: 'bg-primary bg-button-image text-primary-foreground hover:bg-primary/90 hover:bg-none',
    secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
    outline: 'border-button border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground',
    ghost: 'bg-background text-foreground hover:bg-accent hover:text-accent-foreground',
    destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
  },
  size: {
    md: '',
    icon: 'min-w-control px-0',
  },
} as const;

export const buttonVariants = cva(buttonBase, {
  variants: buttonVariantMap,
  defaultVariants: { variant: 'primary', size: 'md' },
});
