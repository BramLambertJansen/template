---
status: approved
namespace: stop-waits-for-builder
---

# Stop waits for a running builder

Route: ultra (a hook is a safeguard, `rails/hooks/**`): the tester writes the tests before the build and the owner merges.
Choice of the owner, 23 December 2026.

## Goal

When the main session ends a turn while a developer or tester still works in the background, the Stop hook does not check
the half-written code of that helper. It checks at the first Stop after the helper is done.

Reason: in the measured lite run #1668 the Stop hook ran typecheck, lint and tests while the developer was still building,
and blocked. That cost the main session extra calls, about $0.10 (an estimate from the event history of that session, not a measurement).
A helper in the foreground keeps the turn open, so Stop does not fire; the hook has to cover the background start that
`CLAUDE.md` allows when the main session has other work.

## Roles and who sees what

n/a — a hook of the kit, no app users. The main session no longer gets a block while its builder runs. Developer, tester and
reviewer notice nothing: their SubagentStop does not change.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no routes.

## Integration

n/a — no external service. The hook reads one more field of the payload that Claude Code already sends. From
<https://code.claude.com/docs/en/hooks>, "Stop input" and "SubagentStop input" (read 23 December 2026):

- `background_tasks` lists the in-flight tasks, with `id`, `type`, `status`, `description` and, only for type `subagent`,
  `agent_type`. It is there when the task registry is reachable, and empty when nothing is in flight.
- It lets a hook tell "session is done" from "session is paused waiting for background work to wake it back up".
- SubagentStop gets the same field, scoped to the parent session.

**Measured** on 23 December 2026 with Claude Code 2.1.357: one `claude -p` run with a single prompt, a logging hook and one
background agent named `developer`. An interactive or cloud session was not measured.

| Event | `stop_hook_active` | `background_tasks` |
|---|---|---|
| Stop, main session waits | `false` | one entry: `type` `subagent`, `agent_type` `developer`, `status` `running` |
| SubagentStop of the developer | `false` | the same entry |
| Stop, at the end of the turn that the finished developer woke, without a user prompt | `false` | `[]` |

So Stop fires again after the wake, and the finished helper is then no longer in the list.

## Copy the shape of

- `rails/hooks/lib/werkstraat.mjs` — the early `{}` of `feedback` on `stop_hook_active` and plan mode, and `get` for reading
  an unknown payload.
- `test/hooks/werkstraat-drift-eenmaal.test.ts` — fake deps with a memory for the once-per-session reminder.
- `test/hooks/werkstraat-script.test.ts` — the real entry script on a temporary repo.

## Reuse and UX

Design:

1. A **builder entry** is an entry of `background_tasks` with `type` exactly `subagent` and `agent_type` exactly `developer`
   or `tester`: the roles that write code. `status` is not read, because the list holds only in-flight tasks.
2. With at least one builder entry, `stop` in `rails/hooks/lib/werkstraat.mjs` returns `{}` before it calls anything in
   `deps`: no command, no `changed`, no `onthoud`.
3. In every other case `stop` does what it does today. Anything the hook cannot read as a builder entry counts as none, so
   doubt leads to checking.
4. The condition is in `stop`, not in `feedback`: `subagentStop` shares `feedback` for the developer, and its payload also
   has `background_tasks`. In `feedback`, a developer that stops while a tester runs would skip its own check.

- Existing components: n/a — no UI.
- States per screen: n/a — no UI.
- All visible text verbatim: none; the pause gives no message.
- Focus order and keyboard: n/a — no UI.

## Acceptance criteria

- **stop-waits-for-builder/AC-1** — Given changed code with a red typecheck, when `stop` gets a `background_tasks` with a
  builder entry (`developer`; `tester`; a developer after a reviewer, a shell task and a `null` entry), then it returns `{}`
  and calls neither `deps.run` nor `deps.changed`. Test: `test/hooks/stop-waits-for-builder.test.ts`
- **stop-waits-for-builder/AC-2** — Given docs drift and green checks, when `stop` runs first with a builder entry and then,
  with the same `session_id`, with an empty list, then the first call returns `{}` without calling `deps.onthoud` and the
  second blocks with the docs-drift reminder. Test: `test/hooks/stop-waits-for-builder.test.ts`
- **stop-waits-for-builder/AC-3** — Given changed code with a red typecheck, when `background_tasks` is empty or holds only
  tasks that are no builder entry (subagent `reviewer`; subagent `general-purpose`; subagent without `agent_type`; `shell`;
  `monitor`; type `teammate` with `agent_type` `developer`), then `stop` runs typecheck, lint and unit tests and blocks with
  `✗ typecheck`. Test: `test/hooks/stop-waits-for-builder.test.ts`
