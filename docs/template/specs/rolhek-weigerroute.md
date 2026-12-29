---
status: approved
namespace: rolhek-weigerroute
---

# Role gate and workflow: every refusal shows the route, the tester stop blocks only on its own files

Work packages WP9b and WP10 from the removed review `2026-12-01-solidificeren` (git history) (theme T5). Findings:
`kale-glob-gh-weigering`, `reviewer-feiten-absolute-path`, `verouderde-hookcommentaren` (hook side) and `tester-stop-lus`
from the removed review `2026-12-01-solidificeren-bevindingen` (git history), plus the friction around the name of a kit script as a path.

## Goal

An agent that hits the role gate or the tester stop reads in the message which form does work. The tester does not get
stuck on errors in files it may not write. No rule is weakened (R-PRIN-09, R-ROLE-10).

## Roles and who sees what

- Every role: the refusal of the bare glob (`rails/hooks/lib/role-gate.mjs:830`) and of a kit script name as a path
  (`rails/hooks/lib/role-gate.mjs:318`) names the route.
- Reviewer: `node <werkmaproot>/scripts/kit/facts.mjs …` is allowed, next to the relative form (`rails/hooks/lib/role-gate.mjs:1394`).
- Tester: the SubagentStop hook (`rails/hooks/lib/workflow.mjs:194`) blocks only on diagnostics in files it may
  write (under `testpaden`); the rest it reports as "outside your role".
- Main session: sees that message (systemMessage). At its next Stop its own Stop feedback
  (`rails/hooks/lib/workflow.mjs:134`) typechecks the whole project; that feedback does stay silent on `stop_hook_active`, in plan mode and
  while a developer or tester runs in the background (spec `stop-waits-for-builder`).

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no route or permission.

## Integration

n/a — no external service.

## Copy the shape of

n/a — change to existing hooks; no new build pattern.

## Ontwerp

1. **Bare glob.** The rule stays the same (spec rolhek-vooraf AC-2). Only the text grows with the route: put a
   pattern that is text between single quotes, narrow it with an extension (`dir/*.ts`), or use the Glob or
   Grep tool (without those tools: `git ls-files '<glob>'`).
2. **Reviewer and facts.** `node P …` counts as `node scripts/kit/facts.mjs …` if `P` is literal (no expansion,
   glob or `~`) and exactly equal to `<root>/scripts/kit/facts.mjs`, with `<root>` the repo root or a root from
   `git worktree list` (the existing `worktrees` facts, `rails/hooks/lib/role-gate.mjs:1198`). No normalisation: `..` or
   `//` in the path does not count. Every other path that ends in `scripts/kit/facts.mjs` gets its own refusal with the
   route (relative path from the worktree root, or the absolute path to a worktree). The absolute path runs the same
   code as the relative form from that worktree; the relative form itself stays as it is (edge cases).
3. **Kit script name as a path.** The rule from spec rolhek-lezen AC-17 stays unchanged (owner decision, OV-1): the name
   `pr-merge`, `pr-reply` or `pr-log` in a command counts as starting, except for readers and `git add`/`commit`/….
   If the command names the file name (also via a glob, `globTouches`, `rails/hooks/lib/role-gate.mjs:276`) and not the
   script word (`pr:merge`), and a program in the command is `vitest`, `eslint`, `prettier` or `tsc` (bare or after
   `pnpm exec`), then the refusal gets the route added: test or lint the folder (`pnpm exec vitest run test/scripts`,
   `pnpm exec eslint scripts/kit`), or read with the Read, Grep or Glob tool. For every other program (`node
   scripts/kit/pr-log.mjs 12`) and for the script word (`pnpm pr:log 12 --x`) the existing text stays: there the exact
   form `pnpm pr:<naam> <nummer>` (main session) is the route.
