---
status: approved # test/rails/check-roadmap.test.ts | voorstel | goedgekeurd | gebouwd | vervallen — alleen de eigenaar zet goedgekeurd
namespace: roadmap
---

# Enforcing roadmap ticks: `check:roadmap`

> Partly withdrawn by taakmandaat-vervolg (B2): roadmap/AC-10 insofar as free comment
> after `status: gebouwd` counts as evidence, and the route "tick the roadmap item" as a replacement for status evidence. The
> only form is now `status: gebouwd # #<PR>; gevalideerd: <sha>`.

Do not omit a heading; "n/a — reason" is allowed. If an answer is missing, the agent asks for it.

## Goal

A blocking check in `gate:fast` reports every new or changed `[x]` in `docs/roadmap.md` without a reference to evidence, and every spec that
goes to `gebouwd` without evidence (also a spec without a roadmap item, OV-10); if the spec names a roadmap item, also when the roadmap does not change along. That turns the rule from `docs/framework.md` §8 (docs belong with the
change) and `docs/dod.md` (Always, fourth point) into a check (roadmap phase 1, part 4, item "Roadmap-vinkjes afdwingen").

## Roles and who sees what

| Role | Sees | May |
|---|---|---|
| developer / main session | the messages locally (`pnpm check:roadmap`, `pnpm gate:fast`, pre-push via lefthook) and in CI | propose ticks and statuses; `docs/roadmap.md` and `docs/specs/` are gate paths, so only with owner approval |
| reviewer | the result as evidence for `docs/dod.md` Always | only read and run the check (`pnpm check:*`, `pnpm gate:*`) |
| owner | the messages in the PR | ticks off or reopens |
| CI (`ci.yml`, job `gate:fast`) | runs the check via `pnpm gate:fast` with `fetch-depth: 0` (already there for `check:migrations`) | — |

## Data changes (with grants)

n/a — no migration, table or role; the check only reads git and files.

## Routes and error codes

n/a — no route, permission or error code; it is a script in `scripts/kit/`.

| Method | Path | Permission | Error codes |
|---|---|---|---|
| — | — | — | — |

## Integration

n/a — no external service.

## Copy the shape of

n/a — the reused code and the fork-point pattern that this check follows are in "Reuse and UX".

## Design of the check

### Place: a new script, not an extension of an existing one

`scripts/kit/check-roadmap.mjs`, with package script `check:roadmap`, as a fast gate in `scripts/kit/gates.mjs` and in `gate:fast` (decision OV-1).
Weighed:

- **Not in `check-docs.mjs`**: that check looks at the state of the repo (via the ratchet, against `.kit/baseline.json`), without a base.
  "New tick" and "to `gebouwd`" are transitions and need a comparison with the fork point. Moreover there are 91 existing `[x]` items,
  part of them without a reference (e.g. `docs/roadmap.md:82`); a state check would put all of them in the baseline.
- **Not in `check-docs-drift.mjs`**: by design that one is never a block (head of the script: "Nooit een blokkade (exit 0)") and looks only
  at changed paths, not at content. This check reads the content at two revisions and blocks (OV-1).
- **Reuse** (no new dependency):
  - fork point: the same pattern as `driftVanRepo` in `scripts/kit/check-docs-drift.mjs` and `check-migrations.mjs`
    (`git merge-base origin/main HEAD`, then `git show <afsplitsing>:<pad>`);
  - path recognition: `looksLikePath` and `pathExists` from `scripts/kit/check-docs.mjs` (not exported now; the PR exports them without
    a behaviour change), plus the normalisation of `target` from `pathExists` (`scripts/kit/check-docs.mjs:101`–`104`: alias step
    `#core/…` → `src/core/…` and removing the trailing `/`) as its own export `doelPad`, which `pathExists` itself also uses (no
    behaviour change);
  - scripts from `package.json`: `packageScripts` from `check-docs.mjs` (same export);
  - spec status: the regex `SPEC_STATUS` from `check-docs.mjs` (same export);
  - test paths: `testpaden` from `.claude/gates.json` (read next to the script, `import.meta.dirname`, like `scripts/kit/diff-guard.mjs`) with
    `globMatch` from `.claude/hooks/lib/rolhek.mjs`;
  - the gate registry `scripts/kit/gates.mjs` for the check names (see Evidence).

