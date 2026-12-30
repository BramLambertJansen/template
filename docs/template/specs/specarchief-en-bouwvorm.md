---
status: approved # #544
namespace: specarchief-en-bouwvorm
model: opus
modelreden: changes the guard over decisions and build evidence, the role gate and `docs:status` (ADR 0046 point 18)
---

# Spec archive, living spec and one form for built

## Goal

Withdrawn specs to `docs/specs/archief/`, one living spec per mechanism, and one form `gebouwd # #<PR>`
([ADR 0080](../adr/0080-specarchief-en-bouwvorm.md)).

**Check against framework §1.** Trigger: "Framework versimpelen", findings C and D. No dependency. Critical (guard, role
gate), so this decision PR first.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| architect | updates the living spec with new ACs | remove an AC id; write in the archive |
| main session | `git mv` to the archive; `gebouwd` follows from the AC coverage (ADR 0104) | a SHA in a status line; write `status: gebouwd` (ADR 0104) |
| owner | merges the three PRs | — |

## Data changes (with grants)

n/a — no migration.

## Routes and error codes

n/a — no API route.

| Method | Path | Permission | Error codes |
|---|---|---|---|

## Integration

n/a — no external service; reading GitHub as now.

## Copy the shape of

- `scripts/kit/check-document-status.mjs` (withdrawn): `verhuisBron` and `verifyVerhuizingen` (the ADR archive).
- `rails/hooks/lib/role-gate.mjs`: `archiveViaBash`; `rails/hooks/lib/effect.mjs` (withdrawn): `verhuizingen`.
- `scripts/kit/check-docs.mjs`: `linkTargets`.
- `rails/hooks/lib/built-evidence.mjs` (withdrawn): `mergedRefusal`.

## Reuse and UX

- Reused: `documentKind`, `isArchive`, `decideTransition`, `builtReference` (reads both forms), `mergedEvidence`.
  Components, states, focus: n/a, no UI.
- All visible text verbatim:
  - role gate: "the archive is immutable; via Bash only `git mv docs/adr/<naam> docs/adr/archief/` or
    `git mv docs/specs/<naam> docs/specs/archief/` with the same name (framework §10, R-CI-06)"
  - check-document-status: `<pad>: alleen een vervallen spec verhuist naar het archief (status <s>)`;
    `<spec>: <ns>/AC-n verdwijnt; een AC houdt zijn id (ADR 0080)`;
    `<spec>: een spec met eigenaarstatus verlaat docs/specs/ alleen via vervallen naar het archief (ADR 0080)`;
    the messages about `gebouwd # #<n>` with a marked AC or an unmerged PR are withdrawn by ADR 0104.
  - check-docs: `<spec>: status line with gevalideerd: <sha>; write status: built # #<PR> (ADR 0080)`;
    `<spec>: de naam staat ook in docs/specs/archief/; een naam komt niet terug (ADR 0080)`.
  - check-roadmap and `docs:status`: their messages about the build evidence are withdrawn by ADR 0095.

### How it works (binding)

1. **Archive** like the ADR archive: immutable (`a4`); entry only via a byte-equal rename of a spec withdrawn on main
   (AC-1 to AC-3). Links: from the archive as if in `docs/specs/`; a target `docs/specs/<naam>.md` from
   `docs/adr/**` and `docs/specs/**` also resolves to the archive; elsewhere the literal path.
2. **Living spec** (AC-7, AC-8). `decideTransition`: same owner status, different digest is `decision`. A new AC only gets a new id, without a mark; until its
   test exists, the spec is `deels` (ADR 0104). The digest counts without markings: only removing them is no change of
   content. In `check-document-status`
   (against the state on main): an id `<ns>/AC-n` (`ns` = namespace, otherwise the name) disappears in no transition. A
   move goes only to `docs/specs/archief/` (`docs/template/specs/` out of `verhuisBron`); any other rename is red.
3. *(withdrawn by ADR 0095 and 0104: `docs:status` no longer exists; `gebouwd` follows from the AC coverage)*
4. **Guard.** *(withdrawn by ADR 0095, except:)* with an equal digest, changing only the comment after the status is
   `free`; check-docs and the role gate refuse a `status: built` (ADR 0104, english-conversion-contract/AC-3).
5. **Conversion.** The build PR removes `; gevalideerd: <sha>` from every status line in `docs/specs/` (17 at 781fcd6).

## Acceptance criteria

- **specarchief-en-bouwvorm/AC-1** — `documentKind` returns `spec` and `isArchive` true for `docs/specs/archief/a.md`; not for
  `docs/specs/archief/_a.md` or `docs/specs/archief/x/a.md`. Test: `test/rails/spec-archive-document-state.test.ts`