4. **Tester stop.** Own means: a file the tester may write, so under `testpaden` from
   `.claude/gates.json` (`rails/hooks/lib/role-gate.mjs:698`). The hook reads `testpaden` from the anchor, like the role gate
   (`roleGateContext`). If that fails, every red tsc or eslint blocks, as now (closed).
   - ESLint runs separately on the changed lintable files under `testpaden` and on the other changed ones. Red on the
     own files blocks; red on the others is a message.
   - `tsc -b` runs once. A diagnostic (`pad(r,k): error TS…` or `pad:r:k - error TS…`) counts as own if the path
     falls under `testpaden`, changed or not (the tester may repair it, even if its helper broke it). Own
     diagnostics block. Every line with `error TS` without a recognisable path blocks too, and so does a red tsc without
     a single `error TS` line (closed: it cannot be proven to lie outside the role).
   - The hook does not read `stop_hook_active`: own errors always block (R-PRIN-09).
   - Only errors outside the role: no block. The hook gives `systemMessage` with
     `Tester: outside your role (not blocking; report this to the main session): …` and the files.
5. **Comments.** `rails/hooks/lib/root.mjs` no longer says that the gates.json of the branch applies: in a hook the
   configuration comes from the anchor (`rails/hooks/lib/role-gate-context.mjs:42`, ADR 0045). `rails/hooks/werkstraat.mjs` says
   that post-edit reports with exit 2 (visible to Claude, the edit stays).

## Reuse and UX

- Existing helpers: `worktrees` facts and `worktreeRoot` (role gate), `globMatch` (`rails/hooks/lib/path-table.mjs:66`),
  `block` and `lastLines` (workflow).
