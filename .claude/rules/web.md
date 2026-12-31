---
paths:
  - "src/web/**"
  - "src/core/web/**"
  - "test/ui/**"
---

# Rules for `src/web` and `src/core/web`

Verbatim from `docs/framework.md`; on a difference the rulebook wins.

- **R-UI-02** shadcn base kit in `src/core/web/ui`; app components and variants in `src/web/ui`, the only import source for `features/`; kit components through `src/web/ui/kit.ts`, own ones in `src/web/ui/index.ts`; the account module imports the base kit directly; variants in one CVA recipe, derive, do not fork; a base component for every app through a PR in the template; a shell (`SidebarShell`, `TopbarShell`) is built on `ShellFrame` (0040, spec schillen)
- **R-UI-03** Search first on what it must do, in English: `node scripts/kit/code-map.mjs --components <words>`; extend the recipe; if nothing fits: make it once in `src/web/ui`, from tokens and existing parts, usable for a second screen (skill `new-component`), and call it new with its reason in the PR, where the owner decides (for every app: R-UI-02); only a layout for the whole app is proposed first (AGENTS, rules)
- **R-UI-09** An app keeps its style in one style book, `docs/design/style-book.md`: read it before planning or editing a screen or component; it never lifts a rule; every own component has one row there with its reason (`check:catalog`); the owner lands every change; how to change it: `docs/design/_style-recipes.md`; two components that do the same: finish your own work and report them, merge them only after the owner's yes (spec style-book)
- **R-UI-01** Tokens in three layers: primitive (never directly), semantic and component (both app layer in `src/web/styles/theme.css`; at most ten component tokens for button, dialog, card and shell, six for every other component, on `:root, [data-app-theme]`); list through `node scripts/kit/facts.mjs tokens` (0040, spec app-thema)
- **R-WEB-01** Every route has an ErrorBoundary and a `beforeLoad` guard with `can()`, its own or, for a screen of the account module, through the spread of `accountRoutes`; UI state (filters, tabs, pagination) in the URL; no global store, `matchMedia`, `userAgent`, `isMobile` (lint rules rails/route-guard, rails/router, rails/web-global) (fw, 0124)
- **R-EXC-03** A screen route has a `can()` guard; exception: the login and the invitation screen of the account module, wherever the app puts them; spec before route: exception `GET /api/health`, `GET /api/ready` (0049, 0124)
- **R-WEB-03** `fetch(` only in the API client; login only through `src/core/web/lib/auth.ts`; every non-GET request sends `Content-Type` (0040, 0041)
- **R-WEB-02** `useQuery`/`useMutation` only in `queries.ts` of a feature or of a flow in `src/core/web/account`; a mutation invalidates its own resource plus "Also affects" of the brief or spec; optimistic only when the spec asks for it (rules)
- **R-WEB-04** Forms through `<Form>`/`<FormField>` with a shared zod schema, validate on leaving a field and then while typing, the submit button off while submitting, server errors through `setError`; loading, empty, error through `<AsyncView>` (fw)
- **R-UI-04** In `features/`, `routes/` and `src/core/web/account` only layout classes or `Stack`/`Inline`; no colours, arbitrary values, `!`, `dark:`, `style`. In `src/core/web/ui` and `src/web/ui`: no arbitrary values, hex/oklch, `!`, `dark:` or fixed `style`; sizes through a token and `@theme`/`@utility` (rails/classes-kit) (AGENTS, rules, spec app-thema)
- **R-UI-05** No raw `<button> <input> <select> <textarea> <dialog> <a>` outside `src/core/web/ui` and `src/web/ui`; no hex colours outside tokens; `outline-none` only with `focus-visible:ring-*`; one `scanAxe(page)` without exceptions (fw)
- **R-WEB-05** All visible text in the language sets, following the word list of its language, also zod messages; the texts of an app are in `src/web/copy`; `src/web/copy/errors.ts` is `Record<ErrorCode, string>` (app codes added); the base error texts and the texts of kit screens are in `src/core/web/copy`; an app overrides them through `overrideTexts` in `src/web/copy`; a per-format difference through one shared hook (fw, 0124)
- **R-CODE-07** Amounts in whole cents (`Cents`); time `timestamptz`/ISO string; formatting only through `lib/format.ts`; limits only from `limits.ts` (a CHECK with the same value gets an equality test) (0040)
- **R-WEB-07** Screen work is done after `pnpm ui:check`: every screen has an entry in `e2e/screens.ts` that opens it with data, and `checkScreen` looks at it at 320, 375, 768 and 1280 px, in light and dark and with text at 200 % (`check:catalog`); a feature follows `docs/golden-path.md` (dod, spec screen-check)
- **R-UI-06** WCAG 2.2 AA, responsive with breakpoints and container queries, `prefers-reduced-motion`, one focus ring and a touch target of 44 px (never switch off), a contrast test per recipe variant (fw)
- **R-UI-07** Every component and every finite string variant has an example on `/design-system`; public components of the kit in `src/web/ui/kit.ts`, own ones in `src/web/ui/index.ts` with their example in `src/web/features/app-examples/examples.tsx`; no exceptions list (0048)
- **R-WEB-08** `/design-system` behind `guard('design-system:read')`, lazy, only sample data (real data needs an ADR); `/design`, dev role switcher only in dev (0048)

