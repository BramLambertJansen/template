---
status: approved
namespace: component-search
---

# Component search and the screen rules in an app

## Goal

An agent in an app finds the component that already does what it needs, the app's own first, then those of the framework, then what still lives in one screen, and has the rules for screens at hand (piece 1 of
[the design track](../../plans/backlog/design-track.md)). Route: ultra, because the rules and skills that change are agent instructions in every app. The owner merges.

## Roles and who sees what

| Who | How it searches |
|---|---|
| Main session, architect, developer, tester; template and app | `node scripts/kit/code-map.mjs --components <word...>` |
| Reviewer, template and app | Grep on `@purpose` in `src/web/ui` and `src/core/web/ui`: the same lines, without a new right |
| Template only | `facts.mjs where --components <word...>` gives the same answer, as `where` already passes its words on; the reviewer may not use it there. `facts.mjs components` keeps its answer (every component with its variants, also internal ones); its heading ends in `` ; search on purpose: node scripts/kit/code-map.mjs --components <words> `` |

The role gate, the guard of the starter and every `allowed-tools` stay as they are.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route. The exit codes are under "Edge cases".

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/code-map.mjs` — options, limits as exported constants, the answer as `{ status, stdout, stderr }`, the byte limit
- `scripts/kit/catalog.mjs` — a check on the TypeScript program of `uiSource()`, with exported functions and a small CLI
- `scripts/kit/starter-overlays.mjs` — a derived starter file whose cuts must each match exactly once
- `test/rails/catalog-app-part.test.ts` — a small app as fixture for the catalogue

## Reuse and UX

No component is added; what exists gets a line that says what it is for, and one search over those lines.

### The line of a component

The one source is a JSDoc tag directly above the component, in its own file:

```text
/** @purpose Asks for a yes before something is deleted or cannot be undone. Also: are you sure, warning, modal. */
```

- It says what the component is for, not how it looks. `Also:` is optional and holds the other words an agent may use. This is how a search works with another word than the name: the words stand with the component,
  so there is no word list to keep and no model or dependency.
- English, one line, at most 160 characters, no ` @` in it (TypeScript would cut the line there without a word), with at least three words that are not in the name (this refuses `TODO` and `The button component`). No check can see that a line is wrong; the reviewer reads it.
- Existing `//` comments above a component stay; the tag comes under them, directly above the declaration.

**Framework component:** exported by `src/web/ui/kit.ts`, wherever it is declared. Each needs a line, parts such as `CardHeader` too: 84 today, none has one. `pnpm check:catalog` refuses a missing or wrong one, in the template and in
an app (an app never edits those files, so it cannot turn red there by its own work). An internal component of `src/core/web/ui`, one that `kit.ts` does not export, needs no line and is not in the search: no screen can import it.

**Own component:** declared in `src/web/ui`, exported from its file, and not exported by `kit.ts`. A component of core is never `own`, also not when `index.ts` exports it again. Without a good line `check:catalog` refuses it, as a framework one ([style-book](style-book.md)); the search finds it by name and says that the line is missing.

A part with a dot, such as `Table.Row`, uses the line of its parent, in the check and in the search. The search shows a part as a hit of its own only when a word of the question is in the part's own name (`Row`); otherwise only the
parent, so that the parts of one component never fill the answer.

Messages of `check:catalog`, verbatim:

```text
<Name>: no @purpose line above it (<file>)
<Name>: the @purpose line needs one line of at most 160 characters with three words that are not in the name (<file>)
```

Both are errors, for a framework component and for an own one.

### The search

`--components` is an option of the code map, the command every app already has for finding things. A second command would be one more to know, and a plain word search in the code map keeps its meaning.

**Modules.** A new `scripts/kit/component-search.mjs` holds the index, the matching and the answer. `code-map.mjs` loads it with a dynamic import, only for `--components` and after its own check that
`typescript` is there; without the option nothing changes. The module must not import `code-map.mjs`: that file ends in a top-level `await`, so a cycle would never finish. It gets what it needs
(`keyOf`, `keysOf`, the root, the limits) as arguments. It takes its components from `uiSource()` in `scripts/kit/catalog-source.ts`, which already ships. `uiSource()` gets an option to
also read every file of `src/web` and `src/core/web`, so that a screen without a route counts; `check:catalog` does not use it. `components()`, `catalogueErrors()` and the index of `/design-system` keep their output.

