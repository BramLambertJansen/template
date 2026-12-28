---
status: approved
namespace: relatieve-tijd
---

# Relative time: `format.relative` and `RelativeTime`

## Goal

Every app from the template shows a moment relative to now ("3 minuten geleden", "gisteren", "over 2 dagen") with
one formatter in `src/core/web/lib/format.ts` and one kit component `RelativeTime`, without a dependency and deterministically
testable through an explicit reference moment.

## Roles and who sees what

No new role, permission or visibility rule. The formatter and the component know no accounts; they only show
the moment the caller passes. The catalog example is on the existing route `/design-system` behind the
existing guard `design-system:read`, with only fixed example data (R-WEB-08).

## Data changes (with grants)

n/a — no migration, table, grant or storage; time stays an ISO string from the API (R-CODE-07).

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|
| n/a | n/a | n/a | n/a |

n/a — no route, permission or error code; everything runs in the browser.

## Integration

n/a — no external service; `Intl.RelativeTimeFormat` and `Intl.DateTimeFormat` are built into browser and Node.

## Copy the shape of

- `src/core/web/lib/format.ts` — one formatter per kind of value, shared `LOCALE`, `parse()` that fails hard on an invalid ISO time.
- `src/core/web/lib/format.test.ts` — compare Dutch output literally; the new test goes into a new file next to it.
- `src/core/web/account/accounts/account-row.tsx` — how a screen shows an ISO time from the API via `format`.
- `src/core/web/ui/copy-button.tsx` — shape of a small public kit component with a `readonly` props interface.
- `src/web/features/design-system/input-utilities-examples.tsx` — catalog section with `Section` (id, title, usage sentence, `framed`).
- `src/web/features/design-system/example-targets.ts` — location of the example per component and tab.
- `docs/ui-input-utilities.md` — shape of the usage doc.

## Reuse and UX

Reuses `Intl.RelativeTimeFormat` within `src/core/web/lib/format.ts` and `format.dateTime` for the full date; no new component outside the kit.

### `format.relative(iso, now)`

- Signature: `relative: (iso: string, now: Date): string`, as the fifth key next to `date`, `dateTime`, `cents` and `number`.
- One `new Intl.RelativeTimeFormat(<locale>, { numeric: 'auto' })` per locale; `RelativeTime` takes the locale of
  `UiLanguageProvider` (spec `ui-language`). The examples here are those of `nl-NL`.
- `iso` goes through the existing `parse()`: an invalid ISO time throws `format: geen geldige ISO-tijd: '<iso>'`.
  A `now` with an invalid time (`Number.isNaN(now.getTime())`) throws `format: geen geldig referentietijdstip`.
- Difference `d = (tijd(iso) − now) / 1000` in seconds, negative = past. `a = |d|`. Fixed bounds (no calendar arithmetic,
  no time zone: a month is 30 days, a year 365 days). Value = `Math.trunc(d / eenheid)` (truncate towards zero,
  never round up):

| Range of `a` | Unit for Intl | Value |
|---|---|---|
| `a < 60` | `second` | always `0` (so "nu", also in the future) |
| `60 ≤ a < 3600` | `minute` | `trunc(d / 60)` |
| `3600 ≤ a < 86400` | `hour` | `trunc(d / 3600)` |
| `86400 ≤ a < 604800` | `day` | `trunc(d / 86400)` |
| `604800 ≤ a < 2592000` | `week` | `trunc(d / 604800)` |
| `2592000 ≤ a < 31536000` | `month` | `trunc(d / 2592000)` |
| `a ≥ 31536000` | `year` | `trunc(d / 31536000)` |

- The function never reads the clock itself; `now` is always an argument.

### `<RelativeTime iso now? />`

- New public kit component `src/core/web/ui/relative-time.tsx`, export `RelativeTime` and `type RelativeTimeProps`
  via `src/web/ui/index.ts`. Props: `readonly iso: string`, `readonly now?: Date` (default `new Date()` at the moment of rendering).
- Renders exactly `<time dateTime={iso} title={format.dateTime(iso)}>{format.relative(iso, now)}<span className="sr-only"> ({format.dateTime(iso)})</span></time>`.
  This way a screen reader also reads the full date (`title` alone is not accessible), a mouse user sees it as a
  tooltip, and the visible text stays short. No own classes for color or typography: the component inherits from the parent (`Text`, `TableCell`, `DescriptionList`).
