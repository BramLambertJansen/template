---
status: approved
namespace: screen-check
---

# Check a screen in one call

## Goal

Whoever builds a screen has one call that looks at everything "accessible and responsive by default" asks and makes a picture, so that a fault on a phone, in dark or with large text shows before the owner sees the screen; a screen without that check is refused, in the template and in every app (piece 3 of [the design track](../../plans/backlog/design-track.md)). Route: ultra, because a check, CI and agent instructions change. The owner merges.

## Roles and who sees what

| Who | What |
|---|---|
| Builder of a screen | adds one entry to `e2e/screens.ts`: how to open the screen with data in it. Calls `checkScreen` in a test of its own for an empty state, an error or an open dialog where that matters |
| Reviewer | judges whether the entry really shows data, whether a state is missing, and looks at the pictures |
| Main session | shows the owner the overview picture of each new or changed screen before landing |
| Owner | sees one picture per new or changed screen; decides beforehand on a repair that visibly changes the look or touches more than two components |

## Data changes (with grants)

n/a — no database. The entries make test accounts and test rows in the database of `ui:check`, as the browser tests do now.

## Routes and error codes

n/a — no route. The messages are under "Reuse and UX".

## Integration

n/a — no external service.

## Copy the shape of

- `e2e/support/ux.ts` (withdrawn) — `uxScreenshot()`: put the page back afterwards; the new helper replaces it
- `e2e/start-screens.spec.ts` — `overflowReport`: name the element that sticks out
- `scripts/kit/style-book.mjs` — `styleBookErrors()`: pure errors that `scripts/kit/catalog.mjs` adds to its own
- `scripts/kit/new-resource.mjs` — `testChanges()`: a change that the generator prints and `check:new-resource` applies
- `test/scripts/style-book-starter.test.ts` — an assembled starter

## Reuse and UX

No screen and no component is added. Three parts: the call, the table of screens, and the pictures.

### The call

`e2e/support/screen-check.ts` exports `checkScreen(name: string, shows: Locator): Promise<void>`. The page is `shows.page()`; `shows` is what the state is about, such as a row of the list, and must stay visible in every combination. `name` holds only letters, digits, `-` and `_`. It gives the test 90 seconds extra, and waits at most 1 second per combination for `shows`, so that the whole list of faults comes out. Under it lies `inspectScreen({ name, shows, folder })`, which writes to `<folder>/<name>/`. The tests with planted faults use it, so that their pictures stay out of the folder that CI uploads. The module works on any page and imports nothing that needs the stack.

```ts
await checkScreen('files-empty', page.getByText(copy.files.empty));
```

In this order, always at a height of 900:

1. **Pictures** of the whole page at 375 and 1280 px, light and dark, plus the overview. First, because the later steps scroll.
2. **axe** through `scanAxe`'s own scan, at 320, 375, 768 and 1280 px, in light and dark.
3. **Layout** at the four widths, at normal text and at 200 %. In light only: the theme sets colors, no sizes.
4. **Focus**, same eight combinations. Last, because leaving a field shows its validation message.

Then width, theme and text size go back to what they were; scroll position, focus and messages of a form do not.

| Fault | What counts | What does not |
|---|---|---|
| sideways scrolling | the page is wider than the screen; or a control or text lies partly on the screen and more than 2 px past its side, also when `overflow-x: hidden` or `clip` hides that | what lies inside its own scroll frame, such as a wide table (see below); what an ancestor with `text-overflow: ellipsis` or `line-clamp` cuts off, when that ancestor itself lies on the screen |
| target under 44 px | a control narrower or lower than 44 px, also a disabled one; 43.5 counts as 44. The label of a field counts along | a link in the middle of a sentence: `display: inline`, with other text beside it in the same element |
| hidden | scrolled to the middle as far as the page allows, the middle of a control or of the first line of a text lies under something `fixed` or `sticky` | something that the user can scroll free |
| focus hidden | a control at the top or bottom edge of the screen gets the focus, and its middle stays under something `fixed` or `sticky` | a disabled control |
| focus not taken | a control with a tab stop does not take the focus, and no other element takes it | a control without a tab stop, also `role="button"` without `tabindex`; one that a new render replaces or that passes the focus on; an invisible field judged by its label |
| text cut off | the box of a text hides more than 2 px sideways, or more than a quarter of the font size in height | `text-overflow: ellipsis` and `line-clamp`; a long value in an `input`, `textarea` or `select` |
| text does not grow | text at 200 % is under 1.5 times normal text at half the width | — |
| axe | every violation of `scanAxe`: contrast, names, structure | — |
| gone | `shows` is not visible | — |

