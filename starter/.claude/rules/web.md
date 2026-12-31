---
paths:
  - "src/web/**"
---

# Rules for screens

Read before planning or editing `src/web`. This file is the kit's: an update replaces it. What this app adds goes in `CLAUDE.app.md`, "Screens and text".

- shadcn base kit in `src/core/web/ui`; app components and variants in `src/web/ui`, the only import source for `features/`; kit components through `src/web/ui/kit.ts`, own ones in `src/web/ui/index.ts`; variants in one CVA recipe, derive, do not fork; something every app needs: file a lesson (`.claude/skills/deliver/lessons.md`); a shell (`SidebarShell`, `TopbarShell`) is built on `ShellFrame`
- Search first on what it must do, in English: `node scripts/kit/code-map.mjs --components <words>`; extend the recipe; if nothing fits: make it once in `src/web/ui`, from tokens and existing parts, usable for a second screen (skill `new-component`), and call it new with its reason in the PR, where the owner decides; only a layout for the whole app is proposed first
- An app keeps its style in one style book, `docs/design/style-book.md`: read it before planning or editing a screen or component; it never lifts a rule; every own component has one row there with its reason (`check:catalog`); the owner lands every change; how to change it: `docs/design/_style-recipes.md`; two components that do the same: finish your own work and report them, merge them only after the owner's yes
- Tokens in three layers: primitive (never directly), semantic and component (both app layer in `src/web/styles/theme.css`; at most ten component tokens for button, dialog, card and shell, six for every other component, on `:root, [data-app-theme]`); list through `node scripts/tokens.mjs`
- Every route has an ErrorBoundary and a `beforeLoad` guard with `can()`, its own or, for a screen of the account module, through the spread of `accountRoutes`; UI state (filters, tabs, pagination) in the URL; no global store, `matchMedia`, `userAgent`, `isMobile` (lint rules rails/route-guard, rails/router, rails/web-global)
- `fetch(` only in the API client; login only through `src/core/web/lib/auth.ts`; every non-GET request sends `Content-Type`
- `useQuery`/`useMutation` only in `queries.ts` of a feature or of a flow in `src/core/web/account`; a mutation invalidates its own resource plus "Also affects" of the brief or spec; optimistic only when the spec asks for it
- Forms through `<Form>`/`<FormField>` with a shared zod schema, validate on leaving a field and then while typing, the submit button off while submitting, server errors through `setError`; loading, empty, error through `<AsyncView>`
- In `features/`, `routes/` and `src/core/web/account` only layout classes or `Stack`/`Inline`; no colours, arbitrary values, `!`, `dark:`, `style`. In `src/core/web/ui` and `src/web/ui`: no arbitrary values, hex/oklch, `!`, `dark:` or fixed `style`; sizes through a token and `@theme`/`@utility` (rails/classes-kit)
- No raw `<button> <input> <select> <textarea> <dialog> <a>` outside `src/core/web/ui` and `src/web/ui`; no hex colours outside tokens; `outline-none` only with `focus-visible:ring-*`; one `scanAxe(page)` without exceptions
- All visible text in the language sets, following the word list of its language, also zod messages; the texts of an app are in `src/web/copy`; `src/web/copy/errors.ts` is `Record<ErrorCode, string>` (app codes added); the base error texts and the texts of kit screens are in `src/core/web/copy`; an app overrides them through `overrideTexts` in `src/web/copy`; a per-format difference through one shared hook
- Amounts in whole cents (`Cents`); time `timestamptz`/ISO string; formatting only through `useFormat()`; limits only from `limits.ts` (a CHECK with the same value gets an equality test)
- Screen work is done after `pnpm ui:check`: every screen has an entry in `e2e/screens.ts` that opens it with data, and `checkScreen` looks at it at 320, 375, 768 and 1280 px, in light and dark and with text at 200 % (`check:catalog`); a feature follows `docs/golden-path.md`
- WCAG 2.2 AA, responsive with breakpoints and container queries, `prefers-reduced-motion`, one focus ring and a touch target of 44 px (never switch off), a contrast test per recipe variant
- Every component and every finite string variant has an example on `/design-system`; public components of the kit in `src/web/ui/kit.ts`, own ones in `src/web/ui/index.ts` with their example in `src/web/features/app-examples/examples.tsx`; no exceptions list
