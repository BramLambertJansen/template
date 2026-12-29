---
status: approved
namespace: cloud-netwerkvorm
---

# Cloud session: network commands only in the form that runs outside the sandbox

## Goal

An agent that gives a network-sensitive or signing-sensitive command in a wrong form gets a refusal before it runs.
The refusal names the form that does run outside the sandbox. A detour that skips lefthook does not go through silently.
The rule applies locally and in the cloud, because `excludedCommands` and the sandbox apply in both (OV-5).

Revised 2026-12-23 ([github-route](github-route.md) AC-17): `mcp__github__create_pull_request` (point 3, AC-9) keeps its prompt only
in the branch fallback of `pnpm pr:create` in the cloud; otherwise it is refused with that command. It still gets no message with `lefthook`.

## Trigger and measured facts

Trigger (framework §1): on 20 November 2026 two cloud sessions got stuck on the route from spec `cloud-pr-route`. Source
of F1 up to and including F4: handover from the owner, measured around 16:35 UTC. Source of F5 up to and including F7: this session. Source of
F8 up to and including F12: this session, a new cloud session after the merge of PR #890, 21 November 2026 (test plan step 0). Source of
F13 and F14: a cloud session on 26 November 2026 (roadmap item "Cloud network shape: follow-up to the review of the build"). Source of F17 and F18: the cloud run of
ticket 38 and the session that analysed it, 23 December 2026. Source of F19 and F20: the second cloud run of ticket 38 and a local
reproduction, the same day.

