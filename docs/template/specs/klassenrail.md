---
status: approved # #349
namespace: klassenrail
template: mini
---

# Class rail for features and routes

Light fixes without a mini spec; a mini spec shortens the document, not the roles — route and roles: framework §8 (ADR 0058).

This is a rail (safeguards), not functional UI: full workflow with an owner merge (ADR 0046/0058), so no
`scope: functional-ui`. On 2026-10-28 the owner (Bram) gave the assignment in the project thread for step 2 of the plan to
strengthen the UI agent ("Begin stap 2"); step 1 (`Text`/`Heading`/`Stack`/`Inline`, `docs/template/specs/typografie-en-layout.md`,
PR #347) is merged. A stricter rail weakens nothing (no A3), so no ADR. `eslint.config.js` is a
voorReview gate path; in maintenance mode the change is allowed, and the PR says so.

## Goal

A lint rail `rails/klassen` enforces what framework §7 already names as enforced: in `src/web/features` and `src/web/routes`
only layout classes appear, as a plain string literal, without colour, typography, arbitrary values, `!`, `dark:` or inline style.

Trigger (framework §1, principle 5, missed error): framework §7 and `.claude/rules/web.md` describe this rule
as enforced, but no check existed. Because of that, PR #347 had to clean up three violations in features
(`src/core/web/account/own-account/sessions-section.tsx`: `font-medium` and `ml-2 text-muted-foreground`;
`src/core/web/account/accounts/accounts-page.tsx`: `text-sm text-muted-foreground`).

## Roles and who sees what

n/a — lint rule for developers and agents; no user role, no behaviour in the app.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no route, permission, contract, error code, migration or dependency.

## Design

New rail in `eslint.config.js`, with the existing `restrict()` pattern; `'klassen'` goes into `ruleNames`.

- **Files**: `src/web/features/**/*.{ts,tsx}` and `src/web/routes/**/*.{ts,tsx}`.
- **Excluded** (`ignores`): `**/*.test.{ts,tsx}`. `src/web/ui/**` and `src/core/web/ui/**` fall outside the
  file scope; recipes belong there.
- **Selectors** (all with the same message):
  1. **No detour** — `JSXAttribute[name.name='className'][value.type!='Literal']`: every `className` whose value
     is not a plain string literal (expression `{…}`, also `{'flex'}`, template literal, `cn()`/`clsx()` call, variable,
     conditional expression, or a bare `className` without a value).
     Plus the circumvention via spread: `JSXSpreadAttribute > ObjectExpression > Property[key.name='className']`
     (`<div {...{ className: 'text-sm' }} />`).
  2. **Only layout tokens** — `JSXAttribute[name.name='className'] > Literal[value!=/^\s*T(\s+T)*\s*$/]`, in which `T`
     is one token: optionally exactly one responsive prefix `(sm|md|lg|xl|2xl):`, followed by one of:
     - display: `flex`, `inline-flex`, `grid`, `inline-grid`, `block`, `inline-block`, `inline`, `hidden`, `contents`;
     - flex: `flex-row`, `flex-col`, `flex-wrap` (each also with `-reverse`), `flex-nowrap`, `flex-1`, `flex-auto`,
       `flex-none`, `grow`, `grow-0`, `shrink`, `shrink-0`;
     - alignment: `items-(start|end|center|baseline|stretch)`, `justify-(start|end|center|between|around|evenly|stretch)`,
       `self-(auto|start|end|center|stretch|baseline)`;
     - spacing, with `N` = `\d+(\.5)?` or `px`: `gap-N`, `gap-x-N`, `gap-y-N`, `space-x-N`, `space-y-N`;
       padding `p[trblxyse]?-N`; margin `-?m[trblxyse]?-N` and `m[trblxyse]?-auto`;
     - size: `(min-|max-)?(w|h)-[a-z0-9./]+` (so `w-1/2`, `max-w-sm`, `min-w-0`, `h-full`, but not `w-[3px]`);
     - grid: `grid-cols-\d+`, `col-span-(\d+|full)`;
     - other: `sr-only`, `break-all`, `break-words`, `truncate`.

     An empty string `className=""` does not match and so fails too. In the esquery regex `/` is written as `\/`
     (tested with esquery 1.7.0).
  3. **No inline style** — `JSXAttribute[name.name='style']`.
- **Message** (verbatim): "In features/ and routes/ only layout classes as a plain string (flex, grid, gap, padding,
  width); colour, typography, border, shadow, arbitrary values, `!`, `dark:` and `style` come from components. Use
  `Text`, `Heading`, `Stack` or `Inline` from '#web/ui/…' (list: `node scripts/kit/code-map.mjs --components <words>`). If
  none fits, make one with the skill `new-component` (framework §7)."

Known limit (deliberately not covered): classes that reach a component through an own prop with another name (e.g.
`cls="text-sm"`). Such a component lives in `src/web/ui` and falls under the review of that recipe.

## Copy the shape of

- `eslint.config.js` — rail `elementen`: `restrict(rule, files, ignores, message, selectors)`, name in `ruleNames`,
  message with a reference to `node scripts/kit/code-map.mjs --components <words>`.
- `test/rails/eslint.test.ts` — fixtures as `{ name, file, code, rule }`; per fixture exactly one message or none.

## Acceptance criteria

Fixtures in `test/rails/eslint.test.ts` (add only; existing fixtures stay unchanged). Every fixture gives
exactly `['rails/klassen']` or `[]`, via the existing `test.each`. File `src/web/features/x.tsx`, unless named otherwise.