- Static at render: no timer, interval or live refresh. If the parent renders again (e.g. a query refetch), it
  recalculates with a new `now`. Reason: no timers in the kit keeps tests deterministic and prevents
  needless renders in long lists; an app that wants live text passes its own `now`.
- No new dependency, token, variant or copy text: all visible text comes from `Intl` via `format`.
- Existing components: `DescriptionList`, `Section`, `Stack`, `Text` (catalog); `format.dateTime` (full date).

### States

| State | Behavior |
|---|---|
| loading, empty, error, busy, success | n/a — no data fetching; the parent handles those states with `AsyncView`. |
| invalid `iso` | Throws the same error as `format.dateTime`; the route's existing ErrorBoundary catches it (no "Invalid Date"). |
| stale | Text can go stale as long as the page stays open without a new render; accepted (see "Static at render"). |

### All visible text verbatim

Output of `format.relative` (established with Node `Intl`, `nl-NL`, `numeric: 'auto'`):

| `d` | Text |
|---|---|
| `0` to `±59` s | `nu` |
| −60 s | `1 minuut geleden` |
| −180 s | `3 minuten geleden` |
| +300 s | `over 5 minuten` |
| −3600 s | `1 uur geleden` |
| −23 h 59 min | `23 uur geleden` |
| +2 h | `over 2 uur` |
| −1 day | `gisteren` |
| +1 day | `morgen` |
| −2 days | `eergisteren` |
| +2 days | `overmorgen` |
| +3 days | `over 3 dagen` |
| −6 days | `6 dagen geleden` |
| −7 days | `vorige week` |
| +7 days | `volgende week` |
| +14 days | `over 2 weken` |
| −29 days | `4 weken geleden` |
| −30 days | `vorige maand` |
| +30 days | `volgende maand` |
| −364 days | `12 maanden geleden` |
| −365 days | `vorig jaar` |
| +365 days | `volgend jaar` |
| −3 × 365 days | `3 jaar geleden` |

Screen reader text after the relative text: ` (<format.dateTime(iso)>)`, e.g. ` (13 november 2026 om 11:00)`.

Catalog, tab "Gegevens tonen", section:

- id `example-relative-time`, title `RelativeTime`, usage sentence `Een tijdstip ten opzichte van nu, met de volledige datum voor schermlezers en als tooltip.`
- A `DescriptionList` with fixed `now` = `2026-11-13T10:00:00Z` and these terms and times:
  `Zojuist` → `2026-11-13T09:59:30Z`; `Minuten geleden` → `2026-11-13T09:57:00Z`; `Vandaag` → `2026-11-13T07:00:00Z`;
  `Gisteren` → `2026-11-12T09:00:00Z`; `Vorige week` → `2026-11-05T10:00:00Z`; `Maanden geleden` → `2026-08-13T10:00:00Z`;
  `Jaren geleden` → `2023-11-13T10:00:00Z`; `Morgen` → `2026-11-14T10:00:00Z`; `Over 2 weken` → `2026-11-27T10:00:00Z`.
- Search target text in `example-targets.ts`: `Bekijk tijdstippen in het verleden en de toekomst; de volledige datum staat in de tooltip.`

### Focus order and keyboard

`RelativeTime` is not an interactive element: no `tabIndex`, no role, no own keyboard handling; it is not
in the tab order. The full date reaches a screen reader via the `sr-only` text; a keyboard user who needs the
exact date gets it from the screen via `format.dateTime` (a choice of the feature, not of this component).

## Acceptance criteria

- **relatieve-tijd/AC-1** — Given `now = 2026-11-13T10:00:00Z`, when `format.relative` is called with every
  `d` from the table "All visible text verbatim", then the output is exactly the matching text. Test: `src/core/web/lib/format-relative.test.ts`