How (not a norm):

- `src/core/web` (base kit, `AsyncView`, `Form`, API and auth client, tokens) belongs to the template; the app imports through `src/web/ui` (barrel) and `src/web/lib/api.ts`. You derive a variant in `src/web/ui` from the base and variant map of core; examples on `/design-system`.
- Route: a file route in `routes/`. On a 401 from the API to the login screen. `queries.ts` holds the key factory, hooks and mutations.
- Styling: layout utilities as a plain string (flex, grid, gap, padding, width); colour, radius, shadow and typography from components (`Text`, `Heading`); the rail `classes` in `eslint.config.js` enforces it. In the kit itself (`src/core/web/ui`, `src/web/ui`) the rail `classes-kit` (`rails/eslint/classes-kit.mjs`) stops arbitrary values, `!`, `dark:` and fixed `style`; a new size becomes a token with a class in `src/core/web/styles/`. Word lists per language: "Sign in", not "Login" (`src/web/copy/word-list-en.test.ts`); "Annuleren", not "Annuleer" (`src/web/copy/word-list.test.ts`). Touch target and focus ring are in the recipes (R-UI-06).
- A test of the template demands no content that an app may replace: copy, navigation items, sample themes. Test the structure
  (role, count, presence) or make your own fixture; otherwise an app that removes the samples gets a red gate (lesson #983).

## Built and still open

Built: file routes in `src/web/routes` (TanStack Router; `routeTree.gen.ts` is generated), the router in
`src/web/lib/router.ts` with `RouteError`/`NotFound` as ErrorBoundary per route, the guard `guard('<permission>')` from
`src/web/lib/session.ts` for `beforeLoad`, `createQueryClient` (401 → `/login`), `AsyncView`, `Form`/`FormField`/`useZodForm`,
`useFormat()` (in a component, so the format follows the language of the app; core texts: `useUiTexts()`), `readWebEnv`/`isDev`, error texts in `src/web/copy/errors.ts`. Component tests in the Vitest project `web` (jsdom).
Built: tokens in three layers (`src/core/web/styles`, the theme of the app in `src/web/styles/theme.css`), the base kit
Button, Input, Field, Card, Dialog (native `<dialog>`, no Radix: CSP), DropdownMenu, NavLink and the layout blocks ShellFrame,
SidebarShell (also as AppShell), TopbarShell, Sidebar (`visibleNavItems` per role), Topbar and CenteredCard (spec schillen); all through `src/web/ui/index.ts`. `/design-system` in the app behind `guard('design-system:read')`, only sample data (R-WEB-08);
`src/web/dev/` is empty in the production bundle (only import dynamically). Contrast test `test/ui/contrast.test.ts` (a new
Button variant = a new row), `scanAxe` in `e2e/support/axe.ts`.
Built (account management): the auth client `src/core/web/lib/auth.ts` (`createAuthApi`; sign-out loads it
on demand, so never import it statically in the layout or entry), the
login screen, the account list, the invitation screen, the own account and the email confirmation in `src/core/web/account` (thin route file, texts and paths through `src/web/lib/account.ts`), the other screens in
`src/web/features/*` with routes in `src/web/routes` (`_app` = the logged-in layout with guard), Table, Select, PageHeader, Notice and
QrCode in the kit. Example of a screen through all layers: `docs/golden-path.md`.
`pnpm check:catalog` discovers UI from both UI folders and demands barrel exports, reachable examples and finite
string variants, a `@purpose` line per shared component and a row in the style book per own one; no exceptions. The same source index is in `facts.mjs components` and on `/design-system` (R-UI-07). The word list tests
`src/web/copy/word-list-en.test.ts` and `word-list.test.ts`; `test/ui/visible-text.test.ts` refuses a text written in a screen.
`scanAxe` without exceptions: two lint rules (axe import and axe exception in `eslint.config.js`) stop them.
Toast use is in `docs/golden-path.md`; `ToastProvider` renders the notices itself (no own `Toaster`); use the existing `useToast` API.
Lite fixes without a document, other functional UI with a brief; route and roles: framework §8 (R-WORK-03, R-WORK-18).
Also in the kit: Checkbox, RadioGroup, Textarea, StatusBadge, EmptyState, `busy` on Button and DropdownMenu, the
related Form fields, Combobox, FormComboboxField, Accordion, List and DescriptionList; findable catalogue examples. The
current list is in `pnpm check:catalog` and `node scripts/kit/facts.mjs components`.
Not yet: screenshot baselines of the catalogue in the Playwright image (issue #1886).
