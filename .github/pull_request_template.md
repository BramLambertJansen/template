Protection: <which protection changes, in plain words; name every drop>
Proof: <the test that proves it: file and title>
Undo: <how to undo it>

<!-- Only when this PR touches a floor file (`guard files touched` in the review package is not 0): these three lines come first. Otherwise delete them. -->

## In plain words

<!-- Three to six sentences for someone without technical knowledge, without jargon, R-ids or file names: what did we do,
why was it needed, and what does it bring (the gain for the user, the owner or the workflow).
A run without the owner adds its plan card here under `### Plan card`, in a `text` block (skill `intake`). -->

<!-- The part above "Proof and process" is for a reader who did not see the work: together under about 250 words. Anything else
goes in the folded part, before its closing line. Do not tell here how the PR came about. A plan card stays here and does not count. -->

## What and why

<!-- One topic per PR. Link to the spec in docs/specs/ if there is one.
When `pnpm check:budget` says the factory or a skill grows or an agent is raised: add a line here, outside a comment, that starts
with Factory-growth: and gives the reason.
Fill in the Route line below: the route that was followed (framework §8). `pnpm pr:merge` refuses ultra and a missing line. -->

Route: <lite|full|ultra>: <reason>
If it goes wrong: <what it can hit>; undo: <how, and what stays behind after a revert, such as changed data>

## Tested

<!-- One to three sentences: what was run and seen, and the most important thing nobody has checked yet. Name here every
circumvention, dropped protection and changed existing test: they may not stand only in the fold. The full list stands under Evidence. -->

<details>
<summary>Proof and process</summary>

## Spec

<!-- Full: the whole brief (skill `spec`), and what the reviewer said about it before the build. Ultra: which spec(s) get a status or new content in this PR, what is decided (three lines), and the outcome of the spec review. Full with a spec instead of a brief: its path in backticks. No spec: "n/a" with a reason; a path of R-WORK-05 in an app (ADR 0062): the decision PR. -->

## Behaviour

<!-- Per acceptance criterion: the test and the result. Docs only or no change of behaviour: "n/a" with a reason. -->

| Acceptance criterion | Test | Result |
|---|---|---|
|  |  |  |

## Evidence

- Phase(s) from `docs/dod.md` and why:
- Acceptance criteria this PR covers (e.g. `notes/AC-1`) and the tests that prove them:
- For screen work: `ui:check` done for:
- Changed existing tests, with the reason:
- R-ids that were withdrawn or whose text changed (`docs/normen-vervallen.md`), or "none":

<!-- One line per claim, form and rules in "Proof" of the skill `deliver`. "Not checked" always stays, with "- none" when nothing is left. The checks: `gate:fast`,
`gate:slow`, osv-scanner, CodeQL. -->

Checked:

- <what holds>: `<command, or where it was read>` -> <the line of its output that shows it> (<sha7>)

Not checked:

- <what>: <why, and who or what can still check it>

## Signals

<!-- Copy the reviewer's answer per non-zero line of the review package, one line each: `<label>: Circumvention: none` or `<label>: signal <file>:<line>` (the Dutch form is read too). A circumvention needs the owner's approving review on the head first; `pnpm pr:merge` checks both.
Copy `guard files touched` with all its rows from the last review package. -->

## Major checklist

<!-- Only for a major of Node, pnpm or TypeScript (R-PROV-04, ADR 0111); otherwise leave it out. No ADR needed. -->

1. Changelog read; per breaking change one line on what it means for us:
2. CI green plus `gate:slow` (evidence):
3. `scripts/cloud-setup.sh` in a fresh cloud session and `pnpm check:new-resource` in a trial copy:
4. Version equal everywhere (`mise.toml`, `package.json`, Dockerfile, compose):
5. Rolling back in one sentence:
6. Node only: the tests of `scripts/kit/kit-plan-show.mjs` and `scripts/kit/kit-plan-apply.mjs` also ran once on the Node of the last release, which apps still have:

## Lesson

<!-- Only when this PR closes an issue with label `lesson` (ADR 0078); otherwise leave it out. One line per issue:
- #<nr>: step <Type|Check|Golden path or generator>; evidence <test path>
The test path is a `*.test.ts(x)` (for Type a `*.test-d.ts`) that this PR adds or changes; it fails on the base on an
assertion and passes on the head. For an integration or e2e test (name it in the reason): `evidence no test: <reason>`; then
the owner merges. For a text step (ADR 0107; recipe: docs/operations/behavior-baseline.md):
- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence baseline: without <a>/<n>, with <b>/<b> (<model>)
- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence no baseline: <reason>
With a baseline a block `### Scenario #<nr>` with Prompt:, Start state:, Criterion: and one line per run; the owner merges.
Remove or simplify (ADR 0081; the issue has that place):
- #<nr>: step Remove or simplify; evidence metrics: <before> → <after> (<source>)
Before and after are numbers; the existing tests stay green; the owner merges. -->

## Retro

<!-- Every PR. Paste the output of `node scripts/kit/retro.mjs --branch <branch>` and replace every [fill in]. A weakness that opens a running app,
also in template code that apps run, goes to the owner directly, never in this text. -->

## Checklist

- [ ] Went through `docs/dod.md`
- [ ] Does this touch behaviour, API, configuration or conventions? Then the doc change is in this PR (or: n/a, reason)
- [ ] No existing migration changed; no test removed or skipped without approval
- [ ] Runner checks run in isolation or actual CI results collected on the right SHA; no agent override of host checks (ADR 0044)
- [ ] A new `unsafeCast` has a reason

</details>