**Component in a screen.** The owner chose on 30 December 2026 that the search also shows these, apart and by name: duplicate work often starts with something that stayed inside one screen, and an agent that sees it can move it instead of copying it.
It is a component by the same rules as the other two, declared at the top level of a file in `src/web/features`, exported or not. Not counted: tests, the catalogue (`src/web/features/design-system/`,
`src/web/features/app-examples/`) and a page, which is a component that a file in `src/web/routes` refers to. Route files themselves are not read for it: they stay thin. In this repo five count today, such as `DeleteDialog` in `files-page.tsx`.
It needs no `@purpose` line, and `check:catalog` never names it.

**What is compared.** The words of the question with three texts of a component: its names (declared and imported), its line, and the values of its variants (`destructive`, `sheet`). Of a component in a screen only its name. Both sides go through
the same steps, again and again until nothing changes, because one round leaves `close` and `closed` apart:

1. `keyOf` of the code map: lower case, singular and plural equal.
2. The first ending that fits goes: `at` when at least five letters stay; `ing`, `ion`, `ed`, `er` or `e` when at least three stay.
3. A last `i` after a consonant becomes `y` (`copied`, `copy`).
4. Of a double last consonant one goes (`dragged`, `drag`), but not of `ss`, and of `ll` only when at least five letters stay (`cancelled`, but not `fill`).

Tried on some 280 word families of screens and on the 645 words of the English texts here. It joins `delete`, `deleted`, `deleting`, `deletion`; `confirm`, `confirmation`; `navigate`, `navigation`. It keeps apart what `Also:` can
cover: `edit` and `editor`, `notify` and `notification`, `compare` and `comparison`. It also joins some words that differ: `header` and `heading`, `state` and `station`, `plan` and `plane`, `late` and `later`. That is accepted: it adds a hit, and a word
that matches without a cut comes first.

From the question only, these filler words are dropped:
`a an and any are for from in into is it of on or that the this to when with`. If nothing is left, nothing is found.

**Which and in what order.** Three groups, always in this order: `own`, `framework`, `in a screen`. In a group come the components with the most matching words, and those with one less; the rest is noise. Then: more words that
match after step 1 alone; more words in the name; more users; name; path.

**Used by.** The number of files under `src/` that refer to the component outside an import or export statement, followed through the barrel, a rename and `Table.Row` forms with the type checker of the program (`<Table.Row>` counts for `Table.Row` and for `Table`). Not
counted: the file that declares it, `src/web/ui/index.ts` and `kit.ts`, tests (the test rule of the code map, and `testing.ts(x)`), `*.gen.ts`, the catalogue (`src/web/features/design-system/`,
`src/web/features/app-examples/`) and `src/web/dev/`. Another component that uses it counts. Files in `src/web/features` and `src/web/routes` are named first.

**The answer.** The shape, with made-up counts:

```text
own (1 of 12)
- StockBar · Shows how full a stock is. Also: level, progress. · src/web/ui/stock-bar.tsx:9 · used by 3 (src/web/features/stock/stock-page.tsx, src/web/features/home/home-page.tsx, +1)
framework (2 of 84)
- StatTile · Shows one number with its label and trend. Also: figure, kpi. · src/core/web/ui/stat-tile.tsx:31 · used nowhere
- Notice · … · src/core/web/ui/notice.tsx:14 · tone=error|info|success|warning · used by 6 (…)
in a screen (1 of 5)
- StockLevel · src/web/features/orders/order-page.tsx:48
Not shared yet. If it fits, move it to src/web/ui (skill new-component); do not copy it.
```

- `(n of m)`: matches and all components of the group. An empty group shows `own (0 of 12)` and no lines, so an agent sees that it was searched.
- A hit in a screen has only its name and place, because its use outside its own file says nothing. The line `Not shared yet. …` stands once below that group, only when it has hits.
- The name is the one to import; a second import name follows as `SidebarShell, AppShell`. Without a line the text is `no @purpose line`. Variants only when there are any.
- Limits: 8 for `own` and for `framework`, 4 for `in a screen`, 2 users, the purpose cut at 160 characters (a path or name never), 6144 bytes in all, counted and cut as in the code map (`… 5 more in framework: --all`). `--all` lifts them. `--json` gives
  `{ "components": { words, groups } }` with the same limits on numbers.

**Only the third group matches.** That is an answer, exit 0, but a name says little. Its last line is then: `Nothing shared matches by purpose; try other words, or leave them out for all names`.

**Nothing found in any group.** The agent is better at other words than a script, so it gets the names to choose from. Stderr: `No component matches "<words>"; try other English words for what it must do, or pick a name below`. Stdout: the overview. Exit 1.

