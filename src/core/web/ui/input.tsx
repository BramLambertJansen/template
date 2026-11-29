import type { ComponentProps } from 'react';
import { cn } from './cn.ts';

// Rand met 3:1 contrast (--input), 44 px hoog, focusring; aria-invalid kleurt de rand (Form/FormField zet het).
export const inputBase =
  'flex min-h-control w-full rounded-control border-control border-input bg-control px-control-x text-base text-control ' +
  'placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 ' +
  'aria-[invalid=true]:border-destructive';

// Variant voor type="file" (spec bestandsopslag, OV-11): alleen de knop in het veld krijgt de stijl van een secundaire knop;
// focusring, rand en aria-invalid blijven die van het veld. Geen drag-and-drop.
export const inputFileButton =
  'items-center py-1 file:me-3 file:cursor-pointer file:rounded-control file:border-none file:bg-secondary ' +
  'file:px-control-x file:py-1 file:text-sm file:font-medium file:text-secondary-foreground';

export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return (
    <input type={type} className={cn(inputBase, type === 'file' ? inputFileButton : undefined, className)} {...props} />
  );
}
