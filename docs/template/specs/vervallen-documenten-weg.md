---
status: approved
namespace: vervallen-documenten-weg
---

# Withdrawn template documents disappear; git is the history

## Goal

`docs/template/specs/` and `docs/template/adr/` contain only living documents: a withdrawn document disappears after
its living acceptance criteria have moved to a living spec, and `check-docs` keeps it that way (R-CI-06; owner decisions
2026-11-18 and 2026-11-19).

## Roles and who sees what

- **Architect:** writes this spec and the target specs (`rolhek-vooraf`, `sandbox-plaatshouders`, the new ACs in
  `agent-samenvoegen` and `gebouwd-zonder-nummer`).
- **Main session:** builds in two PRs (How it works, "Two build PRs"); in PR 1 sets `status: gebouwd` on the target specs and removes
  the markers, in PR 2 `status: gebouwd` on this spec. The main session makes the changes in ADRs (A4, see How it works).
- **Owner:** the merge is the decision; both PRs touch protected paths (`rails/hooks/`, `scripts/kit/`,
  `docs/framework.md`, ADRs, tests), so the owner merges.

## Data changes (with grants)

n/a — no table or migration; the spec touches documents, `check-docs` and the role gate.

## Routes and error codes

n/a — no API route, permission or error code; `check-docs` reports with a key (see Reuse and UX).

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-docs.mjs` — `statusViolations` (one message per document with key `docs:<pad>:<soort>`)
- `test/rails/adr-per-folder.test.ts` — fixtures per folder and status word

## Reuse and UX

No UI. New message of `check-docs`, verbatim, key `docs:<pad>:vervallen-in-template`:
`<path>: a withdrawn or superseded document does not belong in docs/template/ (R-CI-06); move living ACs to a living spec and delete it, git is the history`.

## How it works

**Move table.** Target ACs are in the target specs verbatim. A source AC that is not listed here describes no living code or
test and disappears with the document.

| Source | Target | Tests that prove it now (build: rename to the target id) |
|---|---|---|
| rolhek-vooraf-krimp/AC-1 | rolhek-vooraf/AC-1 | `test/hooks/role-gate-path-corpus-upfront.test.ts:7`, `:44`; comment `test/hooks/role-gate-path-corpus.ts:1` |
| rolhek-vooraf-krimp/AC-10 | rolhek-vooraf/AC-2 | `test/hooks/role-gate-gh-allowlist.test.ts:733-735` (the describe with the title `vangnetten per segment` is then called `rolhek-vooraf/AC-2: vangnetten per segment`), `:1208-1209`, `:1220-1222`, `:1244-1246`, `:1264`; `test/hooks/role-gate-self-loading.test.ts:242-244`, `:327-330` |
| rolhek-vooraf-krimp/AC-3 (list, line, git) | rolhek-vooraf/AC-3 | `test/hooks/role-gate-self-loading.test.ts:6`, `:41`, `:80`, `:213`, `:267-269`, `:357-359`, `:377-378`, `:389-390`, `:402`, `:423`, `:454`, `:526`; `test/hooks/shell-glob-class-bash.test.ts:9-10` and its describes |
| rolhek-vooraf-krimp/AC-11 | rolhek-vooraf/AC-4 | `test/hooks/role-gate-gh-allowlist.test.ts:1276-1285` |
| rolhek-vooraf-krimp/AC-3 (commondir) | rolhek-vooraf/AC-5 | `test/hooks/loader-commondir.test.ts:18`, `:163` |
| rolhek-vooraf-krimp/AC-3 (start form) | rolhek-vooraf/AC-6 | `test/hooks/role-gate-fresh-main.test.ts:209-210`; "session-start op main" in `test/hooks/workflow.test.ts` |
| rolhek-effect/AC-11 (d), list | sandbox-plaatshouders/AC-1 | `test/hooks/sandbox-placeholders.test.ts:19`, `:134` |
| rolhek-effect/AC-11 (d), device | sandbox-plaatshouders/AC-2 | `test/hooks/sandbox-placeholders.test.ts:140` |
| rolhek-effect/AC-11 (a) | sandbox-plaatshouders/AC-3 | `test/hooks/sandbox-placeholders.test.ts:164` |
| rolhek-effect/AC-11 (e) | sandbox-plaatshouders/AC-4 | `test/hooks/sandbox-placeholders.test.ts:183` |
| rolhek-effect/AC-12 | sandbox-plaatshouders/AC-5 | `test/hooks/sandbox-placeholders.test.ts:314` |
| agent-merge-niet-kritiek/AC-3 | agent-samenvoegen/AC-8 | `test/scripts/pr-merge.test.ts:4`, `:73` |
| agent-merge-niet-kritiek/AC-4 | agent-samenvoegen/AC-9 | `test/hooks/role-gate-pr-merge.test.ts:9`, `:45`, `:180` |
| agent-merge-niet-kritiek/AC-7 | agent-samenvoegen/AC-10 | `test/scripts/pr-merge-size-sample.test.ts:93` |
| agent-merge-niet-kritiek/AC-10 | agent-samenvoegen/AC-11 | `test/docs/geen-externe-review-docs.test.ts:4` (withdrawn), `:76`, `:104` |
| spec-en-bouw/AC-8 | gebouwd-zonder-nummer/AC-13 | `test/rails/spec-and-build.test.ts:17`, `:27-28`; `test/hooks/role-gate-decision-route.test.ts:148`, `:163`; comment `test/rails/check-roadmap-bewijsvorm.test.ts:74` (withdrawn) |
| spec-en-bouw/AC-13 | gebouwd-zonder-nummer/AC-14 | `test/rails/spec-and-build.test.ts:49-62` |

Not moved: rolhek-vooraf-krimp/AC-2, rolhek-vooraf-krimp/AC-4 through rolhek-vooraf-krimp/AC-9 and from
rolhek-vooraf-krimp/AC-3 `denyWrite`, the metrics and the reading list S2/S3 (ADR 0082 point 1, ADR 0091 point 1 and 3);
rolhek-effect/AC-1 through rolhek-effect/AC-10, rolhek-effect/AC-11 (b), (c), (f), (g) and rolhek-effect/AC-13 (ADR 0091
point 1); agent-merge-niet-kritiek/AC-1, /AC-2, /AC-5, /AC-6, /AC-8, /AC-9 (ADR 0089 point 5, ADR 0093); spec-en-bouw/AC-1 through
spec-en-bouw/AC-7 and spec-en-bouw/AC-9 through spec-en-bouw/AC-12 (ADR 0089 point 5, ADR 0095); and the specs
adr-herzien-markering, agent-merge-bytegrens, agent-token, document-status-lokaal and specplicht entirely (their code is gone:
ADR 0089 point 5, ADR 0093, ADR 0095).

**Shape of a reference to a deleted document** (owner decision 2026-11-19, replaces OV-3). If the reference points to
something that still applies, it names only the successor: the target spec with link and the target id, or the ADR point that now
describes the behavior. If nothing applies any more, the reference goes. In code, comments, messages: only the target id
(`spec rolhek-vooraf AC-3`). Only history keeps the old name as plain text, without link or path: an existing
`Herzien:` line of an ADR, `docs/template-changelog.md`, and this spec. A bare
AC number after a spec counts, in a built spec, as an own AC of that spec (`check-docs`, AC coverage); so in a spec name
only a number that spec itself has, or the target id.

**Two build PRs** (owner decision 2026-11-19). One spec, not two: the AC coverage of `check-docs` only checks a
built spec, so PR 1 is green without a test for AC-6, and a second spec would have to carry the same How it works twice. This
spec stays `goedgekeurd` until PR 2 and goes to `gebouwd` there.

- **PR 1** (no change in behavior): the move table (rename tests and comments), converting the references (shape above,
  also in the Context of an ADR), a `Herzien:` line in every affected accepted ADR, the target specs to built, deleting the nine specs and ADR 0066,
  and the existing tests and specs that go along with it (below, "In PR 1"). Proves AC-1, AC-2, AC-3, AC-4,
  AC-5 and AC-7, with the tests from the Test plan.
- **PR 2**: the check (AC-6), the rulebook text, the `Herzien:` line in ADR 0095, `A4_MESSAGE`, and the existing
  tests and specs from "In PR 2". Proves AC-6 and AC-7 again (the status line of that time; since ADR 0104 built follows from the AC coverage).

**Work steps without an AC** (owner decision 2026-11-19: text, not behavior; the review checks them verbatim).

- *Rulebook, PR 2*, verbatim in `docs/framework.md`:
  - R-WORK-07: "and an AC id never disappears: a withdrawn AC becomes `Vervallen door ADR <nummer> … Was: …`" becomes "and an
    AC id never disappears within a living spec: a withdrawn AC becomes `Vervallen door ADR <nummer> … Was: …`; if a
    whole template spec is withdrawn, its ACs with living code or tests first move to a living spec and then the
    document disappears (R-CI-06)".
  - R-CI-05: "a withdrawn ADR does not change" becomes "a withdrawn ADR does not change in an app; in the template a
    withdrawn or superseded ADR disappears (R-CI-06)".
  - R-CI-06: after "git is the history" comes "; `check-docs` refuses a document with status `vervallen` or `vervangen door NNNN`
    in those two folders".
- *`A4_MESSAGE`, PR 2*: `rails/hooks/lib/document-state.mjs` "een vervallen of vervangen ADR wijzigt niet" becomes "een
  vervallen of vervangen ADR wijzigt in een app niet (in de template verdwijnt het, R-CI-06)"; the rest of the message stays.
- *`Herzien:` lines, PR 1* (owner decision 2026-11-19, replaces OV-3): every accepted ADR that PR 1 touches (0062, 0069,
  0071, 0074, 0082, 0083, 0084, 0086, 0089, 0091, 0093, 0099) gets `Herzien: 2026-11-19: verwijzingen naar verwijderde
  documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)`. In 0091 the last sentence of point 3 becomes
  "Wat van het krimpplan gebouwd is (…) blijft in code en tests, met de AC's in [spec rolhek-vooraf](../specs/rolhek-vooraf.md)."
  and the line before it gets "; punt 3: de spec is verwijderd in plaats van naar `vervallen` gezet".
- *`Herzien:` line, PR 2* (the content changes):
  - 0095: `Herzien: 2026-11-19: punt 6: het AC-id blijft staan zolang de spec leeft; vervalt een hele template-spec, dan verhuizen haar levende AC's naar een levende spec en verdwijnt het document (R-CI-06)`;
    point 6 gets that sentence at the end.
