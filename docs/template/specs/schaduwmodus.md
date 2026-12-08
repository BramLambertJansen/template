---
status: approved # voorstel | goedgekeurd | vervallen — architect of hoofdsessie zet de status in het voorstel, de merge door de eigenaar is het besluit (ADR 0046); gebouwd volgt uit de AC-dekking (ADR 0104)
namespace: schaduwmodus
---

# Schaduwmodus met tijdgrens

## Goal

A new check may only log for at most 14 days. It is then in a register with a threshold fixed in advance, and after the
end date the template turns red until the decision (hard, adjusted or removed) is merged (ADR 0106).

## Roles and who sees what

No user roles. It concerns two checks in `pnpm ratchet` (local, `gate:fast`, CI), a refusal in
`pnpm template:release`, a metrics record and `pnpm meting --schaduw`. The main session sees the notices and takes the
decision along in a PR. The register `.kit/schaduw.json` is protected (`schrijven voorReview`, owner decision). At the
build the register is empty (`[]`): no check is in shadow yet.

## Register `.kit/schaduw.json`

A JSON list, with exactly these fields per check (an unknown field is an error):

| Field | Shape |
|---|---|
| `naam` | `^[a-z][a-z0-9-]{0,63}$`, unique; for a check also the key `schaduw:<naam>` in the ratchet |
| `soort` | `hook`, `check` or `lintregel`; a `check` and a `lintregel` have an executor `<naam>` in the map `schaduw` of the ratchet, for a `hook` nothing enforces that it runs (review point) |
| `spec` | existing file ending in `.md` under `docs/template/specs/`, already normalised: no path segment `.` or `..`, no `//` and no `/` at the end (test: `path.posix.normalize(spec) === spec`; B-8) |
| `rids` | non-empty list of `^R-[A-Z]+-\d{2}$`; no R-id from `ALTIJD_HARD` |
| `start`, `eind` | `JJJJ-MM-DD`, `start ≤ eind ≤ start + 14 dagen` |
| `drempel` | `{ "hard": string, "aanpassen": string, "verwijderen": string }`, each non-empty |
| `aangepast` | `0` or `1` |

`ALTIJD_HARD` is an exported constant in `scripts/kit/schaduw.mjs` (ADR 0106 point 2) with two parts: the prefixes
`R-AUTH-` and `R-ROL-` (role gate, GitHub write actions and self-loading paths; new ids fall under it automatically) and
the ids R-WORK-09, R-CODE-03, R-TEST-02, R-TEST-03, R-TEST-04, R-DB-01, R-DB-05, R-DB-09, R-CODE-08, R-SEC-01, R-SEC-02,
R-SEC-03, R-SEC-04, R-SEC-05, R-SEC-06, R-SEC-08, R-LAYER-08, R-CI-01, R-CI-07, R-REPO-02 and R-PRIN-04. When in doubt,
an id belongs in it.

## Checks and notices (verbatim)

Both checks are in `strikt` of `scripts/kit/ratchet.mjs`. They skip without output if `.claude/gates.json` has no
`onderhoud` (the field is missing: an app; `onderhoudVan` from `rails/hooks/lib/padtabel.mjs`). An invalid shape or an
unreadable file makes the check throw, as do `onderhoudVan` and `isTemplate`. In an app the executors do not run either.

`schaduw-register` (schema). Every key is `<naam>:<reden>`; `<naam>` is `#<index>` if the field `naam` is invalid:
- `.kit/schaduw.json ontbreekt; een leeg register is []` / `.kit/schaduw.json is geen JSON-lijst`
- `<naam>: veld <veld> ontbreekt of heeft niet de vorm uit de spec schaduwmodus` / `<naam>: onbekend veld <veld>`
- `<naam>: staat twee keer in het register` / `<naam>: spec <pad> bestaat niet`
- `<naam>: einddatum <eind> ligt vóór de start <start>`
- `<naam>: einddatum <eind> ligt meer dan 14 dagen na de start <start> (ADR 0106 punt 3)`
- `<naam>: <R-id> moet altijd meteen hard zijn (ADR 0106 punt 2); deze controle kan niet in schaduw`

Four rules compare with the register entry of the same name on `git merge-base origin/main HEAD` (if the base is
missing, red locally and in CI, as with `ac-toets`, spec gate-basis; if the name is not on the base, they do not apply):
- on the base `aangepast: 1` and `start`, `eind` or `drempel` differs, or `aangepast` is lower than on the base:
  `<naam>: al een keer aangepast; het besluit is nu hard of verwijderd (ADR 0106 punt 6)`