**Without a word**, the overview, by name, within 6144 bytes. When it does not fit, names go from the end of a list, in this order of lists: in a screen, framework, no good line, used nowhere, own. Each list keeps its heading with the full count and ends in `… <n> more: --all`:

```text
Own components (12): Gauge, StockBar, …
Framework components (84): Accordion, …
In a screen (5): DeleteDialog, FileField, …
Own, used nowhere (1): Gauge
Own, no good @purpose line (1): Gauge
Usage: node scripts/kit/code-map.mjs --components <word...> [--all]
```

"Used nowhere" is only listed for own components: in an app most of the framework is not used yet. A report, never a refusal. A name that is in two screens counts twice and is written once.

**With R-UI-03.** Moving a component out of a screen counts as a new component: it is made in the same PR, called new there with the screen it came from, and the owner decides in the PR. It moves with its line, export, example and row, the first screen uses it too, and what the framework has in it is derived, not forked.

### The screen rules in an app

The starter gets `.claude/rules/web.md` with `paths: ["src/web/**"]`. Claude Code loads such a file when an agent reads a file under that path, so a session that touches no screen pays nothing, and `AGENTS.md` and `CLAUDE.md` of the
starter do not grow. Because the loading is work of the runtime, the repo file also names it: every screen skill reads that file first.

**One source.** `starter/.claude/rules/web.md` is an overlay in `scripts/kit/starter-overlays.mjs`, derived from `.claude/rules/web.md`, which `check-docs` holds equal to the rulebook. Of each rule line the derivation drops the R-id and the source in
brackets at the end; an app has no rulebook. The parts "How" and "Built" stay behind: `docs/golden-path.md` of the starter covers them. A rule line whose id is in neither list below, or a line between the head and "How" that is no rule line in the usual form, stops the derivation, so a new screen rule cannot be forgotten.