- *ADR changes and the role gate.* Another text in an accepted ADR without a new `Herzien:` line gives in
  `decideTransition` (`rails/hooks/lib/document-state.mjs`) the result `a4`; the role gate leaves that rewrite only to the
  main session and the architect (`a4Permitted`), a developer gets `A4_MESSAGE`. The build checks this beforehand with one ADR. If
  the Edit of the main session does not go through, the build stops and asks the owner. A `Herzien:` line does not help: `herzien`
  and `a4` fall under the same condition (`a4Permitted`, `rails/hooks/lib/role-gate.mjs`). That also applies to ADR 0089, where
  the link is in an existing `Herzien:` line.
- *Existing tests and specs that go along* (R-TEST-02, approval via the merge of this spec):
  - In PR 1: `test/scripts/pr-merge-joining.test.ts:482-485` checks that `docs/template/specs/agent-token.md` is
    absent, with the title `agent-samenvoegen/AC-6: de spec van het tokenscript is verwijderd` and a path that the grep of AC-4 does not
    see literally; `agent-samenvoegen/AC-6` says "De spec van het tokenscript is verwijderd" instead of "heeft status
    `vervallen`".
    `compacte-kennisbasis-rails/AC-16` becomes `Vervallen door ADR 0089 punt 5 (de diff-guard is weg). Was: …`; in
    `compacte-kennisbasis-rails/AC-18` "de diff-guard noemt het pad (`verifyTestwijzigingen` geldt alleen in de
    feature-lane)" is dropped. The test for rolhek-vooraf/AC-2 (main session after `cd $TMPDIR`, `test/hooks/role-gate-gh-allowlist.test.ts:752`)
    gets `vervallen-documenten-weg/AC-5` in its title.
  - In PR 2: `test/rails/adr-per-folder.test.ts:137-156`: `vervangen door 0006` and `vervallen` in `docs/template/adr/` and
    `vervallen` in `docs/template/specs/` move from the green cases to the red cases of AC-6; the titles name the
    new outcome. `templateregime/AC-9` gets, after "the heading checks for specs", the sentence "and in the two template folders
    no document with status `vervallen` or `vervangen door NNNN` (spec vervallen-documenten-weg)".
  - Checked without a change: `test/rails/built-without-number.test.ts:260-261` (the fixture `vervallen` and
    `vervangen door 0096` in `docs/template/adr/`) already filters on `docs:ac:` (`sleutels`), so the new key does not count
    there; `test/rails/archive-spec-links.test.ts:37` puts its fixture in `docs/adr/archief/` and filters on link messages.
    If `pnpm test:unit` in PR 2 still gives an extra message, the build filters the new key out or puts the fixture in
    `docs/adr/`, and names each case with its reason in the PR (OV-2).