- `aangepast` from 0 to 1 with the same `drempel` (deep comparison):
  `<naam>: aangepast zonder andere drempel; een aanpassing wijzigt de drempel (ADR 0106 punt 6)`
- `drempel` different from the base (deep comparison, as above) while `aangepast` stayed at 0 (B-7):
  `<naam>: drempel anders dan op de merge-base zonder dat aangepast is opgehoogd; een aanpassing hoogt aangepast op (ADR 0106 punt 6)`
- `eind` later than on the base while `aangepast` stayed at 0 and `drempel` is equal (the rules exclude each other; per
  name at most one notice):
  `<naam>: einddatum later dan op de merge-base zonder dat aangepast is opgehoogd; verlengen met dezelfde controle en drempel kan niet (ADR 0106 punt 5)`

`schaduw-termijn`. The date is `git log -1 --format=%cI` (the first ten characters, so the date in the committer's time
zone), never the clock. `<n>` is the difference in days between two dates, computed in UTC (`Date.UTC`), not in local
time:
- strict, if the date is after `eind`: key `<naam>`, notice
  `de schaduwperiode liep af op <eind> (commitdatum HEAD <datum>); leg het besluit voor: hard, aangepast of verwijderd (ADR 0106 punt 6)`
- `meldingen`, if `eind − 3 ≤ datum ≤ eind`: `<naam> loopt af op <eind> (nog <n> dagen); leg vóór die datum het besluit voor`;
  the exit code stays 0
- strict, if a `check` or `lintregel` has no executor: `<naam>: geen uitvoerder <naam> in de map schaduw van de ratchet`;
  for an executor without a register entry: key `schaduw:<naam>`, notice `staat niet in .kit/schaduw.json`
- strict, if an executor returns anything other than `{ treffers: string[] }` (also `{ overgeslagen }`) or throws:
  `<naam>: draaide niet volledig; een controle in schaduw draait altijd, nooit als skip (ADR 0106 punt 4)`

Executors are in a new exported map `schaduw` in the ratchet
(`Record<string, () => Promise<{ treffers: string[] }>>`, key = `naam`). They run once per ratchet run: `schaduw.mjs`
keeps the outcome per process, and `strikt` and `meldingen` read the same outcome. The ratchet gets two entries in
`meldingen`: `schaduw-termijn` (the "loopt af" lines) and `schaduw` (per hit the line `<naam>: <treffer>`). With the
prefix of `meld()` that becomes literally `schaduw-termijn: <naam> loopt af op …` and `schaduw: <naam>: <treffer>`, never
with another exit code. If a name is in the register twice, then for the period, the notices and the executors only the
first entry with that name counts; `schaduw-register` already reports the duplicate name (B-10).

`gate:fast` shows the `schaduw: <naam>: <treffer>` lines of a green ratchet, just like its `⚠ ` lines, so the hits are in
the CI log and not only in the job summary (`waarschuwingen` in `scripts/kit/gate-fast.mjs`, AC-21). The
`schaduw-termijn` notices stay out of it.

`pnpm pr:verify <nr>` (also with `--watch` and `--zonder-werkmap`) reads those lines from the log, so an agent sees the
hits without opening the CI log (B-13, AC-22). Only after green CI on the checked head SHA, and after the head check of
that round, it takes from the check runs it already read the parts of `gate:fast`: per name `gate:fast (<deel>)` with
that head SHA and the GitHub Actions app, the completed run with the highest id, sorted by name. It reads every part, not
only `checks` where the ratchet runs today, so a later split of the work across parts cannot hide hits. Per part it reads
`repos/<repo>/actions/jobs/<id>/logs` (for GitHub Actions the check-run id is the job id) with `gh api`, normalises it
with `logLines` (`scripts/kit/github-evidence.mjs`, as `pnpm pr:log`: BOM, trailing `\r` and the GitHub timestamp
dropped) and keeps every line that starts with `schaduw: `, in
part order and then log order, without duplicates across all parts. It then prints, after the check lines, literally:
- first each hit line as it is (`schaduw: <naam>: <treffer>`);
- then per unreadable log, in part order: `Shadow hits unknown: the log of <job> is not readable.`;
- `No shadow hits in the gate:fast log.` only when every part's log was read and none has a hit;
- without a part on the head SHA only: `Shadow hits unknown: no gate:fast part on <sha>.`.