- Taken: R-UI-01 to R-UI-07, R-UI-09, R-WEB-01 to R-WEB-05, R-WEB-07, R-CODE-07.
- Left out: R-EXC-03 (its exceptions are in core; the guard is in R-WEB-01) and R-WEB-08 (the catalogue page is the kit's).

| Rule | In the template | In the app |
|---|---|---|
| R-UI-02 | `; the account module imports the base kit directly` | nothing |
| R-UI-02 | `a base component for every app through a PR in the template` | `` something every app needs: file a lesson (`.claude/skills/deliver/lessons.md`) `` |
| R-UI-01 | `node scripts/kit/facts.mjs tokens` | `node scripts/tokens.mjs` |
| R-CODE-07 | `` formatting only through `lib/format.ts` `` | `` formatting only through `useFormat()` `` |
| R-UI-03 | `` (for every app: R-UI-02)` `` | nothing |

Its head, verbatim after the frontmatter:

```text
# Rules for screens

Read before planning or editing `src/web`. This file is the kit's: an update replaces it. What this app adds goes in `CLAUDE.app.md`, "Screens and text".
```

**R-UI-03** gets one text that holds in both repositories, in `docs/framework.md` and `.claude/rules/web.md`:

```text
Search first on what it must do, in English: `node scripts/kit/code-map.mjs --components <words>`; extend the recipe; if nothing fits: make it once in `src/web/ui`, from tokens and existing parts, usable for a second screen (skill `new-component`), and call it new with its reason in the PR, where the owner decides (for every app: R-UI-02); only a layout for the whole app is proposed first
```

**Update.** The file has class `kit` through `.claude/**`: `kit:update` adds it, replaces it later, and `check:kit` sees an edit. An app that already has a file with that name gets the existing block `taken` and moves its text to `CLAUDE.app.md` first.

### Instructions that change along

| File | Change |
|---|---|
| `.claude/repo.md` and `starter/.claude/repo.md`, "Facts" | `` Components: search on what it must do, in English: `node scripts/kit/code-map.mjs --components <words>`. `` In the starter also: `` Screen rules: `.claude/rules/web.md`, before planning or editing `src/web`. `` To stay under its limit of 2048 bytes it drops what `AGENTS.md` or its own form already says: where specs are, the plain code map, "in doubt the higher", and the barrel, which the search replaces. |
| `.claude/skills/new-screen/SKILL.md`, before the steps | "Look up the components and permissions that exist" becomes: the parts and their sources stand in the table of the skill `design`, which searches each on what it must do ([design-skill](design-skill.md)); the permissions that exist are looked up |
| `.claude/skills/new-component/SKILL.md` | step 1: "Look up the components that exist" becomes "Search on what it must do, twice with other words"; end of step 1: `` A hit under `in a screen` that fits: move that one, and let its screen use it from `src/web/ui`; never copy it. ``; end of step 2: `` Directly above it one line: `/** @purpose <what it is for>. Also: <other words>. */`. `` |
| `.claude/skills/spec/SKILL.md`, step 3 | the search in place of `facts.mjs components` |
| `starter/.claude/skills/spec/SKILL.md`, step 3 (a second copy) | "name existing components" becomes `` name existing components, searched as "Facts" in `.claude/repo.md` says `` |
| `.claude/review/ux.md` | `` A new component: read its `@purpose` line and those of its neighbors (Grep in `src/web/ui` and `src/core/web/ui`). Is the line right, and could a neighbor have done it? Does another screen in `src/web/features` have the same (Grep)? `` |
| `eslint.config.js`, message of `classes` | the search in place of `facts.mjs components`; the starter names a script today that no app has |
| `scripts/kit/templates/spec.md.tmpl` | the same; the cut for it in `starter-overlays.mjs` goes |

The two screen skills, `.claude/review/` and the repo file reach an app through the assembly; of these only the repo file and the skill `spec` have a second copy. `design`, which took the place of the old design skill in piece 4, points to "Facts" ([design-skill](design-skill.md)).

**What stays.** `AGENTS.md`, the template agents architect, developer and tester, and the line at the start of a session (`rails/hooks/lib/workflow.mjs`) keep `components` as a section of the facts. That is enough: its first line names the search, and the skills they follow for a screen or a spec send to the search itself. The agents of the starter do not name it.

**For the next pieces.** Piece 2 ([style-book](style-book.md)) refuses an own component without a line and keeps why a component exists in the style book; what it is for stays here. Piece 4 calls the same command. Neither moves a line.

## Acceptance criteria

"The search" is `code-map.mjs --components` in a small app in a temporary git repo, unless the criterion says otherwise.

- **component-search/AC-1** — Given an own and a framework component whose lines match the words, the framework one better, and one in a screen whose name matches, then the answer has `own`, `framework` and `in a screen` in that order, each with its component. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-2** — Given a line with one word of a family, then every other word of it finds it, also in capitals: `delete`, `deletes`, `deleted`, `deleting`, `deletion`; `close`, `closes`, `closed`, `closing`; `choose`, `choosing`; `filter`, `filters`, `filtered`, `filtering`; `collapse`, `collapsed`; `confirm`, `confirmation`; `navigate`, `navigation`; `copy`, `copied`; `drag`, `dragged`; `cancel`, `cancelled`. These do not find each other: `date` and `data`, `form` and `format`, `mode` and `model`, `close` and `closet`, `file` and `fill`. `header` does find `heading`, after a component with `header` itself; given a component with the variant value `sheet`, then `sheet` finds it. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-3** — Given the question `a button for the menu`, then only `button` and `menu` count; given only filler words, then nothing is found as in AC-9. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-4** — Given components of one group that match three, two and one of the words, then the first two are shown in that order and the third is not; with an equal number, the word that matches after step 1 alone comes first, then the one in the name, then more users, then the name. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-5** — Given a hit with a line, two import names, a variant and three users, then its line has import names, purpose, `file:line`, variant and users in the shape above. Given a component with seven parts whose shared line matches, then only the parent is a hit; with `row` in the question `Table.Row` is one too. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-6** — Given a component used in a routed screen, in a screen without a route, under another name, as `Table.Row`, in another own component and in one of core, and also in its own file, both barrels, a test, `testing.tsx`, an example, a catalogue file and `src/web/dev/`, then `used by` counts exactly the first six files. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-7** — Given a component that only its test and the catalogue use, then its hit ends in `used nowhere` and the exit code is 0. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-8** — Given 300 own components and 300 in screens that all match, with lines and paths of 160 characters and names of 40, then the text is at most 6144 bytes with at most 8 and 4 of them, and shown plus left out equals the total per group; `--all` shows all 600. Given that those 300 own components are also used nowhere and without a line, then the overview has the same bound, all five headings with their full count, a count of what is left out in each cut list, and a list is cut only when the lists before it in the order above are empty; `--all` cuts nothing. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-9** — Given words that match nothing in any of the three groups, then stderr is the line above, stdout the overview and the exit code 1. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-10** — Given no word, then the overview names every component in its group and lists an own component that is used nowhere and one without a good line; a framework component that is used nowhere is not listed as such, and one in a screen is in no list but its own; exit 0. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-11** — Given an own component without a line, then its name finds it and the hit says `no @purpose line`. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-12** — Given the scripts without `node_modules`, then the search says `✗ typescript is missing: run scripts/bootstrap.sh`, exit 1, without a stack trace; an unknown option beside `--components` gives the usage line, exit 2. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-13** — Given an internal component of `src/core/web/ui` and a part with a dot whose parent has a good line, both without a line of their own, then `check:catalog` is green. Given a component that `kit.ts` exports, declared in `src/core/web/ui` or in `src/web/ui`, without a line, then `check:catalog` ends with exit 1 and the first message; with an empty line, one of 161 characters, one over two lines, one with ` @mention` in it, or one that only repeats the name: the second message. Test: `test/rails/catalog-purpose.test.ts`
- **component-search/AC-14** — Given an own component with any fault of AC-13, then `check:catalog` ends with exit 1 and the same message as for a framework component; twelve of them are all named. Test: `test/rails/catalog-purpose.test.ts`
- **component-search/AC-15** — Given this repo, then the framework components of the search are exactly the names that a plain reading of `src/web/ui/kit.ts` gives (value exports in PascalCase, read without `catalog-source.ts`), an alias counted with its component. Test: `test/scripts/component-search-repo.test.ts`
- **component-search/AC-16** — Given this repo and 25 questions in a fixture, each with the component it must find, written by the tester before the first `@purpose` line exists and at least 12 without a word of the component's name, then each finds its component among the first five of `framework`. A miss is repaired in the line, never in the fixture. Test: `test/scripts/component-search-repo.test.ts`
- **component-search/AC-17** — Given an assembled starter with one own component added, used in one screen, one used nowhere and one that lives in a screen, when its own `scripts/kit/code-map.mjs --components` is asked for a purpose that the first shares with a framework component, then both are found, own first, each with its line and where it is used, a search for the second says `used nowhere` with exit 0, and the name of the third finds it under `in a screen`. Test: `test/scripts/component-search-starter.test.ts`
- **component-search/AC-18** — Given the assembled starter, then `.claude/rules/web.md` is there with class `kit` and `paths` `src/web/**`, equals the derivation, has one line per taken rule and at most 4608 bytes, and every path in backticks that starts with a top-level folder of the app (`src/`, `docs/`, `.claude/`), every `pnpm` script and every `node` script it names exists there. Names of lint rules (`rails/router`) stand without backticks and are no paths. Test: `test/scripts/starter-screen-rules.test.ts`
- **component-search/AC-19** — Given that file, then it has no R-id, ADR number, `(spec …)`, `framework §` or `facts.mjs`; given a source with a rule line whose id is in neither list, with one in another form (`* **R-UI-07**`, `- **R-WEB-99**: x`), or without one of the cuts, then the derivation throws and names it. Test: `test/scripts/starter-screen-rules.test.ts`
- **component-search/AC-20** — Given the assembled starter, then no text or message in `.claude/`, `docs/`, `scripts/` or `eslint.config.js` names `facts.mjs components`, `.claude/repo.md` names the search and the rules file, and the skill `spec` names the search or "Facts" in the repo file. Test: `test/scripts/starter-screen-rules.test.ts`
- **component-search/AC-21** — Given in `src/web/features` an exported component, one that is not exported, one with a separate `export default`, a page that a route file refers to, a hook, a constant that is no component, a component inside another function, one in a test, one in the catalogue and one in the examples, and a component in a route file, then `in a screen` has exactly the first three, each once and under its own name. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-22** — Given a component in a screen with a matching `@purpose` line, variant value and file name but another component name, then those words do not find it; its name does, and the hit is only name and `file:line`, with the line `Not shared yet. …` once below the group. Without a hit in the group that line is absent. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-23** — Given words that match only a component in a screen, then `own` and `framework` show 0, the hit and the line `Nothing shared matches by purpose; …` follow, stderr is empty and the exit code is 0; with a hit in `own` or `framework` that last line is absent. Test: `test/scripts/component-search.test.ts`
- **component-search/AC-24** — Given a component in a screen without a line, then `check:catalog` ends with exit 0 and does not name it. Test: `test/rails/catalog-purpose.test.ts`
- **component-search/AC-25** — Given this repo, then `facts.mjs where --components button --json` equals the standalone script with the same words and `--json`, and the heading of `facts.mjs components` names the search. Test: `test/scripts/component-search-repo.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Called from a subfolder | the root of the repo, as the code map | exit 0 |
| A file in the UI folders or in `src/web/features` with a syntax error | the other files are answered; `check:catalog` and `typecheck` name the error | exit 0 |
| An app that exports a core component again in `index.ts` | `framework` when `kit.ts` has it too; otherwise not in the search, and `check:catalog` is already red (missing from `kit.ts`) | exit 0 |
| Two screens each have a component with the same name | two hits, each with its place | exit 0 |
| A page without a route yet | counts as in a screen until a route refers to it | exit 0 |
| A component in a screen with a name that says nothing (`Row`) | not found by what it does; the price of name only | exit 0 or 1 |
| Used only through `import('…')` that names no component (a computed path, a default export) | says `used nowhere`, and a page loaded that way stands under `in a screen`; reason why this is a report and no refusal | exit 0 |
| No `src/web/ui/kit.ts` | the search cannot tell what the framework has: stderr `✗ src/web/ui/kit.ts is missing: the components of the framework cannot be found` | exit 1 |
| A symlink or a file git ignores in `src/web` or `src/core/web` | read, as `typecheck` and `check:catalog` do; only names, lines and variants of components are printed | exit 0 |
| Words in another language | nothing found; the message asks for English | exit 1 |
| The answer to a search that found only weak hits | the agent reads the lines and asks again with other words (`new-component`, step 1) | exit 0 |

**What can go wrong.** A wrong or vague line sends the agent to the wrong component: AC-16 and the reviewer guard it. Agents may still not search: the retros of apps and piece 15 show it. The search builds the TypeScript program of the app (about 3 seconds here, 247 files), slower than the plain code map.

**Undo.** Revert the PR, after that of [style-book](style-book.md), which builds on the module; the next release then removes the rules file and the module from an app. The lines in an app's own components are comments and can stay.

## Also affects

- `.kit/starter.json`: `files` gets `scripts/kit/component-search.mjs`; `classes` already covers it. The new tests stay in the template: they take almost a minute, an app does not change this module, and AC-17 proves it in an assembled starter.
- Specs: [code-map](code-map.md) ("Module", the usage line, a reference under "Out of scope" for its synonyms) and [klassenrail](klassenrail.md) (the quoted message).
- Docs: `docs/design-system-catalogue.md` (how to look up a component; the line under "Extending and checking"), step 9 of `docs/golden-path.md` and `starter/docs/golden-path.md` (search first; an own component has its line), the header of `scripts/kit/code-map.mjs`.
- Existing tests that change, because this spec changes the text: `test/rails/eslint-classes.test.ts` (the message), `test/scripts/code-map.test.ts` where it quotes the usage line. Lines of skills quoted in `test/rails/build-screen-skills.test.ts` are checked first.
- A fragment in `docs/template-changelog.d/` (`kind: added`) with, under "When updating": give each own component its line; until then `pnpm check:catalog` names it.
- Checks: `check:catalog` (stricter for the kit), `ratchet`, `lint`, `typecheck`, `check:language`. No migration, policy, permission, route or `test/security/app/resources.ts`. `src/core/web/ui` gets comments only.

## Out of scope

The style book and the refusal of an own component without a line (piece 2). The skill `design` (piece 4). The lines on the `/design-system` page. Rules for API and database in an app. A list of synonyms, translation, or a model. Lines, use counts or a refusal for components in a screen, and components declared in route files.

## Test plan

- Order: the developer stubs `component-search.mjs`; the tester writes the tests and first of all the 25 questions of AC-16; then the build. The commit order shows that the questions were there before the lines.
- `component-search-starter.test.ts` assembles once and links `node_modules` of this repo; no test asserts milliseconds.
- In the PR: the time and bytes of three searches and the overview, here and in the assembled starter; the bytes of the starter's `AGENTS.md` and `CLAUDE*.md`, unchanged.
- In the PR, once: the time of a search on a generated app of about 1,000 screen files. There is no cache now; the number tells whether one is ever needed.
- In the PR, by hand, as no test can show it: a fresh session in an assembled starter that opens a file in `src/web` has the screen rules loaded, for the main session and for the `developer`. If a subagent does not get them, the line in the repo file is the route, and the PR says so.

## Open questions

- **OV-1 ✅ decided** — Does the search also show components that still live in one screen? Yes, apart from the normal hits and by name (owner, 30 December 2026).