## Acceptance criteria

- **vervallen-documenten-weg/AC-1** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Move (PR 1). Given the move table, when PR 1 is done, then every
  target id stands as an AC line (`- **<doel-id>**`) in its target spec, every test file from the third column contains the target id of its row
  as a whole word (the expectations unchanged), and `git grep -n -e 'rolhek-vooraf-krimp/AC' -e 'rolhek-effect/AC' -e
  'agent-merge-niet-kritiek/AC' -e 'spec-en-bouw/AC' -- test rails scripts ':!test/docs/vervallen-documenten-weg.test.ts'`
  returns nothing. Test: `test/docs/vervallen-documenten-weg.test.ts` (withdrawn)
- **vervallen-documenten-weg/AC-2** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Status (PR 1). `rolhek-vooraf` and `sandbox-plaatshouders` have `status: gebouwd`; in
  `agent-samenvoegen` and `gebouwd-zonder-nummer` there is no AC line with `(nog niet gebouwd)` directly after the id; `docsViolations` on the repo
  gives no key `docs:ac:` for any of those four specs, and `.kit/baseline.json` has none.
  Test: `test/docs/vervallen-documenten-weg.test.ts` (withdrawn)
- **vervallen-documenten-weg/AC-3** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: Delete (PR 1). `docs/template/specs/` adr-herzien-markering, agent-merge-bytegrens,
  agent-merge-niet-kritiek, agent-token, document-status-lokaal, rolhek-effect, rolhek-vooraf-krimp, spec-en-bouw-in-een-pr and
  specplicht (each `.md`), and `docs/template/adr/0066-schrijfgrens-op-effect.md`, do not exist; `git grep -n -i -e
  '^status: vervallen' -e '^status: vervangen door' -- docs/template` returns nothing.
  Test: `test/docs/vervallen-documenten-weg.test.ts` (withdrawn)
