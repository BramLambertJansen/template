import type { ReactNode } from 'react';

interface FieldProps {
  readonly id: string;
  readonly label: string;
  readonly description?: string | undefined;
  readonly error?: string | undefined;
  readonly children: ReactNode;
}

// Label above the field, help text and error below it (framework §7). The ids match aria-describedby of FormField.
/** @purpose Wraps one form control with its label, help text and error message. Also: form row, label, validation. */
export function Field({ id, label, description, error, children }: FieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-base font-semibold text-foreground">
        {label}
      </label>
      {children}
      {description === undefined ? null : (
        <p id={`${id}-hulp`} className="text-sm text-muted-foreground">
          {description}
        </p>
      )}
      {error === undefined ? null : (
        <p id={`${id}-fout`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
