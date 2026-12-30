import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';
import { assert } from '#core/shared/assert.ts';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { Form } from './form.tsx';
import type { FormErrorSummaryOptions } from './form-error-summary.tsx';
import { useUiTexts } from './ui-language.tsx';

// Multi-step form (spec stappenformulier): per step one Form with its own schema that the caller owns. All steps
// stay mounted (inactive ones with `hidden`), so values and focus are kept on "Vorige" and "Volgende".

export interface WizardStepConfig<Input extends FieldValues, Output> {
  readonly id: string;
  readonly title: string;
  readonly form: UseFormReturn<Input, unknown, Output>;
  readonly content: ReactNode;
  readonly errorSummary?: FormErrorSummaryOptions<Input> | undefined;
  // Error code from the server → field of this step, as with Form; only meaningful on the last step.
  readonly fieldForCode?: Readonly<Partial<Record<string, FieldPath<Input>>>> | undefined;
}

export interface WizardStepControls {
  readonly submitLabel: string;
  // The word for going back, from the texts of the provider: a step's render is a plain function and reads no hook.
  readonly previousLabel: string;
  readonly onSubmit: () => Promise<unknown>;
  // Absent on step 1.
  readonly onPrevious?: (() => void) | undefined;
}

// A step without generics, so steps with different schemas fit in one list; create it with `wizardStep`.
export interface WizardStep {
  readonly id: string;
  readonly title: string;
  readonly render: (controls: WizardStepControls) => ReactNode;
}

export interface WizardProps {
  // Accessible name of the progress list.
  readonly label: string;
  readonly steps: readonly WizardStep[];
  // Only after valid input on the last step; the caller reads the values from its own forms.
  readonly onSubmit: () => Promise<unknown>;
  readonly submitLabel?: string;
  // 4 is not possible: FormErrorSummary always renders an h3.
  readonly headingLevel?: 2 | 3;
}

// Fixes the generics per step; the form stays the caller's.
export function wizardStep<Input extends FieldValues, Output>(config: WizardStepConfig<Input, Output>): WizardStep {
  const { form, content, errorSummary, fieldForCode } = config;
  return {
    id: config.id,
    title: config.title,
    render: ({ submitLabel, previousLabel, onSubmit, onPrevious }) => (
      <Form
        form={form}
        onSubmit={onSubmit}
        submitLabel={submitLabel}
        {...(errorSummary === undefined ? {} : { errorSummary })}
        {...(fieldForCode === undefined ? {} : { fieldForCode })}
        secondaryAction={
          onPrevious === undefined ? null : (
            <Button
              variant="outline"
              disabled={form.formState.isSubmitting}
              onPointerDown={(event) => {
                // Like the submit button: blur validation must not move the button between press and release.
                if (event.button === 0) event.preventDefault();
              }}
              onClick={onPrevious}
            >
              {previousLabel}
            </Button>
          )
        }
      >
        {content}
      </Form>
    ),
  };
}

function useActiveStep(count: number) {
  const [active, setActive] = useState(0);
  const last = count - 1;
  // The caller shortened the list to below the active step: the last existing step becomes active, without focus.
  if (active > last) setActive(last);
  const current = Math.min(active, last);
  const focusRequested = useRef(false);
  const go = (index: number) => {
    focusRequested.current = true;
    setActive(index);
  };
  return { current, last, focusRequested, go };
}

function useHeadingFocus(current: number, focusRequested: { current: boolean }) {
  const headings = useRef(new Map<number, HTMLHeadingElement>());
  useEffect(() => {
    if (!focusRequested.current) return;
    focusRequested.current = false;
    // After a timer: a still scheduled focus of this step's error summary (earlier submit attempt) runs earlier
    // and then does not win over the step heading (AC-18).
    const timer = setTimeout(() => {
      headings.current.get(current)?.focus();
    }, 0);
    return () => {
      clearTimeout(timer);
    };
  }, [current, focusRequested]);
  return headings;
}

// AC-6: a second submit of the form during "Bezig…" (Enter or a script, bypassing the disabled button) shares the
// pending promise instead of calling onSubmit again; so the second round also does not turn `isSubmitting` off early.
function useSubmitOnce(onSubmit: () => Promise<unknown>) {
  const pending = useRef<Promise<unknown> | null>(null);
  return () => {
    pending.current ??= onSubmit().finally(() => {
      pending.current = null;
    });
    return pending.current;
  };
}

/** @purpose Guides through a long form in several steps, one at a time. Also: stepper, multi step, onboarding, next, previous. */
export function Wizard({ label, steps, onSubmit, submitLabel, headingLevel = 2 }: WizardProps) {
  const uiTexts = useUiTexts();
  const ids = steps.map((step) => step.id);
  assert(ids.length > 0, 'Wizard needs at least one step');
  assert(ids.every((id) => id !== '') && new Set(ids).size === ids.length, 'Wizard steps need unique non-empty ids');
  const base = useId();
  const { current, last, focusRequested, go } = useActiveStep(steps.length);
  const headings = useHeadingFocus(current, focusRequested);
  const submitOnce = useSubmitOnce(onSubmit);
  const listId = `${base}-list`;
  const headingId = (id: string) => `${base}-heading-${encodeURIComponent(id)}`;
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ol id={listId} aria-label={label} className="flex min-w-0 flex-wrap gap-x-4 gap-y-2 text-sm">
        {steps.map((step, index) => (
          <li
            key={step.id}
            aria-current={index === current ? 'step' : undefined}
            className={cn(
              'flex min-w-0 max-w-full items-center gap-2 break-words',
              index === current ? 'font-semibold text-foreground' : 'text-muted-foreground',
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                'flex size-6 shrink-0 items-center justify-center rounded-full border',
                index === current && 'border-foreground',
              )}
            >
              {index + 1}
            </span>
            <span className="min-w-0">{step.title}</span>
          </li>
        ))}
      </ol>
      {steps.map((step, index) => (
        <section key={step.id} aria-labelledby={headingId(step.id)} hidden={index !== current} className="min-w-0">
          <div className="flex flex-col gap-4">
            <Heading
              id={headingId(step.id)}
              tabIndex={-1}
              aria-describedby={listId}
              ref={(element: HTMLHeadingElement | null) => {
                if (element === null) headings.current.delete(index);
                else headings.current.set(index, element);
              }}
              className={cn(
                'font-semibold break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                headingLevel === 2 ? 'text-xl' : 'text-lg',
              )}
            >
              {uiTexts.wizardStepHeading(index + 1, steps.length, step.title)}
            </Heading>
            {step.render({
              submitLabel: index === last ? (submitLabel ?? uiTexts.wizardSubmit) : uiTexts.wizardNext,
              previousLabel: uiTexts.wizardPrevious,
              onSubmit:
                index === last
                  ? submitOnce
                  : () => {
                      go(index + 1);
                      return Promise.resolve();
                    },
              onPrevious:
                index === 0
                  ? undefined
                  : () => {
                      go(index - 1);
                    },
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