- **relatieve-tijd/AC-2** — Given the same `now`, when `d` lies exactly on a bound (59 s, 60 s, 3599 s, 3600 s,
  86399 s, 86400 s, 604799 s, 604800 s, 2591999 s, 2592000 s, 31535999 s, 31536000 s, both past and future), then
  the function chooses the unit from the bounds table (e.g. −59 s → `nu`, −60 s → `1 minuut geleden`, −3599 s → `59 minuten geleden`,
  −86399 s → `23 uur geleden`, −604799 s → `6 dagen geleden`, −2591999 s → `4 weken geleden`, −31535999 s → `12 maanden geleden`). Test: `src/core/web/lib/format-relative.test.ts`
- **relatieve-tijd/AC-3** — Given `d = −89 min`, then the output is `1 uur geleden` (truncate, not `2 uur geleden`);
  given `d = −47 u`, then `gisteren`; given `d = −13 dagen`, then `vorige week`. Test: `src/core/web/lib/format-relative.test.ts`
- **relatieve-tijd/AC-4** — When `iso` equals `now`, or `now` is a few seconds before `iso`, then the output is `nu` (never `over 0 seconden` or `-0`). Test: `src/core/web/lib/format-relative.test.ts`
- **relatieve-tijd/AC-5** — When `iso` is `'gisteren'`, then `format.relative` throws `format: geen geldige ISO-tijd: 'gisteren'`;
  when `now` is `new Date('x')`, then it throws `format: geen geldig referentietijdstip`. Test: `src/core/web/lib/format-relative.test.ts`
- **relatieve-tijd/AC-6** — When `format.relative` is called twice with the same arguments under a different
  system clock (`vi.setSystemTime`), then the output is equal: the function does not read the clock. Test: `src/core/web/lib/format-relative.test.ts`
- **relatieve-tijd/AC-7** — Given `<RelativeTime iso="2026-11-13T09:57:00Z" now={new Date('2026-11-13T10:00:00Z')} />`,
  then one `time` element renders with `dateTime="2026-11-13T09:57:00Z"`, `title="13 november 2026 om 10:57"`, visible text
  `3 minuten geleden` and `textContent` `3 minuten geleden (13 november 2026 om 10:57)`. Test: `src/core/web/ui/relative-time.test.tsx`
- **relatieve-tijd/AC-8** — Given `<RelativeTime>` without `now` and a system clock at `2026-11-13T10:00:00Z` (`vi.setSystemTime`),
  when `iso` is `2026-11-12T09:00:00Z`, then the visible text is `gisteren`; after `vi.advanceTimersByTime` of one hour without
  a new render the text is unchanged and no timer is open (`vi.getTimerCount() === 0`). Test: `src/core/web/ui/relative-time.test.tsx`
- **relatieve-tijd/AC-9** — The `time` element has no `tabIndex` and no `role`; `RelativeTime` and `RelativeTimeProps` are exported from `src/web/ui/kit.ts`. Test: `src/core/web/ui/relative-time.test.tsx`
- **relatieve-tijd/AC-10** — On `/design-system?vak=gegevens` there is the section `RelativeTime` with the usage sentence from this spec and
  the nine example terms with their texts (`nu`, `3 minuten geleden`, `3 uur geleden`, `gisteren`, `vorige week`, `3 maanden geleden`,
  `3 jaar geleden`, `morgen`, `over 2 weken`); `pnpm check:catalogus` passes without an exception. Test: `src/web/features/design-system/relative-time-examples.test.tsx`