- **A control** is exactly: `a[href]`, `button`, `input` (not hidden), `select`, `textarea`, `summary`, `tabindex="0"` without `role="region"`, and the roles `button`, `link`, `checkbox`, `radio`, `switch`, `tab`, `menuitem`, `menuitemcheckbox`, `menuitemradio`, `option`, `combobox`, `slider`, `spinbutton`, `textbox`, `searchbox`.
- **Not visible, so never judged:** hidden, transparent or `inert`, or at most 2 px wide or high. That is also text for screen readers only, and the skip link until it has the focus. When such a field has a visible label, as in a home-made switch, the label is judged as the control.
- **The label of a field counts along,** with the gap between them, so the check does not prove how high the field itself is.
- **A scroll frame excuses** only when it lies on the screen and was asked to scroll sideways: its `overflow-x` stays `auto` or `scroll` with `overflow-y` set to `visible`. A `main`, a modal dialog and `[aria-modal="true"]` never excuse. A modal dialog is measured as a whole like the page, unless its `overflow-x` is `hidden` or `clip`. A box with `overflow: auto` on both axes that is meant only to scroll down still excuses what is too wide in it; that is missed.
- **"Lies under"** is what a click at that point hits. So an empty wrapper with `pointer-events: none`, as around the toasts, hides nothing, and a toast in it does. Something opaque that lets clicks through is missed.
- **Half the width,** because a media query in `rem` gives the same layout there. Text in `rem` is then exactly twice as large, also a heading such as `text-2xl sm:text-4xl`; text in pixels stays the same. Text sized by the screen alone (`vw`) is missed, and so is a text that is not there at half the width.
- **Text at 200 %** is the text size of the browser itself (`Page.setFontSizes` of Chromium), not `font-size` on `html`. Media queries in `rem` then answer as they do for a real user, and an app that fixes its text in pixels is caught. With `font-size: 200%` on `html`, five screens at 768 px were red in a trial, with faults that no user would see.
- **Theme** is `data-theme` on `html`, as the switch in the topbar sets it. Extra app themes keep their own tests.
- **An open modal dialog:** only what is inside it counts for layout and focus.
- **The dev role switcher** (`#dev-rolwisselaar` and its button) is hidden during the check. It is not in the production bundle, and it lies over text at 200 %. Nothing else can be left out.
- **All faults come in one error,** because a cloud agent only has CI to look with. The same fault in more combinations is one line:

```text
screen-check: <name> has <n> faults
- sideways scrolling: <element, or the page or dialog with its widest element> sticks out <n> px (<where>)
- target under 44 px: <element> is <w> x <h> (<where>)
- hidden: <element> lies under <element> (<where>)
- focus hidden: <element> stays under <element> (<where>)
- focus not taken: <element> does not take the focus (<where>)
- text cut off: <element> (<where>)
- text does not grow: <element> stays <n> px (<where>)
- axe: <rule>: <selector> (<where>)
- gone: what the screen must show is not visible (<where>)
```

`<where>` is a list such as `320 px, text 200 %; 375 px, dark`. `<element>` is its tag, id and the first 40 characters of its name or text; the same line for more than one element gets `(<n> elements)`. An error halfway reads `screen-check: <name> stopped: <the error>`, with the faults found until then below it. A wrong name: `screen-check: "<name>" may hold only letters, digits, - and _`.

`e2e/support/axe.ts` gets `axeViolations(page)`, which returns the list; `scanAxe` calls it and stays the only scan.

### The table of screens

| File | Class in an app | What |
|---|---|---|
| `e2e/screens.ts` | `seed` | `export const screens = { … } satisfies Screens`: one entry per address |
| `e2e/screens.spec.ts` | `kit` | one test per entry: `openScreen`, then `checkScreen` |
| `e2e/support/open-screen.ts` | `kit` | the type `Screens` and `openScreen()`, which runs an entry and judges it. Like `screen-check.ts` it imports nothing of accounts, because `e2e/support/accounts.ts` throws without the stack |
| `e2e/support/own-account.ts` | `kit` | gets `signInAs(page, role)`, which returns the account |