- **stop-waits-for-builder/AC-4** — Given changed code with a red typecheck, when `background_tasks` is missing, `null`, a
  string, a single object in the shape of a builder entry, or a list of only `null`, a string and a number, then `stop` does
  not throw and blocks with `✗ typecheck`. Test: `test/hooks/stop-waits-for-builder.test.ts`
- **stop-waits-for-builder/AC-5** — Given changed code with a red typecheck, when `subagentStop` runs for `developer`,
  `tester` and `reviewer` (report without the heading), each with a builder entry in `background_tasks`, then every one
  blocks, with the same result and the same commands as without the field. Test: `test/hooks/stop-waits-for-builder.test.ts`
- **stop-waits-for-builder/AC-6** — Given a temporary repo with a changed `.ts` file with a type error (shape `withTypecheck` of
  `test/hooks/werkstraat-script.test.ts`), when the real
  script `rails/hooks/werkstraat.mjs stop` gets a Stop payload with that `cwd` and a developer entry, then it ends with exit 0
  and empty stdout and stderr; the same payload with an empty list gives `"decision":"block"` with `TS2322`.
  Test: `test/hooks/stop-waits-for-builder.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| **Residual risk:** the main session itself wrote red code and a builder runs | no report at this Stop; it comes at the first Stop without a builder, otherwise at pre-push or in CI | n/a |
| The session ends before the helper is done, or a later Claude Code no longer fires Stop after the wake | the main session gets no Stop check for that stretch; the developer's SubagentStop (blocks once), pre-push (`gate:push`) and the full CI remain | n/a |
| A builder entry stays in the list although the helper is gone | Stop stays silent as long as it is there; pre-push and CI remain | n/a |
| The builder works in another worktree | also a pause: an entry does not say where the helper writes | n/a |
| Two builders, one is done | pause until the last one is done | n/a |
| `stop_hook_active` or plan mode, with or without a builder | `{}`, as today (existing tests in `test/hooks/werkstraat.test.ts`) | n/a |
| Broken JSON on stdin | blocks with the error of the hook, as today | n/a |

## Also affects

- Code: only `rails/hooks/lib/werkstraat.mjs` (`stop` and its comment). `rails/hooks/werkstraat.mjs` and
  `.claude/settings.json` do not change.
- Docs: `docs/operations/agent-doorloop.md`, the paragraph that starts with "The Stop feedback (also SubagentStop of the
  developer)", gets one sentence at the end: "While a developer or tester runs in the background, the Stop of the main session
  checks nothing; the check comes at the first Stop without one (spec `stop-waits-for-builder`)."
- Spec `rolhek-weigerroute`, the line on the main session: its list of silent Stops gets this case.
- `docs/framework.md` does not change: R-CI-04 names the Stop hook as the layer at the end of a turn, and that stays true.
- Changelog: a new fragment in `docs/template-changelog.d/`, `soort: gewijzigd`, without "Bij een update". On branch
  `claude/project-thread-xv0iw0` it is `claude-project-thread-xv0iw0-2.md`, because the name without a suffix is already on `main`.
- Existing tests: none changes.
- The hooks run as they are on `main` (`.claude/hooks/werkstraat.mjs`), so the new behaviour starts only after the merge.
- Checks such as `check:migrations`, `check:secdef`, policies and `test/security/resources.ts`: not touched.

## Out of scope

- A notice that the check was skipped.
- Waiting for a reviewer, another helper, a shell task or `session_crons`.
- Checking only the files the main session wrote itself: the hook does not know who wrote what.
- Any change to SubagentStop, pre-push or CI.

## Test plan

- The tester writes `test/hooks/stop-waits-for-builder.test.ts` first. `stop` and `subagentStop` exist, so no skeleton is
  needed. Before the build AC-1, AC-2 and AC-6 are red on an assertion; AC-3, AC-4 and AC-5 are green and guard what stays.
- Counter-proof in the PR: with the condition moved to `feedback`, AC-5 turns red.
- `pnpm exec vitest run --project unit test/hooks`, `pnpm lint`, `pnpm typecheck`, `pnpm ratchet`; the full CI is the evidence.
- The wake is measured (see Integration); no further proof is needed before the merge.

## Open questions

- **OV-1 ✅ decided** — Skip the check at Stop while a developer or tester runs in the background (owner, 23 December 2026).
