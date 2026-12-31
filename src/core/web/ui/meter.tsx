import { useId } from 'react';
import { assert } from '#core/shared/assert.ts';
import { cn } from './cn.ts';
import { kindFill, type Kind } from './kind.ts';

export interface MeterProps {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  // The value in words ("18 of 24"): shown, and what a screen reader says.
  readonly valueText: string;
  // The color of a kind, or primary.
  readonly tone?: Kind | 'primary';
}

// Above the maximum the bar is full and aria-valuenow is the maximum (role meter allows no more); the words stay real.
/** @purpose Bar that shows which share of a maximum is reached, with its value in words. Also: gauge, progress, capacity, stock level. */
export function Meter({ label, value, max, valueText, tone = 'primary' }: MeterProps) {
  assert(label.trim() !== '' && valueText.trim() !== '', 'Meter needs a label and the value in words');
  assert(Number.isFinite(max) && max > 0, 'Meter needs a maximum above 0');
  assert(Number.isFinite(value) && value >= 0, 'Meter needs a value of 0 or more');
  const labelId = useId();
  const shown = Math.min(value, max);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span id={labelId} className="min-w-0 text-sm font-medium break-words">
          {label}
        </span>
        <span className="text-sm text-muted-foreground tabular-nums">{valueText}</span>
      </div>
      <div
        role="meter"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={shown}
        aria-valuetext={valueText}
        className="h-meter overflow-hidden rounded-badge meter-track"
      >
        <div
          className={cn('h-full rounded-badge meter-fill', tone === 'primary' ? 'bg-primary' : kindFill[tone])}
          style={{ width: `${String((shown / max) * 100)}%` }}
        />
      </div>
    </div>
  );
}
