---
kind: added
---

- An example of a work screen with sample data at `/design-system/example`, behind `design-system:read`, linked from
  the tab Patterns of the catalogue (spec `trial-screen`). Its source is in `src/web/features/design-system/`.
- New parts: `ActionRow` (a row that is one button) and `Meter`; `StatTile` gets `look="heavy"`, `Avatar` gets `icon`
  with `kind`, `BulkActions` gets `placement="bottom"`. Their defaults are unchanged.
- New tokens: `--hero`, `--hero-foreground`, `--hero-glow`, `--hero-deep`, `--chart-1` to `--chart-4`,
  `--chart-foreground`, `--type-figure` with its leading, and the `--p-*` primitives behind them.

- Choosing a filter (`setFilter` of `useListSearch`) keeps the place on the page instead of jumping to the top.

### When updating

- `test/ui/contrast-kinds.test.ts` now also runs on an app's own theme: the four kinds and `--primary` need 3:1 on
  `--card` and on `--muted`, `--chart-foreground` 3:1 on each kind, and the text of an unavailable `ActionRow` 4.5:1.
  An app with a darker or tinted card or muted sets `--chart-1` to `--chart-4` in its own `theme.css`.
- `ActionRow` and `Meter` are now kit names. An app with an own component or an own catalogue example under one of
  these names gets `<name>: has a kit example` from its catalogue test: use the kit part, or rename the own one.
- `check:catalog` fails in an app with its own `e2e/screens.ts` until it has an entry for the new screen. Add to the
  object `screens`, with the import `import { trialScreenTexts } from '../src/core/web/copy/design-system.ts';`:

  ```ts
  '/design-system/example': async ({ page }) => {
    await signInAs(page, 'admin');
    await page.goto('/design-system/example');
    const cola = page.getByRole('button', { name: /^Cola/ });
    await cola.click();
    await cola.click();
    await page.getByRole('button', { name: /^Ham and cheese toastie/ }).click();
    return page.getByRole('button', { name: trialScreenTexts.chooseMember, exact: true });
  },
  ```
