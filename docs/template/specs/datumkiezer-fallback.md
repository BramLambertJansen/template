---
status: approved # #296
namespace: datumkiezer-fallback
template: mini
scope: functionele-ui
---

# Native fallback of the date picker

## Goal

Keep a usable native date picker when programmatic opening is missing or refused.

## Roles and who sees what

All existing users of DateInput; no change in permissions.

## Routes and error codes

n/a — exclusively the existing UI component, without an API or data change.

## Copy the shape of

- `src/core/web/ui/date-input.tsx` — keep Input, Button, ref, date string and accessibility attributes.

## Acceptance criteria

- **datumkiezer-fallback/AC-1** — Without showPicker the native indicator stays available and there is no empty extra button.
  Test: `src/core/web/ui/date-input-fallback.test.tsx`
- **datumkiezer-fallback/AC-2** — On a refused call the native control recovers without loss of value or focus.
  Test: `src/core/web/ui/date-input-fallback.test.tsx`
- **datumkiezer-fallback/AC-3** — Supported opening, disabled/readonly, bounds and form behaviour keep working.
  Test: `src/core/web/ui/compound-input-controls.test.tsx`

## Reuse and UX

Reuse DateInput, Input and Button. The existing text "Kalender openen" stays the same where the extra button works.
The native control follows the browser and stays linked to the field label. No browser detection or new component.
The adjusted existing compound input tests explicitly model a supported browser; their behaviour assertions stay.

## Data changes (with grants)

n/a — no table or migration; only the existing UI component DateInput changes.

## Open questions

None — the owner allowed the repair of this fallback in the hardening assignment. The merge judges this proposal.