- Texts verbatim:
  - glob: `` `<word>` can point to gh (glob, brace expansion or POSIX class); forbidden, for every role. Route: put a
    pattern that is text between single quotes ('dir/*'), narrow it with an extension (dir/*.ts), or use the Glob or
    Grep tool; without those tools: git ls-files '<glob>' `` (spec rolhek-weigerroute/AC-1);
  - facts: `reviewer: facts.mjs only as node scripts/kit/facts.mjs … from the worktree root, or with the absolute path
    to a worktree from git worktree list (<root>/scripts/kit/facts.mjs) (spec rolhek-weigerroute/AC-2)`;
  - kit script: `If the command names the file name as a path (a test, lint or formatting), that counts as starting it
    (spec rolhek-lezen/AC-17). Route: test or lint the directory (pnpm exec vitest run test/scripts, pnpm exec eslint
    scripts/kit), or read with the Read, Grep or Glob tool (spec rolhek-weigerroute/AC-3)`;
  - tester: `Tester: lint and typecheck must be green in your own test files.` and `Tester: outside your role (not
    blocking; report this to the main session): <bestanden>`.

## Acceptance criteria

- **rolhek-weigerroute/AC-1** — Given every role, when a command has a bare glob that can point to gh (`ls
  docs/*`, `rm -r dist/*`, `cat g?`), then it stays a refusal and the reason names the quotes, the extension and the
  Glob or Grep tool; `ls docs/*.md` and `git ls-files 'docs/*'` still pass. Test:
  `test/hooks/role-gate-refusal-route.test.ts`
- **rolhek-weigerroute/AC-2** — Given the reviewer, when it runs `node /repo/scripts/kit/facts.mjs hoofdstuk 8`
  (root `/repo`) or the absolute path to a worktree from `git worktree list`, then it is allowed; `node /tmp/scripts/kit/
  facts.mjs`, `node /repo/../repo/scripts/kit/facts.mjs`, `node $HOME/scripts/kit/facts.mjs` and the absolute path with
  an unknown option stay refused, and a refusal for a path that ends in `scripts/kit/facts.mjs` names the
  relative form. Test: `test/hooks/role-gate-refusal-route.test.ts`
- **rolhek-weigerroute/AC-3** — Given every role, when a test, lint or format tool names a kit script only as a
  file name or glob (`pnpm exec vitest run test/scripts/pr-merge.test.ts`, `pnpm exec eslint
  scripts/kit/pr-reply.mjs`, `pnpm exec vitest run test/scripts/pr-*`), then it stays a refusal (the rule of
  rolhek-lezen/AC-17 stays) and the reason names the folder as the route; `node scripts/kit/pr-log.mjs 12` stays refused
  without the folder route, with the existing text; `pnpm exec vitest run test/scripts` and `pnpm exec eslint scripts/kit`
  are not refused for the name. Test: `test/hooks/role-gate-refusal-route.test.ts`
- **rolhek-weigerroute/AC-4** — Every refusal from AC-1 up to and including AC-3 contains a route: a table with per row the
  command, the role and the mandatory route fragment, and the test fails if the fragment is missing. Test:
  `test/hooks/role-gate-refusal-route.test.ts`
- **rolhek-weigerroute/AC-5** — Given the tester with `testpaden` from `.claude/gates.json`, when tsc reports an error only
  in `src/a.ts` (example) (not in an own test file) and eslint fails only on a changed file outside the test paths,
  then the stop does not block, and the `systemMessage` names "outside your role" and the file. Test:
  `test/hooks/workflow-tester-role.test.ts`
- **rolhek-weigerroute/AC-6** — Given the tester, when tsc reports an error in a file under `testpaden` (changed
  or not) or eslint in a changed test file, then the stop blocks with the text `in your own test files` and
  that file in the reason, also with `stop_hook_active: true`; an `error TS` line without a path next to errors outside the role
  blocks too, as does a red tsc without an `error TS` line. Test: `test/hooks/workflow-tester-role.test.ts`
- **rolhek-weigerroute/AC-7** — Given the tester without readable `testpaden` (anchor unreadable), when tsc reports an error
  only in `src/a.ts` (example), then the stop blocks, as before this spec. Test: `test/hooks/workflow-tester-role.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| `testpaden` not readable from the anchor | every red tsc or eslint blocks (old behaviour, AC-7) |
| tsc diagnostic with an absolute path | first made relative to the root, then checked against `testpaden` |
| tsc error in an unchanged test file | own: blocks (the tester may repair it) |
| no changed lintable files | no eslint run |
| facts with `cd` before it (cwd unknown) | relative form as now: the cwd does not count there (existing, `rails/hooks/lib/role-gate.mjs:1511`); the absolute path does not depend on the cwd |

## Also affects

- Existing tests with literal refusal texts (`test/hooks/role-gate-log-script.test.ts:120`, `toStrictEqual`) stay
  green: the route is added only for a mention as a file name.
- `docs/framework.md` R-ROLE-11: `pnpm exec vitest run test/scripts/pr-merge.test.ts` joins the accepted false
  positives.
- No migration, route, permission or `test/security/resources.ts`.

## Out of scope

- The prose in `CLAUDE.md` about globs and the ad-hoc reviewer (WP9a).
- `.claude/hooks/*` and `.claude/settings.json`: the sandbox cannot write them. The PR description gives the exact
  text for the dead push allow rules and the stub `effect.mjs` (WP17); the owner applies them.
- `reviewerStop` and the closed path of `.claude/hooks/laden.mjs` (finding `tester-stop-lus`, counter-reading).

## Test plan

- New tests: `test/hooks/role-gate-refusal-route.test.ts`, `test/hooks/workflow-tester-role.test.ts`, red first on the
  current code (R-PRIN-04).
- `pnpm gate:fast`; the comments in step 5 have no test.

## Open questions

- **OV-1 ✅ decided** — The kit script rule (rolhek-lezen/AC-17) stays unchanged: releasing vitest, eslint and prettier
  is a stripping-down that R-ROLE-10 forbids. The refusal shows the route (AC-3). The owner: stability first, choice to
  the main session (1 December 2026).
- **OV-2 ✅ decided** — The tester reports errors outside its role as `systemMessage`, not blocking. Blocking with a
  maximum number of attempts would use `stop_hook_active` or a counter as an escape. The main session typechecks the
  whole project at its next Stop (main session, within the mandate of OV-1, 1 December 2026).