The core is a pure function (no git, no fs) so that the fixtures feed it directly:
`roadmapMeldingen({ basis, head, scripts, testpaden })` → `{ key, message }[]` (same shape as `Violation` in `check-docs.mjs`), where
`basis` and `head` are each `{ lees(pad): string | null, bestanden: string[] }` and `head` also has `hernoemd: Record<nieuwPad, oudPad>`
(for specs, see "Spec to `gebouwd`"). A thin layer `roadmapVanRepo(root, base)` fills it from git:
`head.bestanden` = `git ls-files` with content from disk (like `check-docs`), `basis` via `git show <afsplitsing>:<pad>` and `git ls-tree`,
`hernoemd` from `git diff -M --name-status -z <afsplitsing>` (NUL-split, like `check-migrations`, `check-docs-drift` and the diff guard;
records `R<score>`, old path, new path). `scripts` = `packageScripts(lees('package.json'))` in a
`try/catch` at the caller: if `package.json` is missing or is not valid JSON (`JSON.parse` throws), `scripts` is empty.

### An item

- An item starts with a line `- [x] ` or `- [ ] ` (also `[X]`; leading spaces allowed) in `docs/roadmap.md`.
- It continues over the following lines that are indented further than the dash, up to an empty line, a heading (`#`), a new dash at
  the same or a lower indentation, or a line that starts with `**` **in column 0** (like `**Klaar als:**` and `**3a. Backend-kern**`).
  An indented `**…**` line belongs to the item: the ST items have continuation lines such as `  **Doel:**`, `  **Klaar als:**` and
  `  **Stand 2026-10-12:**` (`docs/roadmap.md:335`–`348`) and are therefore not cut off.
- The **compared text** of an item: everything after the box (`[x] `, `[X] ` or `[ ] `) on the start line plus the continuation lines, with every run of
  whitespace (also line breaks and indentation) collapsed into one space and the edges trimmed. The dash, the box (and so `x`
  versus `X`) and the item's indentation are not part of it.
- An item is **newly ticked** if it is `[x]` or `[X]` in `head` and there is no ticked item with the same compared text in `basis`.
  That covers `[ ]` → `[x]`, a new item that is `[x]` straight away, and an existing `[x]` item whose text changes (OV-2).
  Only a different line break or indentation is no change (the whitespace is collapsed); every other text change, also
  fixing a typo in an old item without evidence, makes the item newly ticked: that is the price of OV-2.
- Only newly ticked items are checked; existing `[x]` items that do not change never.
- The line number of a message is that of the item's start line in `head`.

### Evidence

A newly ticked item has evidence if its text (outside `~~…~~`) contains at least one of these:

| Kind | Recognized as | Condition |
|---|---|---|
| PR number | regex `(?<!\w)#\d+(?![\w-])`: `#`, digits, not directly after a word character and not followed by a word character or `-` (`#9`, `(#34)`, `#9: `, `#60);`) | only the form (OV-7). So an anchor of a numbered heading, like `(#4-rails-afronden)`, does not count |
| test path | a token in backticks that matches a glob from `testpaden` in `.claude/gates.json` (a trailing `/` is removed and counts as a folder) | exists in `head` according to "Existence" below; a folder counts if at least one file in git is under it |
| check name | a token in backticks `pnpm <naam>` or `<naam>` | `<naam>` is a script in `package.json` (`scripts`) and falls into one of these groups: is in the gate registry (`scripts/kit/gates.mjs`), is `gate:fast` or `gate:slow`, or starts with `check:` or `test:` (OV-6). A name that only has the pattern but is not a script (`check:bestaat-niet`) does not count |

A **withdrawn** item (the text after the box starts with `~~`) has evidence if it contains a PR number or `ADR NNNN` for which
`docs/adr/NNNN-*.md` exists in `head` (OV-5).

### Existence

- A token **with** `/` is first normalised with `doelPad` (alias step and trailing `/` removed, so `scripts/kit/templates/` →
  `scripts/kit/templates`). It exists if a file in `head.bestanden` is exactly that path, or starts with it followed by `/` (a folder,
  like `scripts/kit/templates/` in `docs/roadmap.md:173`–`174`). No suffix match: otherwise `test/rails/fixtures/roadmap/<geval>/head/db/tests/weg.sql` in the real
  repo makes the non-existent `db/tests/weg.sql` "existing".
- A token **without** `/` (a bare name like `mise.toml` or `excluded-commands.test.ts`) uses `pathExists` as in `check-docs`
  (a file in git ends with it). Bare names therefore stay open to a match in the fixtures; that is the deliberate price of the same behaviour
  as `check-docs`.