```ts
export const screens = {
  '/admin/accounts': async ({ page }) => {
    await signInAs(page, 'admin');
    await page.goto('/admin/accounts');
    return page.getByRole('row').nth(1);
  },
} satisfies Screens;
```

- **An entry** opens the screen with data and returns the `Locator` that proves it. A screen without data returns its form or its own heading. It gets `{ page, browser }`; with `browser` it opens a second session (`secondDevice`).
- **Role and second step:** `signInAs` makes an account with that role and a second step and signs in with both, so it works whatever the role demands. `createAccount` takes the `Role` of `src/shared/roles.ts` instead of `'user' | 'admin'`, so a role of the app works too.
- **An id in the address:** the key is the address of the router, `/customers/$id`; the entry makes the customer and goes there.
- **The address is checked** in the browser: it must match the key, and not be another key without a parameter (`/customers/new` is not `/customers/$id`). The forms of the router: `$id` is one part, also inside braces with text around it (`{$id}.pdf`), `{-$lang}` one part or none, `$` the rest.
- **An entry cannot pass without a check.** `openScreen` fails when the entry skipped the test or marked it as expected to fail (`skip`, `fixme`, `fail`, also when it caught that), and when the `Locator` is of another page than the one of the test. `e2e/screens.ts` may import nothing but types from `@playwright/test`, in any form (`import * as`, an alias, `import()`), since a skip at the top of the file would silence every screen. The same in a helper that the table imports is not seen by the check: the reviewer looks at it.
- **Late or moving content:** the test waits for the returned `Locator`, not for a silent network. Nothing compares pictures, so a relative time does no harm.
- The tests of the table run in parallel mode, so the workers share them per screen. The halves of CI are consecutive runs of the suite; now all nine screens fall in the second.

**The refusal.** `pnpm check:catalog` gets it: it runs in `gate:fast` here and is a required check in an app. A new pure module `scripts/kit/screen-table.mjs` exports `screenTableErrors({ routeTree, routeFile, table, runner })`: the text of `src/web/routeTree.gen.ts`, a function from a route file (as the route tree imports it, `./routes/_app/index`) to its text, the text of `e2e/screens.ts` or `null`, and whether `e2e/screens.spec.ts` exists. It reads them with the TypeScript parser: the addresses and their route from `FileRoutesByTo`, the entries from the keys of the exported `screens`. A comment or a string elsewhere does not count, and every key is run by the kit's own test. Without `routeTree.gen.ts` there is no message; `typecheck` fails on that already.

**Which addresses need an entry.** Every one, except an address whose route file sets no `component`: that shows nothing of its own, so it merely redirects or groups. A route that shows a screen to one role and redirects another does need one.

- "Sets no `component`" is only: one `createFileRoute(…)({ … })` with its options written out, without `component`, without a spread or a computed key, with nothing chained behind it, `Route` used nowhere else in the file, and no `.lazy(` for that route in the route tree. Anything else needs an entry, so the doubt falls on the strict side.
- A layout route such as `_app` has no address. One with an address of its own (`customers.tsx`) needs an entry, unless it has an index: then the router gives the address to the index, and that file decides. A layout without an address and without an index gets `/` from the router; that `/` needs no entry.
- Tried on router 1.171.0: a route without `component` renders only the layout around it, unless the router sets `defaultComponent`. `src/web/lib/router.ts` does not, and AC-29 keeps it so.

A type was tried first (`Record<address, …>`). It cannot be: `e2e` and the route tree are in two TypeScript projects, and the one of `e2e` has no DOM and no JSX.

```text
<address>: no entry in e2e/screens.ts; add one that opens this screen with data in it
e2e/screens.ts:<line>: <key> is no address of this app; remove the entry, or use the address of the route
e2e/screens.ts:<line>: write each address out as a key; no spread and no computed key
e2e/screens.ts:<line>: import only types from @playwright/test here; an entry cannot skip or expect a failure
e2e/screens.ts needs one "export const screens = { … }" with an entry per screen
e2e/screens.spec.ts is missing; it is the kit's and runs the table
src/web/routeTree.gen.ts: the addresses in FileRouteTypes cannot be read
```