The exit code stays 0: a shadow check is never red (ADR 0106 point 4), and an unreadable log only makes the hits unknown,
which the output says. Red or pending CI reads no log; the red jobs are for `pnpm pr:log` (spec ci-log).

The green line of `pnpm ratchet` from now on also names the strict modules:
`✓ ratchet: geen nieuwe of opgeloste overtredingen (<checks>); strikt: <namen uit strikt>`.

`template:release` refuses in `brengUit`, directly after `isTemplate` and before the first write action. `brengUit` throws
the text without a prefix (the main routine already adds it), so stderr shows
`✗ template:release: .kit/schaduw.json bevat <n> controle(s) (<namen>); een app krijgt geen controle in schaduw, neem eerst het besluit (ADR 0106 punt 8)`.
If the register is not valid JSON or not a list, it refuses as well (B-9):
`✗ template:release: .kit/schaduw.json is geen JSON-lijst; herstel het register vóór de release (ADR 0106 punt 8)`.

## Metrics record and overview

`rails/hooks/lib/meting.mjs` exports `schaduwRegel(payload, controle, nu)`. It returns
`{ t, e: "Schaduw", s, b, a, c, k }`, with `c` = check (shape of `naam`) and
`k = sleutel(payload.tool_name, payload.tool_input, payload.cwd)` from the same payload, never content.
For an invalid check it returns `null`. `EVENTS` stays for hook payloads; a payload with `hook_event_name: "Schaduw"` returns
`null`. `pnpm meting --schaduw` (also with `--json`, `--branch`) gives per register entry
`schaduw <naam>: <n> treffers, <m> sleutels, <s> sessies, eind <eind>`, with a line of 0 if there is no hit. A check in
the store that is not in the register gets `(niet in register)` after the line. The existing counts do not change. The
help names `--schaduw`.

## Rulebook (R-DOC-10)

New under §1:
- **R-PRIN-13** A new hook, check, gate or lint rule, or the new part of a tightened check, may first only log if the spec
  chooses that. The check is then in `.kit/schaduw.json` with spec, R-ids, an end date at most 14 days after the start
  and a threshold (hard, aanpassen, verwijderen). Hits come as metrics record `Schaduw` or in `meldingen` with `schaduw:`,
  never as a skip. `schaduw-termijn` turns red when the commit date of HEAD is after the end date. Before that date a PR
  comes with `pnpm meting --schaduw` and one outcome: hard, adjusted once (with another threshold) or removed; extending
  with the same check and threshold is not possible. What is already hard or falls under `ALTIJD_HARD` never goes into
  shadow; when in doubt: hard. A check in shadow does not count as a check (R-PRIN-10).
  Only in the template; `template:release` refuses a filled register (0106)

## Data changes (with grants)

n/a — reason: no migration; the register is a file in `.kit/`.

## Routes and error codes

n/a — reason: no API route; only scripts in `scripts/kit/`.

## Integration

n/a — reason: no external service.

## Copy the shape of

- `scripts/kit/ac-toets.mjs` — reading the merge-base, red without a base (spec gate-basis); the exports for the ratchet
  and the pointer to `pnpm ratchet` when you run it on its own.
- `scripts/kit/conflictmarkers.mjs` — a module in `strikt`, `{ key, message }`, no exception list.
- `scripts/kit/template-release.mjs` — `isTemplate` and `onderhoudVan`; refusing before anything is written.
- `scripts/kit/meting.mjs` — a flag next to `--pr-tabel`, plus help and `--json`.

## Reuse and UX

No UI. The notices follow `✗ <check>: <sleutel>` with a line of explanation (ratchet) and `<check>: <melding>`
(notices). No new libraries are added.

## Acceptance criteria