- Not chosen: excluding `test/rails/fixtures/**` from `head.bestanden`. The roadmap itself refers to fixture folders as evidence
  (`test/rails/fixtures/secdef/` and `test/rails/fixtures/secdef-views/`, `docs/roadmap.md:210` and `:214`); those would then not exist.
- `pathExists` in `check-docs.mjs` does not change.

### Named files (OV-9)

Every token in backticks in a newly ticked item (outside `~~…~~`) for which `looksLikePath` is true must exist in `head` according to
"Existence". Globs (`*`), `<…>` and URL paths (`/route`) already fall outside it via `looksLikePath`.

### Spec to `gebouwd`

For every file `docs/specs/<naam>.md` (not `_template.md`) with status `gebouwd` in `head`. The status in `basis` is read at the old
path if the file was renamed (`hernoemd`, rename detection with `git diff -M`), otherwise at the same path. If that status is also `gebouwd`,
no message follows (renaming or editing a built spec is no transition). Otherwise (another status, or no file in `basis`):

- **R4 — roadmap along**: if the spec names a roadmap item (text `roadmap stuk <n>` or `ST-<nn>`, case-insensitive),
  `docs/roadmap.md` must change in this PR (the text in `basis` and `head` differs). A spec without such a reference is the deliberate exception.
- **R3 — evidence** (spec with a roadmap reference: OV-4; spec without a roadmap reference: OV-10): fine if (a) this PR contains at least one newly ticked roadmap item with evidence, or
  (b) the comment after the status (`status: gebouwd # …`, precedent `docs/specs/design-system.md:2` "gebouwd in PR #51") contains evidence
  according to the table above (OV-3). For a spec with a roadmap reference R3 and R4 both apply (OV-4).
- **Deliberate limit of R3(a)**: the check does not link the new tick to the spec. Every newly ticked item with evidence in the same PR counts,
  also an item about something else. Whether the right item is ticked stays a judgement of the reviewer (`docs/dod.md`, Always).

### Output and exit code (decision OV-1: block)

- No messages: exit 0, on stdout `✓ check:roadmap: every new checkmark and every built spec points to evidence`.
- Messages: exit 1; every message on its own line on stderr, locally prefixed with `✗ check:roadmap: `, in CI (`GITHUB_ACTIONS=true`) with
  `::error::`.
- `origin/main` not readable: exit 1 with the text below, with the same prefixes (unreadable counts as an error, like `check:migrations`).
- There is no warning variant (`⚠`, `::warning::`); it was withdrawn with OV-1.

## Reuse and UX

- **Existing components:** n/a — no screen. Reused code: `looksLikePath`, `pathExists`, `packageScripts`, `SPEC_STATUS` and the
  alias step (`doelPad`) from `scripts/kit/check-docs.mjs`, `globMatch` (`.claude/hooks/lib/rolhek.mjs`), the gate registry
  (`scripts/kit/gates.mjs`), the fork-point pattern of `scripts/kit/check-docs-drift.mjs` and `scripts/kit/check-migrations.mjs`, and the
  fixture setup under `test/rails/fixtures/` (files as data, outside Vitest, ESLint and `tsc`).
- **States per screen:** n/a — no screen; the outcomes of the check are: nothing to report, messages, base unreadable.
- **All visible text verbatim** (`<regel>` = line number of the item's start line in `head`; `<…>` is filled in; the
  backticks in the second row belong to the text):

| Key | Text |
|---|---|
| `roadmap:bewijs:<regel>` | `docs/roadmap.md:<regel>: checkmark without evidence; put a test path, check name (pnpm …) or PR number (#…) after it` |
| `roadmap:pad:<regel>:<pad>` | `` docs/roadmap.md:<regel>: checkmark names `<pad>`, which does not exist `` |
| `spec:bewijs:<bestand>` | `<bestand>: naar gebouwd zonder bewijs; vink het roadmap-item af met bewijs, of zet bewijs achter de status (status: gebouwd # #<PR> of een testpad)` |
| `spec:roadmap:<bestand>` | `<bestand>: is fully built in this PR and names <verwijzing>, but docs/roadmap.md does not change in this PR` |
| `roadmap:unreadable-base` | `the base cannot be read; roadmap checkmarks not checked: <git call and error>` |
| (base unreadable) | `origin/main cannot be read; roadmap checkmarks not checked (git fetch origin main or fetch-depth: 0)` |
| (nothing to report) | `✓ check:roadmap: every new checkmark and every built spec points to evidence` |

  For every message and for the text on an unreadable base: locally `✗ check:roadmap: `, in CI `::error::`.
