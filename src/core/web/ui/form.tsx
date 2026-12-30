import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
  useController,
  useForm,
  type DefaultValues,
  type FieldPath,
  type FieldPathByValue,
  type FieldValues,
  type UseFormReturn,
} from 'react-hook-form';
import type { z } from 'zod';
import { assert } from '#core/shared/assert.ts';
import { Button } from './button.tsx';
import { ErrorReference } from './error-reference.tsx';
import { useErrorText } from './error-texts.tsx';
import { Field } from './field.tsx';
import { FormErrorSummary, type FormErrorSummaryOptions } from './form-error-summary.tsx';
import { keepFieldFocus } from './keep-field-focus.ts';
import { useUiTexts } from './ui-language.tsx';

// Forms (framework §5): zodResolver on the shared schema, validate on blur and then while typing
// (mode onTouched), submit button off while submitting, server errors per field via setError. useForm only here.

export function useZodForm<Input extends FieldValues, Output extends FieldValues>(
  schema: z.ZodType<Output, Input>,
  defaultValues: DefaultValues<Input>,
): UseFormReturn<Input, unknown, Output> {
  return useForm<Input, unknown, Output>({ resolver: zodResolver(schema), defaultValues, mode: 'onTouched' });
}

function codeOf(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
}

interface FormProps<Input extends FieldValues, Output> {
  readonly form: UseFormReturn<Input, unknown, Output>;
  readonly onSubmit: (values: Output) => Promise<unknown>;
  readonly submitLabel: string;
  // Error code from the server → field (e.g. ALREADY_EXISTS → 'email'); any other code goes above the form.
  readonly fieldForCode?: Readonly<Partial<Record<string, FieldPath<Input>>>>;
  // A button next to the submit button, e.g. "Annuleren" in a dialog. Pressing it leaves the focus in the field.
  readonly secondaryAction?: ReactNode;
  readonly errorSummary?: FormErrorSummaryOptions<Input>;
  readonly children: ReactNode;
}

/** @purpose Wraps fields with a submit button, validation and server errors. Also: save, create or edit a record, data entry. */
export function Form<Input extends FieldValues, Output>(props: FormProps<Input, Output>) {
  const { form, onSubmit, submitLabel, fieldForCode, secondaryAction, errorSummary, children } = props;
  const errorText = useErrorText();
  const uiTexts = useUiTexts();
  // The error itself is kept for the reference (spec foutreferentie); the text always comes from useErrorText.
  const [formError, setFormError] = useState<{ readonly text: string; readonly error: unknown } | null>(null);
  const alert = useRef<HTMLParagraphElement>(null);

  // After an error the focus moves to the notice (spec accountbeheer, accessibility).
  useEffect(() => {
    if (formError !== null) alert.current?.focus();
  }, [formError]);

  const submit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (error) {
      const code = codeOf(error) ?? '';
      const field = fieldForCode !== undefined && Object.hasOwn(fieldForCode, code) ? fieldForCode[code] : undefined;
      if (field === undefined) setFormError({ text: errorText(error), error });
      else form.setError(field, { type: 'server', message: errorText(error) }, { shouldFocus: true });
    }
  });

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      {errorSummary === undefined ? null : <FormErrorSummary form={form} {...errorSummary} />}
      {formError === null ? null : (
        <p
          role="alert"
          tabIndex={-1}
          ref={alert}
          className="rounded-md border border-destructive px-3 py-2 text-sm font-medium text-destructive"
        >
          {formError.text}
        </p>
      )}
      {formError === null ? null : <ErrorReference error={formError.error} />}
      {children}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <div className="contents" onPointerDown={keepFieldFocus}>
          {secondaryAction}
        </div>
        <Button
          type="submit"
          disabled={form.formState.isSubmitting}
          onPointerDown={(event) => {
            // Blur validation can insert error text between pointerdown and click and move the button off the pointer.
            // Keep the field focused until the click actually submits; the error summary then handles the error focus.
            if (errorSummary !== undefined && event.button === 0) event.preventDefault();
          }}
        >
          {form.formState.isSubmitting ? uiTexts.busy : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export interface FieldProps {
  readonly id: string;
  readonly name: string;
  readonly value: string;
  readonly onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => void;
  readonly onBlur: () => void;
  readonly ref: (element: HTMLElement | null) => void;
  readonly 'aria-invalid': boolean;
  readonly 'aria-describedby': string | undefined;
}

interface FormFieldProps<Input extends FieldValues, Output> {
  readonly form: UseFormReturn<Input, unknown, Output>;
  readonly name: FieldPathByValue<Input, string>;
  readonly label: string;
  readonly description?: string;
  readonly children: (field: FieldProps) => ReactNode;
}

// Label above the field, help text and error below it (Field), linked via aria-describedby. The child is usually
// <Input {...field} />.
/** @purpose Connects a text control to a validated form, with label and error. Also: input row, controlled field. */
export function FormField<Input extends FieldValues, Output>(props: FormFieldProps<Input, Output>) {
  const { form, name, label, description, children } = props;
  const { field, fieldState } = useController({ control: form.control, name });
  const id = useId();
  const describedBy = [
    description === undefined ? null : `${id}-hulp`,
    fieldState.error === undefined ? null : `${id}-fout`,
  ].filter((part) => part !== null);
  const value: unknown = field.value;
  assert(typeof value === 'string', 'FormField requires a string default value');

  return (
    <Field id={id} label={label} description={description} error={fieldState.error?.message}>
      {children({
        id,
        name: field.name,
        value,
        onChange: field.onChange,
        onBlur: field.onBlur,
        ref: field.ref,
        'aria-invalid': fieldState.error !== undefined,
        'aria-describedby': describedBy.length === 0 ? undefined : describedBy.join(' '),
      })}
    </Field>
  );
}