- **vervallen-documenten-weg/AC-4** — Withdrawn by ADR 0100 (point 4: a finished removal is shown in its own PR). Was: References (PR 1). Outside `docs/template-changelog.md` (history),
  `docs/template/specs/vervallen-documenten-weg.md` and `test/docs/vervallen-documenten-weg.test.ts` (withdrawn):
  - (a) `git grep -n` with per deleted spec `-e 'specs/<naam>.md'` (the nine names from AC-3), per namespace
    `-e '<namespace>/AC-'` (adr-herzien, agent-merge-bytegrens, agent-merge-niet-kritiek, agent-token, document-status-lokaal,
    rolhek-effect, rolhek-vooraf-krimp, spec-en-bouw, specplicht) and `-e '0066-schrijfgrens'`, over the whole repo,
    returns nothing. File names of living ADRs (Edge cases) do not fall under it.
  - (b) A mention `spec <naam>` of one of the nine names (case-insensitive, the name possibly between backticks,
    not followed by a letter, digit or `-`) only remains in history: on a line that starts with `Herzien:` (also
    the continuation lines of such a line), in `docs/template-changelog.md` or in this spec.
  - (c) `check-docs` gives no key `link` to a deleted file (via AC-7).
  Test: `test/docs/vervallen-documenten-weg.test.ts` (withdrawn)

  Per group, verbatim to the shape from How it works:
  - ADRs: in the header ("Wijzigt", "Uitwerking:") the successor with link and target id, or no reference (0062, 0069,
    0071, 0074, 0082, 0083, 0084, 0086, 0091, 0093, 0099); in an existing `Herzien:` line (0069, 0089) only the link to
    plain text (history).
  - Specs: in the target specs and in `agent-samenvoegen`, `gebouwd-zonder-nummer`, `templateregime`, `template-repo` and `kooi`
    the successor or nothing.
  - Other docs: `docs/roadmap.md` (the successor `docs/template/specs/agent-samenvoegen.md`),
    `docs/operations/agent-walkthrough.md` (`spec rolhek-vooraf AC-2`); `docs/template-changelog.md` only the link to plain
    text (history).
  - Code, with the target id in the shape `spec <doelspec> AC-n`: `rails/hooks/lib/role-gate.mjs` l.200 (agent-samenvoegen/AC-9) and
    l.621 (rolhek-vooraf/AC-2); `rails/hooks/lib/shell.mjs` l.11, l.77 (rolhek-vooraf/AC-2 (b) and (d)), l.118, l.189,
    l.249, l.284 (rolhek-vooraf/AC-3 and rolhek-vooraf/AC-2 (c)); `rails/hooks/lib/self-loading.mjs` l.1 and the six messages
    l.358, l.364, l.366, l.382, l.384, l.390 (`(spec rolhek-vooraf AC-3)`), l.45 (rolhek-vooraf/AC-2 (c));
    `scripts/kit/pr-merge.mjs` l.238 (agent-samenvoegen/AC-10). Bare references without a spec name to a moved AC also
    get the target id: `rails/hooks/lib/role-gate.mjs` l.191, l.657, l.682, l.879, l.1309, l.1326, l.1333, l.1340-1341
    (was rolhek-vooraf-krimp/AC-10, becomes rolhek-vooraf/AC-2) and l.821 (was rolhek-vooraf-krimp/AC-11, becomes
    rolhek-vooraf/AC-4); `rails/hooks/lib/shell.mjs` l.28
    and l.78 (becomes rolhek-vooraf/AC-2 (b) and (a)) and l.77 (the reference to OV-6 of the old spec is dropped); and
    `rails/hooks/lib/role-gate.mjs` l.599, l.778, `rails/hooks/lib/shell.mjs` l.13, l.142, l.170 (was rolhek-vooraf-krimp/AC-3,
    stays rolhek-vooraf/AC-3; only the spec name added).
  - Test comments with a path or old id: `test/hooks/sandbox-placeholders.test.ts:19` (`spec sandbox-plaatshouders`),
    `test/rails/spec-and-build.test.ts:17` (`spec gebouwd-zonder-nummer`, ADR 0062), and the other comments from the
    move table with the target id.
  - Test comments that only name OV-1 (`test/docs/geen-externe-review-docs.test.ts:28` (withdrawn), `test/rails/reading-budget.test.ts:624`,
    `:728`, `test/rails/metrics-key-figures-pr-table.test.ts:56`, `test/rails/metrics-steer.test.ts:39`,
    `test/rails/metrics-without-external-review.test.ts:10`, `test/rails/path-table-kit.ts:12`): the target id
    `agent-samenvoegen/AC-11` (no external review service), or ADR 0089 point 5.
