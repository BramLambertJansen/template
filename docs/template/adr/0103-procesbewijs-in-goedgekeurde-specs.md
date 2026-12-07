# 0103 — Process evidence in four approved specs is withdrawn

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

An ADR because it withdraws ACs, strikes process parts from ACs and changes two ACs (R-WORK-07: an AC id never
disappears, a withdrawn AC names the ADR). It applies the principle of ADR 0100 to four specs that are still
`goedgekeurd`; it changes no accepted ADR. Proposal of the main session at the request of the owner (2026-11-22);
the merge by the owner is the decision.

## Context

Five approved specs are largely built and tested: `audit-log`, `compacte-kennisbasis-rails`, `security-suite`,
`templateregime` and `accountstatus-en-laatste-login`. They cannot go to `gebouwd`: `check-docs` rule 6 then requires, for every
own AC, a test file that names `<namespace>/AC-n`. Most gaps are tests that write the id short (`AC-4`); the build PR
fixes that by adding the full id. A smaller part describes no behaviour but evidence in or after the build PR:
a green gate, docs in the PR, a trial PR of the GitHub App. ADR 0100 named only eight ACs by name, so these do not
fall under it.

The trials of `templateregime` (AC-4, AC-5) and the docs requirements about the App (AC-12) have moreover been overtaken: ADR 0093 points 1 and 2
abolish the App and the mandatory review by a code owner.

## Decision

1. **These five ACs are withdrawn** by this ADR, with their text after `Was:`:
   - `audit/AC-21`: `check:snapshot` green and `check-policies` finds every policy (result of a gate);
   - `security/AC-15`: docs updated in the PR;
   - `templateregime/AC-4` and `templateregime/AC-5`: trial PRs of the App, delivered on 2026-11-12 (#694, #695) and overtaken
     by ADR 0093;
   - `templateregime/AC-12`: review points in the docs, partly overtaken by ADR 0093 points 1 and 2 (no App, no review by
     a code owner).
2. **For three mixed ACs only the process part is withdrawn;** the behaviour part stays the criterion, with the struck text
   after `Procesdeel vervallen door ADR 0103. Was:`:
   - `audit/AC-19`: "`pnpm check:secdef` green" is withdrawn; the function catalogue stays;
   - `compacte-kennisbasis-rails/AC-13`: "`EVENTS` in `rails/hooks/lib/meting.mjs` does not change in PR 6a and 6b" is withdrawn;
     the docs drift reminder only at Stop stays;
   - `security/AC-14`: "Given `pnpm gate:slow`" and "falls within the existing runner" are withdrawn; what stays: the suite against
     the real local stack, without a mocked API or database and without `skip` or `todo`, with as the only deviation the session
     of the probe app via the test gateway of `asUser`.
3. **Two ACs follow the built behaviour,** as `Gewijzigd door ADR 0103 … Was:`: the retention period from
   `db/migrations/20261019120000_retention.sql` (described in the spec `achtergrondtaken`, still `voorstel`) gives
   `app.audit_log` a fourth policy and lets `app_definer` delete rows older than a year.
   - `audit/AC-5`: four policies instead of three;
   - `audit/AC-10`: `update` and `truncate` fail for `app_definer` and `app_migrator`; `delete` touches only rows older
     than the retention period.
4. **No sham coverage** (ADR 0100 point 3): the build PR that puts these specs on `gebouwd` adds an id only to a test
   that really tests that AC. A behaviour part without a test gets a new test, not a header line.

## Alternatives

- **Extending ADR 0100 with these names:** rewrites an accepted ADR after the build; an ADR of its own keeps the origin per
  spec readable.
- **Leaving the specs on `goedgekeurd`:** the built behaviour stays without a status and the roadmap says nothing about it.
- **Imitating process parts as a test** (a test that reads the PR description or CI result): tests no behaviour and is
  sham coverage.

## Consequences

- The PR of this ADR marks the five ACs from point 1. A follow-up PR applies points 2 and 3 (every rewritten AC gets
  its `Toets:` there, spec ac-toets), adds the full ids to the existing tests, writes the missing tests (among
  others: no `skip`, `todo` or mock in `test/security/`) and puts the four specs on `gebouwd`. `accountstatus-en-laatste-login`
  follows only with a green CI run including `e2e/account-lifecycle.spec.ts`; that spec has no process-evidence AC and does
  not fall under this ADR.
- ST-04 stays open for `/admin/audit` and audit of revoke and reset link; those fall outside the ACs of `audit-log`.
