import { CalendarDays } from 'lucide-react';
import { useId, useImperativeHandle, useRef, useState, type ComponentProps } from 'react';
import { assert } from '#core/shared/assert.ts';
import { Button } from './button.tsx';
import { cn } from './cn.ts';
import { Input } from './input.tsx';
import { useUiTexts } from './ui-language.tsx';

export type DateInputProps = Omit<ComponentProps<'input'>, 'type'> & {
  readonly pickerLabel?: string;
};

function openPicker(input: HTMLInputElement | null) {
  if (input === null) return false;
  input.focus();
  try {
    if (typeof input.showPicker !== 'function') return false;
    input.showPicker();
    return true;
  } catch {
    // Keep native date input usable when the browser cannot open the calendar.
    input.focus();
    return false;
  }
}

// A calendar date stays YYYY-MM-DD (or empty); no Date, time zone or custom calendar.
/** @purpose Field for a calendar day with a picker, without a time. Also: date picker, calendar, deadline, birthday. */
export function DateInput({ id, ref, className, disabled, readOnly, pickerLabel, ...props }: DateInputProps) {
  const uiTexts = useUiTexts();
  const picker = pickerLabel ?? uiTexts.openCalendar;
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const input = useRef<HTMLInputElement>(null);
  const [nativeOnly, setNativeOnly] = useState(false);
  const canOpen =
    !nativeOnly &&
    typeof HTMLInputElement !== 'undefined' &&
    typeof HTMLInputElement.prototype.showPicker === 'function';
  useImperativeHandle(ref, () => {
    assert(input.current !== null, 'DateInput input must be mounted');
    return input.current;
  });
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Input
        {...props}
        id={inputId}
        ref={input}
        type="date"
        disabled={disabled}
        readOnly={readOnly}
        className={cn(
          'h-control min-w-0 flex-1',
          canOpen && '[&::-webkit-calendar-picker-indicator]:hidden',
          className,
        )}
      />
      {canOpen ? (
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-control shrink-0"
          disabled={disabled || readOnly}
          aria-label={picker}
          title={picker}
          aria-controls={inputId}
          onClick={() => {
            if (!openPicker(input.current)) setNativeOnly(true);
          }}
        >
          <CalendarDays aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}