- **vervallen-documenten-weg/AC-5** — Messages (PR 1), changed by ADR 0100 (point 4: the count of six messages is dropped). After
  `cd $TMPDIR` a `gh` command of the main session gives one `ask` that names `AC-3`, and no refusal. Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **vervallen-documenten-weg/AC-6** — Check (PR 2). Given a document in `docs/template/specs/` with `status: vervallen`, or
  in `docs/template/adr/` with `Status: vervallen` or `Status: vervangen door NNNN`, when `check-docs` runs, then it reports
  `docs:<pad>:vervallen-in-template` with the text from Reuse and UX. No message for `voorstel`, `goedgekeurd` and
  `gebouwd` (specs), `voorgesteld` and `geaccepteerd` (ADRs), nor for any status in `docs/specs/` and `docs/adr/`. Fixtures in
  `test/rails/adr-per-folder.test.ts`: per forbidden status in each template folder one red case (fails on the current code), per
  allowed status a green case, and `vervallen` in `docs/specs/` and `docs/adr/` green.
  Test: `test/rails/adr-per-folder.test.ts`
- **vervallen-documenten-weg/AC-7** — Withdrawn by ADR 0100 (point 4: `pnpm ratchet` runs the same check on every PR). Was: Green (PR 1 and PR 2). `docsViolations` on the repo gives no key outside
  `.kit/baseline.json`, and no baseline key contains `specs/<naam>.md` of a deleted spec, `0066-schrijfgrens` or
  `docs:ac:<naam>:` of a deleted spec; `pnpm ratchet`, `pnpm lint`, `pnpm typecheck` and `pnpm test:unit` are green.
  Test: `test/docs/vervallen-documenten-weg.test.ts` (withdrawn)