After one of the last three no entry is judged. The last one names the address when only one cannot be read.

### The pictures

Every call writes to `<output folder of Playwright>/screens/<name>/`: `375-light.png`, `375-dark.png`, `1280-light.png`, `1280-dark.png` and `overview.png`. In the runner that is `.runner-output/test-results/screens/`. In the table the name is the address without its first `/`, every other character than a letter, digit or `-` as `_`, and `index` for `/`.

The overview is one picture: phone light, phone dark, computer light, computer dark, side by side, with name, width and theme above each. The phones at full size, the computers at half. Longer than 2400 px is cut, and the label says so. What lies further down inside a part that scrolls by itself, such as a long dialog, is not in the picture. Two addresses that differ only in other characters share a folder, and the later one stays. A page in the same browser puts it together, so no package is needed. The pictures are also there when a fault is found.

**From CI.** One step in the job of `ui:check`, here and in the starter, only when it is green (a red job uploads all of `.runner-output/` already): upload `.runner-output/test-results/screens/` as `screens-<n>`, 7 days, with `if-no-files-found: error` and `include-hidden-files: true`, because the folder starts with a dot. Here that holds for the second half only, the other half gets `ignore`; when the screens ever move to the first half, the second turns red and says so. The pictures show test data only; no entry uses real data, and none opens a state that shows a code, key or link, because others can read the pictures and the messages of a public repository.

The main session downloads that artifact (`gh run download`, `docs/operations/recipes.md`) and shows the overviews to the owner. A cloud session cannot: it has only `gh api`, and the default network refuses the storage of GitHub (tried on 30 December 2026: 403 on `*.blob.core.windows.net`). It then gives the owner the page of the run, with the artifact at its foot, and says so, and works around nothing.

### What it replaces and what stays

- **Goes:** `e2e/support/ux.ts` (withdrawn) with `uxScreenshot`, and its test `e2e/design-ux.spec.ts` (withdrawn).
- **Stays:** `scanAxe`, and `axeAtBothWidths` with its copies in the old tests. Those look at other states and are not rewritten here. A new test uses `checkScreen`, and no new copy is made.
- **Stays:** `e2e/fixtures/shells/text-200.css` and the tests of shells and design system; they look at more tabs and shells than the first.

### The screens that exist now

Nine addresses: `/login`, `/uitnodiging`, `/`, `/account`, `/bestanden`, `/design-system`, `/email-bevestigen`, `/admin`, `/admin/accounts`. All get an entry. Together the entries show: an open invitation, a confirmation link that works, a second session on `/account`, a file, and accounts with different statuses.

A trial of these checks on all nine, with sample answers instead of the stack, found:

| Where | Fault | Repair |
|---|---|---|
| `/account`, 320 and 375 px at 200 % | "End all other sessions" (119 and 64 px) and at 320 "Download data" stick out: the text of a button never wraps (`whitespace-nowrap`, `src/core/web/ui/button-recipe.ts:7`) | a button may wrap when it does not fit. With 4 px of padding above and below, so two lines do not touch its edge; one line stays 44 px high. The measured buttons and tabs in `e2e/fixtures/app-theme-baseline.json` (app-thema/AC-1, AC-2, AC-18) get that padding and nothing else |
| `/design-system`, 320 and 375 px at 200 % | 145 and 90 px too wide; cause not yet found | at the cause, in the page or in one component |

Nothing else: no small target, no contrast fault, no cut-off text. Both look small. The builder compares the pictures before and after at normal text: a visible difference, or a repair in more than two components, goes to the owner first. The same holds for what the real data still brings up. No check is loosened to get green.

### Texts for agents

One rule changes, R-WEB-07, in `docs/framework.md` §5 and, word for word, in `.claude/rules/web.md`:

```text
- **R-WEB-07** Screen work is done after `pnpm ui:check`: every screen has an entry in `e2e/screens.ts` that opens it with data, and `checkScreen` looks at it at 320, 375, 768 and 1280 px, in light and dark and with text at 200 % (`check:catalog`); a feature follows `docs/golden-path.md` (dod, spec screen-check)
```