- **Focus order and keyboard:** n/a — no screen.

## Acceptance criteria

- **roadmap/AC-1** — Given an item that is `[ ]` in the base, when the PR sets it to `[x]` without a PR number, test path or check name, then
  the check reports `roadmap:bewijs:<regel>`. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-2** — Given an item that the PR sets to `[x]` with `(#123)`, or with an existing test path (`db/tests/rls.sql`, or a folder like
  `test/rails/` with a file in it), or with `` `pnpm check:migrations` `` or `` `gate:fast` ``, then the check reports nothing for that item. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-3** — Given a newly ticked item whose only "evidence" is a test path that does not exist, then the check reports both
  `roadmap:bewijs:<regel>` and `roadmap:pad:<regel>:<pad>`; also if a file elsewhere in the repo ends with that path (e.g. under
  `test/rails/fixtures/`). Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-4** — Given a newly ticked item with a check name that is not a script (`` `pnpm check:bestaat-niet` ``) or a script that
  is not a check (`` `pnpm dev` ``), then that does not count as evidence: without other evidence `roadmap:bewijs:<regel>`. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-5** (OV-9) — Given a newly ticked item with evidence that names a file that does not exist in `head`
  (`` `src/api/weg.ts` ``), then the check reports `roadmap:pad:<regel>:src/api/weg.ts`; a glob (`` `eslint.config.*` ``), a URL path
  (`` `/design-system` ``), an existing bare name (`` `mise.toml` ``) and an existing folder with a trailing `/`
  (`` `scripts/kit/templates/` ``) give no message. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-6** — Given an `[x]` item that was already like that in the base (same compared text), also without evidence, then the check reports nothing;
  also not if only the line break or indentation changes, or `[x]` into `[X]`. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-7** — Given an `[x]` item whose text the PR changes without evidence, then the check reports
  `roadmap:bewijs:<regel>`. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-8** — Given a new item over several lines whose evidence is only on a continuation line, then the check reports nothing;
  if the evidence is only in the next item, after an empty line or after a `**…**` line in column 0, it does. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-9** — Given a new withdrawn item `- [x] ~~…~~ — vervallen: …`, then `ADR NNNN` with an existing ADR file or a
  PR number is evidence; a non-existent ADR number is not; paths between `~~` are not checked for existence. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-10** — Withdrawn by ADR 0095 (the requirement of a PR number in `check-roadmap` and the message `spec:bewijs` no longer exist). Was: (OV-10: spec without a roadmap reference) Given a spec that goes from `goedgekeurd` to `gebouwd`, without a roadmap reference,
  without a newly ticked item and without evidence after the status, then the check reports `spec:bewijs:<bestand>`; with
  `status: gebouwd # gebouwd in PR #51` nothing.
- **roadmap/AC-11** — Given a spec that goes to `gebouwd` and names "roadmap stuk 3f", while `docs/roadmap.md` does not change, then the
  check reports `spec:roadmap:<bestand>` (also if the status comment has evidence); if the roadmap changes and ticks an item with evidence, nothing. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-12** — Given a spec that was already `gebouwd` in the base (also after `git mv` to a new name),
  or a new spec with status `voorstel`, or `_template.md`, then the check reports nothing about specs. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-13** (for a spec without a roadmap reference: OV-10) — Given a new spec (not in the base, not
  renamed) that is `gebouwd` straight away, then it counts as a transition to `gebouwd` (AC-10, AC-11). Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-14** — Given a branch that is behind `main` (on `main` an item was ticked after the fork), then the check does not report that
  item: it compares with the fork point, not with the head of `main`. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-15** — Given the script as a command: without messages exit 0 and the ✓ text on stdout; with a message exit 1 and
  `✗ check:roadmap: docs/roadmap.md:<regel>: checkmark without evidence; …` on stderr, with `GITHUB_ACTIONS=true` instead
  `::error::docs/roadmap.md:<regel>: …`; on an unreadable base exit 1 with `✗ check:roadmap: origin/main cannot be read; …`
  (in CI `::error::origin/main cannot be read; …`). Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-16** — Given the real `docs/roadmap.md`, then the parser recognizes as many items as there are lines `- [ ]`/`- [x]`, and every
  ST item continues up to and including its `**Klaar als:**` line(s); and `pnpm check:roadmap` is green on `main` (no diff with the fork point). Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-17** — Given a newly ticked item whose only "evidence" is an anchor of a numbered heading (`(#4-rails-afronden)`),
  then the check reports `roadmap:bewijs:<regel>`. Test: `test/rails/check-roadmap.test.ts`