## Edge cases

| Situation | Behavior | Error code |
|---|---|---|
| Name as a script, test file or folder, not as a spec (`document-status-lokaal.mjs`, `agent-merge-bytegrens.test.ts`, `test/hooks/rolhek-effect.test.ts` (withdrawn), the folder `<git-dir>/rolhek-effect`) | stays, among others: `test/scripts/schrap-documentbewaking-templateregime.test.ts` (withdrawn), `docs/template/specs/templateregime.md` l.137-149, `docs/template/specs/padtabel.md` l.201, `docs/template/specs/kooi.md` l.74 and l.108, `docs/template/specs/tests-naar-vermogen.md` l.75 and l.77, ADR 0072 l.30, `.kit/baseline.json` l.25, l.58, l.59 and l.62, `test/hooks/effect-test-gone.test.ts`, `docs/operations/agent-walkthrough.md` l.497 | n/a |
| File name of a living ADR that contains a spec name (`0062-spec-en-bouw-in-een-pr.md`, `0069-agent-merge-niet-kritiek.md`) and every link or path to it | stays: the ADR lives | n/a |
| The word "specplicht" in ADR 0056, 0057, 0058 | stays: a concept, not a reference to the spec | n/a |
| `docs/template-changelog.md` | history: only the link l.842 becomes plain text; no new line in this step | n/a |
| App with a withdrawn ADR in `docs/adr/` | no message (AC-6); R-CI-05 unchanged in an app | n/a |
| Number 0066 | is not reused (R-CI-06) | n/a |
| Other test with a fixture `vervallen` in a template folder | How it works, "Existing tests and specs that go along" (OV-2) | n/a |

## Also affects