| File | Change |
|---|---|
| `.claude/skills/new-screen/SKILL.md`, step 5 | **E2E**: an entry in `e2e/screens.ts`; a test in `e2e/` per acceptance criterion; `checkScreen(name, shows)` for an empty state, an error or an open dialog where it matters. The sentence on `uxScreenshot` goes |
| `.claude/skills/adopt-design/SKILL.md`, step 8 | the `reviewer` looks at the overview picture of each changed screen, instead of the screenshots of `uxScreenshot`, next to the mapping document |
| `starter/.claude/rules/web.md`, line 22 | R-WEB-07 as the derivation gives it: the text above without its number and without the brackets at the end |
| `.claude/skills/deliver/SKILL.md`, step 7 | New or changed screen: first show the owner its overview picture (`docs/golden-path.md`). The sentence under the list becomes shorter, because the skill was at its limit of 800 words |
| `.claude/review/ux.md`, line 3 | Read the overview picture of each screen (375 and 1280 px, light and dark), and after it the existing sentence for when there is none. Does its entry in `e2e/screens.ts` show real data? Is a state without a check that matters? |
| `.claude/agents/tester.md`, point 3, and the starter's | `checkScreen` instead of `scanAxe` at 375 and 1280 px |
| `docs/golden-path.md` and `starter/docs/golden-path.md`, step 11 and "A second shell" | the entry and `checkScreen`; a new section "Pictures of a screen": where they are after a local run, how to fetch them after CI, and the link for the owner when the network refuses |
| `docs/dod.md`, line on `ui:check` | the widths, light and dark, 200 % |
| `docs/ui-kit-basics.md`, "Theme and tokens" | the overview instead of `uxScreenshot` |
| `docs/operations/recipes.md` | a row "Pictures of the screens of a PR" with the commands; the sentence that only the owner downloads a `runner-output` artifact stays |
| `docs/template/specs/build-skills.md`, line 224 | "(withdrawn)" directly after `e2e/support/ux.ts` (withdrawn), which `check-docs` asks for a path that is gone |
| `docs/ENVIRONMENT.md` | why a cloud session does not fetch the pictures, and what the owner gets instead |
| `scripts/kit/templates/spec.md.tmpl` and the starter's | `checkScreen` in the line on E2E |

`docs/template/specs/agents-leveren.md`, line 115, tells what was done then and names no path; it stays. `.claude/**` and `.github/**` are changed by the main session.

### A generated screen

`pnpm new:resource` prints, as a change to `e2e/screens.ts`, an entry that signs in with the first role of `--roles`, makes one row through the new API, opens the list and returns the first row. When the spec adds fields, the builder fills them in there.

## Acceptance criteria

AC-1 to AC-23 run on small HTML pages, without the stack: each fault is planted, and beside it stands the nearest page that is right.

