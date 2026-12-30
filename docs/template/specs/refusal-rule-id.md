---
status: approved
namespace: refusal-rule-id
template: mini
---

# Role gate: a fixed rule id on every refusal

## Goal

Every refusal of the role gate is recorded with one rule id from a closed list, so friction can be counted per rule and
role without parsing free text (framework-refactor D28, §4 step 2, B10; ticket 03). Later work builds on it:
`scripts/kit/friction.mjs` (ticket 04) and the `Signals` block (ticket 22). No refusal changes behaviour: verdict, exit code,
stdout and stderr of the role gate stay as they are; every existing role-gate test stays green and unchanged.

Decided by the owner on 19 December 2026: one id per rule group (not per message), a separate record line in the metrics
log, and this mini spec written by the main session.

## Roles and who sees what

n/a — tooling for the main session and subagents in Claude Code; no app users. The record line carries the role (`a`) of
the refused call, like every metrics line; no role sees anything new in the refusal message.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no routes.

## Copy the shape of

- `rails/hooks/lib/metrics.mjs` — `schaduwRegel` and `bestand`: the base fields `{t,e,s,b,a}`, the key `k` from `sleutel`, and
  the metrics file per session
- `test/hooks/role-gate-script.test.ts` — run the role gate as a process with real stdin
- `test/hooks/role-gate-attack-corpus.ts` — the attack corpus as a source of refusal cases

## Acceptance criteria

- **refusal-rule-id/AC-1** — `rails/hooks/lib/refusal-rules.mjs` holds the closed list of rule ids: each id matches
  `^[a-z][a-z0-9-]{1,47}$`, is unique and has a one-line English description. There is one id per rule group: a direct
  refusal site in `decide()` and its helpers is one group, and a producer function that returns a list of reasons
  (`gitForbidden`, `ghForbidden`, `rawForbidden`, `indirectForbidden`, …) is one group, with its return type staying
  `string[]`; direct sites that refuse for the same reason may share an id; plus `internal-error`. The list is the only place an id is defined; the id parameter of the helpers in AC-3
  has the union type derived from it, so `pnpm typecheck` refuses an unknown id. Test: `test/hooks/refusal-rule-id.test.ts`
- **refusal-rule-id/AC-2** — The id is carried beside the decision, not in it: `Decision` and the `SelfDecision` of
  `rails/hooks/lib/self-loading.mjs` keep exactly the fields they have now, and `ruleIdsOf(decision)` in
  `refusal-rules.mjs` returns one id per deny reason, in the order of `decision.deny` (a side table keyed by the decision
  object). Given any decision of `decide()` with deny reasons, `ruleIdsOf` gives exactly one listed id per reason. A merge
  that drops a duplicate text keeps the id of the first occurrence; text appended to a reason (the route of
  `takeoverRoute`) keeps its id. The test runs the attack corpus (`test/hooks/role-gate-attack-corpus.ts`), the path corpus
  (`test/hooks/role-gate-path-corpus.ts`) and at least one case per rule id, and fails on a reason without an id, a length
  mismatch, or an id outside the list; every id except `internal-error` is produced by at least one case. That the deny
  texts and their order did not change is proven by the existing role-gate tests, which stay unchanged and green. Test:
  `test/hooks/refusal-rule-id.test.ts`
- **refusal-rule-id/AC-3** — Outside `refusal-rules.mjs`, the role-gate modules (`rails/hooks/lib/role-gate.mjs`,
  `rails/hooks/lib/self-loading.mjs` and any other module that fills a deny list for the role gate) change a deny list only
  through three helpers: `refuse(decision, id, ...reasons)` adds reasons with an id,
  `mergeRefusals(from, to, { againstTarget })` moves reasons with their ids in their current order, and
  `amendLast(decision, text)` appends text to the last reason (for `takeoverRoute`). Each merge site keeps its dedup rule
  of today: `perMap` drops duplicates only within `from` (as `new Set(besluit.deny)` at `rolhek.mjs:1085`), the tree walk
  also skips texts already in `to` (`againstTarget: true`, as at `rolhek.mjs:1413`). The `[key]` loop of the tree walk
  becomes one `mergeRefusals` call that moves deny (with ids), ask and context in that order with the same dedup rule. The test reads those modules and fails on `.deny.push`,
  `.deny.unshift`, `.deny.splice`, `.deny[…] =`, `.deny =` and any computed-key `[…].push`; a self-test with a small
  fixture per form shows the detector catches each. Test:
  `test/hooks/refusal-rule-id.test.ts`