- **schaduwmodus/AC-1** — Given a template with a register entry without `drempel` (and separately one without `eind`), when `schaduw-register` runs, then it gives a strict violation `<naam>:veld drempel` (or `eind`). Test: `test/rails/schaduw-register.test.ts`
- **schaduwmodus/AC-2** — Given `start` 2026-11-01, when `eind` is 2026-11-16, then `schaduw-register` reports "meer dan 14 dagen na de start", and with `eind` 2026-11-15 it does not. Test: `test/rails/schaduw-register.test.ts`
- **schaduwmodus/AC-3** — Given a register entry with `rids` `["R-AUTH-07"]` (and separately `["R-SEC-06"]`, `["R-ROLE-08"]`, `["R-ROLE-99"]`, `["R-TEST-02"]` and `["R-WORK-09"]`), when `schaduw-register` runs, then it reports "moet altijd meteen hard zijn" for that R-id; with `["R-WEB-01"]` it does not. Test: `test/rails/schaduw-register.test.ts`
- **schaduwmodus/AC-4** — Given `aangepast: 2`, when `schaduw-register` runs, then it is strictly red with "veld aangepast ontbreekt of heeft niet de vorm"; given an `eind` later than on the merge-base while `aangepast` stayed at 0, then exactly one violation with "verlengen met dezelfde controle en drempel kan niet". Test: `test/rails/schaduw-register.test.ts`
- **schaduwmodus/AC-15** — Given `aangepast: 0` on the merge-base, when HEAD has `aangepast: 1` with a later `eind` and the same `drempel`, then `schaduw-register` reports "aangepast zonder andere drempel", and with a different `drempel` it does not; given `aangepast: 1` on the base, when HEAD changes `eind` or `drempel`, then it reports "al een keer aangepast". Test: `test/rails/schaduw-register.test.ts`
- **schaduwmodus/AC-5** — Given a register entry with `eind` 2026-12-01 and HEAD with commit date 2026-12-02, when `pnpm ratchet` runs, then `schaduw-termijn` reports a strict violation and the exit code is 1, regardless of the system clock. Test: `test/rails/schaduw-termijn.test.ts`
- **schaduwmodus/AC-6** — Given `eind` 2026-12-01 and a commit date of 2026-11-28, when `pnpm ratchet` runs, then "loopt af op 2026-12-01 (nog 3 dagen)" is in the notices and the exit code is 0; with 2026-11-27 there is no notice. Test: `test/rails/schaduw-termijn.test.ts`
- **schaduwmodus/AC-7** — Given a `check` (and separately a `lintregel`) in the register with an executor that returns `{ overgeslagen }` or throws, or without an executor, or an executor without a register entry, when `schaduw-termijn` runs, then it is strictly red; a `hook` without an executor is not red. Test: `test/rails/schaduw-termijn.test.ts`
- **schaduwmodus/AC-8** — Given an executor `a` that returns `{ treffers: ["x"] }`, when the ratchet runs, then exactly the line `schaduw: a: x` is in the notices, the executor runs once and the exit code stays 0. Test: `test/rails/schaduw-termijn.test.ts`
- **schaduwmodus/AC-9** — Given an app (no `onderhoud`) with a register entry whose `eind` has expired and an invalid schema, when `schaduw-register` and `schaduw-termijn` run, then they give no violation and no notice. Test: `test/rails/schaduw-termijn.test.ts`
- **schaduwmodus/AC-10** — Given a template with a register entry, when `brengUit` runs, then it throws the refusal from this spec and CHANGELOG, TEMPLATE_VERSION and the fragments stay unchanged; with `[]` the release goes through. Test: `test/scripts/template-release.test.ts`
- **schaduwmodus/AC-11** — Given a valid check and a Bash input with arguments, when `schaduwRegel` runs, then the record contains `e: "Schaduw"`, `c` and only the command prefix as `k`; an invalid check or a payload with `hook_event_name: "Schaduw"` returns `null`. Test: `test/hooks/meting.test.ts`
- **schaduwmodus/AC-12** — Given a store with two `Schaduw` records for `a` and a register with `a` and `b`, when `pnpm meting --schaduw` runs, then it shows `a` with 2 hits and `b` with 0, and `pnpm meting` without a flag gives the same counts as without those records. Test: `test/rails/meting-schaduw.test.ts`
- **schaduwmodus/AC-13** — Changed by spec english-conversion-tools (part B puts the first check in shadow): given the repo after the build, when you import `strikt` from the ratchet, then it contains `schaduw-register` and `schaduw-termijn`, and every entry with `soort` `check` in `.kit/schaduw.json` has an executor in the map `schaduw` of the ratchet and every executor an entry. Was: "en is `.kit/schaduw.json` `[]`". A green `pnpm ratchet` ends with a line that after `strikt:` also names `schaduw-termijn`. Test: `test/rails/schaduw-termijn.test.ts`
- **schaduwmodus/AC-14** — Given `scripts/kit/schaduw.mjs` run on its own, when it ends, then the exit code is 1 and stderr names `pnpm ratchet` and `schaduw`. Test: `test/scripts/ratchet-modules-los.test.ts`
- **schaduwmodus/AC-16** — Given `aangepast: 0` on the merge-base and on HEAD, when HEAD has a different `drempel`, then `schaduw-register` gives exactly one violation with "drempel anders dan op de merge-base zonder dat aangepast is opgehoogd", also if `eind` is later as well; with the same `drempel` and the same `eind` nothing. Test: `test/rails/schaduw-register.test.ts`
- **schaduwmodus/AC-17** — Given a temporary repo with the files `docs/template/specs/x.md`, `docs/template/adr/0106-schaduwmodus-met-tijdgrens.md` and the folder `docs/template/specs/sub`, when `schaduw-register` runs with `spec` `docs/template/specs/../adr/0106-schaduwmodus-met-tijdgrens.md`, `docs/template/specs/./x.md`, `docs/template/specs//x.md` or `docs/template/specs/sub`, then it reports `spec <pad> bestaat niet` each time; with `docs/template/specs/x.md` it does not. Test: `test/rails/schaduw-register.test.ts`
- **schaduwmodus/AC-18** — Given a template with `.kit/schaduw.json` `{}` (and separately the invalid JSON `{`), when `brengUit` runs, then it throws "is geen JSON-lijst" and CHANGELOG, TEMPLATE_VERSION and the fragments stay unchanged. Test: `test/scripts/template-release.test.ts`
- **schaduwmodus/AC-19** — Given two register entries with the same name `a`, the first with `eind` within 3 days after the commit date and the second with an expired `eind`, and an executor `a` that returns `{ treffers: ["x"] }`, when the ratchet runs, then `schaduw-termijn: a loopt af op <eind van de eerste>` is in the notices exactly once and `schaduw: a: x` exactly once, `schaduw-termijn` gives no "liep af" violation, and `schaduw-register` does report `a: staat twee keer in het register`. Test: `test/rails/schaduw-termijn.test.ts`
- **schaduwmodus/AC-20** — Given the role reviewer, when it runs `pnpm meting --schaduw` (also with `--json` or `--branch <naam>`), then the role gate lets it through. Test: `test/hooks/rolhek-lezen.test.ts`
- **schaduwmodus/AC-21** — Given a green ratchet whose output holds the line `schaduw: <naam>: <treffer>`, when `gate:fast` reports, then that line appears once, before the list, the gate stays green, and other notices of the green gate (including `schaduw-termijn: …`) stay out; a red ratchet shows the line once, in its own output. Test: `test/rails/gate-fast-waarschuwing.test.ts`
- **schaduwmodus/AC-22** — Given green CI on the head SHA with the parts `gate:fast (test-1)` (log with `schaduw: a: x` and `schaduw: b: y`), `gate:fast (checks)` (two runs, the one with the highest id with a log holding a timestamp, a BOM and twice `schaduw: a: x`) and two `gate:fast (test-2)` runs, one on another SHA and one from another app, when `pnpm pr:verify <nr>` runs, then it reads only the logs of the latest `checks` run and of `test-1`, prints after the check lines `schaduw: a: x` once and then `schaduw: b: y`, and exits 0; without hits it prints `No shadow hits in the gate:fast log.`, without a part `Shadow hits unknown: no gate:fast part on <sha>.`, and with one unreadable log first the hits of the other part, then `Shadow hits unknown: the log of <job> is not readable.` and no `No shadow hits` line, each with exit code 0; with red or pending CI it reads no log. Test: `test/scripts/pr-verify-shadow.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| `eind` is the commit date itself | notice "nog 0 dagen", exit 0 |
| `.claude/gates.json` unreadable or invalid | the check throws (as `isTemplate` does), so no silent green |
| `.claude/gates.json` missing | counts as an app and skips, as `check-docs` does |
| HEAD without a commit (empty repo) | strictly red: `schaduw-termijn: geen commitdatum van HEAD` |
| `spec` points to `docs/specs/` | schema error: the register applies only in the template |
| PR CI with GitHub's merge commit as HEAD | the date is that of that merge commit and moves along with every run; a rerun after `eind` turns red without a new commit. "Same commit, same result" holds locally and on `main` |
| entry removed and later back under the same name, or renamed with a later `eind` | the check sees only the merge-base and reports nothing; the reviewer checks it (accepted) |
| `pr:verify` after green CI without a `gate:fast` part on the head SHA | `Shadow hits unknown: no gate:fast part on <sha>.`, exit 0 (AC-22) |
| a part log is unreadable or expired (GitHub keeps logs for a limited time) | `Shadow hits unknown: the log of <job> is not readable.`, the other parts still print, exit 0 (AC-22) |
| a part was re-run on the same SHA | only the completed run with the highest id counts (AC-22) |

## Also affects

`scripts/kit/schaduw.mjs` (new), `.kit/schaduw.json` (new, `[]`), `scripts/kit/ratchet.mjs` (strict, shadow, notices,
green line and header comment), `scripts/kit/gates.mjs` (description of `ratchet`), `scripts/kit/template-release.mjs`,
`rails/hooks/lib/meting.mjs`, `scripts/kit/meting.mjs` (flag and help), `docs/framework.md` (R-PRIN-13), a changelog
fragment and the docs that describe the ratchet channels and `pnpm meting`. `check:migrations`, `check:secdef`,
`test:db`, `test/security/resources.ts` and permission tests are not touched: there is no database, route or permission.

B-13 (AC-22) touches `scripts/kit/pr-verify.mjs` (the shadow lines after green CI), `scripts/kit/github-evidence.mjs` (a
job log as text via `gh api`), `.kit/parser-keywords.json` (the literal `schaduw: ` for `pr-verify.mjs`),
`docs/operations/agent-doorloop.md` ("Finishing the PR and statuses") and a changelog fragment. No change to the role gate,
`.claude/settings.json` or a flag: `pnpm pr:verify *` already runs outside the sandbox and keeps its arguments.

## Out of scope

Putting a concrete check in shadow. A shared write helper for hooks in shadow (comes with the first hook in shadow).
Collecting hits from other machines (ADR 0106, accepted risk).

## Test plan

Tests first, and every test fails on the code from before the build (R-PRIN-04). Use temporary git repos with
`GIT_COMMITTER_DATE` and an own `.claude/gates.json` with and without `onderhoud`, like `test/rails/ac-toets.test.ts`.
After the build you run `pnpm ratchet`, which shows `schaduw-termijn` in `strikt`; the evidence goes in the PR (ADR 0106,
"Done when"). AC-14 extends `test/scripts/ratchet-modules-los.test.ts` with `schaduw` (no weakening; reason in the PR,
R-TEST-02).

## Open questions

n/a — reason: every question is decided; see Decisions.

## Decisions (owner, 2026-11-22)

- **B-1** — `ALTIJD_HARD` covers the whole prefix `R-ROL-` plus R-TEST-02 (skipping or deleting tests, also 0088 point 3) and R-WORK-09 (permissions); R-CODE-03 stays.
- **B-2** — An adjustment changes the threshold: `aangepast` from 0 to 1 with the same threshold is red (AC-15).
- **B-3** — The green line of `pnpm ratchet` also names the strict modules (AC-13).
- **B-4** — The field `soort` stays; `check` and `lintregel` require an executor, for `hook` running it is a review point.
- **B-5** — Skipping is every outcome that is not exactly `{ treffers: string[] }`; zero hits is not a skip.
- **B-6** — The rule becomes R-PRIN-13, a workflow principle next to R-PRIN-09 and R-PRIN-10.

## Follow-up after the build (#918, small findings; owner 2026-11-23: "pak de laatste openstaande dingetjes op")

- **B-7** — Also with `aangepast: 0` the threshold may not change unnoticed: a different threshold raises `aangepast` (AC-16). So fixing a typo also costs the one adjustment; that follows from ADR 0106 point 3 (threshold in advance).
- **B-8** — `spec` must already be normalised; `..` cannot bypass the folder check (AC-17).
- **B-9** — `template:release` also refuses a register that is not a JSON list (AC-18).
- **B-10** — A duplicate name gives no duplicate notices; the first entry counts (AC-19).
- **B-11** — The reviewer may run `pnpm meting --schaduw`, because the decision after the period needs that output (AC-20).
- **B-12** — The shadow hits are in the CI log of `gate:fast`, not only in the job summary; agents and `pnpm pr:verify` read the log, not the summary (owner 2026-12-06, AC-21).
- **B-13** — Shadow hits must be readable by agents: `pnpm pr:verify` prints the `schaduw: ` lines of the `gate:fast` parts on the PR head SHA after green CI, so B-12 holds without opening the log by hand; not a flag on `pnpm pr:log`, because that script reads only red jobs and the role gate allows it only as exactly `pnpm pr:log <nummer>`. The end date of the shadow period (2026-12-17) stays (owner 2026-12-07, AC-22).
