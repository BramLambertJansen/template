---
status: approved
namespace: gebouwd-zonder-nummer
---

# `gebouwd` follows from the AC coverage on `main`; no status line, no marker

## Goal

Whether a spec is built follows from the tree: an AC is built when a test file that its `Test:` field points to names its
full id as a whole word (without such a field: any test file, AC-31 and AC-32), and a `goedgekeurde` spec is built when every live own AC is, otherwise partly built (`n/m`). Nobody writes
`status: gebouwd` or the marker `(nog niet gebouwd)` any more; the checks that depended on "built" fire in the PR that
changes the state, against the merge-base with `origin/main` (ADR 0104, which changes ADR 0095 points 1–5 and 7).

This spec is the one live spec for this mechanism. AC-1 to AC-15 described the build of ADR 0095; what of that
ADR 0104 withdraws is below in the withdrawn form. AC-16 and later are the build of ADR 0104; AC-31 to AC-35 close two
holes in it (lessons #1247 and #1138).

## Roles and who sees what

- **Developer:** completes an AC by writing its test; the merge decides. Writes no status line.
- **Main session and architect:** write only owner statuses (`voorstel`, `goedgekeurd`, `vervallen`) in the proposal
  (R-WORK-08). They too write no `status: gebouwd`; the role gate refuses it to every role (AC-20).
- **Reviewer:** reads the state per spec from `feiten specs` or the AC table; checks as now whether a test that names an AC id
  also tests the behaviour (accepted risk, ADR 0104 Consequences), and holds every new AC in the form `Vervallen door ADR <nummer>`
  against that ADR.
- **Owner:** the merge is the decision, as now. An app converts its old `gebouwd` lines whenever it wants.
- **CI:** `check:docs` (via `pnpm ratchet`) and `check:roadmap` in `gate:fast` check the PR that changes the state.

## Data changes (with grants)

n/a — no database; only scripts under `scripts/kit/` and tests.

## Routes and error codes

n/a — no API routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-docs.mjs` — `acViolations` (rule 6: id recognition, `dekt`, `vervallenAcs`), `doodPadViolations`
  (rule 14), `disciplineViolations` (rule 7), and `docsKrimp` with `fragmentBehoud` and `changelogBehoud` as the shape for a
  comparison with the merge-base that never goes into the baseline.
- `scripts/kit/check-roadmap.mjs` — `specMeldingen` and the sources `basis`/`head` from `roadmapVanRepo`.
- `scripts/kit/ac-toets.mjs` — the diff shape against the merge-base and the message without a base.
- `scripts/kit/feiten-secties.mjs` — `specs(lezer, map)` and `uitLezer`.
- `rails/hooks/lib/document-state.mjs` — `acIds`, `documentInfo`, `MARKERING`.
- `test/rails/check-docs-dood-pad.test.ts` and `test/rails/ac-dekking-basis.test.ts` — fixtures in a temporary git repo per
  case.

## Reuse and UX

No UI. One shared derivation in two layers, so that the role gate loads no git layer from `scripts/kit/`:

**`rails/hooks/lib/ac-dekking.mjs` (new)** — pure, no fs and no git. Moved here from `scripts/kit/check-docs.mjs`
(which re-exports them, so that `ac-toets.mjs` and other importers notice nothing): `TESTBESTAND`, `SPEC_BESTAND`,
`ADR_STATUS`, `AC_ID`, `heelWoord`, `dekt`, the id recognition of rule 6 and `vervallenAcs`. The module imports nothing from
`node:fs`, `node:child_process` or `scripts/kit/` (dependency-cruiser only looks at `src`; an import test in
`test/rails/ac-dekking.test.ts` (new) guards it). New:

```js
/** @typedef {{ bestanden: readonly string[], lees: (pad: string) => string | null }} Boom */
/** @typedef {'voorstel' | 'goedgekeurd' | 'vervallen'} Eigenaarstatus */
/** @typedef {{ eigenaar: Eigenaarstatus | undefined, stand: 'niet' | 'deels' | 'gebouwd',
 *              gebouwd: string[], genoemd: string[], levend: string[] }} Dekking */   // AC-ids `AC-n` or `AC-n<letter>`, oplopend

export function eigenaarStatus(text)       // `status: gebouwd…` (elk commentaar) → 'goedgekeurd' (AC-17)
export function gebouwdRegel(text)         // de letterlijke statusregel als die met `status: gebouwd` begint, anders null
export function dekkingVanSpec({ file, text }, boom)   // → Dekking; `boom` levert de testbestanden en de ADR-map
export function acDekking(boom)            // → Map<specpad, Dekking> voor elk SPEC_BESTAND in boom.bestanden
```

**AC id form (AC-30).** An AC id is `AC-<n>` with an optional single lowercase letter suffix: `AC-5`, `AC-5b`. Every
parser of AC ids in `rails/hooks/lib/` and `scripts/kit/` uses one shared fragment `AC_NR`, defined in
`rails/hooks/lib/ac-id.mjs` and re-exported by `rails/hooks/lib/ac-dekking.mjs` (`rails/hooks/` imports nothing from
`scripts/kit/`). Ids sort naturally: by number,
then a bare id before its suffixed ones (`AC-5`, `AC-5b`, `AC-10`). `AC-1` and `AC-1a` are different ids: a test that
names only one does not cover the other.

`stand` is `gebouwd` if `eigenaar === 'goedgekeurd'`, `levend.length > 0` and `gebouwd.length === levend.length`; `deels` if
`eigenaar === 'goedgekeurd'` and `0 < gebouwd.length < levend.length`; otherwise `niet`. `n/m` is
`gebouwd.length/levend.length`.

`gebouwd`, `genoemd` and `levend` hold regardless of the owner status: they follow only from the AC lines, the withdrawn form
and the test files. Only `stand` depends on the owner status.

**Which test file counts (AC-31, AC-32).** `gebouwd` holds the live ACs that a file from their own `Test:` field names;
`genoemd` holds the live ACs that any test file names. A sample string, comment or cross-reference in another test file
therefore no longer builds an AC (lesson #1247). Two readers use `genoemd`, every other reader `gebouwd`:

- `ac-toets` AC-7 and AC-8 have to see that the id stands in another file than the one the field names.
- Rules 7 and 14 of `check-docs` (AC-22, AC-23) write to the baseline, where a new key and a key that disappears are both red
  (`scripts/kit/ratchet.mjs`). On `gebouwd` a template update would turn an app red that changed nothing. They take the state
  from `genoemd` through one function `standVan(eigenaar, ids, levend)`, which `dekkingMet` also uses for `stand`.

The parser of an AC item and its `Test:` fields (`AC_ITEM`, `LABEL`, `TOETS_MET_MERKTEKEN`, `MERKTEKENS`, `geldigPad`) moves from
`scripts/kit/ac-toets.mjs` to `rails/hooks/lib/ac-dekking.mjs`, and `ac-toets` imports it from there: one parser, and the module
still imports nothing from `scripts/kit/` and no TypeScript parser. The index per tree becomes one set of ids per test file, so
each test file is still read once.

A `goedgekeurde` spec without a live own AC (no ACs, or all withdrawn) has state `niet` (decision OV-9). That departs
from the letter of ADR 0104 point 1, from which `gebouwd` follows (every live AC is built); this way such a spec does not
get the roadmap-id rule and the dead-path check without a build.

**`scripts/kit/ac-dekking.mjs` (new)** — the thin git layer:

```js
export function boomWerkmap(root)          // git ls-files + inhoud van schijf, zoals trackedFiles in check-docs
export function boomOpBasis(root, sha)     // git ls-tree -r op sha; testbestanden, specs en ADR's in één `git cat-file --batch`; onleesbaar: true als dat faalt (AC-29)
export function dekkingTegenBasis(root)    // → { sha, basis: Map | null, nu: Map, hernoemd, bomen } ; sha en basis null zonder merge-base
```

`boomOpBasis` also reads `docs/template/adr/*.md` and `docs/adr/*.md` in that same `cat-file --batch`, so that `vervallenAcs`
sees the same ADR folder on the base as in the worktree.

The merge-base comes from `basisVan` in `scripts/kit/leesbudget.mjs`; `scripts/kit/ac-dekking.mjs` (new) uses it, and `mergeBasis` in
`scripts/kit/check-docs.mjs` is merged into it. The own variants in `scripts/kit/ac-toets.mjs` and `scripts/kit/schaduw.mjs` (withdrawn) stay
(out of scope). `hernoemd` follows `git diff -M --name-status <basis>` and serves
only specs: a spec that was under another name on the base is compared with the coverage of that old name.
A renamed test file does not need `hernoemd`: the `Test:` field moves along in the same PR (AC-18). `<spec>` in the
key `docs:ac:<spec>:<AC-n>` is the file name without `.md` of the spec in the worktree (like `spec.naam` in
`acViolations`, `scripts/kit/check-docs.mjs`).

Users:

- `check-docs` rules 7 and 14: `acDekking(boomWerkmap(root))`, only the tree (also in a shallow clone).
- `check-docs` rule 6 (ratchet), the refusal of `status: gebouwd` and of the marker: `dekkingTegenBasis(root)` in
  `docsKrimp` (strict channel, never in the baseline, like rules 17 and 19).
- `check-roadmap`: `roadmapMeldingen` gets the coverage as a third source next to `basis` and `head`; `roadmapVanRepo` fills it with
  `acDekking(boomOpBasis(…))` and `acDekking(boomWerkmap(…))`, so that fixtures stay pure. `specMeldingen` looks up the coverage
  on the base under `head.hernoemd[bestand] ?? bestand`, as it now looks up the old text.
- `feiten specs`: the `Lezer` from `scripts/kit/feiten-secties.mjs` gets an optional field `boom: () => Boom` (lazy, only
  called by the section `specs`). The reader `werkmap` provides `boomWerkmap('.')`; the ref reader of `pnpm leespad`
  (`lezing` in `scripts/kit/leespad.mjs`) provides `boomOpBasis(cwd, ref)`, so the tracked test files from `git ls-tree`
  and their content in one `cat-file --batch`, not per file via `git show`. A reader without `boom` (an in-memory reader
  without tests) gives every spec an empty `gebouwd`. `specs(lezer, map)` calls `dekkingVanSpec` with that tree. The
  coverage is computed only in the section `specs`, not for `fase` or `adr`.
- Role gate: `gebouwdRegel` on the trusted base and on the new text; `documentInfo` uses `eigenaarStatus`. The
  refusal of a new `gebouwd` line is in `rails/hooks/lib/rolhek.mjs` before `statusZonderBesluit` and
  `recordedStatus`, so that no decision or "status from main" lifts it.

Texts, verbatim (`<id>` is `namespace` or otherwise the file name without `.md`):

- AC loss, key `docs:ac:<spec>:<AC-n>`:
  `<specpad>: <AC-n> was built on main, but no test file that counts for it names <id>/<AC-n> any more; restore the test, put the test file that names the id directly after its own Test: label (one path per label), or withdraw the AC (Withdrawn by ADR <number>; ADR 0104)`.
- Built in this PR but still proposed, key `docs:<specpad>:proposed-built` (AC-33), with the ACs joined by `, `:
  `<specpad>: this PR builds <AC-n, AC-m>, but the spec is still proposed; set status: approved, the owner's merge is the decision (R-WORK-08, ADR 0104)`.
- New status line, key `docs:<specpad>:status-gebouwd`:
  `<specpad>: nobody writes status: built any more; built follows from the AC coverage, the status line carries only proposed, approved or withdrawn (ADR 0104)`.
- New marker, key `docs:<specpad>:merkteken:<AC-n>`:
  `<specpad>: <AC-n> gets "(not yet built)"; that marker is withdrawn, an AC without a test is not built anyway (ADR 0104)`.
- `check-roadmap`, key `spec:roadmap:<specpad>` (stays):
  `<specpad>: is fully built in this PR and names <roadmap-id>, but docs/roadmap.md does not change in this PR`.
- Merge-base found, but the tree there unreadable (`git ls-tree` or `git cat-file --batch` fails), key
  `docs:ac:basis-onleesbaar`, strict (AC-29):
  `ac-dekking: the tree at the merge-base <sha> cannot be read (git ls-tree or git cat-file fails); the AC coverage against main checks nothing, fetch origin/main again (ADR 0104)`.
- Without a merge-base: no new message. `zonderBasis` in `scripts/kit/leesbudget.mjs` gives, locally and in CI, the strict
  violation `docs:normen:geen-basis` with the text from spec gate-basis (revised by gate-basis, previously a "let op"
  locally).
- Role gate, every role:
  `<pad>: no one writes status built any more; built follows from the AC coverage on main (ADR 0104)`.
- The two existing role gate refusals lose their tail `; status: gebouwd zetten hoofdsessie en architect in de bouw-PR (ADR 0095)`:
  `<pad>: this status transition has no valid decision from the trusted base` and
  `<pad>: only the architect and the main session write an owner status or the content of an approved spec (ADR 0046 point 6)`.
- `feiten specs`: the status column shows `gebouwd`, `deels <n>/<m>` or the owner status; `--json` gives per spec
  `{ spec, status, stand, gebouwd, levend }` with `gebouwd` and `levend` as counts. The count line counts per state.
- The header line of `docs/specs/_template.md` becomes:
  `status: voorstel # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)`;
  that of `docs/specs/_mini.md` the same, with "de architect zet" as now.
- The message of the dead-path check and the existing AC messages of `ac-toets` stay unchanged.

## Acceptance criteria

- **gebouwd-zonder-nummer/AC-1** — Withdrawn by ADR 0104 (nobody writes `status: gebouwd` any more). Was: a transition
  to `status: gebouwd` without a roadmap id is green in `check:roadmap`, without `spec:bewijs`.
- **gebouwd-zonder-nummer/AC-2** — Withdrawn by ADR 0104 (the roadmap-id rule follows the complete build, AC-24). Was: a
  transition to `status: gebouwd` with a roadmap id is red without a change to `docs/roadmap.md`.
- **gebouwd-zonder-nummer/AC-3** — Withdrawn by ADR 0104 (`gebouwd` is read as `goedgekeurd`, AC-17). Was:
  `documentInfo` reads `status: gebouwd` as `gebouwd`.
- **gebouwd-zonder-nummer/AC-4** — Withdrawn by ADR 0104 (an AC without a test is not built, no violation, AC-16).
  Was: a built spec with an AC without a test is red.
- **gebouwd-zonder-nummer/AC-5** — Given a spec with an AC without a test file whose text, directly after the dash,
  starts with `Vervallen door ADR <nummer>`, when `dekkingVanSpec` reads it, then that AC is not in `levend` if an ADR
  with that number exists in the ADR folder next to the spec folder (`docs/template/adr/` for `docs/template/specs/`, `docs/adr/` for
  `docs/specs/`) and has the status `geaccepteerd`. Still live: an unknown number; an ADR with status `voorgesteld`,
  `vervallen` or `vervangen door NNNN`; "Vervallen door ADR" elsewhere in the text than directly after the dash.
  Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-6** — Given a spec with at least one built AC and a non-existent repo path between
  backticks, directly followed by whitespace with at most one line break and then `(vervallen)`, `(nieuw)` or `(voorbeeld)`,
  when `check:docs` runs, then the dead-path check gives no message. With another word in between, or a blank line
  in between, it does. Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-7** — Withdrawn by ADR 0104 (the role gate refuses `status: gebouwd` to every role, AC-20). Was:
  main session and architect may write `status: gebouwd`, the developer may not.
- **gebouwd-zonder-nummer/AC-8** — Withdrawn by ADR 0104 (the marker is withdrawn, AC-21). Was: a follow-up build removes
  `(nog niet gebouwd)` and leaves the status line in place.
- **gebouwd-zonder-nummer/AC-9** — Withdrawn by ADR 0104 (`beslisOvergang` no longer knows an outcome `gebouwd`, AC-20). Was:
  the transitions of a spec that stays `gebouwd`.
- **gebouwd-zonder-nummer/AC-10** — Given the repo after the build, when a test reads `package.json`, `.claude/gates.json` and the
  exports of `rails/hooks/lib/document-state.mjs`, then the script `docs:status` does not exist, there is no row for
  `scripts/kit/document-status.mjs` (withdrawn), that file and `scripts/kit/roadmap-item.mjs` (withdrawn) do not exist, and
  `document-state.mjs` no longer exports `changeStatus`. Test: `test/rails/gebouwd-zonder-nummer.test.ts`
- **gebouwd-zonder-nummer/AC-11** — Given the repo after the build, when a test searches for `docs:status` in
  `docs/framework.md`, `AGENTS.md`, `docs/dod.md`, `docs/operations/agent-doorloop.md`, `.claude/agents/`, `.claude/skills/`,
  `docs/specs/_template.md`, `docs/specs/_mini.md` and `scripts/kit/templates/spec.md.tmpl`, then it finds nothing. Test: `test/rails/gebouwd-zonder-nummer.test.ts`
- **gebouwd-zonder-nummer/AC-12** — Given the repo after the build, when `check:docs` runs, then it is green, while
  `docs/template/specs/gebouwd-na-merge.md` (withdrawn) does not exist and `specarchief-en-bouwvorm/AC-9`,
  `specarchief-en-bouwvorm/AC-10` and `template-repo/AC-5` have the form from AC-5, without a test. Test: `test/rails/gebouwd-zonder-nummer.test.ts`
- **gebouwd-zonder-nummer/AC-13** — Withdrawn by ADR 0104 (nobody writes `gebouwd # #<n>` any more). Was: a transition to
  `status: gebouwd # #<n>` gives no `spec:bewijs`, and main session and architect may write that line.
- **gebouwd-zonder-nummer/AC-14** — The section
  `## Spec review mode` in `.claude/agents/reviewer.md` applies to every spec in the PR (not only for a migration, route or
  permission) and asks for a judgement on whether the work is on a path of R-WORK-05 (ADR 0126); the first four headings of `.github/pull_request_template.md` are
  `## In plain words` (lay explanation: what, why, gain), `## What and why`, `## Tested` and `## Spec` (changed by pr-text/AC-1; was the first and the last of these). Test: `test/rails/spec-en-bouw.test.ts`
- **gebouwd-zonder-nummer/AC-15** — Withdrawn by ADR 0104 point 6 (there is nothing left to forget). Was: the message
  `vergeten-gebouwd` when a PR adds a test for a spec that is still `goedgekeurd` or an AC with a marker.
- **gebouwd-zonder-nummer/AC-16** — Given a tree with specs and test files, when `acDekking` runs, then per spec:
  `goedgekeurd` with a test for every live own AC: state `gebouwd`, `n/n`; with a test for some: `deels`, `n/m`;
  without: `niet`, `0/m`; `voorstel` or `vervallen` with tests for every AC: `niet`, with the same `gebouwd` and `levend` as
  for `goedgekeurd`; `goedgekeurd` without ACs or with only withdrawn ACs: `niet`, `0/0` (OV-9). An AC counts as built when a
  test file (`TESTBESTAND`) that counts for it (AC-31, AC-32) names `<namespace>/AC-n` or `<specnaam>/AC-n` as a whole word; a bare `AC-n`, an
  `andere/<namespace>/AC-n` or an id in a non-test file does not count. A cross-reference `andere-spec/AC-n` in the spec is
  not an own AC. Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-17** — Given a spec with status line `status: gebouwd`, `status: gebouwd # #12` or
  `status: gebouwd # another comment`, when `eigenaarStatus`, `documentInfo`, `check:docs`, `check:roadmap` and
  `feiten specs` read it, then its owner status is `goedgekeurd` and its state the derived one (AC-16), also in
  `docs/specs/`; if that line is unchanged on the merge-base, no check gives a new violation. The marker
  `(nog niet gebouwd)` on an AC that was already on the merge-base does not change the derivation: with a test built, without not.
  Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-18** — Given a merge-base on which a spec has the owner status `goedgekeurd` (also via an
  old `gebouwd` line) and AC-n is built, when `pnpm ratchet` runs and in the worktree no test file that counts for it (AC-31, AC-32) names
  that id any more (test gone, id gone from the test, also when another test file still holds the id in a sample string, the
  test moved to a file that `Test:` does not name, or the AC line gone from a spec that keeps existing and is not `vervallen`), then the result is red
  with the key `docs:ac:<spec>:<AC-n>` (`<spec>` the file name without `.md` in the worktree) and the text from Reuse and
  UX, in the strict channel (not in `.kit/baseline.json` even with `pnpm ratchet:update`). A spec that is in the worktree under a
  new name (`git diff -M`) is compared with its old name on the base; if it loses a built AC there, the
  key is the one with the new name. Green: the AC has the withdrawn form of AC-5 in the worktree; the test file is
  renamed, still names the id, and `Test:` names the new path or the AC has no `Test:` field; the spec is renamed and its tests still name the id; the spec is deleted in the worktree; the
  spec is at `vervallen` in the worktree (OV-8); the AC was not built on the merge-base; the spec was
  `voorstel` or `vervallen` on the merge-base. Test: `test/rails/ac-dekking-basis.test.ts`
- **gebouwd-zonder-nummer/AC-19** — Given a spec whose status line in the worktree starts with `status: gebouwd` and
  was not literally like that on the merge-base (new spec, `goedgekeurd` to `gebouwd`, `gebouwd` to `gebouwd # #5`, a
  new `; gevalideerd: <sha>`), when `pnpm ratchet` runs, then the result is red with the key
  `docs:<specpad>:status-gebouwd` and the text from Reuse and UX. Green: the same line unchanged (old
  `gebouwd # #<n>`); `gebouwd` to `goedgekeurd`. Test: `test/rails/ac-dekking-basis.test.ts`
- **gebouwd-zonder-nummer/AC-20** — Given a spec in the trusted base, when main session, architect or developer writes via
  Edit or Write a status line that starts with `status: gebouwd` and is not literally like that in the trusted base,
  also for a new file, then the role gate refuses with the role gate text from Reuse and UX, also if the trusted
  base has a decision for that spec or only the status line differs (the route "status from main"). Allowed for main session and architect:
  `status: gebouwd` (with any comment) to `status: goedgekeurd` with otherwise equal content, and a change elsewhere in
  a spec with an unchanged old `gebouwd` line according to the rules for `goedgekeurd`. The developer gets
  `status: gebouwd` to `status: goedgekeurd` refused by `recordedStatus` with the shortened text
  `<pad>: this status transition has no valid decision from the trusted base`, because `canRecordStatus` gives `false`
  for it. `beslisOvergang` never again gives the outcome `gebouwd`.
  Test: `test/hooks/rolhek-gebouwd-afgeleid.test.ts`
- **gebouwd-zonder-nummer/AC-21** — Given an AC line `- **<ns>/AC-n** (nog niet gebouwd)` that was not like that on the merge-base
  (new AC with a marker, or a marker put on an existing AC), when `pnpm ratchet` runs, then the result is
  red with the key `docs:<specpad>:merkteken:<AC-n>` and the text from Reuse and UX. Green: the marker was already on
  the merge-base (an app); the marker removed; `(nog niet gebouwd)` after a target path in `docs/framework.md`
  (rule 9 stays). Test: `test/rails/ac-dekking-basis.test.ts`
- **gebouwd-zonder-nummer/AC-22** — Given a `goedgekeurde` spec with at least one live AC in `genoemd` (any test file names it, AC-31), when
  `check:docs` runs, then the dead-path check reports a non-existent repo path outside the list item of an AC that is not in
  `genoemd`, also if only some ACs are; a path inside the list item of such an unnamed AC (the item ends at a blank
  line or a line that starts with `-` or `#`) gives no message. The dead-path check does not check a spec that is not `goedgekeurd`
  or has no AC in `genoemd`. An AC that only a file outside its `Test:` fields names gives the same keys as before AC-31.
  Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-23** — Given a spec with a non-existent path in "Kopieer de vorm van", when `check:docs`
  runs, then `:vorm` reports it for `voorstel` and for `goedgekeurd` as long as not every live AC is in `genoemd` (or there is
  none), and not when every live AC is in `genoemd` (also with an old `gebouwd` line, and also when a file outside the `Test:`
  fields names it) or for `vervallen`.
  Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-24** — Given a spec that has state `niet` or `deels` on the merge-base (or does not exist
  there) and state `gebouwd` in the worktree, and that names a roadmap id, when `check:roadmap` runs and
  `docs/roadmap.md` does not change, then the result is red with the key `spec:roadmap:<specpad>` and the text from Reuse
  and UX. Green: `docs/roadmap.md` changes; the spec was already `gebouwd` on the merge-base; the spec only becomes `deels`; the spec
  names no roadmap id; only the status line goes from `gebouwd` to `goedgekeurd`; the spec is only renamed and was
  already `gebouwd` under its old name on the merge-base (looked up via `hernoemd`). No input gives the key
  `spec:bewijs` any more. Test: `test/rails/check-roadmap-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-25** — Given specs with state `gebouwd`, `deels` and `niet` and one with an old
  `gebouwd` line, when `node scripts/kit/feiten.mjs specs` runs, then the status column shows `gebouwd`, `deels <n>/<m>`
  or the owner status according to AC-16, the default list shows no spec with state `gebouwd` and the count line counts per state;
  with `--json` every spec has `{ spec, status, stand, gebouwd, levend }`. The test calls the pure function `specs(lezer, map)`
  with an in-memory reader (with `boom`), not the CLI. Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-26** — Given a worktree without a merge-base with `origin/main` (also a shallow clone), when
  `pnpm ratchet` and `check:roadmap` run, then AC-18, AC-19, AC-21, AC-24 and AC-33 give no violation of their own, `docsKrimp`
  gives, locally and in CI, the strict violation `docs:normen:geen-basis` with the text from spec gate-basis and
  `docsMeldingen` no longer contains a message without a base, `check:roadmap` keeps its existing message
  `roadmap:basis`, and AC-16, AC-22, AC-23 and AC-25 give the same result as with a merge-base.
  Test: `test/rails/ac-dekking-basis.test.ts`
- **gebouwd-zonder-nummer/AC-27** — Given the repo after the build, when a test reads the tree, then
  `scripts/kit/vergeten-gebouwd.mjs` (withdrawn) and `test/rails/vergeten-gebouwd.test.ts` (withdrawn) do not exist, the
  header comment of `scripts/kit/check-docs.mjs` names no rule 18 and no `vergeten-gebouwd`, no file in
  `docs/template/specs/` has a status line that starts with `status: gebouwd`, and no AC line there has the marker
  (`acIds(…).gemarkeerd` is empty). Test: `test/rails/gebouwd-zonder-nummer.test.ts`
- **gebouwd-zonder-nummer/AC-28** — Given the repo after the build, when a test searches for the text `status: gebouwd` in
  `AGENTS.md`, `docs/dod.md`, `docs/operations/agent-doorloop.md`, `.claude/agents/`, `.claude/skills/`,
  `docs/specs/_template.md`, `docs/specs/_mini.md` and `scripts/kit/templates/spec.md.tmpl`, then it finds nothing; in
  `docs/framework.md` it appears only in R-WORK-08, as the old form that counts as `goedgekeurd`.
  Test: `test/rails/gebouwd-zonder-nummer.test.ts`
- **gebouwd-zonder-nummer/AC-29** — Given a worktree with a merge-base with `origin/main` whose tree is not
  readable (`git ls-tree` or `git cat-file --batch` ends with an error, or `cat-file` reports an object as missing), when `pnpm ratchet`
  runs, then there is exactly one strict violation `docs:ac:basis-onleesbaar` with the text from Reuse and UX, and no
  AC loss, `status-gebouwd`, marker or `proposed-built` on the grounds of an empty base. A readable base without test files, specs or
  ADRs does not give that violation. Test: `test/rails/ac-dekking-basis.test.ts`
- **gebouwd-zonder-nummer/AC-30** — Given a `goedgekeurde` spec with own ACs `AC-1`, `AC-5`, `AC-5b` and `AC-10`, when
  `acDekking` runs, then `levend` is `AC-1`, `AC-5`, `AC-5b`, `AC-10` in that order, and `AC-5b` counts as built exactly
  when a test file that counts for it names `<naam>/AC-5b` as a whole word; a test that names only `<naam>/AC-5` does not build `AC-5b`, one
  that names only `<naam>/AC-1a` does not build `AC-1`, and `AC-5bc` or `AC-5B` is no AC id. The withdrawn form (AC-5),
  `acIds`, `ac-toets`, the AC items of `check-docs`, `ac-tekst`, `invariance-markdown` and `language-detector` read a suffixed
  id as one id. Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-31** — Given a live own AC whose item has `Test:` fields that count (AC-32), when `acDekking` runs, then
  the AC is in `gebouwd` exactly when at least one of those paths is a file of the tree and names `<naam>/AC-n` or
  `<namespace>/AC-n` as a whole word. If only another test file names the id (a title, a comment, or a sample such as
  `'- **x/AC-3** — Text without a path.'`), the AC is not in `gebouwd` but is in `genoemd`; an AC that no test file names is in
  neither. A path that is on disk but not in the file list of the tree does not count.
  Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-32** — A `Test:` or `Toets:` field counts for AC-31 when its path has the valid form of ac-toets/AC-1 and no
  marker or `(new)`/`(nieuw)` follows it; a path followed by `(withdrawn)`/`(vervallen)` or `(example)`/`(voorbeeld)`, a
  placeholder, a command and a bare directory do not count. An AC without any path of the valid form in its fields is built when
  any test file names the id, as before AC-31. An AC that has such paths, all of them marked withdrawn or example, is not in
  `gebouwd`, whatever another test file names; it stays in `genoemd`. If the same id stands in two items, the fields of both count. Only the path directly after its
  own label is a field: ``Test: `a`, `b` `` and ``Test: `a` and `b` `` count `a` alone, ``Test: `a` Test: `b` `` counts both.
  Test: `test/rails/ac-dekking.test.ts`
- **gebouwd-zonder-nummer/AC-33** — Given a spec that is `voorstel` in the worktree and was not `goedgekeurd` on the merge-base (also a
  new spec, and one compared under its old name after a rename), when `pnpm ratchet` runs and at least one AC is in `gebouwd` in
  the worktree and was not on the merge-base, then the result is red with exactly one violation for that spec, key
  `docs:<specpad>:proposed-built` and the text from Reuse and UX with only those ACs in natural order, in the strict channel (not
  in `.kit/baseline.json` even with `pnpm ratchet:update`). Test: `test/rails/ac-dekking-basis.test.ts`
- **gebouwd-zonder-nummer/AC-34** — No violation of AC-33 when: the spec is `goedgekeurd` in the worktree; the spec is `voorstel` and no AC
  is built; every built AC was already built on the merge-base, also when the spec text changes; the spec goes from `goedgekeurd`
  to `voorstel` (R-WORK-08: always allowed, also with code); or the AC has a counting field (AC-32) and only a test file outside
  its fields names the id. Test: `test/rails/ac-dekking-basis.test.ts`
- **gebouwd-zonder-nummer/AC-35** — Given an app (`inTemplate` of `scripts/kit/check-docs.mjs` is false: `.claude/gates.json` without
  `onderhoud.repository`) in which a `voorstel` spec and the tests that build it arrive together, when `pnpm ratchet` runs, then a
  spec in `docs/template/specs/` gives no violation of AC-33 and the same spec in `docs/specs/` does. With `onderhoud.repository`
  (the template) both are red. Test: `test/rails/ac-dekking-basis.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Spec built over several PRs | each partial PR raises `n/m`; nothing turns red; the PR that reaches `m/m` carries the roadmap-id rule (AC-24) | n/a |
| One AC never gets a test | the spec stays visibly `deels` in `feiten` and the AC table; not red (accepted risk, ADR 0104) | n/a |
| Test names an AC id without testing the behaviour | counts as built, as now; the reviewer checks it (ADR 0104) | n/a |
| New AC in a built spec | content change, so a decision (ADR 0080 point 4); without a test the state drops to `deels`, without a marker (AC-21) | n/a |
| AC loses its test in a refactor | red in that PR (AC-18); the test back, or the AC is withdrawn by an accepted ADR | n/a |
| Test file renamed or test moved, `Test:` not updated | red (AC-18): the living spec points at the wrong file; the same PR updates `Test:`. Before AC-31 a renamed file was already red through the dead-path check | n/a |
| Sample string with a real AC id in another test file | does not build the AC (AC-31) | n/a |
| Sample string or comment with the id in the AC's own test file, real test gone | still counts as built (accepted risk); `test titles lost` in the review package shows the removed test | n/a |
| Template update brings AC-31 to an app | no new red: the merge-base checks derive both sides with the same code, and rules 7 and 14 keep reading any test file (AC-22, AC-23). `feiten specs` can show an app spec as `deels` when a `Test:` file does not name its AC; the changelog fragment says how to repair it. If that spec names a roadmap id, the repair makes it fully built in that PR, so `check:roadmap` asks for a change of `docs/roadmap.md` (AC-24) | n/a |
| Real test deleted and its `Test:` path marked `(withdrawn)`, id still in a sample elsewhere | not built, so red (AC-18, AC-32); withdraw the AC itself with an ADR | n/a |
| Template update brings a proposed template spec with its tests | green in the app (AC-35): the app may not change `docs/template/` (`check-core`) | n/a |
| App moves a template test that a spec in `docs/template/specs/` names | red (AC-18), and the app cannot change that spec: put the test back where the template has it | n/a |
| AC without a valid path in a `Test:` field | any test file builds it, so lesson #1247 stays open for it (AC-32). On 2026-12-23 that is 0 of the 2008 live ACs in the template; `ac-toets` demands the field for each new or changed AC | n/a |
| ``Test: `a`, `b` `` and only `b` names the id | not built (AC-32); `ac-toets` AC-7 reports `a` when the AC is new or changed. In the template 0 ACs on 2026-12-23 (84 ACs hold a further path without a label, and `a` names the id in each built one) | n/a |
| Spec is deleted or goes to `vervallen` | the tests of its built ACs may go; AC-18 stays green (decision OV-8) | n/a |
| AC line disappears from a live spec without the withdrawn form | red if the AC was built on the merge-base (AC-18) | n/a |
| Spec renamed | AC-18 and AC-24 compare with the old name on the merge-base (`hernoemd`); the key carries the new name | n/a |
| `goedgekeurd` without a live AC | state `niet`, `0/0` (decision OV-9, departure from the letter of ADR 0104 point 1) | n/a |
| App with `gebouwd # #<n>` and an AC with `(nog niet gebouwd)` | reads as `goedgekeurd`; the AC without a test makes the spec `deels`; nothing red after the template update (AC-17, AC-21) | n/a |
| App converts its `gebouwd` lines | `gebouwd` to `goedgekeurd` is green in every check (AC-19, AC-24) and allowed in the role gate (AC-20) | n/a |
| Old form `gebouwd # #<n>; gevalideerd: <sha>` | `check-docs` refuses it as now (`docs:<specpad>:gevalideerd`) | n/a |
| Partly built spec names a path still to come, outside an AC item | dead-path message; put `(nieuw)` after it (accepted risk, ADR 0104) | n/a |
| Spec at `voorstel` whose tests were already on the merge-base | state `niet`, no violation (AC-34); making it `goedgekeurd` is an owner status, after that the state follows (AC-16) | n/a |
| Spec at `voorstel` built over several PRs | red in the first PR that builds an AC (AC-33); after `goedgekeurd` the next ones are green | n/a |
| No merge-base (sandbox, CI with `fetch-depth: 1`) | only the tree rules check; `docs:normen:geen-basis` is red locally and in CI (AC-26, spec gate-basis) | n/a |
| Merge-base exists, tree there unreadable (missing object, git error) | red: `docs:ac:basis-onleesbaar` (AC-29); no silent green with an empty base | n/a |
| Cross-reference `andere-spec/AC-n` in a test | builds that AC only if its `Test:` field names this file, or it has no such field (AC-31, AC-32); not an own AC of this spec | n/a |
| Sub-label `<ns>/AC-10a` in a test while the spec defines only `AC-10` | names the id `AC-10a`, which the spec does not define; it does not build `AC-10` (AC-30) | n/a |

## Also affects

**Build of AC-31 to AC-35 (lessons #1247 and #1138)**

- `rails/hooks/lib/ac-dekking.mjs` (parser moved in, `genoemd`, index per file), `scripts/kit/ac-toets.mjs` (imports the parser;
  `toetsPadUitGit` reads `genoemd` on both sides; the message of ac-toets/AC-7), `scripts/kit/check-docs.mjs` (`dekkingKrimp`: AC-33 and
  AC-35 with the existing `inTemplate`; `specViolations`: rules 7 and 14 on `genoemd`; the text of AC-18; the header comment of rules 6, 7 and 14), `.kit/parser-keywords.json` (the literals that move, among them `(nieuw)` and `(nog niet gebouwd)`).
- No change in code, narrower `gebouwd` through the shared derivation: `check-roadmap`, `feiten specs`, `leespad`, rule 20
  (`scripts/kit/ac-tekst.mjs`). Not affected: `foutcode-status`, `spec-koppen`, `rolhek` and
  `task-authority`; they import only the status readers, so the role gate never computes coverage.
- Existing tests that change: `test/rails/ac-dekking-basis.test.ts` (the AC-18 text, two places). Search:
  `git grep -n -F 'but no test file names'`. The cases of AC-22 and AC-23 stay as they are (green on a prototype).
- A test of AC-33 with a spec in `docs/template/specs/` needs a `.claude/gates.json` with `onderhoud.repository` in its fixture; without
  that file the fixture is an app (AC-35).
- Rule text, in the build PR: `docs/framework.md` R-WORK-08 ("has a test file that names its id" becomes "is named by a test file
  from its `Test:` field"; a spec that a PR builds is not `voorstel`), `docs/operations/agent-doorloop.md` ("`gebouwd` follows from
  the AC coverage"), `docs/dod.md` (the roadmap line), `docs/specs/_template.md`, `docs/specs/_mini.md` and
  `scripts/kit/templates/spec.md.tmpl` ("when a test names the id"), skill `spec` step 2, ADR 0104 (points 1 and 3, in this proposal).
- `scripts/kit/starter-overlays.mjs` cuts that sentence of `spec.md.tmpl` by its literal text: change both in the same commit.
- Changelog fragment with a part "When updating": nothing turns red; a spec that `feiten specs` now shows as `deels` needs the test
  file that names the id directly after its own `Test:` label.
- The `english-conversion-*` specs stay `proposed` here. The first PR that builds a further AC of one of them sets that spec to
  `approved` (AC-33) and repairs the dead paths that rule 14 then reports; that holds for `english-conversion-identifiers` with its
  first AC.

**Conversion (one mechanical commit, ADR 0104 point 5)**

- In every file `docs/template/specs/*.md` except `_` files: the front-matter line that starts with `status: gebouwd` becomes
  `status: goedgekeurd` with the rest of the line unchanged (a `# #<n>` stays as a comment). Now 84 files; the
  build recounts with `git grep -l -E '^status: gebouwd' -- docs/template/specs`. This spec is one of them: its own
  status line goes from `status: gebouwd` to `status: goedgekeurd` in that commit; its state is then `gebouwd` as soon as the
  tests of AC-16 to AC-28 exist.
- The conversion script is in `$TMPDIR` and is not committed; the commit message names the command. No other
  change in that commit.
- `docs/specs/` (an app) is not converted; the template update turns nothing red there (AC-17).
- Baseline: there are now no keys `docs:ac:…` in `.kit/baseline.json`, so there is nothing to move; the new
  comparisons (AC-18, AC-19, AC-21) are in the strict channel. The keys `docs:<spec>:dood-pad:<pad>` stay: every
  currently built spec has full coverage and stays checked. If rule 14 or 7 gives a new message on one of the five currently approved specs
  (partly built), the build PR resolves it in that spec (`(nieuw)`, `(vervallen)` or the path), not in the
  baseline. What disappears (e.g. dead-path keys of a spec that becomes `niet`), `pnpm ratchet:update` removes.
- Interim state: until the build this spec is still `gebouwd` under the old rule 6, so `check:docs` is red on AC-16 to
  AC-28 until their tests exist. Spec and build are in one PR; the PR ends green.

**Checks**

- `scripts/kit/check-docs.mjs`: rule 6 becomes AC-18 (in `docsKrimp`); `acViolations` on `status === 'gebouwd'` is removed;
  rule 7 (`:vorm`) follows AC-23; rule 14 follows AC-22 (`NIEUWE_AC` becomes "list item of a non-built AC"); new
  checks AC-19 and AC-21; rule 3 (`specVormViolations`, `:open-vraag`) reads the owner status; `docsMeldingen` loses
  `vergetenGebouwdMeldingen` and gets the message without a base; the header comment of rules 6, 7, 14 and 18 follows.
- `scripts/kit/check-roadmap.mjs`: `specMeldingen` follows AC-24; the header comment (lines 2-3) and the one at `specMeldingen` name
  ADR 0104. The description of `check:roadmap` in `scripts/kit/gates.mjs` follows if it names `gebouwd`.
- `scripts/kit/feiten-secties.mjs` and `scripts/kit/feiten-tekst.mjs`: AC-25; the `Lezer` gets the optional field `boom`.
- `scripts/kit/leespad.mjs`: the ref reader in `lezing` provides `boom` via `boomOpBasis`.
- `scripts/kit/leesbudget.mjs`: the text of `zonderBasis` names the AC coverage (AC-26).
- `scripts/kit/ac-toets.mjs`: only the imports, if they move.
- Remove: `scripts/kit/vergeten-gebouwd.mjs` (withdrawn) and `test/rails/vergeten-gebouwd.test.ts` (withdrawn) (ADR 0104 point 6; the ADR is the
  owner approval for this test, R-TEST-02).

**Role gate and document-state**

- `rails/hooks/lib/document-state.mjs`: `documentInfo` gives the status `goedgekeurd` for `gebouwd` (via `eigenaarStatus`);
  `gebouwdBlijft` and the outcome `gebouwd` of `beslisOvergang` are removed; `builtReference` is removed if nothing
  uses it any more. `MARKERING` and `acIds` stay (removing the marker stays no content change; AC-21 uses
  `gemarkeerd`).
- `rails/hooks/lib/rolhek.mjs`: `inPrGebouwd` is removed; the refusal of AC-20 comes before `statusZonderBesluit` and
  `recordedStatus`; the two shortened texts from Reuse and UX.
- `canRecordStatus` in `rails/hooks/lib/task-authority.mjs` changes behaviour: the branch `info.status === 'gebouwd'` is removed
  (`documentInfo` no longer gives that status), and instead it gives `false` if `gebouwdRegel(nieuw) !== gebouwdRegel(vertrouwd)`
  (only that case; a comment change such as `goedgekeurd # #12` to `goedgekeurd` and the `Status:` line of an ADR
  stay as now). This way `gebouwd` to `goedgekeurd` does not count as "status from main" and `recordedStatus` refuses it for
  the developer (AC-20); an unchanged old `gebouwd` line with equal content stays
  recordable as a `goedgekeurde` one is now.

**Tests that change** (owner approval per R-TEST-02: decision OV-7)

- `test/rails/gebouwd-zonder-nummer.test.ts`: the cases of the withdrawn ACs (AC-1 to AC-4, AC-7 to AC-9,
  AC-13) go or move to the new outcome; AC-27 and AC-28 are added.
- Probably affected, the build confirms per case: `test/rails/check-roadmap-bewijsvorm.test.ts`,
  `test/rails/check-roadmap.test.ts`, `test/hooks/rolhek-beslisroute.test.ts`, `test/rails/specarchief-document-state.test.ts`,
  `test/rails/bouwvorm-review.test.ts`, `test/rails/check-docs-dood-pad.test.ts`, `test/rails/specarchief-check-docs.test.ts`,
  `test/rails/archief-check-docs.test.ts`, `test/rails/spec-en-bouw.test.ts`, `test/docs/vervallen-documenten-weg.test.ts` (withdrawn).
  Search: `git grep -l -e 'status: gebouwd' -e 'nog niet gebouwd' -e 'vergeten-gebouwd' -e 'inPrGebouwd' -- test`.

**Rulebook, instructions and documents**

- `docs/framework.md`: R-WORK-08 (the status line carries only owner statuses; `gebouwd` follows from the AC coverage on
  `main`; an existing `status: gebouwd` counts as `goedgekeurd`); R-WORK-07 (a new AC in a built spec gets no
  marker); R-DOC-10 (`(nog niet gebouwd)` only after a target path). The build writes the rule text (R-DOC-10).
- `AGENTS.md` (the rule about status and `gebouwd`), `docs/dod.md`, `docs/operations/agent-doorloop.md` (among others "Bouw-PR vergat
  de status" is removed), `.claude/agents/architect.md`, `.claude/agents/docs.md` (withdrawn), `.claude/skills/opleveren/SKILL.md` (withdrawn) step 7,
  `docs/specs/_template.md`, `docs/specs/_mini.md` (AC-28).
- `docs/template/specs/specarchief-en-bouwvorm.md`: the Werking text about the marker for a new AC (line 70) follows
  ADR 0104; the build checks the other specs that name the marker as history.
- `docs/roadmap.md`: the item "Bouw ADR 0104" gets its tick with a test path.
- Changelog fragment `docs/template-changelog.d/feat-gebouwd-uit-ac-dekking.md` (new): what an app has to do: nothing;
  `gebouwd` stays valid as `goedgekeurd`, converting is allowed. The existing fragment
  `docs/template-changelog.d/feat-vergeten-gebouwd.md` does not change (rule 17); the new one says that the message is removed.
- ADRs: the main session rewrites the points that ADR 0104 changes in place with a `Herzien:` line (R-CI-05): 0054 points
  1, 3 and 5; 0080 points 4, 5 and 6; 0062 point 4; 0095 points 1–5 and 7; 0046 points 5, 6 and 10; 0089 point 8. ADR 0104 itself does
  not change.

**Not affected and protected**

- No migration, route, permission or resource, so not `check:migrations`, `check:secdef`, `test:db` or
  `test/security/resources.ts`.
- Protected paths: `rails/hooks/`, `.claude/`, `scripts/kit/` and `.kit/` need the owner's approval (level per path:
  `node scripts/kit/feiten.mjs pad <pad>`). The sandbox cannot write `.claude/skills/` (Edit in the main session with
  approval). If the two new modules get a path row, `.github/CODEOWNERS` (generated) follows.

## Out of scope

- Deriving `gebouwd` from the git history, a trailer or the PR description (ADR 0104, Alternatives).
- The conversion of `docs/specs/` in an app.
- Checking whether a test really tests the behaviour of its AC (stays with the reviewer).
- Counting only live test titles (OV-11).
- The rules of `check-roadmap` for ticks.

## Test plan

- Unit, pure: `test/rails/ac-dekking.test.ts` (new), with an in-memory tree per case: AC-5, AC-6, AC-16, AC-17,
  AC-22, AC-23 and AC-25 (via `specs(lezer, map)` with an in-memory reader), and AC-30 to AC-32. AC-22 and AC-23 each get a case in which only a
  file outside the `Test:` fields names the AC. In addition an import test: the
  import specifiers of `rails/hooks/lib/ac-dekking.mjs` (new) contain no `node:fs`, `node:child_process` or `scripts/kit`.
- Against the merge-base: `test/rails/ac-dekking-basis.test.ts` (new), a temporary git repo with `origin/main` per
  case: AC-18, AC-19, AC-21, AC-26, AC-29, AC-33, AC-34 and AC-35; per case also that `.kit/baseline.json` has no new key after `ratchet:update`.
- `check-roadmap`: `test/rails/check-roadmap-dekking.test.ts` (new), with `roadmapMeldingen` and in-memory sources: AC-24.
- Role gate: `test/hooks/rolhek-gebouwd-afgeleid.test.ts` (new), per role and per state of the trusted base: AC-20.
- File tests: `test/rails/gebouwd-zonder-nummer.test.ts`: AC-27 and AC-28; AC-10 to AC-12 and AC-14 stay.
- Every red fixture from ADR 0104 Consequences has a case: AC loses its test (AC-18), new `status: gebouwd`
  (AC-19), new marker (AC-21), fully built with a roadmap id without a roadmap change (AC-24), dead path outside an
  AC item of a partly built spec (AC-22); green ones: withdrawn AC without a test (AC-5, AC-18), dead path in a non-built
  AC item (AC-22), old `gebouwd # #<n>` (AC-17, AC-19).
- Gates: `pnpm ratchet`, `pnpm check:roadmap`, `pnpm test` and `pnpm gate:fast` green; "Done when" of ADR 0104 via AC-25
  and AC-27.

## Open questions

- **OV-1 ✅ decided** — Form: `status: gebouwd` without a number (owner, 2026-11-18). Revised by ADR 0104: nobody
  writes `gebouwd` any more.
- **OV-2 ✅ decided** — `pnpm docs:status` is removed entirely (owner, 2026-11-18).
- **OV-3 ✅ decided** — One PR with ADR, checks and removals (owner, 2026-11-18).
- **OV-4 ✅ decided** — The withdrawn form `Vervallen door ADR <nummer> … Was: …`, only with an accepted ADR (owner,
  2026-11-18).
- **OV-5 ✅ decided** — Revised by ADR 0104: the role gate refuses `status: gebouwd` to every role (AC-20).
- **OV-6 ✅ decided** — Test list of the build of ADR 0095 (owner, 2026-11-18).
- **OV-7 ✅ decided** — Existing tests may be changed or removed where `status: gebouwd` or `vergeten-gebouwd`
  is removed, with the reason per file and case in the PR (R-TEST-02; owner, 2026-11-23).
- **OV-8 ✅ decided** — If a PR deletes a spec or sets it to `vervallen`, the tests of its built ACs may
  go without AC-18 turning red; an AC from a live spec without the withdrawn form stays red (owner, 2026-11-23).
- **OV-9 ✅ decided** — A `goedgekeurde` spec without a live own AC has state `niet`, as a departure from the letter of
  ADR 0104 point 1 (owner, 2026-11-23); AC-16 tests it.
- **OV-10 ✅ decided** — An AC id may carry one lowercase letter suffix (`AC-5b`) everywhere; no rename of existing
  suffixed ACs (owner, 2026-12-08, issue #1302); AC-30 tests it.
- **OV-11** — Ticket 67 says "only a test title counts" (#1247). Measured on 2026-12-23: titles only would drop 136 of the 1579
  built ACs of approved specs, all proven in another form (a comment above the test, a pgTAP comment, a row of a test table, a
  helper call), and needs about 2 s of TypeScript parsing per tree in a module that may not import a parser. The `Test:` field
  drops none and closes the reproduction of #1247. `Recommendation:` the `Test:` field (AC-31), no title rule; the owner decides by
  landing the PR.
- **OV-12** — An AC whose valid `Test:` paths are all marked withdrawn or example: built through any other test file, or not built? The
  first lets one word reopen #1247. `Recommendation:` not built (AC-32); the owner decides by landing the PR.
