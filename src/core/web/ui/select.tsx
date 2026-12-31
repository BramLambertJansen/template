import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from './cn.ts';
import { fieldFrame, inputBase } from './input.tsx';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

// Native <select>: keyboard, screen reader and mobile work as the user expects; the same border and focus ring as
// Input. The open list has the look of the app where the browser can (utility select-list).
/** @purpose Native dropdown to pick one option from a short list. Also: choice, picker, dropdown field. */
export function Select({
  options,
  className,
  onBlur,
  ...props
}: ComponentProps<'select'> & { readonly options: readonly SelectOption[] }) {
  return (
    <div className={fieldFrame}>
      <select
        className={cn(inputBase, 'select-list min-w-0 pe-10', className)}
        onBlur={(event) => {
          // In the open list the focus is on an option: the select is left only when it goes outside both.
          if (!event.currentTarget.contains(event.relatedTarget)) onBlur?.(event);
        }}
        {...props}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}