- **klassenrail/AC-1** — Given `className` with a typography or colour token, the rail reports `rails/klassen`:
  `<div className="text-sm" />`, `<div className="text-muted-foreground" />`, `<div className="bg-primary" />`,
  `<div className="font-medium" />`, `<div className="rounded-md" />`, and mixed `<div className="flex text-sm" />`.
  Test: `test/rails/eslint.test.ts`
- **klassenrail/AC-2** — Given a circumvention inside the string, the rail reports `rails/klassen`: arbitrary value
  `<div className="w-[3px]" />`, important `<div className="!flex" />`, `<div className="dark:flex" />`, responsive
  typography `<div className="md:text-lg" />`, and a stacked prefix `<div className="md:lg:flex" />`.
  Test: `test/rails/eslint.test.ts`
- **klassenrail/AC-3** — Given a `className` that is not a string literal, the rail reports `rails/klassen`, even when the
  content is layout: template literal ``<div className={`flex`} />``, `<div className={cn('flex', 'text-sm')} />`
  (with `declare const cn: (...c: string[]) => string;`), a variable (`const c = 'flex'; <div className={c} />`),
  and `<div className={'flex'} />`. Test: `test/rails/eslint.test.ts`
- **klassenrail/AC-4** — Given `className` via a spread object, `<div {...{ className: 'flex' }} />`, the
  rail reports `rails/klassen`. Test: `test/rails/eslint.test.ts`
- **klassenrail/AC-5** — Given `<div style={{}} />` in `src/web/features/x.tsx` and `<div style={{ color: 'red' }} />` in
  `src/web/routes/x.tsx`, the rail reports `rails/klassen`. Test: `test/rails/eslint.test.ts`
- **klassenrail/AC-6** — Given `<div className="text-sm" />` in `src/web/routes/x.tsx`, the rail reports `rails/klassen`
  (routes fall under the rail too). Test: `test/rails/eslint.test.ts`
- **klassenrail/AC-7** — Given only layout tokens, the rail reports nothing: `<div className="flex flex-col gap-4" />`,
  `<div className="max-w-sm" />`, `<div className="md:flex-row w-1/2" />`, `<span className="sr-only" />`,
  `<div className="flex min-w-0 flex-col gap-4 pb-4 -mt-2 mx-auto" />` and `<Card className="grid grid-cols-2 gap-x-6" />`.
  Test: `test/rails/eslint.test.ts`
- **klassenrail/AC-8** — Given the same forbidden class `<div className="text-sm" style={{}} />` in `src/web/ui/x.tsx`,
  in `src/core/web/ui/x.tsx` and in `src/web/features/x.test.tsx`, the rail reports nothing.
  Test: `test/rails/eslint.test.ts`
- **klassenrail/AC-9** — Given the current code, `pnpm lint` is green without new lines in
  `eslint-suppressions.json`. When this spec was written, `src/web/features` and `src/web/routes` used only
  string literals with layout tokens (among others `flex flex-col gap-*`, `max-w-sm`, `min-w-0`, `pb-4`, `sr-only`, `break-all`,
  `justify-center`, `items-center`, `flex-wrap`) and no `style` or `cn()`; a violation the builder still finds,
  he fixes with a kit component (`Text`, `Heading`, `Stack`, `Inline`) and names in the PR.
  Test: `test/rails/eslint-classes.test.ts`
- **klassenrail/AC-10** — The message contains verbatim `node scripts/kit/code-map.mjs --components <words>` and `framework §7`;
  `pnpm test:unit` (incl. `test/rails/eslint.test.ts`) is green. Test: `test/rails/eslint-classes.test.ts`

## Reuse and UX

n/a — rail without UI. The message points to the existing kit components: `Text`, `Heading`, `Stack` and `Inline`
(`src/core/web/ui/`, exported via `src/web/ui/index.ts`), and to the current list via `node scripts/kit/code-map.mjs --components <words>`.
No states, no visible text in the app, no focus order.

## Docs in the same PR

- `docs/framework.md` §7, bullet **Enforced**: add one reference to the rail ("… and only layout classes
  (`rails/klassen`)"); otherwise unchanged.
- `.claude/rules/web.md`: in the rule on styling in `features/`, `Container` is dropped (does not exist); it becomes
  "`Stack`/`Inline`" and says that `rails/klassen` enforces this, also in `routes/`.
- `CHANGELOG.md` under Unreleased: a line about the new rail `rails/klassen` with a reference to this spec.

## Also affects

- `pnpm lint`, `pnpm test:unit` (rail fixtures), `pnpm ratchet` (docs), `pnpm check:docs-drift`.
- Protected paths: `eslint.config.js` (voorReview gate path, maintenance mode, named in the PR), `.claude/rules/web.md`
  (agent instruction) and `docs/framework.md`: owner approval through the merge.
- Not affected: `check:migrations`, `check:secdef`, `test:db`/policies, `test/security/resources.ts`, permission tests,
  `check:catalog` — no table, route, permission or component.

## Data changes (with grants)

n/a — no table and no migration; the rail lives in `eslint.config.js`.

## Open questions

- **OV-1 ✅ decided** — A spread object with `className` (AC-4) belongs to selector 1 as a known circumvention (framework §1.5
  asks for fixtures for circumventions); an own prop with another name stays outside the rail (see "Known limit").
- **OV-2 ✅ decided** — One responsive prefix per token; `hover:`, `focus:` and other state prefixes are not
  layout and fall outside the allowlist (they come from components).
