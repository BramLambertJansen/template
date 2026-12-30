import { cva } from 'class-variance-authority';
import { cn } from '#core/web/ui/cn.ts';

// Text sample per typography token for the catalogue (spec semantische-tokens, 3c): exactly text-{size} and
// font-{weight}, or font-mono. The text names the variant, so the catalogue is readable without extra explanation.
const typeSampleVariants = cva('text-foreground', {
  variants: {
    size: { sm: 'text-sm', base: 'text-base', lg: 'text-lg', xl: 'text-xl', '2xl': 'text-2xl' },
    weight: { normal: 'font-normal', medium: 'font-medium', semibold: 'font-semibold' },
    family: { sans: 'font-sans', mono: 'font-mono' },
  },
  defaultVariants: { size: 'base', weight: 'normal', family: 'sans' },
});

export interface TypeSampleProps {
  readonly size?: 'sm' | 'base' | 'lg' | 'xl' | '2xl';
  readonly weight?: 'normal' | 'medium' | 'semibold';
  readonly family?: 'sans' | 'mono';
}

/** @purpose Shows text in one size and weight of the theme as a sample. Also: font, typography, design system catalogue. */
export function TypeSample({ size = 'base', weight = 'normal', family = 'sans' }: TypeSampleProps) {
  const text = family === 'mono' ? `Code ${size}` : `Text ${size} · ${weight}`;
  return <p className={cn(typeSampleVariants({ size, weight, family }))}>{text}</p>;
}