- **relatieve-tijd/AC-11** — The catalog section has no axe violations (one `scanAxe(page)` per width and theme) and no page overflow at 375 and 1280 px, light and dark. Test: `e2e/relative-time.spec.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `iso` equal to `now` or within 59 s before or after it | `nu` | n/a |
| Truncating at 1 h 29 min or 47 h | `1 uur geleden`, `gisteren`; never round up | n/a |
| 23 h ago but on the previous calendar day (Europe/Amsterdam) | `23 uur geleden`; no calendar arithmetic | n/a |
| 26 h ago, by the calendar the day before yesterday | `gisteren` (elapsed time counts, not the calendar) | n/a |
| Summer/winter time change between `iso` and `now` | Elapsed seconds count; no correction | n/a |
| 7–13 days | `vorige week` / `volgende week` (Intl text at value ±1) | n/a |
| 30–59 days | `vorige maand` / `volgende maand` | n/a |
| ISO with another offset (`+02:00`) or milliseconds | Same difference in seconds; the `dateTime` attribute is the input verbatim | n/a |
| Invalid `iso` | Throws; the route's ErrorBoundary catches it | n/a |
| Invalid `now` | Throws `format: geen geldig referentietijdstip` | n/a |
| Page open for a long time without a new render | Text stale; no live refresh (deliberate) | n/a |

## Also affects

Protected core paths (owner approval via this spec, R-REPO-03):

- `src/core/web/lib/format.ts` — `relative` added; existing keys unchanged.
- `src/core/web/ui/relative-time.tsx` — new component.

Other files of the build PR:

- new `src/core/web/lib/format-relative.test.ts` — AC-1 to AC-6 (the existing `format.test.ts` stays unchanged).
- new `src/core/web/ui/relative-time.test.tsx` — AC-7 to AC-9 (Vitest project `web`, jsdom).
- `src/web/ui/index.ts` — export `RelativeTime`, `type RelativeTimeProps`.
- new `src/web/features/design-system/relative-time-examples.tsx` — `RelativeTimeSection`.
- `src/web/features/design-system/vak-panels.tsx` — section in the panel `gegevens`.
- `src/web/features/design-system/example-targets.ts` — location `example-relative-time` in tab `gegevens`.
- new `src/web/features/design-system/relative-time-examples.test.tsx` — AC-10 (section, usage sentence, texts).
- new `e2e/relative-time.spec.ts` — AC-11 (375/1280 px, light/dark, `scanAxe`, no overflow).
- new `docs/ui-relative-time.md` — usage doc: signature, bounds table, static behavior, when to use `format.dateTime` instead.

Checks the build touches: `pnpm check:catalogus` (new public component + example), `pnpm ui:check` (375/1280, axe),
`pnpm ratchet` (among others the docs check), lint/typecheck/format. Not touched: `check:migrations`, `check:secdef`,
`test:db`/policies, `test/security/resources.ts` and permission tests (no table, route or permission).

## Out of scope

- Live refresh (timer, interval, `useNow` hook) and a shared clock provider.
- Calendar arithmetic for "gisteren"/"vorige week" in Europe/Amsterdam.
- Languages other than `nl-NL`, `numeric: 'always'`, short style (`3 min. geleden`).
- Converting existing screens (accounts, sessions) to `RelativeTime`; that is a separate choice per screen.
- Changes to `src/core/web/copy`, tokens, recipes, dependencies, scripts, rules or existing tests.

## Test plan

- Unit (`format-relative.test.ts`): table from "All visible text verbatim" as `test.each`; bounds from AC-2 in both
  directions; truncating (AC-3); `nu` and no `-0` (AC-4); both error messages (AC-5); clock independence with `vi.setSystemTime` (AC-6).
- Component (`relative-time.test.tsx`): attributes, visible and full text (AC-7); default `now`, no timers with
  fake timers (AC-8); no `tabIndex`/`role` and barrel export (AC-9).
- Catalog (`relative-time-examples.test.tsx`): section on `?vak=gegevens`, usage sentence and nine texts (AC-10); `pnpm check:catalogus`.
- E2e (`e2e/relative-time.spec.ts`) against the real local stack: 375/1280 px, light/dark, `scanAxe`, no overflow (AC-11).
- Process evidence (no AC): `git diff --stat origin/main -- package.json pnpm-lock.yaml` empty and the full existing test suite green.
- Risk: the texts come from the ICU data of the runtime. If they differ in a browser from Node, AC-10 or AC-11 fails visibly; report that and change nothing in the bounds without the owner.

## Open questions

- **OV-1** — Text below 60 s: `nu` (Intl, `format(0, 'second')`) or `zojuist`. Recommendation: `nu` — comes from Intl without own copy text in core, and is also right for a moment just in the future; `zojuist` would need a text in `src/core/web/copy` and a separate future variant.
- **OV-2** — "Gisteren" on elapsed time (24–48 h) or on calendar day in Europe/Amsterdam. Recommendation: elapsed time — deterministic, independent of time zone and simple to test; the deviation (26 h ago is "gisteren", even if by the calendar it was the day before yesterday) is in "Edge cases".
- **OV-3** — Live refresh. Recommendation: not in the kit; static at render (see "Reuse and UX"); an app that needs it asks for its own spec later.
