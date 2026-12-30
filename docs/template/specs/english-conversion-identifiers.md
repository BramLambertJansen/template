---
status: approved
namespace: english-conversion-identifiers
---

# English conversion, phase 7: identifiers

## Goal

Every Dutch name in code (variable, function, parameter, class, type, property, import and export) becomes English, and
each rename is proven to change nothing else (ADR 0116, plan `docs/english-conversion.md`, "Phase 7 — identifiers").
What apps receive goes first. A tool renames, a check reads the proof from the diff, and seven PRs do the work.

Facts at `origin/main` 25ec8b3a0 (2026-12-29). A name is Dutch when one of its camelCase words is in
`.kit/parser-dutch-words.json` or in the `dutch` list of `.kit/language-words.json`. The counts are distinct names per
file, summed. They are rough: those lists miss words (`antwoord`, `zend`, `invoer`, `actie`, `klasse`, `rij`, `afronden`)
and flag a few English ones, and they were taken before #1927, which gives the last export fields English names.

- 831 code files, about 7,950 file-names, about 2,100 distinct names. Files that go to an app (`.kit/starter.json`,
  `starter/`): 227 files, about 1,330 file-names.
- `pnpm typecheck` reads nearly all code, also every `.mjs` (`checkJs` in `tsconfig.node.json`). Outside it: `starter/`,
  `test/rails/fixtures/`, `eslint.config.js` and `.dependency-cruiser.mjs`. Most code in `starter/` is made from a file of
  the template by `scripts/kit/starter-overlays.mjs`, and `test/scripts/starter-overlays.test.ts` is red when a copy lags.
- The language service of `typescript` loads the project in about 4 s and finds the references of one name in
  milliseconds; `tabel` in `test/security/resources.ts` has 9 references in 5 files.
- 614 exported names and properties are Dutch; 206 of them also occur as a whole string or as a JSON or YAML key, 52 of
  those in files for apps. Typecheck does not see such a reader.
- A check on new Dutch names, replayed on the last 120 merges, finds 12 PRs that gain more Dutch names in a file than
  they lose (the rule for texts, ADR 0132). The only false alarms were `en` (the locale in `validationTextsEn`) and `op`.
- An app registers resources in `test/security/app/resources.ts` with the Dutch fields and values of
  `test/security/resources.ts`; `scripts/kit/new-resource.mjs` holds those fields as text and prints them as a change
  to take over; it does not write that file.
- The UI texts have English names, and the API contracts too once #1927 is on `main`, before part A.

Decisions, confirmed by the owner with the merge (the reasons that change ADR 0116: ADR 0135):

- D1 **The tool renames, the check proves.** `scripts/kit/rename-identifiers.mjs` finds references through the language
  service, in both projects of `tsconfig.json` together (`src/shared` is in both). Check A5 does not trust the tool: it
  derives the renames from the diff (rule 1). Nothing is listed in `.kit/rename-map.json`.
- D2 **What proves what.** A5: inside a file only names changed, each variable, type and import still points to the same
  declaration, and no property is swapped or split. A5 across files: each import and property that changed still means the
  same declaration, wherever it stands; typecheck alone accepts another name of the same type. Typecheck: no reference is
  left behind on exported names and on properties that a type requires. The list of rule 3 and the tests: what is read as text, and optional properties. The assembled starter
  in CI (`check:new-resource`): the code in `starter/`.
- D3 **One list of names per PR**, outside the repository, pasted in the PR body. An entry covers a file or a directory, so
  `naam` → `name` is one entry for an area. The main session makes it, following `docs/glossary.md`; a word without a row
  goes under "Proposed terms" of the PR.
- D4 **Commits.** What the tool wrote, or printed for Edit: `Invariance: rename`. Everything else (strings, docs, readers, the changelog):
  `Invariance: none`, read line by line by the reviewer. `pnpm check:invariance <base>..HEAD --require-trailer --one-kind`
  is green before each push, with its output in the PR.
- D5 **App-facing names change without an alias**, as the API names did. The old name fails `pnpm typecheck` in an app, and
  the changelog fragment lists old and new. No reader at run time only was found: app code is all under typecheck and
  `deploy/` holds no code. This includes the fields and values an app writes in its rows (D6). One case passes the
  typecheck of an app: an old **optional** field that reaches a row through a spread. The changelog names those fields
  apart, with the search to run: `rol`, `updateRij`, `rij` and `afronden`. Parts B and C go out in one template release.