- **specarchief-en-bouwvorm/AC-2** — Withdrawn by ADR 0089 (points 1 and 5: template specs have no archive and `check-document-status` with the archive route is gone). Was: Byte-equal `git mv` of a spec withdrawn on main to `docs/specs/archief/`, only
  with `docs/` changes: green. Red: other status on main; different content; different name; back; new, changed or
  deleted file in the archive; a file outside `docs/` alongside.
- **specarchief-en-bouwvorm/AC-3** — The role gate refuses every role every write action in `docs/specs/archief/` with the message
  from Reuse and UX, except `git mv docs/specs/<naam> docs/specs/archief/` (same name); the check on effect too. Test: `test/hooks/role-gate-spec-archive.test.ts`
- **specarchief-en-bouwvorm/AC-4** — A link `../adr/<adr>.md` in an archived spec and a link `a.md` in a built
  spec to an archived `a.md`: check-docs green. A link to that `a.md` from `docs/operations/` or `README.md`: red. Test: `test/rails/spec-archive-check-docs.test.ts`
- **specarchief-en-bouwvorm/AC-5** — `docs/specs/a.md` and `docs/specs/archief/a.md` together: check-docs red. Test: `test/rails/spec-archive-check-docs.test.ts`
- **specarchief-en-bouwvorm/AC-6** — `facts.mjs specs` and `pnpm reading-path` count no file in the archive, not even in
  a nested folder below it (guards against regression; already green now). Test: `test/rails/spec-archive-document-state.test.ts`
- **specarchief-en-bouwvorm/AC-7** — Living spec (ADR 0104): a new AC without a test, without a marking: check-docs
  green; only an AC that had a test on main and loses it is red (rule 6, `AC-n was gebouwd op main`). The digest counts
  without the marking `(nog niet gebouwd)`, only for a spec: removing the marking is `vrij`, no build evidence; the same
  owner status with new content is `besluit`. Test: `test/rails/spec-archive-check-docs.test.ts`,
  `test/rails/spec-archive-document-state.test.ts`, `test/rails/build-form-review.test.ts`
- **specarchief-en-bouwvorm/AC-8** — Withdrawn by ADR 0089 (points 5 and 8: `check-document-status` is gone; that an AC id stays is a convention the reviewer checks, R-WORK-07). Was: Spec with owner status on main, red: `<ns>/AC-3` gone; to `voorstel` or `vervallen`
  without `AC-3`; other namespace; file deleted; rename within `docs/specs/` or to `docs/template/specs/`. Green: to
  `vervallen` with equal content; move (AC-2).
- **specarchief-en-bouwvorm/AC-9** — Withdrawn by ADR 0095 (`pnpm docs:status` no longer exists). Was: `docs:status <spec> gebouwd --pr N`, PR N open on the branch with code: writes
  `status: gebouwd # #N`, also when there are no check runs. Red and nothing written: PR N closed or on another branch,
  or no code outside `docs/` and `CHANGELOG.md`.
- **specarchief-en-bouwvorm/AC-10** — Withdrawn by ADR 0095 (the route after the merge and the status PR no longer exist). Was: Core scenario: spec approved on main, PR N with code merged (squash and merge),
  checks green on the head. `docs:status` writes `status: gebouwd # #N`; the guard on the status PR (other or no `PR_NUMBER`)
  is green. Red: a check red; no build path; spec in the merge commit different; another file; PR N not merged.
- **specarchief-en-bouwvorm/AC-11** — Withdrawn by ADR 0116 — `built` is a word outside the list, so check-docs refuses every such line, with or without a SHA (english-conversion-contract/AC-4). Was: check-docs refuses `gebouwd # #N; gevalideerd: <sha>` in a status line with the message
  from Reuse and UX; `gebouwd # #N` without a SHA gives no message (the part about the guard is withdrawn by ADR 0095).
- **specarchief-en-bouwvorm/AC-12** — Withdrawn by ADR 0116 — a status line `built` no longer reads as `approved` (english-conversion-contract, D10). Was: An old line `status: gebouwd` (reads as `goedgekeurd`, ADR 0104): only the
  comment after the status different (`; gevalideerd: <sha>` gone, another PR number) with equal content: `vrij`; new
  content: `besluit`.