| # | Fact |
|---|---|
| F1 | `git commit -q -F <bestand> 2>&1 \| tail -2; git log --oneline -1` ran in the sandbox and gave `fatal: failed to write commit object` (session "Leertickets beheer"). |
| F2 | After a push without credentials an agent switched to `mcp__github__push_files`. That commit went around lefthook (session "Leerticket"). |
| F3 | The platform instruction of a cloud session prescribes `git push -u origin <branch>`. That does not fit the pattern `git push origin HEAD`. |
| F4 | `.claude/settings.json` is unchanged since `1327bcf`/`4e87ba1`: the list has not been overwritten. |
| F5 | `sandbox.excludedCommands` (`.claude/settings.json:137-148`) contains `pnpm pr:merge *`, `pnpm pr:resolve *`, `pnpm test:db *`, `pnpm ui:check *`, `pnpm gate:slow *`, `pnpm db:generate *`, `pnpm check:snapshot *`, `git commit *`, `git push origin HEAD`, `gh api *` and `pnpm pr:verify *`. |
| F6 | `decideMcp` (`rails/hooks/lib/role-gate.mjs:341`) already asks the main session for approval for every `mcp__` tool outside `mcpLezen`, and refuses it for a subagent. `mcpLezen` is `[]`. |
| F7 | A Bash command in this cloud session sees `CLAUDE_CODE_REMOTE=true` and `CLAUDE_CODE_REMOTE_ENVIRONMENT_TYPE=cloud_default`. |
| F8 | (d) The start message of a new cloud session after the merge shows ``Cloud: commit `git commit -F <bestand>`, push `git push origin HEAD`, PR via `mcp__github__create_pull_request`, elk als los commando.`` So the hook process sees `CLAUDE_CODE_REMOTE=true`. |
| F9 | (a) `git commit -F <bestand> 2>&1 \| tail -2` is refused before it runs: `rolhek: Netwerkvorm: draai dit als los commando in de vorm git commit -F <bestand>; buiten deze vorm draait het in de sandbox, zonder token-proxy en signeerdienst (docs/ENVIRONMENT.md, "Cloud: commit, push, PR en bewijs")`. `git log --oneline -1` shows no new commit afterwards. |
| F10 | (b) `git push -u origin HEAD` is refused with the same reason, with the form `git push origin HEAD`. |
| F11 | (c) `git commit -F <bestand>` and `git push origin HEAD`, each on its own, succeed. The lefthook hooks run: pre-commit (format, secrets), commit-msg (conventional-commit) and pre-push (`gate:fast` green, `main-achterstand`). The commit object has a `gpgsig` block (SSH), and the signing service gave no error. |
| F12 | (e) `git push origin HEAD:refs/heads/meet-wegwerp-2026-11-21` is refused with the reason of F10. The throwaway branch did not come into existence afterwards (`git ls-remote origin 'refs/heads/meet*'` stayed empty), so the DELETE was not run. |
| F13 | (e) In auto mode the classifier of Claude Code refuses `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/claude/dreamy-ritchie-54law3"` (the own working branch, just pushed with `git push origin HEAD`) as a destructive action; the role gate let the command through. |
| F14 | (e) After approval from the owner the same command in the cloud gives `Write access to this GitHub API path is not permitted through this proxy. (HTTP 403)`. `git ls-remote origin refs/heads/claude/dreamy-ritchie-54law3` still shows the branch afterwards. So in the cloud this route deletes no branch. |
| F15 | 26 November 2026: the template repo has `delete_branch_on_merge: true` (`gh api "repos/{owner}/{repo}"`); `git ls-remote --heads origin` shows 16 branches, among them `main`, after well over 900 PRs. |
| F16 | December 2026: the measured cloud runs asked the owner about `subscribe_pr_activity` after opening the PR and `unsubscribe_pr_activity` after green (`docs/operations/token-baseline.md`, defect 13). The platform tells the session to subscribe. |
| F17 | 23 December 2026, after the merge of point 9, one cloud run (ticket 38, draft PR #1651), counted from its events: subscribing, unsubscribing, `gh api` GET and PATCH, vitest and eslint gave no prompt. Two prompts remained, both from the role gate: `mcp__claude-code-remote__send_later` (its own check-in on CI, 50 minutes later) and `mcp__claude-code-remote__delete_trigger` (cancelling that check-in; the call held only `trigger_id`). |
| F18 | 23 December 2026, in a cloud session: `delete_trigger` with `own_check_in: true` on a task that the same session had set with `send_later` and `initiation: human_request` gave `nothing was deleted` and named the condition (a one-time check-in set by the main conversation with `own_followup` or `own_initiative`). The same call on a check-in with `own_followup` deleted it. |
| F19 | 23 December 2026, after the merge of point 10, the second cloud run (ticket 38, draft PR #1660, closed), counted from its events: `send_later` gave no prompt. `delete_trigger` came with `own_check_in: "true"` (a string), so the role gate asked: 2 prompts. After an approval the server answered `nothing was deleted`. |
| F20 | 23 December 2026, reproduced locally with `claude -p` 2.1.357 and a mock MCP server: if the tool schema that the session holds lacks `own_check_in`, Claude Code passes the string `"true"`; with the field in the schema it passes the boolean. The answer of `send_later` itself says that the field is newer than the tool list the session may have. A PreToolUse answer with `permissionDecision: allow` and `updatedInput` (the whole input, with the boolean) makes the server receive `true`, measured with the schema that lacks the field. |

**Not measured:** whether Claude Code also applies `pnpm test:db *` to the bare `pnpm test:db`. Whether a redirect such as `2>&1` after
an otherwise fitting command breaks the exception (F9 shows that the role gate refuses such a form earlier). For those two points
the design chooses the safe side (point 2). Whether `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"` deletes a branch locally; in the cloud it does
not (F14), and in auto mode the classifier refuses it first (F13). That `send_later` delivers only into the own session, and that
`own_check_in: true` also deletes nothing when another session or the owner set the task: both come from the tool documentation
(point 10). F18 measured only the condition on `initiation`, within one session.
That the string is the reason the server deleted nothing in F19 is inferred from F18 and F20. Whether the real server accepts the
string `"false"`, which a session with the old schema probably sends for another task (inferred from F20), is not measured.

## Roles and who sees what

- **Main session and every subagent**: the rule "netwerkvorm" (point 2) applies to every role. It is a refusal, not a question:
  in the wrong form the command fails anyway.
- **MCP file-writing tools** (point 3): the main session gets a question to the owner, a subagent a refusal. That
  also applies if such a tool is in `mcpLezen`.
- **Following a PR** (point 9): the main session without a question, a subagent a refusal.
- **Own check-in** (point 10): the main session sets and cancels its own without a question; for any other scheduled task the owner
  gets a question. A subagent gets a refusal.
- No UI and no end user.

## Design

1. **One source.** The rule reads the patterns from `sandbox.excludedCommands` in `.claude/settings.json`, from the same
   trusted base as `.claude/gates.json` (`rails/hooks/lib/role-gate-context.mjs`, `configuratie`). Within a hook the
   file comes from the anchor. If it is missing there, the list is empty and the rule touches nothing (OV-8): the rule helps, the
   sandbox stays the boundary. If it is there but not valid JSON, the role gate fails closed, as with `gates.json`.
   Outside a hook the trusted base applies, with fallback to the worktree. `decide` stays pure: the patterns come as a list in
   `ctx` (for example `ctx.netwerkvormen`). There is no second list in code. Deliberately: the role gate reads the list from the
   anchor (main), while Claude Code applies the `settings.json` of the worktree. A PR that changes the list only takes effect in the
   role gate after the merge.
2. **Rule "netwerkvorm".** Per pattern the **prefix** is the words before a closing ` *`. Without ` *` it is the
   first two words (`git push` from `git push origin HEAD`). A Bash command **hits** a pattern if a segment from
   `parseCommands` has the program and the subcommand of the prefix. That segment can also be inside a group or
   compound, or inside `$(…)` or backticks (via `substitutions`). That last check does not look at single quotes.
   A known false positive is therefore `echo '$(git push)'` or a `--body` with `` `git push -u` `` in it. The reason then points to
   `-F`/`--body-file`, which AGENTS.md already prescribes. In this:
   - assignments, path wrappers and the program path do not count (`programName`: `/usr/bin/git` counts as `git`);
   - for `git` the subcommand from `gitSubcommand` counts (after `-C`, `-c` and other git options);
   - for `pnpm` the first word that is not an option or option value counts, after an optional `run`. Options with a value are
     `-C`/`--dir`, `-F`/`--filter`, `--workspace` and the existing set `PNPM_OPTIONS_WITH_VALUE` in `rails/hooks/lib/role-gate.mjs`
     (among others `--reporter` and `--loglevel`), also in the form `--dir=x`. An unknown option counts without a value.
     So `pnpm run test:db`, `pnpm -C x test:db` and `pnpm --filter x test:db` hit the prefix `pnpm test:db`.

   A command that hits must fit, as a **whole**, a pattern with that prefix:
   - exactly one segment, without an operator (`|`, `;`, `&&`, `||`, `&`), group, compound, `$(…)`, backticks, process substitution or
     heredoc;
   - in that segment `redirects`, `copies` (`2>&1`) and `inputs` (`<`) are empty, and there are no assignments or wrappers before
     the program;
   - the words, after shell parsing (quotes removed), are literally equal to the pattern words, the
     program word too (`/usr/bin/git` does not fit `git`). A closing ` *` stands for zero or more further words, and those
     words may contain parameter expansion (`git commit -F $TMPDIR/msg.txt`, OV-6), because the pattern covers that text literally;
   - every character of the command belongs to a token or is whitespace. A comment (`# …`) or a trailing newline therefore makes
     the command not fit.

   The rule runs in `decide` before the automatic runner allow (`automaticRunner`) and before `decidePrMerge`. A `deny` from
   this rule therefore wins over an automatic allow.

   If it does not fit, a `deny` follows for every role, with as reason
   `Network form: run this as a separate command in the form <patterns with this prefix>; outside this form it runs in
   the sandbox, without the token proxy and signing service (docs/ENVIRONMENT.md, "Cloud: commit, push, PR and evidence")`.
   The reason shows a ` *` as ` …`. If the prefix is `git commit`, it says `git commit -F <file>`, the form from
   `docs/ENVIRONMENT.md`. The role gate chooses that text itself, not from the list. If a `git push` has a delete option
   (`--delete`, `-d` or a refspec with an empty source, `:x` or `+:x`), the reason also names
   `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"` (point 5).
   `pnpm pr:merge` and `pnpm pr:resolve` keep their own rule (`decideKitScript`): for those prefixes this rule adds
   nothing.
3. **No detour.** `mcp__github__push_files`, `mcp__github__create_or_update_file` and `mcp__github__delete_file` give an `ask` for the
   main session, and a `deny` for a subagent, also if the name is in `mcpLezen`. The reason is
   `Push with \`git push origin HEAD\` as a separate command; this route skips lefthook`.
   `mcp__github__create_pull_request` does not fall under this rule (ADR 0078 point 4); `decideMcp` keeps applying to that tool.
4. **Push with upstream.** `git push -u origin HEAD` does not go into `excludedCommands` (OV-1). Point 2 refuses that form with
   `git push origin HEAD` in the reason.
5. **Cleaning up the remote branch.** Step 6 of the skill opleveren (`.claude/skills/opleveren/SKILL.md` (withdrawn)) becomes
   `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<headRefName>"`, instead of `git push origin --delete` (OV-7).
   `gh api *` is already in `excludedCommands`. `excludedCommands`, `boundaries.json`, R-TOOL-02 and ADR 0061 stay the same.
   The main session changes the skill with Edit, with approval from the owner. The deny rules for `git push` to `main` in
   `.claude/settings.json` do not cover this route. Therefore the role gate refuses, for every role, a `gh api` with a
   method other than GET or with fields on the endpoint `…/git/refs/heads/main`.
   Before that check the role gate normalises the endpoint, since spec gh-endpoint-form in one form for every check:
   `%2F`/`%2f` becomes `/`, multiple `/` become one and a trailing `/` is dropped; this check looks only at the
   part before a query (`?…`) or fragment (`#…`). Since AC-14 the role gate decodes every percent escape (not only `%2F`) except `%3F` and `%23`, repeated until nothing changes any more, and
   also counts `…/branches/main/rename`. The check is case-insensitive (`refs/heads/MAIN` counts too). The reason is
   `gh api: deleting or moving main is forbidden, for every role`. Other branches stay under the existing gh rules.
   A subagent does not write via `gh api` anyway. The real boundary for `main` stays the ruleset on GitHub; this rule
   is extra protection. Other writing endpoints on `main` (such as `contents` with `branch=main`) fall outside this spec.
   `permissions.allow` has no rule for `gh api`, so locally this step can give a question to the owner. The skill text
   says so. In the cloud (`CLAUDE_CODE_REMOTE=true`) the skill skips the DELETE (F13, F14; OV-13): the repo setting
   `delete_branch_on_merge` cleans up the branch at the merge (F15). The skill checks with `git ls-remote --heads origin <headRefName>`
   whether it is still there; if so, the final message names it and the owner deletes it on GitHub.
6. **Start message.** `sessionStart` (`rails/hooks/lib/workflow.mjs`) shows one line if the environment of the hook
   has `CLAUDE_CODE_REMOTE=true`:
   `Cloud: commit \`git commit -F <bestand>\`, push \`git push origin HEAD\`, PR via \`pnpm pr:create <title-file> <body-file>\`, each as a separate command. All GitHub forms: docs/operations/recipes.md.` (revised: spec github-route)
   Without that variable, or with another value, the line is not there (OV-3). The function gets the environment via `deps`,
   so that the test can set it.
7. **Attack corpus.** `netwerkvorm` gets a member in `REGELS` with a fragment and a base row in
   `test/hooks/role-gate-attack-corpus.ts` (spec rolhek-aanvalscorpus).

8. **Follow-up to the review of #890** (roadmap item "Cloud network shape: follow-up to the review of the build"; decisions OV-9 to
   OV-12):
   - **N-1** (AC-14): the main rule decodes every percent escape except `%3F` and `%23` and also refuses `…/branches/main/rename`. GraphQL
     `deleteRef`/`updateRef` is **accepted**: those mutations take a ref ID, not a name, so the role gate does not see which ref
     it is; the ruleset on GitHub stays the boundary (OV-9). A writing call with the gh placeholder `{branch}` or `:branch` is refused as unreadable (gh-endpoint-form/AC-23). Dot segments
     (`heads/x/../main`) are read since spec gh-endpoint-form. Query and fragment are dropped before decoding, because a
     `%3F` or `%23` is a character in the path for GitHub.
   - **N-3** (AC-15): point 3 applies under every server name: `mcp__<server>__push_files`, `…__create_or_update_file` and
     `…__delete_file` (OV-10).
   - **N-5** (AC-16): if the rule for every role already refuses a `git push` with `push to main is forbidden; open a PR`, then
     the network shape adds no second message. `git push --force origin main` keeps the main reason and the force reason; only the
     network shape message drops out. If the same command holds another push as well, its network shape message drops out too;
     the whole command stays refused.
   - **B-3** (AC-17): a corpus test reads the code blocks in `docs/**` and `.claude/skills/**` with the candidate rules of
     spec agent-recepten (Design point 2) and tests them against `decide` for the main session. A block for the terminal of the
     owner is directly under the line `<!-- terminal: eigenaar -->` and does not count (OV-11). Explanation in
     `docs/operations/recipes.md` (at the top). The existing check `docs:recept-rolhek` stays the same and does not know the marker:
     so in a `SKILL.md` it does not help. An app tests with `.claude/gates.app.json` if that file exists.

9. **Following a PR** (ADR 0125, OV-14). For the main session `decideMcp` answers exactly
   `mcp__claude-code-remote__subscribe_pr_activity` and `mcp__claude-code-remote__unsubscribe_pr_activity` with
   `decision.allow`, so that the hook gives `permissionDecision: allow` and no permission rule asks after it. The two names are a
   constant in `rails/hooks/lib/role-gate.mjs`, not in `mcpLezen`, which applies to every role. A subagent and every other
   name keep the outcome they had, except the two names of point 10.

10. **Own check-in** (ADR 0125, OV-15, F17). For the main session `decideMcp` also decides on exactly
    `mcp__claude-code-remote__send_later` and `mcp__claude-code-remote__delete_trigger`. The names are constants in
    `rails/hooks/lib/role-gate.mjs`, not in `mcpLezen`; `decideMcp` gets the tool input for this.

    | Call by the main session | Outcome |
    |---|---|
    | `send_later`, any input | `decision.allow` |
    | `delete_trigger`, `own_check_in` is the boolean `true` | `decision.allow` |
    | `delete_trigger`, `own_check_in` is exactly the string `"true"` | `decision.allow`, with `decision.updatedInput` = the input with `own_check_in: true` |
    | `delete_trigger`, `own_check_in` absent | `deny`, rule id `mcp-not-read-only`, with the reason below |
    | `delete_trigger`, any other value (`false`, `"false"`, `"True"`, `" true"`, `null`, `1`) | `ask`, as before |

    The reason is `Cancelling a scheduled task: pass own_check_in: true for a check-in this session set itself, or
    own_check_in: false for any other task; the owner then gets the question`.
    - `send_later` delivers a message once, only back into the same session. So the role gate allows it with every `initiation`, also
      `human_request`; the server does not count that one as an own check-in when it is cancelled.
    - With `own_check_in: true` the server checks that this session set the check-in itself (`send_later` with `initiation`
      `own_followup` or `own_initiative`) and otherwise deletes nothing. The role gate cannot see who set a task, so it relies on
      that check. Measured for `initiation` (F18); for a task of another session or the owner documented, not measured.
    - The string `"true"` is what Claude Code sends when the session holds an older tool schema (F20); the session cannot repair that
      itself. The role gate therefore replaces it with the boolean and leaves every other field as it was. That opens nothing more
      than the boolean does: the server still decides. The boolean itself gives no `updatedInput`.
    - `Decision` gets an optional `updatedInput`. `uitvoer` prints it only next to `permissionDecision: allow`, never with an `ask` or a
      `deny`.
    - Absent is a refusal, not a question: the measured run left the field out (F17), so a question would bring the prompt back. A
      refusal costs one call and no person. This is a design choice, not part of the owner's decision.
    - A subagent gets a `deny` for both names, whatever the input, with the existing reason `is not in mcpLezen`. Every other
      name keeps its outcome: `create_trigger`, `update_trigger`, `fire_trigger` and `send_message` of this server, and
      `send_later` and `delete_trigger` of another server.

## Data changes (with grants)

n/a — no table or migration; the change is in the role gate, the skill opleveren and the start message.

## Routes and error codes

n/a — no API route or error code; the refusal reasons of the role gate are in Design point 2, 3, 5 and 10.

## Integration

n/a — no external service of the app; the `gh api` call to clean up a remote branch is workflow tooling (Design point 5).

## Copy the shape of

- `rails/hooks/lib/role-gate.mjs` — `decideKitScript`: exactly this form, otherwise a refusal with the form in the reason
- `rails/hooks/lib/role-gate-context.mjs` — `configuratie`: trusted base, failing closed in a hook
- `test/hooks/role-gate-pr-merge.test.ts` — payloads per role against `decide`, the reason tested literally

## Reuse and UX

No UI. Visible text is literally in Design point 2, 3 and 6.

## Acceptance criteria

- **cloud-netwerkvorm/AC-1** — With the real `excludedCommands`, `git commit -F msg.txt`, `git commit`,
  `git commit -m "x y"`, `git commit -F $TMPDIR/msg.txt`, `git push origin HEAD` and the bare `pnpm test:db` get no refusal from the rule netwerkvorm, for the main session and for the developer. Test:
  `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-2** — `git commit -q -F msg.txt 2>&1 | tail -2; git log --oneline -1`, `cd /x && git commit -F m`,
  `git commit -F m > uit.txt`, `git commit -F m 2>/dev/null`, `git commit -F - <m` and `git commit -F "$(cat m)"` get
  for every role a `deny` that names `git commit -F <bestand>` and `zonder token-proxy en signeerdienst`. Test:
  `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-3** — `git push -u origin claude/foo`, `git push origin claude/foo`, `git push`,
  `git -C /x push origin HEAD`, `/usr/bin/git push origin HEAD`, `GIT_TRACE=1 git push origin HEAD` and
  `git push origin HEAD --force` get for every role a `deny` that names `git push origin HEAD`. That also applies outside the
  cloud (OV-5). `git push origin --delete feat/x` and `git push origin :feat/x` get a `deny` that also names
  `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"`, with the endpoint in quotes
  (without them `gh api` gave `HTTP 401` in the cloud, lesson #898, `docs/operations/recipes.md`). Test: `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-4** — `gh api repos/o/r | jq .x` gets a `deny` that names `gh api …`; `gh api repos/o/r` gets
  no refusal from this rule. Test: `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-5** — `git log --oneline`, `git status`, `pnpm test:unit` and `echo "git push" > notes.txt` get
  no message from this rule. Test: `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-6** — A ctx with an extra pattern `foo bar *` gives on `foo bar x | cat` a `deny` that
  names `foo bar …`. Without that pattern no message comes. So the rule takes its patterns from the ctx. Test:
  `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-7** — `roleGateContext` reads `sandbox.excludedCommands` from the trusted base. In a hook (anchor
  set) without `.claude/settings.json` in the anchor the function returns an empty list, without an error (OV-8). With a
  settings file with invalid JSON in the anchor the function throws, and the role gate fails closed. A valid settings file
  without `excludedCommands` returns an empty list, without an error. Test:
  `test/hooks/role-gate-network-form-context.test.ts`
- **cloud-netwerkvorm/AC-8** — `mcp__github__push_files`, `mcp__github__create_or_update_file` and `mcp__github__delete_file`
  give an `ask` for the main session and a `deny` for every subagent, with `git push origin HEAD` and `lefthook` in the reason,
  also with the name in `mcpLezen`. Test: `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-9** — `mcp__github__create_pull_request` gets no message with `lefthook`; the existing outcome
  of `decideMcp` stays. Test: `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-10** — `sessionStart` with `CLAUDE_CODE_REMOTE=true` in the environment from `deps` shows the line from Design
  point 6 literally. Without the variable, or with `false`, there is no line that starts with `Cloud:`. Test:
  `test/hooks/workflow-cloud-line.test.ts`
- **cloud-netwerkvorm/AC-11** — The attack corpus has the rule `netwerkvorm` with a base row. Every form from the corpus
  around that base gives a `deny` with the fragment. Test: `test/hooks/role-gate-attack-corpus.test.ts`
- **cloud-netwerkvorm/AC-12** — `pnpm run test:db`, `pnpm -C x test:db | tail`, `pnpm --filter x test:db`,
  `pnpm --dir=x test:db` and `pnpm test:db | tail` get a `deny`
  that names `pnpm test:db …`, also in the repo root with a trusted runner. The refusal wins over the automatic allow, and
  `decision.allow` is not `true`. Test: `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-13** — `gh api -X DELETE repos/{owner}/{repo}/git/refs/heads/feat/x` gets no refusal from this
  rule or the main rule for the main session. `gh api -X DELETE repos/{owner}/{repo}/git/refs/heads/main`,
  `gh api --method PATCH repos/o/r/git/refs/heads/main -f sha=abc`, `gh api -XDELETE /repos/o/r/git/refs/heads/main/`,
  `gh api -X DELETE repos/o/r/git/refs/heads%2Fmain` and `gh api -X DELETE repos/o/r/git/refs/heads//main?x=1`
  get for every role a `deny` with `deleting or moving main`. `gh api repos/o/r/git/refs/heads/main` (GET) does not get
  that message. Test: `test/hooks/role-gate-network-form.test.ts`

- **cloud-netwerkvorm/AC-14** — `gh api -X DELETE repos/o/r/git/refs/heads/%6Dain`, `…/git/refs%2Fheads%2F%6D%61%69%6E`,
  `…/git/refs/heads%252Fmain`, `gh api -X PATCH repos/o/r/git/%72efs/heads/MAIN -f sha=abc`,
  `gh api -X POST repos/o/r/branches/main/rename -f new_name=old` and `gh api repos/o/r/branches/%6Dain/rename -f new_name=old`
  and `gh api -X DELETE repos/o/r%3F/git/refs/heads/main` get for every role a `deny` with `deleting or moving main`; `…/heads/%6Dain-old`, a rename of `feat%2Fx` and a
  GET on `branches/main/rename` do not. Test: `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-15** — `mcp__plugin_engineering_github__push_files`, `mcp__github-enterprise__create_or_update_file` and
  `mcp__gh__delete_file` give, also with the name in `mcpLezen`, an `ask` for the main session and a `deny` for every subagent
  with the reason of point 3; `…__create_pull_request`, `…__get_file_contents` and `mcp__x__push_files_old` get no
  lefthook message. Test: `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-16** — `git push origin main`, `git push origin HEAD:main` and `git push -u origin main` give for every
  role the reason `push to main is forbidden; open a PR` and no `Network form:`; `git push origin claude/foo` keeps the
  network shape message. Test: `test/hooks/role-gate-network-form.test.ts`
- **cloud-netwerkvorm/AC-17** — No command line in a code block in `docs/**` or `.claude/skills/**` gets a refusal from
  the role gate, except in a block directly under `<!-- terminal: eigenaar -->`. The test catches `git push -u origin HEAD`, a
  line with a `#` comment and `pnpm test:db | tail`, and skips only the marked block. Test:
  `test/rails/docs-code-block-role-gate.test.ts`
- **cloud-netwerkvorm/AC-18** — `mcp__claude-code-remote__subscribe_pr_activity` and
  `mcp__claude-code-remote__unsubscribe_pr_activity` give, for the main session and with the real `mcpLezen`, no `ask`, no `deny`
  and `decision.allow` is `true`; `uitvoer` of that decision has `permissionDecision` `allow` and exit code 0. Test:
  `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-19** — The same two names give a `deny` for architect, developer, tester, reviewer and an unknown
  subagent, with `is not in mcpLezen` in the reason, and `decision.allow` is not `true`. Test: `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-20** — `mcp__claude-code-remote__send_message`, `mcp__claude-code-remote__subscribe_pr_activity_all`,
  `mcp__claude-code-remote__resubscribe_pr_activity` and `mcp__other__subscribe_pr_activity` give an `ask` for the main session and a
  `deny` for a subagent, and `decision.allow` is not `true`. Test: `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-21** — `mcp__claude-code-remote__send_later` gives, for the main session and with the real `mcpLezen`, with
  `initiation` `own_followup`, with `human_request` and with an empty input, no `ask`, no `deny` and `decision.allow` is `true`; `uitvoer` of that decision has `permissionDecision` `allow` and exit code 0.
  Test: `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-22** — `mcp__claude-code-remote__delete_trigger` with `{ trigger_id, own_check_in: true }` gives the main
  session the outcome of AC-21. Test: `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-23** — `mcp__claude-code-remote__delete_trigger` with only `trigger_id`, and with an empty input, gives the
  main session a `deny` with the reason of Design point 10 literally and rule id `mcp-not-read-only`, no `ask`, and
  `decision.allow` is not `true`. Test: `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-24** — `mcp__claude-code-remote__delete_trigger` with `own_check_in` `false`, `"false"`, `"True"`,
  `" true"`, `null` or `1` gives the main session an `ask` with `is not in mcpLezen`, no `deny`, no `updatedInput`, and `decision.allow` is not
  `true`. Test: `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-25** — `mcp__claude-code-remote__send_later`, and `mcp__claude-code-remote__delete_trigger` with
  `own_check_in` `true`, `"true"`, `false` and absent, give a `deny` for every subagent of AC-19, with `is not in mcpLezen` in the
  reason, no `updatedInput`, and `decision.allow` is not `true`. Test: `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-26** — `mcp__claude-code-remote__create_trigger`, `…__update_trigger`, `…__fire_trigger`,
  `mcp__other__send_later` and `mcp__other__delete_trigger`, each with `own_check_in: true` in the input, give an `ask` for the main
  session and a `deny` for a subagent, and `decision.allow` is not `true`. Test: `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-27** — `mcp__claude-code-remote__delete_trigger` with `{ trigger_id, own_check_in: "true" }` gives the main
  session no `ask`, no `deny`, `decision.allow` is `true` and `decision.updatedInput` is exactly `{ trigger_id, own_check_in: true }`
  with the same `trigger_id`; an extra field in the input stays in it; the input object itself is not changed. With the boolean `true` there is no `updatedInput`. Test:
  `test/hooks/role-gate-follow-pr.test.ts`
- **cloud-netwerkvorm/AC-28** — `uitvoer` of the decision of AC-27 prints `permissionDecision` `allow` and that `updatedInput` in
  `hookSpecificOutput`, with exit code 0. A decision with an `updatedInput` and also an `ask` or a `deny`, or without `allow`, prints no
  `updatedInput`. Test: `test/hooks/role-gate-output.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| `git commit -m "x y"` | fits `git commit *`: no refusal from this rule (OV-2; AC-1) |
| `git commit -F $TMPDIR/msg.txt` | parameter expansion in a `*` word: no refusal (OV-6; AC-1) |
| `GIT_TRACE=1 git push origin HEAD` | assignment before the program: `deny` (AC-3) |
| `git push origin HEAD --force` | does not fit `git push origin HEAD`: `deny` from this rule; the existing force refusal stays (AC-3) |
| `pnpm test:db` without arguments | fits `pnpm test:db *` (` *` = zero or more words): no refusal (AC-1) |
| `pnpm run test:db` | hits `pnpm test:db` but does not fit: `deny`, wins over the runner allow (AC-12) |
| `echo "git push" > notes.txt` | no segment has program `git` with subcommand `push`: not hit (AC-5) |
| `excludedCommands` missing in a valid settings file | empty list: the rule hits nothing, no error (AC-7) |
| `git push origin --delete feat/x` | does not fit `git push origin HEAD`: `deny`, with the gh api form in the reason (AC-3) |
| `gh api -X DELETE …/git/refs/heads/main` | `deny` for every role (AC-13) |
| `pnpm pr:merge 12 \| tail` | `decideKitScript` already refuses; this rule may give a second message |
| `git push origin main` | only `push to main is forbidden; open a PR`, no network shape message (AC-16) |
| GraphQL `deleteRef` on main | accepted: the role gate does not see the ref (ID), the ruleset is the boundary (OV-9) |
| `delete_trigger` with `own_check_in: true` on a task the session did not set | the role gate allows; the server deletes nothing (documented; F18 measures only the `initiation` condition) |
| Cancelling a check-in set with another `initiation` | the server does not count it as own; the session passes `false` and the owner gets the question |
| Another task, from a session with the older tool schema | `false` probably arrives as `"false"` (inferred from F20): the owner gets the question; whether the server then deletes the task is not measured |

## Also affects

- `rails/hooks/lib/role-gate.mjs`, `rails/hooks/lib/role-gate-context.mjs`, `rails/hooks/lib/workflow.mjs` and
  `rails/hooks/workflow.mjs`: protected paths; they only apply after the merge on `main` (the stub loads main).
- **Critical work:** `rails/hooks/**` is on `besluit-pr` (`.claude/gates.json`). Therefore a separate tester writes the
  AC tests, the developer builds, a separate review follows, and the owner approves and merges the PR (R-WORK-05, R-WORK-07).
- `test/hooks/role-gate-attack-corpus.ts`: new member in `REGELS`.
- `.claude/skills/opleveren/SKILL.md` (withdrawn) step 6 (around l.72): `gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<headRefName>"`
  (OV-7), skipped in the cloud with a check via `git ls-remote` (OV-13). The main session changes this with Edit, with
  approval from the owner; the Bash sandbox cannot write `.claude/skills/`.
- Not affected: `.claude/settings.json`, `boundaries.json`, R-TOOL-02 (`docs/framework.md`) and ADR 0061. The list of
  exceptions stays the same.
- **Changed test expectations** (R-TEST-02, reason in the PR: this spec, OV-5 and OV-7). After the build the ctx of these
  tests gets the real patterns, so that they follow the hook as it works:
  - `test/hooks/role-gate.test.ts`: the push forms around l.215, l.222, l.382, l.398 and l.399 (`git push`,
    `git push -u origin feat/main-menu`, `git push --follow-tags origin feat`, `git push origin HEAD:feat`) go from
    permitted to `deny`;
  - `test/hooks/cleanup-git.test.ts`: `git push origin --delete …` goes from permitted to `deny`; the cleanup step uses
    `gh api` (AC-3, AC-13).
  - `test/hooks/role-gate-script.test.ts` (l.34-36) and `test/hooks/role-gate-output.test.ts` (l.184-185): the exact stderr for
    `git push origin main` gets the network shape message next to the existing reason (two refusals, as with `--force`).
    Revised by AC-16 (follow-up, N-5; R-TEST-02): it now holds only `push to main is forbidden; open a PR`.
  - `test/hooks/role-gate-network-form-context.test.ts`: the AC-7 test "geen settings.json in het anker gooit" becomes "geeft een
    lege lijst" (OV-8).
- Docs (R-WORK-15), with `bestand:regel`:
  - `docs/ENVIRONMENT.md` "Cloud: commit, push, PR and evidence";
  - `docs/operations/agent-walkthrough.md` (the cloud route around l.314-320);
  - follow-up (point 8): `test/rails/docs-code-block-role-gate.test.ts` (new), `docs/new-app.md` (marker above two
    owner blocks, comment removed from the `gh api user` line), `docs/operations/recipes.md` (the marker) and
    `docs/ENVIRONMENT.md` (N-1, N-3, F14);
  - a fragment in `docs/template-changelog.d/`.
- Point 9: `test/hooks/role-gate-follow-pr.test.ts`; R-SEC-09, R-ROLE-12, `AGENTS.md`, `docs/ENVIRONMENT.md`, the `$comment` of
  `.claude/gates.json`, ADR 0078 and spec `cloud-pr-route` R3 name the exception.
- Point 10: the same test file (extended) and the same places as point 9; also the changelog fragment and ticket 38. The
  fixtures `strings/v.json`, `docs/deel-d/base.json` and `rulebook/verbatim/docs__template__adr__0078-leerlus-met-bewijs.md.json` under
  `test/scripts/fixtures/english-conversion/` hold the changed `$comment` and ADR 0078 header.
- Point 10, string form (F19, F20): `rails/hooks/lib/role-gate.mjs`, `rails/hooks/lib/role-gate-output.mjs`, `test/hooks/role-gate-output.test.ts`,
  the changelog fragment and ticket 38. **Changed test expectation** (R-TEST-02, reason in the PR: F19, F20): in
  `test/hooks/role-gate-follow-pr.test.ts` the string `"true"` moves from the `ask` rows of AC-24 to AC-27, and
  `test/hooks/role-gate-output.test.ts` accepts `updatedInput` next to an `allow`. Spec `rolhek-dicht-bij-storing` AC-4 names that field.

## Out of scope

- The platform instruction that prescribes `git push -u`; that does not belong to the repo.
- `gh pr create` in the cloud (spec `cloud-pr-route`).

## Test plan

0. **After the merge, in a new cloud session** (like step 0 of `cloud-pr-route`): measure and record in this spec under "Trigger and measured facts".
   (a) `git commit -F <bestand> 2>&1 | tail -2` gives the refusal with the form. (b) `git push -u origin HEAD` gives the refusal.
   (c) `git commit -F <bestand>` and `git push origin HEAD`, each on its own, succeed without an error. (d) The start message shows the
   Cloud line. That also measures whether the hook process sees `CLAUDE_CODE_REMOTE`. (e) `gh api -X DELETE
   repos/{owner}/{repo}/git/refs/heads/<testbranch>` deletes a throwaway branch. Measured on 20 November 2026 in this session:
   a GET with `{owner}/{repo}` on `git/refs/heads/<branch>` gets through the role gate. DELETE has not been measured. Recorded on
   21 November 2026 in F8 up to and including F12. For (e) the owner creates the throwaway branch, because the role gate refuses the push with
   a refspec (F12). Measured on 26 November 2026 on the own working branch (F13, F14): in the cloud the route gives HTTP 403
   from the proxy and the branch stays; in auto mode the classifier refuses it first (decision OV-13). Locally it has not been measured.
1. Unit: the ACs above, in `pnpm gate:fast`.
2. **After the merge of point 9:** one cloud run up to a green draft PR shows 0 prompts, counted from its events (ticket 38 of the
   plan `framework-refactor`). Measured on 23 December 2026 (F17): the `allow` of the hook removes the prompt for the two tools
   of point 9; the target was not met, because two prompts about the own check-in remained (point 10).
3. **After the merge of point 10:** a second cloud run up to a green draft PR shows 0 prompts, counted from its events. It counts
   for point 10 only if the run set and cancelled a check-in. Measured on 23 December 2026 (F19): `send_later` gave no prompt, but the
   target was not met, because `own_check_in` arrived as a string.
4. **After the merge of the string form:** no third run started by hand. The first ordinary cloud run up to a green draft PR, with the project
   hooks on, that sets and cancels a check-in counts as the final proof for ticket 38 and point 10; it passes with 0 prompts, counted from its events.

## Open questions

- **OV-1 ✅ decided** — Exclude `git push -u origin HEAD` or only refuse it? Owner, 20 November 2026: only refuse it,
  with the hint. The list stays the same.
- **OV-2 ✅ decided** — The handover plan expects a refusal for `git commit -m "x"`, but that form fits
  `git commit *` and so runs outside the sandbox. Owner, 20 November 2026: do not refuse. The rule only follows the list;
  the start message and the docs name `-F` as the form.
- **OV-3 ✅ decided** — Start message only in the cloud or always? Owner, 20 November 2026: only in the cloud, recognised by
  `CLAUDE_CODE_REMOTE=true` (F7). The hook process sees that variable too (F8).
- **OV-4 ✅ decided** — Always refuse MCP file-writing tools, or in the main session after a question? Owner, 20 November 2026:
  in the main session after a question, refuse for a subagent.
- **OV-5 ✅ decided** (spec review B-2) — Does the rule apply everywhere or only in the cloud? Owner, 20 November 2026: everywhere,
  because `excludedCommands` also applies locally. The tests with another push form are revised (Also affects).
- **OV-6 ✅ decided** (spec review N-1) — Is `git commit -F $TMPDIR/msg.txt` permitted? Owner, 20 November 2026: yes.
  Parameter expansion in a `*` word is permitted; `$(…)`, backticks, redirects, pipes and heredocs are not.
- **OV-7 ✅ decided** (spec review B-1, revised after B-3 and B-4) — `git push origin --delete <branch>` from the skill opleveren.
  Owner, 20 November 2026: first a new pattern in `excludedCommands`. Then, when it turned out that this also affects R-TOOL-02,
  ADR 0061 and `test/rails/excluded-commands.test.ts`: the cleanup step uses
  `gh api -X DELETE repos/{owner}/{repo}/git/refs/heads/<branch>`. `gh api *` is already in the list, which stays the same.
- **OV-8 ✅ decided** (build) — What if `.claude/settings.json` is missing in the anchor? Owner, 20 November 2026: an empty
  list; the rule then hits nothing. Failing closed for everything would be too heavy for a helper rule; the sandbox stays the boundary.
  Invalid JSON still fails closed.
- **OV-9 ✅ decided** (follow-up, N-1) — How far does the main rule go? Owner, 26 November 2026: decode every percent escape and
  refuse `…/branches/main/rename`; GraphQL `deleteRef`/`updateRef` accepted (ref ID, the ruleset is the boundary).
- **OV-10 ✅ decided** (follow-up, N-3) — Which server names fall under point 3? Owner, 26 November 2026: every server; a false
  positive costs only a question that `decideMcp` asks outside `mcpLezen` anyway.
- **OV-11 ✅ decided** (follow-up, B-3) — How is a block for the owner exempted? Owner, 26 November 2026: no
  preference; the main session chose the marker `<!-- terminal: eigenaar -->` above the block, because it also works in an app
  without changing the template test.
- **OV-12 ✅ decided** (follow-up, measurement (e)) — The classifier refused the DELETE (F13). Owner, 26 November 2026: allow it and
  measure again. Result: HTTP 403 from the proxy (F14).
- **OV-13 ✅ decided** (measurement F13 and F14) — How does a cloud session clean up the remote branch, now that the GitHub proxy refuses the DELETE with
  403 and auto mode refuses it even earlier? Owner, 26 November 2026: in the cloud skip the step and rely on
  `delete_branch_on_merge` (F15); `git ls-remote --heads origin <headRefName>` checks, and the final message reports a left-behind branch
  to the owner. The local route stays `gh api -X DELETE`. Role gate, AC-3 and AC-13 stay the same.
- **OV-14 ✅ decided** — Release `subscribe_pr_activity` and `unsubscribe_pr_activity`, or forbid them in `opleveren`? Owner,
  23 December 2026: release exactly these two, for the main session only (ADR 0125).
- **OV-15 ✅ decided** (F17) — May the main session set and cancel a check-in without a question? Owner, 23 December 2026: yes for its
  own check-in, both setting and cancelling; deleting any other scheduled task stays a question (ADR 0125). The refusal when `own_check_in` is absent is a
  design choice of point 10, and so is replacing the string `"true"` (F20).
