import { DEFAULT_UI_LANGUAGE, UI_LOCALES } from '../../shared/language.ts';
import type { Cents } from '../../shared/money.ts';

// One formatter per kind of value (framework §6), per locale of the UI (spec ui-language). Time is an ISO string in the
// API and is shown here in the users' time zone; the currency and the time zone do not depend on the language.
const TIME_ZONE = 'Europe/Amsterdam';
const DATE = { day: 'numeric', month: 'long', year: 'numeric', timeZone: TIME_ZONE } as const;
const CLOCK = { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE } as const;
const BYTE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;

// Fixed thresholds in seconds, largest first (spec relatieve-tijd): no calendar arithmetic, a month is 30 days and a
// year 365 days. Under a minute it is always "now".
const RELATIVE_UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ['year', 31_536_000],
  ['month', 2_592_000],
  ['week', 604_800],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
];

function parse(iso: string): Date {
  const value = new Date(iso);
  if (Number.isNaN(value.getTime())) throw new Error(`format: geen geldige ISO-tijd: '${iso}'`);
  return value;
}

// Never reads the clock itself: `now` is always an argument, so the output is deterministic.
function relativeIn(formatter: Intl.RelativeTimeFormat) {
  return (iso: string, now: Date): string => {
    const seconds = (parse(iso).getTime() - now.getTime()) / 1000;
    if (Number.isNaN(seconds)) throw new Error('format: geen geldig referentietijdstip');
    const unit = RELATIVE_UNITS.find(([, size]) => Math.abs(seconds) >= size);
    // Truncate toward zero, never round up; a literal 0 prevents "-0".
    return unit === undefined
      ? formatter.format(0, 'second')
      : formatter.format(Math.trunc(seconds / unit[1]), unit[0]);
  };
}

// Multiples of 1024. The unit follows from the rounded value, so 1023,96 KB becomes "1 MB" and not "1024 KB".
function bytesIn(formatter: Intl.NumberFormat) {
  return (value: number): string => {
    let unit = 0;
    let scaled = value;
    while (unit < BYTE_UNITS.length - 1 && Math.round(scaled * 10) / 10 >= 1024) {
      scaled /= 1024;
      unit += 1;
    }
    return `${formatter.format(unit === 0 ? Math.round(scaled) : scaled)} ${BYTE_UNITS[unit] ?? 'GB'}`;
  };
}

function build(locale: string) {
  const date = new Intl.DateTimeFormat(locale, DATE);
  const dateTime = new Intl.DateTimeFormat(locale, { ...DATE, ...CLOCK });
  // A time of day without a date (spec idle-sign-out).
  const time = new Intl.DateTimeFormat(locale, CLOCK);
  const euro = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' });
  const number = new Intl.NumberFormat(locale);
  // File size (spec bestandsopslag, "Opmaak"): at most one decimal, without ",0" and without grouping.
  const byteSize = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false });
  return {
    date: (iso: string): string => date.format(parse(iso)),
    dateTime: (iso: string): string => dateTime.format(parse(iso)),
    time: (iso: string): string => time.format(parse(iso)),
    cents: (amount: Cents): string => euro.format(amount / 100),
    number: (value: number): string => number.format(value),
    relative: relativeIn(new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })),
    bytes: bytesIn(byteSize),
  };
}

export type Format = ReturnType<typeof build>;

// A locale keeps its formatter, so a component gets the same object at every render.
const built = new Map<string, Format>();

export function createFormat(locale: string): Format {
  const own = built.get(locale) ?? build(locale);
  built.set(locale, own);
  return own;
}

// For code outside React; a component takes useFormat() (ui-language.tsx).
export const format = createFormat(UI_LOCALES[DEFAULT_UI_LANGUAGE]);
