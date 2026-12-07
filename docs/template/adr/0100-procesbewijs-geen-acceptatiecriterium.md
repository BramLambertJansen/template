# 0100 — Process evidence is not an acceptance criterion

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

An ADR because it withdraws eight ACs of built specs (R-WORK-07: an AC id never disappears, a withdrawn AC names the
ADR); it changes no accepted ADR. Decision of the owner, 2026-11-19.

## Context

`check-docs` rule 6 requires, for every AC of a built spec, a test file that names `<namespace>/AC-n`; since #824 only
that form counts. Eight ACs describe no behaviour but evidence delivered in the PR or after the merge: a green CI run, a
CodeQL result, docs in the build PR, an order of build steps, output in the thread. Six of them are therefore in
`.kit/baseline.json` (lesson #828), two count as covered because the header line of a test file names their id with the
explanation that they are evidence and not a test (botgesprekken-sluiten/AC-12 since #829, agent-samenvoegen/AC-7 since
the build of that spec). The latter is sham coverage: the test file does not test them.

Since #834 (lesson #793) the spec template says that evidence that is only a CI result or a step in the PR is not a
criterion but belongs in the Test plan (mini spec: the PR description).

## Decision

1. **Process evidence is not an acceptance criterion.** A CI or CodeQL result, docs in the build PR, an order of build
   steps or output in a PR or thread belongs in the Test plan of the spec or in the PR description, not as an AC.
2. **These eight ACs are withdrawn** by this ADR, with their text after `Was:`: codeql-bewaking/AC-5, create-server/AC-10,
   kooi/AC-8, kooi/AC-9, tests-naar-vermogen/AC-9, tests-naar-vermogen/AC-10, botgesprekken-sluiten/AC-12 and
   agent-samenvoegen/AC-7. The evidence was delivered in their build PR; the `Was:` text remains the record.
3. **No sham coverage:** a test file does not name the id of an AC it does not test; the header lines that did so for
   botgesprekken-sluiten/AC-12 and agent-samenvoegen/AC-7 disappear.

## Alternatives

- **Leave them in the baseline:** the debt stays invisible and without follow-up (#828).
- **Require a reason and an issue for every baseline AC (the check from #828):** keeps ACs alive that have nothing to
  test.
- **Remove the id everywhere:** conflicts with R-WORK-07; the history of the spec is lost.

## Consequences

- Six lines fewer in `.kit/baseline.json`; the AC coverage of the eight specs holds without exception.
- New specs follow the template from #834; whether a check enforces that is decided by its own PR with a spec.
- Lesson #828 no longer leaves open ACs in the baseline.