- PR 1: `rails/hooks/lib/role-gate.mjs`, `rails/hooks/lib/shell.mjs`, `rails/hooks/lib/self-loading.mjs`,
  `scripts/kit/pr-merge.mjs` (only comments and message text); the test files from the move table and AC-4;
  `test/scripts/pr-merge-joining.test.ts`; new `test/docs/vervallen-documenten-weg.test.ts` (withdrawn); ADR 0062, 0069, 0071,
  0074, 0082, 0083, 0084, 0086, 0089, 0091, 0093, 0099 (references, `Herzien:`); the specs from AC-4, `rolhek-vooraf`,
  `rolhek-lezen`,
  `sandbox-plaatshouders`, `agent-samenvoegen`, `gebouwd-zonder-nummer`, `compacte-kennisbasis-rails`; `docs/roadmap.md`,
  `docs/operations/agent-walkthrough.md`, `docs/template-changelog.md`.
- PR 2: `scripts/kit/check-docs.mjs`, `test/rails/adr-per-folder.test.ts`, `rails/hooks/lib/document-state.mjs`
  (`A4_MESSAGE`), `docs/framework.md`, ADR 0095 (`Herzien:`), spec `templateregime`.
- `.kit/baseline.json`: no change (the dead path lines of `kooi.md` and `tests-naar-vermogen.md` name test files,
  not a deleted document). No migration, route, permission or resource: not `check:migrations`, `check:secdef`,
  `test:db`, `test/security/resources.ts`, no permission test per forbidden role.

## Out of scope

Cleaning up existing baseline lines; withdrawn documents in an app; a changelog line (main session, when shipping).

## Test plan

Every AC has a test with `vervallen-documenten-weg/AC-n` in the describe or test name.

- PR 1, new `test/docs/vervallen-documenten-weg.test.ts` (withdrawn): AC-1 (the target ids in the target specs and the test files from the
  move table, and the `git grep` from AC-1), AC-3 (the files do not exist, and the `git grep` from AC-3), AC-4 (the
  `git grep` from (a) and the rule from (b) over the tracked files), AC-5 (exactly six times `(spec rolhek-vooraf AC-3)`),
  AC-2 and AC-7 (`docsViolations` on the repo and `.kit/baseline.json`). AC-5 also in `test/hooks/role-gate-gh-allowlist.test.ts:752`
  (title with the AC id, expectations unchanged). The greps exclude the test file itself (pathspec), because it contains
  the patterns.
- PR 2: AC-6 first as failing fixtures in `test/rails/adr-per-folder.test.ts`, then the check; AC-7 runs again.

## Open questions

- **OV-1 ✅ decided** (owner 2026-11-19: the recommendation) — Does the check also apply in an app (`docs/specs/`, `docs/adr/`)? Recommendation: no; R-CI-06 is only about
  template documents, R-CI-05 keeps a withdrawn app ADR, and an app can still have an archive folder (R-ROLE-08).
- **OV-2 ✅ decided** (owner 2026-11-19: the recommendation) — Other tests with a fixture that puts a withdrawn or superseded
  document in a template folder get an extra message. Checked: `test/rails/built-without-number.test.ts:260-261`
  and `test/rails/archive-spec-links.test.ts:37` already filter (How it works). Recommendation: the build runs `pnpm test:unit`, in
  another case filters the new key out or puts the fixture in `docs/adr/`, and names each case with its reason in the PR
  (R-TEST-02, approval via this spec).
- **OV-3 ✅ decided** (owner 2026-11-19: the recommendation) — A `Herzien:` line for a link that only becomes plain text? Recommendation: no; the content does not change, only
  0091 and 0095 get one (How it works). Revised by the owner on 2026-11-19: every affected ADR gets a
  `Herzien:` line in PR 1, and a mention in the Context also goes to the successor or a description (How it works). If the role gate does not allow the Edit, the build stops and asks the owner (How it works).
- **OV-4 ✅ decided** (owner 2026-11-19: the recommendation) — A changelog line for apps (they get the deletion and the check via a template update). Recommendation: one
  line, by the main session when shipping; outside this spec.
- **OV-5 ✅ decided** (owner 2026-11-19) — Rulebook text and `Herzien:` lines are work steps, not ACs; the build goes
  in two PRs (How it works).