- **screen-check/AC-1** — Given a page without faults at 800 x 700 in dark, when `checkScreen` runs, then it passes, the five pictures exist, those of 375 and 1280 are that wide, light and dark differ, and width, height, theme and text size are as before. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-2** — Given a page that is too wide only at 320, only at 375, only at 768 or only at 1280 px, then the error names the element, how far it sticks out, and that width alone. A wide table in its own scroll frame passes. A `main`, a modal dialog, a box that only scrolls down and a frame that itself sticks out excuse nothing, and a block without a control or text is named as the widest on the line of the page. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-3** — Given a button that is partly past the side of the screen, inside `overflow-x: clip` or `hidden`, then the error names it, although the page does not scroll. A long text in an inner element of a box with `text-overflow: ellipsis` at the side of the screen passes. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-4** — Given a row that is too wide only with large text, then the error says `text 200 %` and no combination with normal text. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-5** — Given a page whose layout for 768 px starts at `48rem` and is too narrow for text at 200 %, then it passes, because the browser shows the small layout then. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-6** — Given text in pixels, on the element, through `html`, or only from `40rem` on, then the error says that it does not grow. A heading of 1.5 rem that is 2.25 rem, or 3 rem, from `40rem` on passes. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-7** — Given a text in a box of fixed height that hides the rest at 200 %, then the error names it. It passes with `text-overflow: ellipsis`, with `line-clamp`, for screen readers only, as a long value in an `input` or `textarea`, and as a heading with a line height of 1 in a box that hides. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-8** — Given a contrast that is too low only in light, or only in dark, then the error gives the axe rule and that theme alone. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-9** — Given a button without a name, then the error gives the axe rule and the element. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-10** — Given a control of 43 x 44 or 44 x 43 px, for each kind in the list, and once disabled, then the error names it with its size; 44 x 44 and 43.6 x 44 pass, and so does a small checkbox whose label makes it 44 px. An invisible field with a small visible label is refused. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-11** — Given a small link with text beside it in a sentence, then it passes; the same link alone in its paragraph is refused. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-12** — Given a `fixed` or `sticky` bar at the bottom or at the top and no room for it, then the error names the last or the first control and text under it. With that room there is no `hidden`, also not for a control that lies under the bar until the user scrolls. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-13** — Given a fixed bar with that room but without `scroll-padding`, then the error says `focus hidden` for a control under the bar; with `scroll-padding` it passes. A control with a tab stop that does not take the focus is named. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-14** — Given an empty `fixed` wrapper with `pointer-events: none` over a text, then it passes; with a card in it that takes clicks, the text under the card is refused. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-15** — Given an open modal dialog over a page with a small button, then the page behind it gives no layout fault, and the same button inside the dialog does. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-16** — Given the dev role switcher over a text, then it passes and is not in the pictures; the same element with another id is refused. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-17** — Given a page with three kinds of faults, one of them at two widths, then one error has all three, the last on one line with both widths, and the pictures exist. The same line for more elements says how many; an error halfway keeps the faults found until then. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-18** — Given a `shows` that disappears at one width, then the error says `gone` with that width. Given one that is gone in every combination, in a test with a limit of 5 seconds, then the whole list of faults still comes out. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-19** — Given a page of 3000 px long, then the overview holds four labelled frames in the order above, none longer than 2400 px, and the four separate pictures hold the whole page. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-20** — Given a name with `/`, `..`, a space or nothing, then the call refuses it before it writes. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-21** — Given the keys `/customers/$id`, `/customers/new`, `/report/{$id}.pdf`, `/{-$lang}/about` and `/files/$`, then `/customers/7`, `/report/7.pdf`, `/about`, `/nl/about` and `/files/a/b` pass for theirs; `/customers`, `/customers/7/edit`, `/customers/new` for the first, `/report/7` and `/a/b/about` are refused with key and address. No message holds what stands behind the `?` of an address. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-22** — Given an entry that calls `test.skip()`, `test.skip(true)`, `test.fixme()` or `test.fail()`, also when it catches that or throws after it, then `openScreen` fails and the test ends red, not skipped or as expected. The test starts Playwright as a child process on a small file and reads the outcome. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-23** — Given an entry that returns a `Locator` of another page, then `openScreen` refuses it. Test: `e2e/screen-check.spec.ts`
- **screen-check/AC-24** — Given the stack, then each of the entries in `e2e/screens.ts` passes `checkScreen`, one test per address. Test: `e2e/screens.spec.ts`
- **screen-check/AC-25** — Given a route tree with an address without an entry, then the message names it; given an entry for an address that does not exist, the message names key and line. Test: `test/rails/screen-table.test.ts`
- **screen-check/AC-26** — Given an address that stands only in a comment, in a string, in another object, or in an object inside an entry, then it counts as missing; a spread, a computed key and every form of import of `@playwright/test` that is not for types only each get their own message. Test: `test/rails/screen-table.test.ts`
- **screen-check/AC-27** — Given no table, no exported `screens`, no `e2e/screens.spec.ts`, or a route tree without readable addresses, then the only message is the one for that. Test: `test/rails/screen-table.test.ts`
- **screen-check/AC-28** — Given an address whose route file sets no `component`, then it needs no entry, also as the index of a layout with a screen. With `component`, a spread, a computed key, options in a variable, something chained behind it, a later `Route.update(…)`, or a `.lazy` file it does, also when it redirects in `beforeLoad`. A layout route needs one only when it has an address and no index. Test: `test/rails/screen-table.test.ts`
- **screen-check/AC-29** — Given the installed router, then an address of a route without `component` renders only the layout around it, and one with it renders that too; `src/web/lib/router.ts` sets no `defaultComponent`. Test: `test/ui/route-without-component.test.ts`
- **screen-check/AC-30** — Given this repository, then the addresses that need an entry are exactly the nine above, written out in the test from the files in `src/web/routes`. Test: `test/rails/screen-table.test.ts`
- **screen-check/AC-31** — Given a small app with a screen without an entry, when `check:catalog` runs, then it ends with exit 1 and the message; with the entry it ends with exit 0. Test: `test/rails/screen-table.test.ts`
- **screen-check/AC-32** — Given `pnpm new:resource` with roles, then its plan holds the entry for the new address with the first role, and `screenTableErrors` names the address without it and says nothing about it with it; other screens of an app that miss their entry change nothing in that. Test: `test/rails/new-resource.test.ts`
- **screen-check/AC-33** — Given an assembled starter, then `e2e/screens.ts` has class `seed`; `e2e/screens.spec.ts`, `e2e/support/screen-check.ts`, `e2e/support/open-screen.ts` and the test of AC-29 have class `kit`; `e2e/screen-check.spec.ts` is not in it; and its own `check:catalog` ends with exit 0. Test: `test/scripts/screen-check-starter.test.ts`
- **screen-check/AC-34** — Given both workflows, then the job of `ui:check` has the upload step, only when it is green, with the folder that `checkScreen` writes to in the runner, and red without pictures as said above; no other job has it. Test: `test/rails/screens-ci.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The same name twice in one run | the later pictures replace the earlier | n/a |
| A toast lies over the screen | it is `fixed`, so it can give `hidden`; the entry waits until it is gone | n/a |
| A menu that closes when the width changes | `gone`; test it at one width in a test of its own | n/a |
| Many screens need the same preparation | an own function beside the table; the key stays written out | n/a |
| An app moved `/login` or removed `/bestanden` | the table is the app's: `check:catalog` names the entry and the address | n/a |
| A part of a screen that comes in after the returned `Locator` | return the last part, or wait for it in the entry | n/a |

## Also affects

- **Existing tests that change,** each with its reason in the PR:
  - `e2e/design-ux.spec.ts` (withdrawn) goes with `uxScreenshot`; AC-1 and AC-19 hold the pictures. Its criterion ontwerp-overnemen/AC-13 gets the new text "`checkScreen` writes pictures of 375 and 1280 px wide and puts the page back" with `Test: e2e/screen-check.spec.ts`, and the test of AC-1 names it too; withdrawing it would need an ADR. The other places in that spec that name the two files get "(withdrawn)" after the path. The owner lands this removal.
  - `test/rails/fixtures/renamed-path-classes.json`: the row `["e2e/ontwerp-ux.spec.ts", "e2e/design-ux.spec.ts", "kit"]` goes. `test/scripts/kit-update-renames.test.ts` asks that an update writes each new name in this list, and the starter no longer has this one. The test itself does not change; an update still removes the old file, as every kit file that the release lacks.
  - `test/rails/new-resource.test.ts` and `new-resource-security.test.ts`: three exact lists of the printed changes get `e2e/screens.ts`. Without that file in the app there is no change to print.
  - `test/starter/account-classes.test.ts` (account-module/AC-95) and `test/scripts/starter-classes.test.ts` (kit-app-parts/AC-44, AC-48, AC-94): their exact lists of app files get `e2e/screens.ts`, which a kit test imports and which opens the account screens.
  - `e2e/support/accounts.ts`: the type of the role only; no test changes.
  - Unchanged when 375 and 1280 stay in the opening line of `ux.md`: `test/rails/reviewer-ux-mode.test.ts` and `test/rails/sharper-reviewer.test.ts` (line 149). To run: `test/rails/adopt-design-skill.test.ts`, `test/scripts/starter-screen-rules.test.ts`, `test/scripts/component-search-starter.test.ts`, `test/scripts/style-book-starter.test.ts`, `test/rails/catalog-purpose.test.ts`, `test/rails/ci-in-parts.test.ts`, `test/rails/workflow-shared-steps.test.ts`, `test/scripts/starter-versions.test.ts`.
- **`.kit/starter.json`:** `e2e/screen-check.spec.ts` under `exclude`; `e2e/screens.spec.ts` under `kit`, `e2e/screens.ts` under `seed`, `e2e/design-ux.spec.ts` (withdrawn) out; `test/ui/route-without-component.test.ts` and the new script of `scripts/kit/` in the lists and under `kit`.
- **`scripts/kit/gates.mjs`:** the description of `check:catalog` names the table.
- **Lint:** the rules on axe stay; `e2e/support/axe.ts` remains the only file that imports it.
- **Checks:** `check:catalog` (stricter), `ui:check` (longer), `check:new-resource`, `check:budget` (the PR names the growth; the starter's screen rules grow from 4034 by about 200 bytes and stay under 4608), `check:language`. No migration, policy, permission, `security definer` or `test/security/app/resources.ts`.
- **Plan:** the pieces that say "it passes the check of piece 3" mean an entry in the table, plus `checkScreen` for their other states.
- **Changelog:** a new fragment (`kind: added`). Under "When updating": the update adds `e2e/screens.ts` with the screens of the starter; remove the ones the app does not have and add one for each of its own. `pnpm check:catalog` names them and is a required check, so the whole update waits until every screen has its entry and passes. Replace `uxScreenshot` by `checkScreen`. A fault in a screen of the app is the app's to repair; one in `src/core` is reported to the kit with `pnpm issue:lesson`, and the update waits for that repair.

## Out of scope

Real phones and Safari, a screen reader, a comparison with earlier pictures, extra app themes, rewriting the old browser tests, content cut off inside a frame that lies wholly on the screen, a control that cannot be scrolled into the screen from above or below (a `fixed` panel higher than the screen), a bar over the focus in an app that scrolls inside a frame instead of the window, a check that a state is missing or that data is real (the reviewer), and the order of the Tab key.

## Test plan

- Order: the developer stubs `screen-table.mjs` and the helpers in `e2e/support/`; the tester writes the tests; then the build, then the entries, then the repairs.
- **Where the tests run.** The planted faults run in CI in `ui:check`. They need no stack, so they also run in a cloud session with `pnpm exec playwright test e2e/screen-check.spec.ts`, once the browser of this Playwright version is there; the container of 30 December 2026 has an older build (1243, asked is 1260), and the trial started that one by its path. AC-24 needs the stack: `pnpm ui:check` with docker, otherwise CI. All else is `test:unit`.
- **CI time.** Now 343 and 261 seconds for the two halves; the new tests fall in the second. In the trial, on 4 cores, the eight axe scans took about 2 seconds per screen and 6 on `/design-system`; layout, focus and pictures together under 1. With signing in, the estimate is 5 to 10 seconds per screen and 1 to 2 per planted page, on two workers: 50 to 100 seconds more for the second half, so about as long as the first. A hundred screens in an app: about 8 minutes, within the 30 of the job.
- **Measure** on the PR: the times of both jobs against the last run on `main`, and the time per test in the log of `ui:check`. More than 60 seconds longer for the slowest half: axe in dark only at 375 and 1280 px, for every screen the same, with the numbers in the PR. Layout and focus cost too little to gain anything.
- In the PR, by hand: the overview of all nine screens, shown to the owner; the pictures before and after each repair; `git grep -n uxScreenshot` finds only the changelog, withdrawn text, `agents-leveren.md` and this spec.

## Open questions

- **OV-1 ✅ decided** — All existing screens go through the check now. Small faults are repaired in this piece; a visible change of the look, or a repair in more than one or two components, goes to the owner first (owner, 30 December 2026).
- **OV-2 ✅ decided** — Only the state with data is required. Empty, error or an open dialog: the builder adds them where they matter, and the reviewer judges that (owner, 30 December 2026).
- **OV-3 ✅ decided** — The owner gets one overview picture per new or changed screen, phone and computer, light and dark together, shown by the agent before landing (owner, 30 December 2026).
- **OV-4 ✅ decided** — No list of exceptions, only a route that merely redirects does not count; a link in the middle of a sentence need not be 44 px; CI may get slower, and when it is too much not every combination runs for every screen; every check has a planted fault (told to the owner on 30 December 2026, no objection).