- **specarchief-en-bouwvorm/AC-13** — No spec in `docs/specs/` or `docs/template/specs/` has `gevalideerd:` in the
  status line (the part about `changeStatus` is withdrawn by ADR 0095). Test: `test/rails/spec-archive-document-state.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| New AC on main, build PR not yet merged | spec is `deels n/m`; only that AC without coverage (ADR 0104) | n/a |
| App with its own `built` lines | check-docs red; the line becomes `approved` (How it works 4) | n/a |
| `docs/template/specs/` | stays recognized (ADR 0063 point 4), no archive | n/a |

## Also affects

- Code in `rails/hooks/lib/`: `document-state.mjs`, `built-evidence.mjs`, `rolhek.mjs`, `effect.mjs`; in `scripts/kit/`:
  `document-status.mjs` (withdrawn), `check-document-status.mjs`, `check-docs.mjs`, `check-roadmap.mjs`, `gates.mjs` (text).
- `scripts/kit/status-git.mjs` (`mergedEvidence`, if the merged route without a SHA asks for it).
- Spec `compacte-kennisbasis-rails` AC-5: the part "move to `docs/template/specs/`" is dropped (update in the build PR).
- Docs: framework R-WORK-07 (living spec), R-WORK-08 (one form; the step back to `voorstel` keeps the AC ids), R-CI-06
  (`docs/specs/archief/`), R-ROLE-08, R-DOC-10 (names `docs/template/specs/` as an example); `docs/dod.md` (two forms),
  `docs/specs/_template.md`, `docs/operations/agent-walkthrough.md`, `CHANGELOG.md`; the 17 status lines.
- Revised marking (R-CI-05): ADR 0046, 0054, 0062, 0063 (this PR).
- Move PR afterwards: `agent-merge.md`, `taakmandaat-frameworkwerk.md`, `taakmandaat-vervolg.md`.

## Out of scope

- Follow-up: merge the specs of agent-merge and role gate (after the role gate shrink, ADR 0071); drop the SHA check for an open PR.

## Test plan

- Unit: AC-1, AC-6, AC-13. Fixture repos with the gh stub of `test/hooks/follow-up-kit.ts`: AC-2, AC-7 to AC-12;
  role gate: AC-3; check-docs: AC-4, AC-5, AC-11.
- Negative evidence: temporarily no check control in the merged route, with the red AC-10 as the link.
- **Safety net**: (1) spec before code, AC coverage and build evidence stay; AC id retention, marking, archive guard and
  checking a changed reference are added; (2) evidence: AC-10, AC-11 and the tests from OV-1 (i) with the same outcome; (3) metrics before and
  after with `pnpm reading-path` and `pnpm metrics --trend`; before (781fcd6): specs 67, 42 above 10 KB; after the move PR expected 65 and
  40; (4) fallback: ADR 0080 point 8, revert of the build PR, the owner decides.

## Open questions

- **OV-1 ✅ decided** — These tests change in the build PR, each with a reason (R-TEST-02); the merge of this decision PR is the
  owner approval for exactly this list (781fcd6). Every deviation needs separate approval in advance.
  - **(i) Path or text, outcome equal:** `test/docs/agent-merge-docs.test.ts` (withdrawn) (reads `docs/specs/agent-merge.md`: becomes
    the path that exists, archive or old); `test/rails/mandate-follow-up-docs.test.ts` (withdrawn) (same for `taakmandaat-frameworkwerk.md`,
    and the literal texts of `_template.md`, `gates.mjs` and `agent-walkthrough.md`);
    `test/rails/check-roadmap.test.ts` (withdrawn) and `test/rails/check-roadmap-bewijsvorm.test.ts` (withdrawn) (message without a SHA);
    `test/rails/gebouwd-na-merge-git.test.ts` (withdrawn) AC-1, first test of AC-8 and AC-9 (expected line `gebouwd # #<n>`).
  - **(ii) New outcome:** `test/hooks/authority.test.ts` (`changeStatus` without a SHA; refusals over the SHA dropped); `test/hooks/mandate-follow-up-status.test.ts` (withdrawn) ("schrijft alleen statusregel en vinkje":
    line without a SHA, guard with `PR_NUMBER=130`; "de verplichte checks ontbreken": docs:status now writes);
    `test/rails/functional-ui-status.test.ts` ("docs:status en de guard aanvaarden": line without a SHA, guard with
    `PR_NUMBER`; "ontbrekend CI-bewijs blijft rood": docs:status now writes, ADR 0054 point 1);
    `test/rails/archief-guard.test.ts` (l. 208, "een spec met status %s verhuist byte-gelijk: groen"): for goedgekeurd,
    gebouwd and vervallen now red, `docs/template/specs/` is no longer a move target; voorstel stays green.
  - **Stays unchanged:** `test/hooks/follow-up-kit.ts` and every other test with a hand-written SHA line (also
    the name of the spec-and-build test for AC-11), the other `archief-*` tests, fixtures, and comments with an old spec path. If a test turns red because of the AC id or deletion rule, that is a deviation: separate approval first.
- **OV-2 ✅ decided (ADR 0080)** — `docs/specs/archief/`, not `docs/template/specs/`; conversion in the build PR (point 6).