- D6 **The rows an app registers** (`test/security/resources.ts`) change in part B, together with the generator:

  | Now | New |
  |---|---|
  | `ResourceRegel`: `rol`, `tabel`, `createTweede`, `updateRij`, `rij`, `lijst`, `afronden` | `ResourceRow`: `role`, `table`, `createSecond`, `updateRow`, `row`, `list`, `finish` |
  | `RouteKlasse`, `Actie`, field `actie` | `RouteClass`, `Action`, field `action` |
  | scope `'eigen-account'`, `'eigenaar'` | `'own-account'`, `'owner'` |
  | `AfrondContext`: `antwoord`, `zend`, `pad`, `invoer`, `tekst` | `FinishContext`: `answer`, `send`, `path`, `input`, `text` |

- D7 **A new Dutch name is red** in a PR from part A on, through `check:language` (rule 4). The line `Dutch-kept: <reason>`
  in the PR body lets one stay, as for texts (ADR 0132).
- D8 **Names that stay in phase 7:**
  - a name that follows the database: `beheer`, `src/api/db/schema.ts` (database track);
  - a name that code outside the repository's code reads: an environment variable, a key of `.claude/gates.json` or
    `.kit/`, a field in a file, output or a GitHub payload (phases 8 and 9);
  - a name made from a file name, as in `src/web/routeTree.gen.ts` (phase 8);
  - a Dutch word that a parser matches (phase 9), and a Dutch name that a test of the conversion tools needs;
  - an old name in the text of a spec under `docs/template/specs/`: it goes in phase 8, in one pass with the file names on
    the same lines.

  A field of an output that only this repository's own code reads (`--json` of `feiten`, `leespad` and `meting`) is a
  name like any other and changes in phase 7.
- D9 **Parts**, one PR each, one after another. Every PR moves all references of its names, wherever they are, so `main`
  stays green after each:

  | Part | Declared in | Files | File-names | Route |
  |---|---|---|---|---|
  | A | the tool, A5, the names in `check:language` | — | — | ultra |
  | B | apps: `src`, `e2e`, `test/security`, `test/api`, `test/setup` and the other `test/` trees of the manifest | 181 | 752 | ultra |
  | C | apps: the files of the manifest in `scripts`, `rails/eslint`, `test/rails`, `test/scripts` and the root; `starter/`, and every template file that `scripts/kit/starter-overlays.mjs` copies to it | 48 | 617 | ultra |
  | D | factory: `rails/hooks`, `test/hooks` | 157 | 1,785 | ultra |
  | E | factory: the rest of `scripts/kit` and of `src`, `e2e`, the root | 91 | 1,520 | ultra |
  | F | factory: the rest of `test/rails`, with `test/rails/fixtures`, `test/docs`, `test/starter`, `test/security` | 194 | 1,782 | full |
  | G | factory: the rest of `test/scripts` | 153 | 1,449 | full |

  Parts B to E are ultra because they touch auth and database code, the update of an app, the role gate or a gate script
  (R-WORK-04). A part that touches one of those through a reference is ultra too. Parts C to G go out as one PR, ultra:
  the owner asked on 2026-12-29 to finish without waiting per part, and a shared name touches several parts at once.
- D10 `.claude/hooks/` (7 files, 43 file-names, all local) goes to phase 8, which opens those files with the owner's
  approval anyway.
- D11 **On a conflict** nobody resolves a renamed line by hand: the branch starts again from `origin/main` with the same
  list. A part lands while few other PRs are open; an open branch merges `main` and follows its typecheck.

## Roles and who sees what

n/a — names for developers. No app role or permission changes. The refusals of the role gate keep their verdict and text:
the attack corpus and its tests stay green with their expected texts unchanged (part D).

## Data changes (with grants)

n/a — no table, migration or grant. Database names stay (D8).

## Routes and error codes

