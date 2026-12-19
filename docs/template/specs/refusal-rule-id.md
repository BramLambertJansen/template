---
status: proposed
namespace: refusal-rule-id
template: mini
---

# Role gate: a fixed rule id on every refusal

## Goal

Every refusal of the role gate is recorded with one rule id from a closed list, so friction can be counted per rule and
role without parsing free text (framework-refactor D28, §4 step 2, B10; ticket 03). Later work builds on it:
`scripts/kit/frictie.mjs` (ticket 04) and the `Signals` block (ticket 22). No refusal changes behaviour: verdict, exit code,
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

- `rails/hooks/lib/meting.mjs` — `schaduwRegel` and `bestand`: the base fields `{t,e,s,b,a}`, the key `k` from `sleutel`, and
  the metrics file per session
- `test/hooks/rolhek-script.test.ts` — run the role gate as a process with real stdin
- `test/hooks/rolhek-aanvalscorpus.ts` — the attack corpus as a source of refusal cases

## Acceptance criteria

- **refusal-rule-id/AC-1** — `rails/hooks/lib/refusal-rules.mjs` holds the closed list of rule ids: each id matches
  `^[a-z][a-z0-9-]{1,47}$`, is unique and has a one-line English description. There is one id per rule group (a function
  or block of the role gate that refuses, for example committed migration, generated file, existing test, git command, gh
  command, hidden command word), plus `internal-error`. The list is the only place an id is defined; a JSDoc type derived
  from it makes an unknown id a `pnpm typecheck` error. Test: `test/hooks/refusal-rule-id.test.ts` (new)
- **refusal-rule-id/AC-2** — Given any decision of `decide()` with deny reasons, then the decision carries for each deny
  reason exactly one rule id from the list, and the deny reasons themselves (text and order) are what they were. The test
  runs the attack corpus, the path corpus and at least one case per rule id, and fails on a deny reason without an id, with
  more than one id, or with an id outside the list. Every id on the list except `internal-error` is produced by at least
  one case. Test: `test/hooks/refusal-rule-id.test.ts` (new)
- **refusal-rule-id/AC-3** — No role-gate code adds a deny reason without an id: the role-gate modules
  (`rails/hooks/lib/rolhek.mjs` and every module that fills a deny list for it) add deny reasons only through the one
  helper that takes an id. The test reads those modules and fails on any other write to a deny list. Test:
  `test/hooks/refusal-rule-id.test.ts` (new)
- **refusal-rule-id/AC-4** — Given a deny verdict, when the role gate runs as a process, then it appends to the metrics
  file of the session (`bestand(payload, env)` of `rails/hooks/lib/meting.mjs`) one JSON line per deny reason with exactly
  the fields `t`, `e` (`"Refusal"`), `s`, `b`, `a`, `k` (the same key as the metrics hook) and `r` (the rule id); never the
  reason text, the command or file content. An ask, allow or context-only verdict writes nothing; without a storage
  directory nothing is written. Test: `test/hooks/refusal-rule-id.test.ts` (new)
- **refusal-rule-id/AC-5** — A record that cannot be written (directory not writable, path is a file) changes nothing:
  exit code, stdout and stderr are the same as with a writable directory, for deny, ask, allow and context-only. Test:
  `test/hooks/refusal-rule-id.test.ts` (new)
- **refusal-rule-id/AC-6** — When the role gate fails internally after reading a valid payload, it still exits 2 with the
  same message on stderr and records one line with `r` = `internal-error`. Test: `test/hooks/refusal-rule-id.test.ts`
  (new)
- **refusal-rule-id/AC-7** — A `Refusal` line changes no number of `pnpm meting` (prompts, refusals, turns, owner messages,
  pushes, lead time, per key, per mode, per role, subagents): the overview of a metrics directory with and without such
  lines is equal, also with `--json`. Test: `test/hooks/refusal-rule-id.test.ts` (new)
- **refusal-rule-id/AC-8** — Docs that would be untrue after the build go along: R-ROLE-09 in `docs/framework.md` (the role
  gate records a refusal with a rule id and never stores content; a failed record changes no verdict) and the help text of
  `scripts/kit/meting.mjs` where it lists the metrics records. The rulebook does not grow by more than one sentence. Test:
  `test/hooks/refusal-rule-id.test.ts` (new)

Out of scope: `scripts/kit/frictie.mjs` (ticket 04), counting or printing refusals per rule, any change to a refusal
message or verdict, and `.kit/floor.json`, `scripts/kit/floor*.mjs` and `docs/how-it-works.md` (ticket 08 runs in
parallel). Existing tests are not renamed, moved, changed or deleted.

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
