# Relative time: `format.relative` and `RelativeTime`

Show a point in time relative to now ("3 minuten geleden", "gisteren", "over 2 dagen"). Spec:
`docs/template/specs/relatieve-tijd.md`. No dependency, route, permission or migration: the text comes from the built-in
`Intl.RelativeTimeFormat(locale, { numeric: 'auto' })` with the locale of the provider (`UiLanguageProvider`,
`src/core/web/ui/ui-language.tsx:22`; spec `docs/template/specs/ui-language.md`). The examples below are `nl-NL`, the
locale without a provider.

## Usage

- `format.relative(iso, now)` returns the text: in a component `const format = useFormat()`
  (`src/core/web/ui/ui-language.tsx:48`), outside React `format` or `createFormat(locale)`
  (`src/core/web/lib/format.ts:74`). `now` is mandatory: the function never
  reads the clock itself and is therefore deterministically testable. An invalid `iso` throws the same error as
  `format.dateTime`; an invalid `now` throws `format: geen geldig referentietijdstip`.
- `<RelativeTime iso={...} now={...} />` (`src/core/web/ui/relative-time.tsx`, via `src/web/ui/index.ts`) renders a
  `<time dateTime>` with the full date (`format.dateTime`) as `title` and as hidden text for screen readers. Without
  `now` it computes with the moment of rendering. The component has no color or typography of its own: put it in
  `Text`, `TableCell` or `DescriptionList`. It is not interactive and is not in the tab order.
- Static at render: no timer or live refresh. If the parent renders again (for example after a query refetch), it
  computes again. If a screen wants live text, it passes a `now` itself.
- Use `format.dateTime` instead of this where the exact date is the goal (audit, invoices, legal points in time).

## Limits

Difference `d` in seconds (negative = past), truncated towards zero; a month is 30 days, a year 365 days. No
calendar arithmetic or time zone: 26 hours ago is "gisteren", also when by the calendar it was the day before yesterday.

| Absolute difference | Unit | Examples |
|---|---|---|
| < 60 s | — | `nu` |
| 60 s – < 1 h | minute | `1 minuut geleden`, `over 5 minuten` |
| 1 h – < 1 day | hour | `23 uur geleden`, `over 2 uur` |
| 1 – < 7 days | day | `gisteren`, `overmorgen`, `6 dagen geleden` |
| 7 – < 30 days | week | `vorige week`, `over 2 weken`, `4 weken geleden` |
| 30 – < 365 days | month | `vorige maand`, `12 maanden geleden` |
| ≥ 365 days | year | `vorig jaar`, `3 jaar geleden` |

The example is on `/design-system?vak=gegevens`, section "RelativeTime", with a fixed `now`.

## Tests per criterion

| Criterion | Test |
|---|---|
| AC-1 to AC-6 | `src/core/web/lib/format-relative.test.ts` |
| AC-7, AC-8, AC-9 (no `tabIndex`/role) | `src/core/web/ui/relative-time.test.tsx` |
| AC-9 (barrel), AC-10 | `src/web/features/design-system/relative-time-examples.test.tsx`; `pnpm check:catalogus` |
| AC-11 | `e2e/relative-time.spec.ts` |