n/a — no route or error code changes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/invariance-tokens.mjs` — `renameCompare`, which rule 1 replaces.
- `scripts/kit/check-language.mjs` — `extractUnits`, `deltaOf` and `settleMoves`: rule 4 judges names the same way.
- `test/scripts/invariance-rename.test.ts` — the cases of A5.

## Reuse and UX

- Existing components: n/a — no UI. Reused: `typescript` and `prettier`, both already present, and `hasRecallWord` in
  `scripts/kit/parser-keywords.mjs`. No new dependency.

Rules of part A:

1. **A5** (`rename` commits, a code file). The changed names are paired in order.
   - The old text with only those names replaced, formatted with the Prettier settings of the repository, equals the new
     text byte for byte. A file that Prettier ignores is compared without formatting. So a changed string, number or
     operator is red, and a line that Prettier wraps differently is not.
   - **Variables, functions, types and imports:** each one that has a declaration in the file points to the same
     declaration as before; one without a declaration there (a global) stays as it was. So a missed reference and a clash
     with a name in scope are red, and the same name in two separate functions is fine.
   - **Properties** (key, access, destructuring key, JSX attribute), which are often declared in another file: within one
     file an old name gets one new name, and two old names never get the same new name. An old name may also stay in
     places, because another type can have it. So a swap (`{ van, tot }` to `{ from, to }` with `x.van` to `x.to`) is red.
   - A property, import or export never takes a name that the same run renames away as one of those (`a` to `b` while `b`
     changes too), in this file or another: two names that trade places would pass typecheck, also in a file that did not
     change. A real chain goes in two runs.
   - **Across files**, in `check:invariance` for each run of `rename` commits: TypeScript reads the code before and after
     the run. Each changed import, export and property that it can resolve must lead to the same declaration before and
     after; a key of an object, a JSX attribute and a destructuring key count for the property of the type they fill or
     read. So `hasRole` to `isMember`, when both exist with the same type, is red. A changed property access without a
     declaration on either side (untyped data) is red too, and so is a changed key in an assignment that takes an object
     apart (`({ naam: a } = row)`, also in `for … of`) when its type cannot be read: such a change goes in a `none`
     commit. For a key in an object that no type knows, see the marks of `--names`. Changed code outside
     typecheck has only the rules per file; `--names` prints those files, and the reviewer reads them in full.
   - A code file that moves in a `rename` commit is red: files are renamed in phase 8, with kind `paths`.
   - A shorthand is a variable and a property, each under its own rule: `{ naam }` becomes `{ name }`, `{ naam: name }`
     or `{ name: naam }`.
   - In a comment a whole word may change only as a pair that the code of the same run renames (types in JSDoc are code
     for the typecheck of `.mjs`).
   - `--names` prints each pair once with its number of files. It marks a property that breaks the rule above across the
     files of the run, a new property name that a file already used, and a changed key in an object whose type does not
     know it (`toEqual({ … })`, a `Record`, `any`): there no proof across files exists. The PR explains each mark.
2. **The tool**: `node scripts/kit/rename-identifiers.mjs <list.json> [--dry-run]`. The list holds
   `{ "in": "<file or directory/>", "old": "…", "new": "…" }`. The longest `in` wins; `old` equal to `new` means it stays.
   An entry `{ "value": "eigenaar", "new": "owner" }` is a string value (D6): only listed under rule 3, never written.
   All edits are computed on one state of the code and judged by A5 per file in memory; one red file means nothing is written.
   It also refuses an item with both `value` and `in` or `old`, an entry that TypeScript cannot rename, two entries that
   give one place a different name (also `old` equal to `new`), and a `tsconfig` with errors.
   Edits under `.claude/` and `test/setup/` are judged too, but printed with their new line instead of written: they go in
   with Edit, in the same `rename` commit, where `check:invariance` proves them with the rest. When Prettier wraps such a
   file differently, the tool says so and the file is formatted after the edit. The tool does not load code
   outside typecheck (Goal): `test/rails/fixtures/`, `eslint.config.js`, `.dependency-cruiser.mjs` and the hand-made code
   in `starter/` change with Edit too, with A5 as proof. Generated files and copies made by `scripts/kit/starter-overlays.mjs` come from their own command.
3. **The list "read as text"**, printed by the tool in both modes for each renamed export or property and each `value`:
   - every place where the old name stands as a whole word (as `git grep -w` reads it) in a string or template, also in a
     JSDoc type, as a key in JSON or YAML, as a property on a value without a known type or a key in the object of a module
     mock (`vi.mock`, `vi.doMock`), in a code file outside typecheck, in a `.tmpl` or shell file, or in a code
     span of a living doc;
   - for a property: every property or key with the old name that belongs to another declaration and was not renamed, one
     line per file. `const extra = { updateRij: … }`, spread into a sample, passes typecheck and is silently ignored
     (`test/security/suite-contract.int.test.ts`).

   For each the PR says: changed along, or not the same name, or the name stays (D8); lines with one answer may share it.
   ADRs and frozen docs are not listed.
4. **Names in `check:language`**: a unit `identifier` per distinct name that the file itself chooses: variable, function,
   class, type, enum and its members, parameter, renamed binding, a default or namespace import, and property or method of
   a type or class; in `.mjs` also the names JSDoc declares. Not a named import, a shorthand or a key in an object, because
   another file chose those. A code file ending in `.tmpl` counts as code. `--units` prints all names of a file. A name is Dutch by the word lists of
   Goal, without `en` and `op`, and by a new list `names` in `.kit/language-words.json` that no text or parser check reads.
   Part A fills it with the seven missed words of Goal; each later part adds the words it found by reading. Names are
   weighed apart from texts, so a removed name never hides a new text. `--count` counts them apart too, and a file that git
   cannot read is an error there, not a zero.

Visible text:

- `rename: line <n>: changed beyond a name: "<old>" -> "<new>"`
- `rename: line <n>: "<new>" does not point to the declaration of "<old>"`
- `rename: line <n>: property "<old>" becomes both "<new>" and "<other>"`
- `rename: line <n>: properties "<old>" and "<other>" both become "<new>"`
- `rename: line <n>: "<old>" takes the name "<new>", which this run renames away`
- `rename: line <n>: comment changed beyond a renamed name: "<old>" -> "<new>"`
- `rename: line <n>: "<new>" means <file>:<line>, "<old>" meant <file>:<line>`
- `rename: line <n>: "<old>" -> "<new>" has no declaration that TypeScript knows`
- `rename: a code file moves; that is kind paths`
- `rename-identifiers: no declaration "<old>" in <in>`
- `rename-identifiers: cannot rename "<old>" in <file>:<line>`
- `rename-identifiers: <file>:<line> gets both "<new>" and "<other>"`
- `format after the edit: <file>`
- `edit by hand: <file>:<line>: <new line>`
- `read as text: "<old>" -> "<new>" <file>:<line>`
- `other declaration: "<old>" <file>: <n> time(s), first at line <line>`
- `check:language: <file>: <n> new Dutch name(s), <m> gone`

## Acceptance criteria

Part A

- **english-conversion-identifiers/AC-2** — Given a `rename` commit, when A5 reads it, then a renamed property (key,
  access, destructuring key, JSX attribute), also one declared in another file or with the old name kept on another type,
  and the three forms of a shorthand in rule 1 are green without an entry in the rename map, and a shorthand written in
  any other form is red. Test: `test/scripts/invariance-rename.test.ts`
- **english-conversion-identifiers/AC-3** — Given a `rename` commit, when it also changes a string, a number, an operator
  or a comment word that is no renamed pair, then A5 is red with the text of "Reuse and UX"; a comment word or JSDoc name
  that follows a pair of the run, and a line that Prettier wraps differently after a longer name, are green. Test:
  `test/scripts/invariance-rename.test.ts`
- **english-conversion-identifiers/AC-6** — Given a temporary repository with a TypeScript and a `.mjs` module that
  export a Dutch name and importers of both, when the tool runs with a list, then every declaration under `in`, every
  reference, import and JSDoc name has the new name without an `as` alias, an entry with `old` equal to `new` keeps its
  name, `check:invariance` on the commit is green and typecheck passes. Test: `test/scripts/rename-identifiers.test.ts`
- **english-conversion-identifiers/AC-7** — Given the same repository, when an entry has no declaration, or a new name
  makes A5 red in any file, then the tool exits 1, names it and writes no file; `--dry-run` writes no file either; an
  edit under `.claude/` or `test/setup/` is printed with its new line and not written, while the
  other files are, and with the printed lines put in, `check:invariance` on the commit is green. Test: `test/scripts/rename-identifiers.test.ts`
- **english-conversion-identifiers/AC-8** — Given a branch, when `pnpm check:language` runs on a pull request, then a file
  that gains a Dutch name of its own (rule 4) is red with file and line, also in a test file, and also when its word is
  only in the list `names`, which makes no text red; a name that moved from
  another changed file, an import, a shorthand, an object key, `validationTextsEn` and `opMain` are not; a
  `Dutch-kept:` line makes it green. Test: `test/scripts/check-language.test.ts`
- **english-conversion-identifiers/AC-32** — Given a `rename` commit, when one reference to a variable, type or import
  keeps the old name, when the new name is caught by another declaration in scope, or when a global changes, then A5 is
  red; the same new name in two separate functions is green. Test: `test/scripts/invariance-rename.test.ts`
- **english-conversion-identifiers/AC-37** — Given a `rename` commit, when `{ van, tot }` becomes `{ from, to }` and one
  access `x.van` becomes `x.to`, or when two old property names become one new name in a file, or when two imported names or two properties of a type from
  another file trade places everywhere in a file, or when two exports trade places while their importer does not change,
  then A5 is red. Test: `test/scripts/invariance-rename-program.test.ts` (the exports) and
  `test/scripts/invariance-rename.test.ts`
- **english-conversion-identifiers/AC-40** — Given a repository with typed modules and a run of `rename` commits, when an
  import or a property (access, object key, destructuring key, also in an assignment) goes to another existing name of the same type, when an
  exporter and an importer pair two names differently, or when a property on untyped data changes, then
  `check:invariance` is red and names the place; the output of the tool on the same repository, a re-export, an exported destructured name and a file
  outside typecheck are green, and `--names` prints that last file. Test: `test/scripts/invariance-rename-program.test.ts`
- **english-conversion-identifiers/AC-41** — Given a `rename` commit, when a code file moves, also without a change in it,
  or when git cannot read a side of a file, then `check:invariance` is red. Test: `test/scripts/invariance-cli.test.ts`
- **english-conversion-identifiers/AC-42** — Given a list that the tool must refuse (rule 2: both `value` and `in`, two
  names for one place, a place that has to stay, a name that TypeScript cannot rename, a `tsconfig` with errors), when the tool runs, then it exits 1 or 2, says
  why and writes no file. Test: `test/scripts/rename-identifiers.test.ts`
- **english-conversion-identifiers/AC-43** — Given the reviewer, when the role gate judges
  `pnpm check:invariance <range> --names`, then it allows it. Test: `test/hooks/role-gate-read.test.ts`
- **english-conversion-identifiers/AC-33** — Given a renamed export, a renamed property and a `value`, when the tool runs,
  then its list names each kind of place of rule 3, with an object that holds the old optional field and is spread into the
  renamed type, and not a local variable with the same name. Test: `test/scripts/rename-identifiers.test.ts`
- **english-conversion-identifiers/AC-38** — Given a frozen fixture of places in this repository, made before the tool with
  `git grep -w` on the 52 names of Goal (the fixture lists them) and on the fields of D6, and read by hand, with at least
  one place per name or the reason why it has none, when the tool lists the places on the source lines in that fixture, then each item is found as an entry of its own (for `other
  declaration`: the line of its file with the same count), or stands in the list of exceptions in the test with a reason. Test: `test/scripts/rename-identifiers-places.test.ts`
- **english-conversion-identifiers/AC-34** — Given a file that loses three Dutch names and gains one Dutch comment, when
  `check:language` runs, then the comment is red. Test: `test/scripts/check-language.test.ts`
- **english-conversion-identifiers/AC-35** — Given a range with `rename` commits, when `check:invariance` runs with
  `--names`, then it prints each pair once with its number of files, with a mark when a property has two new names in two
  files, two old properties get one new name in two files, a file already used the new name or a changed key has no type that knows it, and the exit code does not change. Test: `test/scripts/invariance-cli.test.ts`
- **english-conversion-identifiers/AC-39** — Given a base and a head, when `pnpm check:language --count` runs, then it
  counts Dutch names per directory apart from Dutch texts, prints both totals and exits 1 when either rose in a directory.
  Test: `test/scripts/check-language.test.ts`

Part B

- **english-conversion-identifiers/AC-36** — Given `pnpm new:resource`, when it prints the row and the routes for
  `test/security/app/resources.ts`, then they use the new fields and values of D6 and none of the old. Test:
  `test/rails/new-resource-security.test.ts`

Withdrawn

- **english-conversion-identifiers/AC-1** — Withdrawn by ADR 0135 (A5 needs no list). Was: the channel `rename-map` reads
  shards in `.kit/rename-map.d/` and refuses duplicates and cycles across them.
- **english-conversion-identifiers/AC-4** — Withdrawn by ADR 0135 (docs change in a `none` commit). Was: a `.md` file in a
  `rename` commit is green when only a code span changes by a mapped name.
- **english-conversion-identifiers/AC-5** — Withdrawn by ADR 0135 (each rename commit is green by itself). Was: a `none`
  commit on other files does not end a run of `rename` commits.
- **english-conversion-identifiers/AC-9** — Withdrawn by ADR 0132 (no part tests any more). Was: the shared part helper
  is red for a Dutch name outside the kept list, an entry not applied and an old name left in a doc or comment.
- **english-conversion-identifiers/AC-10** — Withdrawn by ADR 0135 (the next PR lists the commits, as today). Was: the
  channel `blame-ignore-revs` accepts a `rename` commit of the branch itself.
- **english-conversion-identifiers/AC-11** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of `src/web`.
- **english-conversion-identifiers/AC-12** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of
  `src/core/web` and `src/core/shared`, with an alias and a changelog line per app-facing name.
- **english-conversion-identifiers/AC-13** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of
  `src/shared` and `src/api`.
- **english-conversion-identifiers/AC-14** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of `src/core/api`.
- **english-conversion-identifiers/AC-15** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  first part of `scripts/kit`, and the message helpers read under both names.
- **english-conversion-identifiers/AC-16** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  second part of `scripts/kit`.
- **english-conversion-identifiers/AC-17** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  third part of `scripts/kit`, with unchanged generator output.
- **english-conversion-identifiers/AC-18** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  role gate, with every case of the attack corpus refused by the same rule and text.
- **english-conversion-identifiers/AC-19** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  other `rails/hooks` and `rails/eslint`.
- **english-conversion-identifiers/AC-20** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of
  `.claude/hooks`, each stub still running its hook from `main`.
- **english-conversion-identifiers/AC-21** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  first half of `test/hooks`.
- **english-conversion-identifiers/AC-22** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  second half of `test/hooks`.
- **english-conversion-identifiers/AC-23** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  first half of `test/rails`.
- **english-conversion-identifiers/AC-24** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  second half of `test/rails`.
- **english-conversion-identifiers/AC-25** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  first half of `test/scripts`.
- **english-conversion-identifiers/AC-26** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  second half of `test/scripts`.
- **english-conversion-identifiers/AC-27** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of
  `test/security` and `test/api`, with the fields an app registers unchanged.
- **english-conversion-identifiers/AC-28** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  other `test/` directories, with an alias per app-facing name.
- **english-conversion-identifiers/AC-29** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of `e2e`.
- **english-conversion-identifiers/AC-30** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of the
  root config files and `scripts/*.mjs`.
- **english-conversion-identifiers/AC-31** — Withdrawn by ADR 0132 (no part tests any more). Was: the part test of
  `test/rails/fixtures/`.

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| The language service misses a reference | Typecheck is red; the place is edited by hand in the `rename` commit, and A5 judges it too | n/a |
| Untyped data (`JSON.parse`, an index signature, a mock) holds the old property | On the list of rule 3; typecheck does not see it | n/a |
| Merged objects get the same key twice after a rename | Typecheck sees it for typed literals, not for a spread; `--names` marks a new name that the file already used as a property | n/a |
| A new name already exists on a base type, or comes in through `export *`, in a file that does not change | No check sees it when the types match; the reviewer searches each new name of a member or export that others extend | n/a |
| A changed key in an object passed to a generic parameter (`Object.assign(row, { van: 1 })`) or in one without any expected type | Such an object takes its type from itself, so no check or mark sees a wrong name; the list of rule 3 and the reviewer do | n/a |
| One old property name on two types needs two new names in one file | A5 is red; the PR picks one new name for both, or renames one of them in a later part | n/a |
| A name read as text without a test that fails when one side moves | The tester adds that test before the rename (parts B to E) | n/a |
| The message helpers in `scripts/kit/parser-keywords.mjs` (`fout`, `meld`) | That list follows in the same PR; the literals of `.kit/parser-keywords.json` stay | n/a |
| A file in `starter/` made from a template file (`starter/scripts/dev.mjs`, `starter/hooks/lib/shell-exact.mjs`) | Made again with `node scripts/kit/starter-overlays.mjs --write` in the same PR, in a `none` commit; not renamed on its own | n/a |
| A longer name pushes a function over its line limit | A shorter name, never a suppression | n/a |
| A Dutch name that the word lists miss | The main session reads all declared names of the area (`--units`) when it makes the list, and adds the word to `names` (rule 4) | n/a |

## Also affects

- Part A rewrites `english-conversion-tools/AC-11` and its lines about A5 and masked names, and changes the existing cases
  in `test/scripts/invariance-rename.test.ts` that need the map (reason: this spec). `english-part-tests-retired` gets a
  line that names are judged too.
- Part B updates the living texts that name the fields and values of D6 or a renamed export of `test/security`:
  `security-suite.md` (the example, the rules on `scope` and samples, AC-8, AC-9, AC-11), `suite-volgt-contract.md` (the update
  trial with `sample.updateRij`, `sampleVoor`, `ResourceRegel.rol`), `kit-and-app-parts.md` (the types, the messages,
  AC-31, AC-66, AC-75, AC-79), `bestandsopslag.md` (scope and `createTweede`) and `docs/golden-path.md` (the printed
  declaration). `starter/docs/golden-path.md` does not name them, and `eigenaar` in `rollenregister.md` is a role name.
- `docs/english-conversion.md`: each part ticks its line; part G ticks the phase.
- `docs/template-changelog.d/`: parts B and C, with the table old → new of every name an app can use, and the optional
  fields of D5 apart.
- `.git-blame-ignore-revs`: the PR after each part lists its `rename` commits, once they are on `main`.
- `pnpm test:db`, `pnpm ui:check` and `check:new-resource` (part B; the last also part C).
- `check:migrations`, `check:secdef`, permission tests: n/a — no migration or permission.

## Out of scope

- File, directory, script, skill, hook, job and label names, and `.claude/hooks/`: phase 8.
- SQL names in `db/tests` and variables in shell scripts (OV-4).
- ADRs, committed migrations, merged changelog fragments and other frozen docs (OV-2).
- Removing the conversion tools, with the tool of rule 2: phase 9.

## Test plan

- Part A: the tester writes the red tests of AC-2, AC-3, AC-6 to AC-8, AC-32 to AC-35 and AC-37 to AC-43, then the
  build. The PR shows a dry run on `test/security/resources.ts` and the replay of the name check on the last 120 merges.
- Parts B to G, in the PR body: the list of names, the list of rule 3 with a decision per line, the output of D4 with
  `--names` and a reason per mark, and `pnpm check:language --count` before and after. The reviewer reads
  the names, the decisions and the `none` commits in full, and the `rename` commits by sample.
- Part D also shows that no expected text in the attack corpus changed.

## Open questions

- **OV-1** — A tool or renames by hand. Recommendation: the tool. It is about 580 lines and serves six PRs with about 7,900
  file-names; the proof does not depend on it.
- **OV-2** — ADRs that name an old identifier. Recommendation: unchanged; they record a moment.
- **OV-3** — The fields and values an app writes in its security rows. Recommendation: change them in part B without an
  alias (D5, D6). Waiting for phase 9 means one more change for apps and a tool that has to ship to them.
- **OV-4** — SQL names and shell variables. Recommendation: not in phase 7; the database track and phase 8 take them.
- **OV-5** — Deprecated aliases for other app-facing names. Recommendation: none. An alias makes `pnpm lint` red in an app
  anyway (`no-deprecated`), so it saves the app no work.
- **OV-6** — Names in the factory (parts D to G), which no app sees. Recommendation: do them after B and C, as ADR 0116
  decided; from part A on the name check already stops new ones, so other work can go in between.
