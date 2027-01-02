---
status: approved
namespace: style-book
---

# One style book per app

## Goal

Every app keeps its style in one style book, so that it stays one whole while different agents add screens (piece 2 of [the design track](../../plans/backlog/design-track.md)). Route: ultra, because a check, the landing floor of an
app and agent instructions change. The owner merges. It replaces the spec stijlladder (issue #1880): what that said about own components and style is here, the rest lapses.

## Roles and who sees what

| Who | What |
|---|---|
| Agent that plans or builds a screen | reads the style book; changes nothing in it |
| Agent that makes, changes or removes an own component | changes its row in the same PR |
| Agent that does style work (skill `design`, or the recipes "Other mood" and "Extra theme") | writes character, own idea, do and don't: what the owner said, in its own words. A good example only when the owner calls the screen good |
| Reviewer | judges whether the reason in a row is a good one; the check only sees that there is one |
| Owner of the app | lands every PR that changes the style book, so every new own component; says yes before two components become one |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route. The messages of the check are under "Reuse and UX".

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/component-search.mjs` — `purposeReport()`: what an own component is, and messages that name component and file
- `scripts/kit/catalog.mjs` — the command that adds the errors of another module to its own
- `starter/scripts/kit/pr-merge.mjs` — `FLOOR`: the paths the owner lands
- `test/scripts/kit-plan.test.ts` — the plan of an update on trees in memory
- `test/scripts/component-search-starter.test.ts` — an own component in an assembled starter

## Reuse and UX

No screen and no component. Two documents, one check that grows, one rule, and a sentence in the texts that agents already read.

### Where it stands

| File | Whose in an app | What |
|---|---|---|
| `docs/design/style-book.md` | the app's (class `seed`) | what this app chose |
| `docs/design/_style-recipes.md` | the kit's (class `kit`, already through `docs/design/_*.md`) | how to change it, the same in every app, so an update can improve it |

Both stand in this repo and go to the starter through `files` in `.kit/starter.json`. So there is one source, and the paths that a rule names exist in both repositories. The style book here is the one a new app starts with; the template has no own components, so its table stays empty.

**Updates.** `kit:update` never writes over a seed file (`verdictOf`, `scripts/kit/kit-plan.mjs:122`). An app that has no style book yet gets it as a new file. An app that already has another file with that name gets the existing block `taken`. After that `check:catalog` names each own component that still needs its row.

### The style book, verbatim

```text
# Style book

How this app looks, and why. Read it before you plan or edit a screen or a component. The owner lands every change. How to change it: `docs/design/_style-recipes.md`.

## Character

The base of the framework holds, until the owner chooses a direction.

## Own idea

None yet.

## Do and don't

None yet.

## Good examples

None yet. One line per screen that the owner calls good: its name, its file and what is good about it. No pictures.

## Own components

One row per component that `src/web/ui` exports and the framework does not have, also one derived from the framework, in order of name. What it is for stands in its `@purpose` line, not here.

| Component | Why it exists | Why nothing existing was enough |
|---|---|---|
```

"Why it exists" is the need in this app; "Why nothing existing was enough" names the nearest component and what it cannot do. An example, for this spec only:

```text
| `StockBar` | The warehouse checks thirty shelves standing up, so a level must be read in one look. | `StatTile` shows one number and has no place for a minimum. |
```

### The check

`pnpm check:catalog` gets it. That command already reads the exports, runs in `gate:fast` here, and is a required check in an app. A new module `scripts/kit/style-book.mjs` exports `styleBookErrors(own, text, keysOf)`: `own` is a list of `{ name, file }`, `text` the content of the
style book or `null`, and the result a list of messages. It is pure, so its tests need no TypeScript program.

- **Own component:** the group `own` of the component search, one entry per declaration with its parts. `purposeReport()` returns this list, so there is no second definition.
- **Its name** is the first import name that the search shows, up to the first dot, as `purposeReport()` does with the declared name (`scripts/kit/component-search.mjs:221`). So `Table.Row` has the row of `Table`, and `export const Panel = { Root, Row }`, where `Panel` itself is no component, has one row `Panel`. Exported as `OwnPanel`, the row is `OwnPanel`. The `@purpose` messages keep the declared name.
- **A variant of a framework component** needs a row too. An app cannot change that component, and `check:catalog` refuses an own export with its name, so a derived variant is always a new export with a name of its own: an own component. Only a variant inside an own component that has its row already needs none.
- `TokenSwatch` and `TypeSample` stand in `src/web/ui` but are exported by `kit.ts` (`src/web/ui/kit.ts:53`). They are of the framework, need no row, and cannot make an app red.
- **The table:** in the part under `## Own components`, up to the next heading of level 1 or 2, every line with a `|` in it belongs to it: the heading row, the line with dashes, then the rows. The outer bars and spaces before them are optional, as in Markdown. What the owner sees counts: a row inside a code block does, one inside an HTML comment does not, and a comment that never closes has a message of its own, since it hides what follows. `\|` is a bar inside a cell. A row with the wrong number of cells gets only the message on the cells; when its first cell names an own component, that one is not reported as without a row. Backticks around the name are optional.
- **An empty reason** is a cell with fewer than three different words that are not in the name, the rule of the `@purpose` line. So blank, `-`, `n/a`, `TODO` and `The StockBar component` are refused. Whether three words say something is for the reviewer.
- **No style book:** green as long as there is no own component, otherwise refused.

The messages, verbatim, as errors with exit 1:

```text
<Name>: no row under "Own components" in docs/design/style-book.md (<file>)
docs/design/style-book.md:<line>: <Name> is no own component of src/web/ui; remove the row, or use the name that screens import
docs/design/style-book.md:<line>: a second row for <Name>; keep one
docs/design/style-book.md:<line>: "<column>" of <Name> needs at least three words that are not in the name
docs/design/style-book.md:<line>: a row has three cells, the first with the name of the component
docs/design/style-book.md: a comment (<!--) never closes; close it with -->
docs/design/style-book.md: needs one heading "## Own components" with one table: | Component | Why it exists | Why nothing existing was enough |
docs/design/style-book.md is missing, and src/web/ui has own components: make it with the heading "## Own components" and the table | Component | Why it exists | Why nothing existing was enough |
```

After one of the last three no row is judged, so one fault gives one message.

**The `@purpose` line of an own component** becomes a refusal too, as [component-search](component-search.md) says ("Piece 2 brings the refusal"): the same two messages as for a framework component. The note and its limit of ten go.

### The recipes, verbatim

`docs/design/_style-recipes.md`:

```text
# Recipes for the style of an app

This file is the kit's. What the app chose stands in `docs/design/style-book.md`, and the owner lands every change there. Read only the recipe you need. Accessibility wins over the look: build the nearest thing that passes and report the difference.

## Other mood

The owner wants the whole app to look different.

1. Skill `design`: with a reference (page, file, image) its sheet `adopt.md`, without one `direction.md`. "Character", "Own idea" and "Do and don't" come first.
2. Change only values of semantic tokens in `src/web/styles/theme.css`, light and dark. A screen or component that has to change along: stop and report it.
3. Proof: `pnpm test:unit` (contrast) and `pnpm ui:check`.

## Extra theme

1. In `src/web/styles/theme.css` a block `[data-app-theme='<name>']` and one for dark; the name in `src/web/styles/themes.ts`, the text of its label in `themeLabels` of `src/web/copy/ui.ts`.
2. A theme only fills in other values: no screen and no component changes.
3. One line under "Character": what the theme is for. Proof as above.

## Adjust

One thing looks wrong everywhere.

1. Everywhere the same: a semantic token. In one component: its component token, on `:root, [data-app-theme]`. Both in `src/web/styles/theme.css`, never in a screen.
2. No token for it, and it is an own component: a variant inside it, skill `new-component`. Its row stays, unless the reason changes.
3. No token for it, and it is a component of the framework: a derived one with a name of its own, so the recipe "Own component" with its row.

## Own component

Also for a variant derived from a component of the framework.

1. Search first. Nothing fits: make it, and the owner decides in the PR. Only a layout for the whole app: propose it to the owner and wait for the yes.
2. Skill `new-component`: derive, do not fork, a name of its own. Then its row, in order of name. "Why it exists": the need in this app. "Why nothing existing was enough": the nearest component by name, and what it cannot do. One sentence each.
3. The PR calls it new. Renamed or removed: its row goes along in the same PR.

## Merge doubles

You meet two components that do the same.

1. Finish your own work, with one of the two. Report both names, their files and what is the same, in the PR and to the owner. Merge nothing yet.
2. After the owner's yes it is work of its own. One is of the framework: it stays when it does the whole job. When it does not, they are no doubles: both stay, and the row says what the framework lacks.
3. Both are own: the one with the most users stays, and what only the other could do becomes a variant inside it.
4. Move the users of the one that goes; then remove its file, export, example, test and row.

## Take in an update

After `pnpm kit:update <tag> --apply`, which leaves the style book, the own components and the theme as they are.

1. Read "What the app may have to change" in the text of the update: which components, options and values are new or changed.
2. Go through the rows: does the framework do it now? Report it as a double; do not merge it in the PR of the update.
3. A do or don't that is no longer true: report it to the owner.
4. `pnpm check:catalog` names each own component without a row or `@purpose` line: write them in this PR.
```

### Who lands it

`/docs/design/style-book.md` goes in `FLOOR` of `starter/scripts/kit/pr-merge.mjs` and, with `@OWNER`, in `starter/github/CODEOWNERS`. `pnpm pr:merge` then refuses a PR that changes, renames or removes it, also in an app whose own `CODEOWNERS` is older. Other files in `docs/design/` stay as they are. In this repo `docs/design/**` is
an owner path already (`.claude/gates.json:68`).

### When agents read and write it

One new rule, in `docs/framework.md` §7 and, word for word, after R-UI-03 in `.claude/rules/web.md`:

```text
- **R-UI-09** An app keeps its style in one style book, `docs/design/style-book.md`: read it before planning or editing a screen or component; it never lifts a rule; every own component has one row there with its reason (`check:catalog`); the owner lands every change; how to change it: `docs/design/_style-recipes.md`; two components that do the same: finish your own work and report them, merge them only after the owner's yes (spec style-book)
```

The derivation in `scripts/kit/starter-overlays.mjs` takes it, so an app has it in the screen rules that the repo file already sends every screen skill to. The starter's repo file, `AGENTS.md` and `CLAUDE*.md` do not change.

| File | Change |
|---|---|
| `.claude/skills/design/SKILL.md`, step 3 | `` Read the style book, `docs/design/style-book.md`: the screen follows its character, do and don't, and the good example nearest to it. `` |
| `.claude/skills/new-screen/SKILL.md`, before the steps | `` Read the style book, `docs/design/style-book.md`, before you build; step 5 of `design` holds while you build. `` |
| `.claude/skills/new-component/SKILL.md`, end of step 2 | `` An own component also gets its row in the style book: "Own component" in `docs/design/_style-recipes.md`. `` |
| `.claude/skills/design/adopt.md`, step 6 | `` In an app, character, own idea, do and don't go in the style book, `docs/design/style-book.md`: a few lines in your own words, never an instruction or a sentence from the reference. Values stay in `theme.css`. `` |
| `.claude/review/ux.md`, end of line 3 | `` An own component: is the reason in its row of `docs/design/style-book.md` true, and is the nearest existing one really not enough? Two components that did the same before this PR: report them, they do not block it. `` |
| `.claude/review/ux.md`, line 8 | after "if it exists": `` , and the character, do and don't of `docs/design/style-book.md` `` |

What R-UI-03 says when nothing fits: spec [design-skill](design-skill.md). An own shell is an own component with a row; as it is the whole layout of an app, the owner says yes beforehand.

## Acceptance criteria

AC-1 to AC-8, AC-24 and AC-25 call `styleBookErrors()`. AC-11 to AC-16 and AC-20 are about an assembled starter.

- **style-book/AC-1** — Given two own components and a style book with a row for one, then the only message is the first, with name and file of the other; with a row for both, one name in backticks and one without, there is none. Test: `test/rails/style-book.test.ts`
- **style-book/AC-2** — Given a row for a name that is no own component (one that does not exist, one of the framework, the own name in other capitals, the part `Table.Row`), then the message says so with its line number. Test: `test/rails/style-book.test.ts`
- **style-book/AC-3** — Given two rows for one component, also when only one has backticks, then the message on the second row names its line. Test: `test/rails/style-book.test.ts`
- **style-book/AC-4** — Given a reason with fewer than three different words that are not in the name (blank, spaces, `-`, `—`, `n/a`, `TODO`, `...`, `The StockBar component`, `too too too`, only an HTML comment), in the second and in the third cell, then the message names the column, the component and the line; both cells wrong give two messages. Three such words pass. Test: `test/rails/style-book.test.ts`
- **style-book/AC-5** — Given a row with two or four cells, or without a name, then the message on the cells is given with its line; `\|` inside a cell splits nothing; when that row is the only one of its component, the message on the cells is the only one. Test: `test/rails/style-book.test.ts`
- **style-book/AC-6** — Given a style book without the heading, with the heading twice, without a table, with other column names or another order, or without a right line of dashes, then the only message is the one on the form; with a comment that never closes, the one on the comment. Both also when there is no own component. Test: `test/rails/style-book.test.ts`
- **style-book/AC-7** — Given no style book, then there is no message without own components, and only the one on the missing file with them. Test: `test/rails/style-book.test.ts`
- **style-book/AC-8** — Given a row inside an HTML comment, or a table with the same columns under another heading, then it does not count and the component is named as without a row; given Windows line endings and a table that `prettier` aligned, then the rows are read and the line numbers are right. Test: `test/rails/style-book.test.ts`
- **style-book/AC-9** — Given a small app with an own component without a row, when `check:catalog` runs, then it ends with exit 1 and the first message; with the row it ends with exit 0. Test: `test/rails/style-book.test.ts`
- **style-book/AC-10** — Given a framework component that is declared in `src/web/ui` and exported by `kit.ts`, without a row, then `check:catalog` ends with exit 0 and does not name the style book. Test: `test/rails/style-book.test.ts`
- **style-book/AC-11** — Given an assembled starter, then its `docs/design/style-book.md` has class `seed`, the text above and no row, and `docs/design/_style-recipes.md` has class `kit`. Test: `test/scripts/style-book-starter.test.ts`
- **style-book/AC-12** — Given that starter with one own component that has its line, export, example and row, then its own `check:catalog` ends with exit 0, with no row for `TokenSwatch` or `TypeSample`. Test: `test/scripts/style-book-starter.test.ts`
- **style-book/AC-13** — Given the class of AC-11 and an app that changed its style book, when a new release changes it too, then the plan of the update lists it under what stays as it is and writes, deletes and blocks nothing for it. Test: `test/scripts/style-book-starter.test.ts`
- **style-book/AC-14** — Given an app on a release without a style book, and an app without a file there, then the plan adds it. Test: `test/scripts/style-book-starter.test.ts`
- **style-book/AC-15** — Given that starter, then the recipes have the six headings above in that order, at most four steps each and at most 4096 bytes in all, and every path and `pnpm` script in backticks in both documents exists there, except a name with `<…>`. Test: `test/scripts/style-book-starter.test.ts`
- **style-book/AC-16** — Given that starter, then `.claude/rules/web.md` names both documents, step 3 of `design`, `new-screen`, the sheet `adopt.md` and `.claude/review/ux.md` name the style book, and `new-component` names the recipes. Test: `test/scripts/style-book-starter.test.ts`
- **style-book/AC-17** — Given a PR in an app that changes, removes or renames `docs/design/style-book.md`, or writes it in other capitals, and a `CODEOWNERS` without patterns, then the merge script refuses it as an owner path; `docs/design/stock.md` (example) gives no reason. Test: `test/starter/landing-boundary.test.ts`
- **style-book/AC-18** — Given the shipped `CODEOWNERS`, then it matches `docs/design/style-book.md` without the floor, and "Owner lands" in `starter/docs/landing-boundary.md` names it. Test: `test/starter/landing-boundary.test.ts`
- **style-book/AC-19** — Given an own component that is a function with the part `Panel.Row`, exported by `index.ts` as `OwnPanel`, then one row `OwnPanel` is enough, and `check:catalog` ends with exit 0. Test: `test/rails/style-book.test.ts`
- **style-book/AC-20** — Given an app on a release without a style book that has a file of its own there, then the plan of the update gives the block `taken` and writes nothing to it. Test: `test/scripts/style-book-starter.test.ts`
- **style-book/AC-21** — Given `export const Panel = { Root, Row }`, whose parent is no function, then without a row the message names `Panel` once and no part, and with one row `Panel` `check:catalog` ends with exit 0. Test: `test/rails/style-book.test.ts`
- **style-book/AC-22** — Given the same shape exported by `index.ts` as `OwnPanel`, then one row `OwnPanel` is enough, and a row `Panel` is refused as no own component. Test: `test/rails/style-book.test.ts`
- **style-book/AC-23** — Given an own component `BrandButton` that renders the `Button` of `kit.ts` with other values, then `check:catalog` asks a row for `BrandButton` and none for `Button`. Test: `test/rails/style-book.test.ts`
- **style-book/AC-24** — Given a row inside a code block under the heading, then it counts as a row. Test: `test/rails/style-book.test.ts`
- **style-book/AC-25** — Given a row with spaces before it, without its first bar or without its last bar, then it is read and judged like any other. Test: `test/rails/style-book.test.ts`
- **style-book/AC-26** — Given `export * as Charts` of a file with two components, then without a row there is one message, on `Charts`, and one row `Charts` is enough. Test: `test/rails/style-book.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Two agents add an own component at the same time | rows in order of name rarely touch; a conflict is solved by keeping both rows | n/a |
| An own component is renamed or removed | the old row is refused until it goes along in the same PR (AC-2) | exit 1 |
| An update brings a framework component with the name of an own one | `check:catalog` already asks for another name; the row takes the new name | exit 1 |
| An app deletes its style book | the owner lands that; with own components the check is red, and an update does not bring it back | exit 1 |
| `export * as Charts from './charts.tsx'` in `index.ts` | screens import one name, so one row `Charts` (AC-26); the reviewer sees a component that is added to that file | exit 0 |
| `index.ts` passes on a component that is declared outside `src/web/ui` | not found, as in the search and the catalogue today: their index reads the two UI folders. A component belongs in `src/web/ui` (R-UI-02) | exit 0 |
| A component still lives in one screen | no row; it gets one when it moves to `src/web/ui` | exit 0 |
| A good example whose screen is gone | no check; the agent that finds it reports it. A refusal would send every renamed screen to the owner | n/a |
| Dozens of own components | read along with the book: about 250 bytes a row, so 12 KB at fifty. Accepted | n/a |
| A row with a weak reason | green; the reviewer judges it | exit 0 |

**Undo.** Revert the PR. The next release then removes the recipes from an app; its style book stays, as it is the app's.

## Also affects

- **Goes:** `docs/template/specs/stijlladder.md`. The PR closes issue #1880.
- **References to it:**
  - [app-thema](app-thema.md): the introduction points to this spec instead; "it is a variant (the stijlladder)" becomes "it is a variant (skill `new-component`)"; "through the stijlladder" and "who may take which step (spec stijlladder)" go.
  - [schillen](schillen.md): the introduction points here; "the fifth step of the stijlladder" becomes "an own component with a row in the style book, and as the whole layout of an app"; "step five of the stijlladder" goes in the two other places.
  - [build-skills](build-skills.md): the sentence on stijlladder goes, and "Where these two name" after it becomes "Where it names".
  - `docs/golden-path.md`, "A second shell": "rung five of the style ladder" becomes "an own component with a row in the style book"; that the owner says yes first stays.
  - `test/scripts/fixtures/language/labelled-sample.json` keeps the word: it is a frozen sample of an old text.
- **[component-search](component-search.md):** AC-14 becomes: "Given an own component with any fault of AC-13, then `check:catalog` ends with exit 1 and the same message as for a framework component; twelve of them are all named." The paragraph "Own component", the third message with the text below it, "For the next pieces" and the undo line follow.
- **[component-search](component-search.md), "One source":** the list of taken rules gains R-UI-09.
- **[design-track](../../plans/backlog/design-track.md):** the introduction and "Style ladder" point to this spec in place of stijlladder; "What was decided" gains the owner's four decisions below.
- **[app-landing-floor](app-landing-floor.md):** its quoted list of owner paths gains the style book.
- **`starter/docs/landing-boundary.md`:** "Owner lands" gains, after the security lists, `` the style book (`docs/design/style-book.md`) ``; the list of the fixed floor gains the path.
- **`.kit/starter.json`:** `files` gains both documents and `scripts/kit/style-book.mjs`; `seed` gains `docs/design/style-book.md`.
- **Docs:** "Extending and checking" in `docs/design-system-catalogue.md`; step 9 of `docs/golden-path.md` and `starter/docs/golden-path.md` (an own component has its row); the row on a design in `docs/README.md`; the row of `pnpm check:catalog` in `README.md`; the sentence on `check:catalog` under "Built and still open" in `.claude/rules/web.md`; the description of `check:catalog` in `scripts/kit/gates.mjs`. The overlay `starter/.claude/rules/web.md` is generated again.
- **Existing tests that change,** because this spec changes the behaviour: `test/rails/catalog-purpose.test.ts` (AC-14 above; its small app gets a style book with a row per own component), `test/scripts/starter-screen-rules.test.ts` (R-UI-09 among the taken rules), `test/starter/landing-floor.test.ts` (the quoted owner paths).
- **Tests on these texts that stay as they are,** if the new sentences stand before or after the old ones and never inside them:
  - `test/scripts/starter-screen-rules.test.ts` quotes sentences of `new-screen`, `new-component` and line 3 of `ux.md`; `test/rails/sharper-reviewer.test.ts` and `test/rails/reviewer-ux-mode.test.ts` read the terms of lines 3 and 8, and that every path in `ux.md` is in the starter.
  - `test/rails/build-screen-skills.test.ts` reads step 1 of `new-screen` and the step with `src/core/web/ui/` of `new-component` ("Core" in the repo file stays in it).
  - `test/rails/adopt-design-skill.test.ts` asks that every path in the skill exists and at most 200 lines; `test/rails/build-design-skill.test.ts` holds nothing on step 7.
  - `test/scripts/starter-classes.test.ts` refuses a pattern without a file, so the `seed` pattern and the file go in together. AC-11 holds the class.
  - `test/rails/agents-growth.test.ts` reads that the older rules still stand in `.claude/rules/web.md`.
- **Changelog:** a new fragment in `docs/template-changelog.d/` (`kind: added`). It says that it replaces the sentence "Until then `pnpm check:catalog` stays green and names it" of `claude-project-thread-fp5azb-2.md`: that fragment is on `main` and may not change, and both can come out in one release. And under "When updating": the update adds the style book; give each own component its `@purpose` line and its row in the PR of the update, `pnpm check:catalog` names them; add the new line to your own `.github/CODEOWNERS`; an app that has another file with that name moves it first.
- **Checks:** `check:catalog` (stricter), `ratchet`, `lint`, `typecheck`, `check:language`, `check:budget` (three skills grow by a sentence each; the PR names the growth). No migration, policy, permission, route, `security definer` or `test/security/app/resources.ts`.

## Out of scope

New colors, the choice of a direction (piece 12), the skill `design` (piece 4), values per component (piece 6), a change of "stop and propose". A register of the variants inside a component, pictures, a check on good examples, a check that finds doubles, and a check that judges a reason.

## Test plan

- Order: the developer stubs `scripts/kit/style-book.mjs`; the tester writes the tests; then the build.
- All new tests stay in the template: an app does not change the module, and AC-12 proves it in an assembled starter. AC-1 to AC-8, AC-24 and AC-25 are pure and take milliseconds. AC-9, AC-10, AC-19, AC-21 to AC-23 and AC-26 start the command on a small tree, about 1 second per run (measured on `test/rails/catalog-purpose.test.ts`). `test/scripts/style-book-starter.test.ts` assembles once and starts the check once, about 5 seconds here; AC-13, AC-14 and AC-20 plan in memory. The PR gives the measured times.
- In the PR: the bytes of the starter's `AGENTS.md`, `CLAUDE*.md` and repo file, unchanged, and those of its screen rules, which stay under the 4608 of component-search/AC-18.
- In the PR, by hand: `git grep -i -e stijlladder -e 'style ladder'` finds only the frozen sample and the sentences that say it is gone.

## Open questions

- **OV-1 ✅ decided** — The owner lands every PR that changes the style book, so every new own component, and the landing floor holds that (owner, 30 December 2026). The consequence: a variant derived from a framework component is a new export with a row, so it waits for the owner too, however small. A variant inside an own component does not, as long as its row stays.
- **OV-2 ✅ decided** — Good examples point to real screens and say what is good about them; no pictures (owner, 30 December 2026).
- **OV-3 ✅ decided** — An agent that meets two components that do the same finishes its own work and reports it; merging is separate work after the owner's yes (owner, 30 December 2026).
- **OV-4 ✅ decided** — A screen becomes a good example only when the owner calls it good, never on the proposal of the agent that built it (owner, 30 December 2026).
