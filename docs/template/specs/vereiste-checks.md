---
status: approved
namespace: vereiste-checks
---

# Registry of the required checks: what runs locally and what only in CI

## Goal

An agent knows without guessing which required check it runs locally and which it proves only with CI evidence, and the
binding docs name no `pnpm` script that does not exist (review 2026-12-01, WP12, decision B5: `pnpm build` stays only
in CI).

## Roles and who sees what

No user roles. Agents and the owner read `node scripts/kit/feiten.mjs gates` and `docs/dod.md`; `pnpm ratchet`
(local, pre-push, CI) checks the script names in the docs.

## Data changes (with grants)

n/a — no database; only `scripts/kit/` and docs.

## Routes and error codes

n/a — no API routes.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/gates.mjs` — the gate registry as data with a test (`test/rails/gates.test.ts`).
- `scripts/kit/feiten.mjs` — the section `specs` with its own `json` and `inhoud` (`specsTekst`); `codeSecties.gates` in
  `scripts/kit/feiten-secties.mjs` gets such a split instead of `plain`.
- `scripts/kit/check-docs.mjs` — `identifierViolations` for the script check and its key shape.

## Reuse and UX

n/a — no UI. Text of a required check in `feiten.mjs gates` (one line per check, after the gates):

- with a local command: `- required <check> · local: <commando> · <what runs only in CI, if there is any>`
- without: `- required <check> · CI only · evidence: pnpm pr:verify <nr> on the head SHA (R-CI-08)`
- the row with a local command and an `alleenCi` ends in `· only in CI: <alleenCi>; evidence: pnpm pr:verify <nr> on the head SHA (R-CI-08)`

## Design

`scripts/kit/gates.mjs` exports, next to `gates`, a list `vereisteChecks` of `{ check, lokaal, alleenCi }`: `check` is
a name from `requiredChecks` in `.claude/decisions.json` (same order), `lokaal` a `pnpm` command or null, and
`alleenCi` a short text about what of it runs only in CI, or null. Layout:

| Check | Local | Only in CI |
|---|---|---|
| `gate:fast` | `pnpm gate:fast` | `pnpm build` (tsc -b and vite build) in the part `checks` (decision B5) and the cage trial run (`node scripts/kit/kooi.mjs --proef` with bubblewrap) |
| `gate:slow` | `pnpm gate:slow` (in the runner, R-TOOL-02; without a runner: evidence through `pnpm pr:verify <nr>`) | null |
| `check:new-resource` | `pnpm check:new-resource` | the cage trial run |
| `secrets`, `image`, `check-core`, `codeql (javascript-typescript)`, `codeql (actions)`, `osv-scanner` | null | the whole check |

`feiten.mjs gates` stays one array (with `--json` the value under `gates`). The gate rows keep their shape (`{ script, soort, bewaakt }`, `soort` `snel` or `traag`);
then follows per required check a row `{ soort: 'vereist', check, lokaal, alleenCi, bewijs }`, with `bewijs` always
`pnpm pr:verify <nr> on the head SHA (R-CI-08)`: the CI result on the head SHA is the build evidence for every required check. The
text comes from its own rendering per Reuse and UX (the section no longer uses `plain`); the gate rows stay
the same in text as now. A step in `ci.yml` that never turns red (`check:docs-drift`, `leespad`) does not belong in `alleenCi`. `docs/dod.md` "Always", first item: run locally every required check with a
local command; prove the rest, and `pnpm build`, with `pnpm pr:verify <nr>` on the head SHA (R-CI-08). The whole `gate:fast` is
the exception (choice of the owner, 23 December 2026): nobody starts it by hand before the push, because the pre-push hook
runs `pnpm gate:push` and CI the whole gate; by hand only to reproduce a red CI job. The single checks that fit the change stay.

`check-docs` checks `pnpm <script>` against `package.json` also in `docs/framework.md`, `docs/dod.md`, `docs/gouden-pad.md` and
every tracked `.md` file under `docs/operations/`; the path rule of `identifierViolations` keeps its reach (AGENTS.md,
CLAUDE.md, `.claude/**`). R-CI-01 names runner `ubuntu-26.04`, which all workflows already use.

## Acceptance criteria

- **vereiste-checks/AC-1** — Given `scripts/kit/gates.mjs`, then the list `check` of `vereisteChecks` equals
  `requiredChecks` in `.claude/decisions.json`, in the same order; every non-null `lokaal` starts with `pnpm <script>` and
  that script is in `package.json`; `gate:fast` has an `alleenCi` that names `pnpm build` and `kooi.mjs --proef` and
  `check:new-resource` one that names `kooi.mjs --proef`, and `.github/workflows/ci.yml` runs both steps in the jobs
  `gate-fast-part` (`pnpm build` in the part `checks`) and, for the cage trial run, also in the job of `check:new-resource`. A required check that is missing or extra makes the
  test fail. Test: `test/rails/vereiste-checks.test.ts`
- **vereiste-checks/AC-2** — Given `node scripts/kit/feiten.mjs gates`, then after the gates there is for every required check
  exactly one line in the shape from Reuse and UX: with a local command `lokaal: <commando>`, without one `alleen CI` and
  `pnpm pr:verify <nr>`; the line of `gate:fast` names `pnpm build`. With `--json` the output is one array: the gate rows
  unchanged, then per required check a row with exactly `soort: 'vereist'`, `check`, `lokaal`, `alleenCi` and
  `bewijs`. Test: `test/rails/vereiste-checks.test.ts`
- **vereiste-checks/AC-3** — Given `docs/dod.md`, then the first item under "Always" says that you run locally the required
  checks with a local command, refers to `node scripts/kit/feiten.mjs gates` and says that a check
  that runs only in CI is proven with `pnpm pr:verify <nr>` on the head SHA; for the whole `gate:fast` the pre-push hook is the
  local run and `pnpm pr:verify <nr>` the evidence; the sentence "Voer elke vereiste check uit die
  al bestaat" is no longer there. The rest of the item (passing result, approval of the owner, the exception for a
  check whose issue is open, the sentence that opening or reopening an issue to bypass a check does not count (ADR 0134)) stays. Test: `test/rails/vereiste-checks.test.ts`
- **vereiste-checks/AC-4** — Given a temporary repo with `pnpm bestaat-niet` between backticks in `docs/framework.md`,
  `docs/dod.md`, `docs/gouden-pad.md` or `docs/operations/recepten.md`, when `docsViolations` runs, then per file a
  violation `docs:<bestand>:script:bestaat-niet`; with a script that exists, or a pnpm command such as `pnpm install`,
  nothing; a non-existent path between backticks in those files gives no `:pad:` violation from this rule (the own
  path rule of `docs/framework.md`, rule 9 of `check-docs`, stays). Test:
  `test/rails/check-docs-scripts.test.ts`
- **vereiste-checks/AC-5** — Given `docs/framework.md`, then R-CI-01 names the runner `ubuntu-26.04`, and every `runs-on:` in
  `.github/workflows/*.yml` is exactly that runner. Test: `test/scripts/github-ruleset.test.ts`

## Edge cases

| Situation | Behavior | Error code |
|---|---|---|
| New required check in `decisions.json` without a registry row | test red (AC-1) | n/a |
| Script renamed, framework names the old name | `pnpm ratchet` red (AC-4) | n/a |
| `pnpm build` red in CI, local `gate:fast` green | expected (B5); `feiten.mjs gates` names it, evidence via `pr:verify` | n/a |
| Workflow to a new runner without R-CI-01 | test red (AC-5) | n/a |

## Also affects

`scripts/kit/gates.mjs` (export, header comment: the sentence "check-docs neemt dat over" is wrong and is dropped, and the
`bewaakt` field of `ratchet` names the script names in framework, dod, golden path and `docs/operations/`),
`docs/framework.md` R-ROLE-10 (names the dropped script as `rolhek:overnemen` without the `pnpm` form, otherwise the extended
check is red at once; the only case today) and R-CI-04 (pre-push runs `gate:push`, scoped to the branch, without the CI-only steps
from `feiten.mjs gates`),
`scripts/kit/feiten-secties.mjs`, `scripts/kit/check-docs.mjs` (reach and header comment), `docs/dod.md`, `docs/framework.md`
R-CI-01, a changelog fragment. `.github/workflows/ci.yml` (the AppArmor comment names 24.04) stays: `.github/` is an
owner path with `altijdVragen`; that comment describes a property of Ubuntu, not a runner choice. `check:secdef`,
`test:db`, `test/security/resources.ts` and permission tests: n/a.

## Out of scope

`pnpm build` in `gate:fast` (decision B5: no). Extending the path rule of `identifierViolations` to the docs (many
example paths in prose). `bestand:regel` references and forbidden phrasings (meta gate from the review, other package).

## Test plan

`test/rails/vereiste-checks.test.ts` reads `gates.mjs`, `decisions.json`, `ci.yml`, `docs/dod.md` and runs
`feiten.mjs gates` (text and `--json`). `test/rails/check-docs-scripts.test.ts`: a temporary repo per source file, like the
existing check-docs tests. `test/scripts/github-ruleset.test.ts` gets the runner test. The tester writes them first.

## Open questions

- **OV-1 ✅ decided** — `pnpm build` stays only in CI; the registry and `feiten.mjs gates` name that (owner 2026-12-01,
  B5).