- **refusal-rule-id/AC-4** — Given a deny verdict, when the role gate runs as a process, then it appends to the metrics
  file of the session (`bestand(payload, env)` of `rails/hooks/lib/metrics.mjs`) one JSON line per deny reason with exactly
  the fields `t`, `e` (`"Refusal"`), `s`, `b`, `a`, `k` (the same key as `sleutel` of the metrics hook) and `r` (the rule
  id); never the reason text, command arguments beyond the key, or file content. An ask, allow or context-only verdict
  writes nothing; without a storage directory nothing is written. Tests set `METRICS_DIR` to a temporary directory. Test:
  `test/hooks/refusal-rule-id.test.ts`
- **refusal-rule-id/AC-5** — The recorder never throws (its own try/catch). A record that cannot be written (directory
  not writable, path is a file) changes nothing: exit code, stdout and stderr are the same as with a writable directory,
  for deny, ask, allow, context-only and an internal error. Test: `test/hooks/refusal-rule-id.test.ts`
- **refusal-rule-id/AC-6** — When the role gate fails internally after reading a valid payload (trigger: a temporary git
  repo without `.claude/gates.json` in the trusted base, so `roleGateContext` throws), it still exits 2 with the same
  `role gate: internal error, so refused: …` message and records one line with `r` = `internal-error` in `METRICS_DIR`.
  Test: `test/hooks/refusal-rule-id.test.ts`
- **refusal-rule-id/AC-7** — Changed by spec schaduwmodus-weg (no `Schaduw` record any more): `parse` in
  `scripts/kit/metrics.mjs` skips a `Refusal` line, and the help text says so. A `Refusal` line changes no number of `pnpm metrics` (prompts, refusals, turns, owner messages, pushes, lead
  time and CI window, per branch, per key, per mode, per role, subagents): the overview of a metrics directory with and
  without such lines is equal, also with `--json`. Test: `test/hooks/refusal-rule-id.test.ts`
- **refusal-rule-id/AC-8** — Docs that would be untrue after the build go along: R-ROLE-09 in `docs/framework.md:278` (the
  role gate records a refusal with a rule id and never stores content; a failed record changes no verdict), the metrics
  section of `docs/operations/agent-walkthrough.md` ("Reading measurements": the `Refusal` record and its writer) and the help text
  of `scripts/kit/metrics.mjs`. The test checks that each of the three names `Refusal` or the rule id. Test:
  `test/hooks/refusal-rule-id.test.ts`

Out of scope: `scripts/kit/friction.mjs` (ticket 04), counting or printing refusals per rule, a `tool_use_id` on the line
(add it in ticket 04 if a join with `PreToolUse` needs it), any change to a refusal message or verdict, and
`.kit/floor.json`, `scripts/kit/floor*.mjs` and `docs/how-it-works.md` (ticket 08 runs in parallel). Existing tests are
not renamed, moved, changed or deleted. Review note: the rulebook grows by at most one sentence.

## Reuse and UX

n/a — no UI; the refusal messages stay verbatim as they are.

## Data changes (with grants)

n/a — no database; one new line kind in the local metrics log under `<git common dir>/agent-meting`, outside git.

## Open questions

- **OV-1 ✅ decided** — Granularity: one id per rule group (about 35), not one per message; a group can be split later
  (owner, 19 December 2026).
- **OV-2 ✅ decided** — Place: a separate `Refusal` line in the metrics log, written by the role gate; the refusal message
  does not change (owner, 19 December 2026).
- **OV-3 ✅ decided** — One line per deny reason, so each event carries exactly one rule id (ticket 03, "one rule id").