- **roadmap/AC-18** (lesson #1076) — Given a spec that is not or partly built and names a roadmap id (recognized with `VERWIJZING`
  from `scripts/kit/check-roadmap.mjs`, no second regex), when `node scripts/kit/feiten.mjs specs` runs, then the id is after
  that spec and one line `roadmap:` follows saying that `docs/roadmap.md` (protected) must go along in the approval request if the PR fully
  builds the spec; a built spec or a spec without an id gives no id and, without an open id, no line. Test: `test/rails/feiten-specs-roadmap.test.ts`
- **roadmap/AC-19** (risk, lesson #1171) — Given a fork point whose `docs/roadmap.md` or `docs/roadmap-archief.md` git cannot
  read, when the check runs, then it reports `roadmap:unreadable-base` with the failed git call and what git said, and
  nothing else: no comparison was made. A file that is not in the fork point is no failure. Test: `test/rails/check-roadmap-unreadable-base.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `[x]` → `[ ]` (reopening) | no message from this check; the diff guard already requires owner approval for `docs/roadmap.md` (gate path) | n/a |
| item removed | no message | n/a |
| item only moved (same text, another line or section) | no message (comparison on text, not on line) | n/a |
| item only broken or indented differently | no message (whitespace collapsed) | n/a |
| two identical `[x]` items in head, one in the base | no message (the text already existed as ticked) | n/a |
| `[X]` uppercase | counts as ticked; `[x]` ↔ `[X]` is no change | n/a |
| anchor of a heading, `(#agenttaken-uit-de-starter-beoordeling-2026-10-11)` or `(#4-rails-afronden)`; `§10` | no PR number: a letter follows `#`, or a `-` follows the digits; `§` is not `#` | n/a |
| PR number that does not exist (`#99999`) | counts as evidence; only the form is checked (OV-7) | n/a |
| test path with `/` that exists only as a suffix (under `test/rails/fixtures/`) | does not exist (see "Existence") | n/a |
| bare file name (`excluded-commands.test.ts`) | `pathExists` as in `check-docs` | n/a |
| ST item with indented `  **Stand …:**` lines | belongs to the item; only `**` in column 0 closes it | n/a |
| `docs/roadmap.md` does not exist in the base or head (app without a roadmap) | no roadmap messages; R3 can only pass via the status comment; R4 reports as soon as a spec refers to the roadmap | n/a |
| `docs/roadmap.md` or `docs/roadmap-archief.md` is in the fork point, but git cannot read it | `roadmap:unreadable-base` (AC-19) | n/a |
| built spec renamed (`git mv`), status stays `gebouwd` | no message (rename detection, `git diff -M`) | n/a |
| spec renamed and to `gebouwd` | transition; status in `basis` read at the old path | n/a |
| spec copied under a new name (no rename) and `gebouwd` | counts as a new spec (AC-13) | n/a |
| spec to `vervallen` | no message | n/a |
| worktree with uncommitted changes | head = the files that git tracks (`git ls-files`) with the content from disk, like `check-docs`; locally the worktree therefore counts, in CI it equals `HEAD` | n/a |
| `package.json` is missing or is not valid JSON | `packageScripts` throws; the caller catches that and uses no check names; PR number and test path still work | n/a |
| local pre-push (lefthook, `gate:fast`) without a readable `origin/main` | fails with the text "origin/main cannot be read; …" (like `check:migrations`); fix `git fetch origin main` | n/a |

## Also affects

Gate paths from `.claude/gates.json` that the build PR touches (so label `gate-wijziging` and owner approval on the head SHA via the
diff guard; the main session writes them only after `ask`):

| Path | Gate | Change |
|---|---|---|
| `scripts/kit/check-roadmap.mjs` (new) | `scripts/**` | the check |
| `scripts/kit/check-docs.mjs` | `scripts/**` | export `looksLikePath`, `pathExists`, `packageScripts`, `SPEC_STATUS` and the alias step as `doelPad`; no behaviour change |
| `scripts/kit/gates.mjs` | `scripts/**` | `check:roadmap` as a fast gate; `feiten.mjs` then shows it by itself |
| `package.json` → `scripts` | `jsonGates` | `check:roadmap`, and in `gate:fast` (`test/rails/gates.test.ts` requires that `gate:fast` runs exactly the fast gates from the registry) |
| `test/rails/check-roadmap.test.ts` (new) | `test/**`, `**/*.test.*` | the tests (tester) |
| `test/rails/fixtures/roadmap/**` (new) | `test/**` | the fixtures (tester); adding is allowed, a later change is reported by the role gate |
| `docs/framework.md` §8 (docs belong with the change) | gate | next to `check:docs-drift` (warns), state that `check:roadmap` in `gate:fast` blocks |
| `docs/framework.md:111` (Feedback loop, content of `gate:fast`) | gate | add `check-roadmap` to the list |
| `docs/dod.md` (Always, fourth point) | gate | refer to `pnpm check:roadmap` |
| `docs/roadmap.md` phase 1, part 4 | gate | tick the item with evidence (`test/rails/check-roadmap.test.ts`, PR number), in the same PR |

Not affected: `.github/workflows/ci.yml` (the check runs via `pnpm gate:fast`, which is already there), `.claude/gates.json` (all paths already fall
under existing gates), `.kit/baseline.json` (the check is not in the ratchet), CODEOWNERS and `ask` (no new gate), `vitest.config.ts`
(already excludes `test/rails/fixtures/**`, `vitest.config.ts:19`). `CHANGELOG.md` gets a line.

## Out of scope

- Checking whether a PR number exists or is merged (needs the GitHub API; `gate:fast` runs without a network) (OV-7).
- Checking whether the named evidence is green: the result is in the PR (`docs/dod.md`); the check sees only the reference.
- Judging on content whether an item is really done, whether the right item is ticked (R3(a)), or whether an open item should have been ticked:
  stays a finding of the reviewer (`docs/dod.md`, Always).
- Reporting a reopening (`[x]` → `[ ]`): the diff guard already requires owner approval for every change of `docs/roadmap.md`.
- Adding evidence afterwards to existing `[x]` items without evidence.
- Ticks in other files (`docs/dod.md`, `docs/operations/…`).
- Running in `guard.yml` (the version of `main`): not needed, because the check itself is in `scripts/**`, a gate path (OV-8).
- Naming a failed read of the renames or of the specs on the base: a built spec then looks newly built, so the check can only
  turn red, never pass unseen.
- A warning variant (`⚠`, `::warning::`): withdrawn with OV-1.

## Test plan

Unit (`test/rails/check-roadmap.test.ts`, Vitest project `unit`, so in `test:unit` and `gate:fast`).

**Fixtures** in `test/rails/fixtures/roadmap/<geval>/`, per case its own folders `basis/` and `head/` (unlike `fixtures/depcruise/`, which is one
shared mini repo): `docs/roadmap.md`, where needed `docs/specs/*.md`, `docs/adr/*.md`, `package.json`, `db/tests/*.sql`, `test/rails/x/*`,
and for a rename `hernoemd.json` (`{ "nieuw": "oud" }`). The test reads both folders as `basis` and `head` for `roadmapMeldingen` and
passes fixed `testpaden` (those from `.claude/gates.json`). Vitest, ESLint and `tsc` already skip `test/rails/fixtures/**`
(`vitest.config.ts:19`, `eslint.config.js:213`, `tsconfig.node.json:20`). Still, no fixture file is named `*.test.*` or `*.spec.*`: such a name
matches `testpaden` (`**/*.test.*`), so the diff guard and the role gate would treat it as a test. Test paths in fixtures are therefore
`db/tests/*.sql` or a folder. `*.md` is in `.prettierignore`.

**Evidence matrix** (one test per row; expected keys exactly with `toStrictEqual`):

| Case (folder) | AC | Expected |
|---|---|---|
| `schoon` (base = head) | AC-6 | `[]` |
| `oud-vinkje-zonder-bewijs` (existing `[x]` without evidence, unchanged) | AC-6 | `[]` |
| `alleen-herafgebroken` (same text, different line break and indentation, `[x]` → `[X]`) | AC-6 | `[]` |
| `vinkje-zonder-bewijs` | AC-1 | `['roadmap:bewijs:<r>']` |
| `vinkje-met-pr` | AC-2 | `[]` |
| `vinkje-met-testpad` (`db/tests/rls.sql` exists) | AC-2 | `[]` |
| `vinkje-met-testmap` (`test/rails/` with a file) | AC-2 | `[]` |
| `vinkje-met-checknaam` (`pnpm check:migrations` and bare `gate:fast`) | AC-2 | `[]` |
| `vinkje-testpad-bestaat-niet` | AC-3 | `['roadmap:bewijs:<r>', 'roadmap:pad:<r>:db/tests/weg.sql']` |
| `testpad-alleen-als-achtervoegsel` (head has `elders/db/tests/weg.sql`, the item names `db/tests/weg.sql`) | AC-3 | `['roadmap:bewijs:<r>', 'roadmap:pad:<r>:db/tests/weg.sql']` |
| `vinkje-onbekend-script` (`pnpm check:bestaat-niet`) | AC-4 | `['roadmap:bewijs:<r>']` |
| `vinkje-geen-check` (`pnpm dev`) | AC-4 | `['roadmap:bewijs:<r>']` |
| `vinkje-pad-bestaat-niet` (`#12` and `src/api/weg.ts`) | AC-5 | `['roadmap:pad:<r>:src/api/weg.ts']` |
| `vinkje-glob-url-kale-naam` | AC-5 | `[]` |
| `vinkje-map-met-slash` (`#12` and `scripts/kit/templates/`, head has `scripts/kit/templates/a.ts.tpl`) | AC-5 | `[]` |
| `nieuw-item-afgevinkt` (new line, `[x]` straight away, without evidence) | AC-1 | `['roadmap:bewijs:<r>']` |
| `vinkje-tekst-gewijzigd` (existing `[x]`, different text, no evidence) | AC-7 | `['roadmap:bewijs:<r>']` |
| `bewijs-op-vervolgregel` | AC-8 | `[]` |
| `bewijs-na-lege-regel` | AC-8 | `['roadmap:bewijs:<r>']` |
| `bewijs-na-kop-in-kolom-0` (`**Klaar als:** … (#12)` in column 0 after the item) | AC-8 | `['roadmap:bewijs:<r>']` |
| `st-item` (ST item `[ ]` → `[x]`, evidence only in `  **Stand …:** (#93)` after `  **Klaar als:**`) | AC-8, AC-16 | `[]` |
| `anker-is-geen-pr` (`(#agenttaken-…)` and `§10` as the only "evidence") | AC-1 | `['roadmap:bewijs:<r>']` |
| `anker-genummerde-kop` (`(#4-rails-afronden)` as the only "evidence") | AC-17 | `['roadmap:bewijs:<r>']` |
| `vervallen-met-adr` (ADR exists; path between `~~` does not exist) | AC-9 | `[]` |
| `vervallen-adr-bestaat-niet` | AC-9 | `['roadmap:bewijs:<r>']` |
| `verplaatst` (same `[x]` text, another section) | edge case | `[]` |
| `heropend` (`[x]` → `[ ]`) | edge case | `[]` |
| `package-json-ongeldig` (`pnpm check:migrations` as the only evidence, `package.json` not JSON) | edge case | `['roadmap:bewijs:<r>']` |
| `spec-gebouwd-zonder-bewijs` | AC-10 | `['spec:bewijs:docs/specs/a.md']` |
| `spec-gebouwd-bewijs-in-status` | AC-10 | `[]` |
| `spec-gebouwd-met-roadmapvinkje` (roadmap changes, tick with evidence) | AC-11 | `[]` |
| `spec-roadmapverwijzing-roadmap-ongewijzigd` (evidence in the status) | AC-11 | `['spec:roadmap:docs/specs/a.md']` |
| `spec-al-gebouwd` / `spec-nieuw-voorstel` / `template` | AC-12 | `[]` |
| `spec-gebouwd-hernoemd` (`hernoemd.json`: `b.md` ← `a.md`, both `gebouwd`) | AC-12 | `[]` |
| `spec-nieuw-gebouwd` (no base, no evidence) | AC-13 | `['spec:bewijs:docs/specs/a.md']` |

**Git layer** (temporary repo like `test/rails/check-migrations.test.ts`, with `origin/main` via `git update-ref refs/remotes/origin/main`):
AC-14 (branch behind `main`); `roadmapVanRepo('.', 'bestaat-niet-ref')` contains "niet te lezen"; one run from `[ ]` → `[x]` in a commit
on the branch that gives `roadmap:bewijs`; `git mv` of a built spec gives no message (rename detection really via git).

**CLI** (AC-15; `node scripts/kit/check-roadmap.mjs` as a child process with `cwd` = a temporary repo, exit code, stdout and stderr):

| Case | Environment | Exit | Output |
|---|---|---|---|
| no messages | local | 0 | stdout `✓ check:roadmap: every new checkmark and every built spec points to evidence` |
| tick without evidence | local | 1 | stderr `✗ check:roadmap: docs/roadmap.md:<r>: checkmark without evidence; …` |
| tick without evidence | `GITHUB_ACTIONS=true` | 1 | stderr `::error::docs/roadmap.md:<r>: checkmark without evidence; …` |
| no `origin/main` | local | 1 | stderr `✗ check:roadmap: origin/main cannot be read; …` |
| no `origin/main` | `GITHUB_ACTIONS=true` | 1 | stderr `::error::origin/main cannot be read; …` |

**Real repo** (AC-16, a separate test in the same file, no git diff needed): the parser on the real `docs/roadmap.md` gives as many items
as there are lines that match `^\s*- \[[ xX]\] `, and the text of every item under `## Agenttaken uit de starter-beoordeling` contains
`Klaar als:`. In addition `pnpm check:roadmap` runs via `gate:fast` in CI on every push; on `main` and on the build PR (which ticks the item in phase 1, part 4
with `test/rails/check-roadmap.test.ts`) it must be green, with the result in the PR.

After the build: `pnpm gate:fast` green; result in the PR.

## Owner decisions (2026-10-12 and 2026-10-13)

OV-1 to OV-8 given in the conversation with the owner ("volg alle aanbevelingen"), OV-9 and OV-10 on 2026-10-13 ("akkoord"). The owner sets the status of the spec.

- **OV-1 Block or warn — decision: block**, exit 1, as a fast gate in `gate:fast` and `scripts/kit/gates.mjs`; an
  unreadable base is an error (like `check:migrations`). Trade-off, for later:
  - *For blocking*: the question is objective (is there a reference, does the path exist), unlike `check:docs-drift` ("does this touch
    behaviour?" is a judgement); the check looks only at new or changed ticks, so the old backlog blocks nothing; a
    warning in CI is easily missed, and a tick without evidence is already a finding according to `docs/dod.md`.
  - *Against blocking*: a false alarm costs an extra commit. For R4 that is a change of `docs/roadmap.md`, a gate path, so label
    `gate-wijziging` and owner approval; R4 recognizes a roadmap reference by a text pattern (`roadmap stuk <n>`, `ST-<nn>`),
    so a spec that names the roadmap only in passing must still have the roadmap change along or rephrase the reference.
    Locally pre-push (lefthook runs `gate:fast`) fails without a readable `origin/main`, just as now for `check:migrations`.
  - *For warning* (not chosen): no false alarm that holds up work; fits `check:docs-drift`. *Against*: a warning enforces
    nothing, and the rule then in fact still lives only in prose.
- **OV-2 Changed, already ticked item — decision: counts as a new tick** (AC-7). Price: every text change to an old `[x]` item without
  evidence now needs evidence; only re-breaking and indenting do not (whitespace collapsed).
- **OV-3 Evidence in a spec — decision: in the comment after `status: gebouwd # …`** (precedent `docs/template/specs/design-system.md`). The whole spec
  cannot: the Test plan always names `pnpm test:db` and test paths. The comment in `docs/specs/_template.md` gets the hint
  ("gebouwd: # PR-nummer of testpad") in the build PR.
- **OV-4 Spec with a roadmap reference — decision: R3 and R4**: if the spec names a roadmap item, the roadmap changes along (ticking, or a line
  "Deels gebouwd: …"); the evidence may be in the roadmap or in the spec.
- **OV-5 Withdrawn items — decision: evidence is an existing ADR number or a PR number** (AC-9); "besluit eigenaar JJJJ-MM-DD" does not count.
- **OV-6 Check names — decision**: a script that exists in `package.json` and is in the gate registry, is `gate:fast`/`gate:slow`, or starts with
  `check:` or `test:`; not `dev`, `build`, `db:*`, `new:resource`; workflow job names (CodeQL, osv-scanner, `secrets`) not.
- **OV-7 PR number — decision: only on form.** Existence or being merged needs the GitHub API and belongs, if that ever comes, in `guard.yml`.
- **OV-8 Place in CI — decision: only via `gate:fast`, not in `guard.yml`**: the script is under `scripts/**`, so a PR that weakens it
  already needs the label `gate-wijziging` and the owner's approval.
- **OV-9 Named files — decision: in** (AC-5). An `[x]` item that names a file in backticks that does not exist is reported; the way out for a deliberately removed or renamed file is `~~…~~` or the path without backticks. Owner decision on 2026-10-13, following the recommendation.
- **OV-10 R3 for a spec without a roadmap reference — decision: in** (AC-10, AC-13). Such a spec also needs a PR number or test path at the transition to `gebouwd`, in the status comment or as a new tick with evidence. Owner decision on 2026-10-13, following the recommendation.

## Open questions

n/a — all open questions are decided; see "Owner decisions (2026-10-12 and 2026-10-13)".
