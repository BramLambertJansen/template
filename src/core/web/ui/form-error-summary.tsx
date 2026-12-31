import { useEffect, useId, useRef } from 'react';
import { useFormState, type FieldPath, type FieldValues, type UseFormReturn } from 'react-hook-form';
import { Button } from './button.tsx';

export interface FormErrorSummaryOptions<Input extends FieldValues> {
  readonly title: string;
  readonly fields: readonly { readonly name: FieldPath<Input>; readonly label: string }[];
}

/** @purpose Lists all mistakes of a form above it, with a jump to each field. Also: validation errors, error list. */
export function FormErrorSummary<Input extends FieldValues, Output>({
  form,
  title,
  fields,
}: FormErrorSummaryOptions<Input> & { readonly form: UseFormReturn<Input, unknown, Output> }) {
  const state = useFormState({ control: form.control });
  const errors = fields.flatMap((field) => {
    const error = form.getFieldState(field.name, state).error;
    return error?.message === undefined ? [] : [{ ...field, message: error.message, type: error.type }];
  });
  const heading = useId();
  const summary = useRef<HTMLDivElement>(null);
  const handled = useRef({ submit: 0, serverErrors: '[]' });
  const hasErrors = errors.length > 0;
  const serverErrors = JSON.stringify(
    errors.filter((error) => error.type === 'server').map(({ name, message }) => [name, message]),
  );
  useEffect(() => {
    const newSubmit = handled.current.submit !== state.submitCount;
    const newServerErrors = serverErrors !== '[]' && handled.current.serverErrors !== serverErrors;
    handled.current = { submit: state.submitCount, serverErrors };
    if (state.submitCount === 0 || !hasErrors || (!newSubmit && !newServerErrors)) return;
    // RHF itself still schedules a field focus before submitCount changes. Our focus follows that timer, even if React
    // runs effects before the timers. Unmount or new input cancels the scheduled focus.
    const timer = setTimeout(() => {
      summary.current?.focus();
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [hasErrors, state.submitCount, serverErrors]);
  if (state.submitCount === 0 || errors.length === 0) return null;
  return (
    <div
      ref={summary}
      tabIndex={-1}
      aria-labelledby={heading}
      className="rounded-notice border border-destructive p-4 soft-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <h3 id={heading} className="font-semibold text-destructive">
        {title}
      </h3>
      <ul className="flex flex-col items-start gap-1">
        {errors.map((error) => (
          <li key={error.name} className="min-w-0 max-w-full">
            <Button
              variant="ghost"
              className="h-auto whitespace-normal text-start"
              onClick={() => {
                form.setFocus(error.name);
              }}
            >
              {error.label}: {error.message}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
