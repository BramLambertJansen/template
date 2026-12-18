# GitHub REST measurement (spec github-route AC-1)

Measurement of the `gh api` REST calls that ADR 0120 builds on, run by the main session on 2026-12-18 on a scratch PR and
two scratch lessons of the template repository (never a real PR). It is a recipe, not a script: one `gh api` call per step,
bodies from files under the sandbox's `$TMPDIR` via `--input`. The agent is the commenter: the account behind `gh` is
`user.id` 282014853, which is in `leerpunt.accounts` of `.claude/gates.json`.

**Environment:** Ubuntu on WSL2, `gh` logged in as the owner account, session root and worktree both outside the cloud
(`CLAUDE_CODE_REMOTE` unset). Scratch PR #1509 (branch `scratch/github-rest-meting`), scratch lessons #1510 (target) and
#1511 (closed as duplicate of #1510). All three are closed (#1510 as not planned) and nothing of them is merged.

## Recipe

Each step is one call. `{repo}` is `BramLambertJansen/template`; `<file>` lives under `$TMPDIR`.

1. Push a branch with a file of four lines (`git push origin HEAD`), then
   `gh api -X POST "repos/{repo}/pulls" --input <file> --jq '{number, html_url}'` (file: `title`, `body`, `head`, `base`).
2. Three times `gh api -X POST "repos/{repo}/pulls/<n>/comments" --input <file> --jq '{id, line, subject_type}'`, files with
   `commit_id`, `path`, `body` and: `line` 2 + `side` `RIGHT` (the line that is changed later); `line` 3 + `side` `RIGHT`
   (never changed); `subject_type` `file` (no line).
3. Change line 2, commit, push.
4. `gh api --paginate "repos/{repo}/pulls/<n>/comments" --jq '.[] | {id, in_reply_to_id, user_type: .user.type, user_id: .user.id, subject_type, line, position}'`.
5. `gh api -X POST "repos/{repo}/pulls/<n>/comments/<id>/replies" --input <file> --jq '{id, in_reply_to_id, user_id: .user.id}'`
   on the comment of line 3 (body file: `body`).
6. Bot account: read `pulls/<n>/comments` and `issues/<n>/comments` for a comment whose `user.type` is `Bot`.
7. `TMPDIR`: `echo $TMPDIR` as its own call, then `gh api "repos/{repo}" --jq 'env.TMPDIR'` as its own call, and every
   `--input <file>` above reads a file under the shell's `$TMPDIR`.
8. `gh api "repos/{repo}/commits/<sha>/check-runs" --jq '[.check_runs[] | {id, name, status, conclusion}]'`, then
   `gh api --allow-escape-sequences "repos/{repo}/actions/jobs/<id>/logs"` (an Actions check-run id is its job id; the
   endpoint answers with a redirect that `gh` follows).
9. Lessons: `gh api -X POST "repos/{repo}/issues" --input <file>` (label `leerpunt`, the issue-template fields in the body) for
   the target and for the duplicate; `gh api -X POST "repos/{repo}/issues/<dup>/comments" --input <file>` with body
   `duplicate of #<target>`; `gh api -X PATCH "repos/{repo}/issues/<dup>" --input <file>` with
   `{"state":"closed","state_reason":"duplicate"}`; then `gh api "repos/{repo}/actions/runs?event=issues"` for the
   `leerpunt-check` run (workflow `leerpunt`, job `leerpunt-check`).
10. `gh api -X PATCH "repos/{repo}/pulls/<n>" --input <file>` with `{"state":"closed"}`.
11. Clean up: `gh api -X PATCH "repos/{repo}/issues/<target>" --input <file>` with
    `{"state":"closed","state_reason":"not_planned"}`, then read `state` of the PR and of both lessons.

## Results

Status: the HTTP status where it was read (`gh api -i`), otherwise "2xx" (`gh` exits non-zero on 4xx and 5xx, and it did
not). Local = this machine. Cloud = a cloud session of Claude Code.

| Step | Call | Local | Cloud |
|---|---|---|---|
| 1 | POST `pulls` | 201, pass | not measured |
| 2 | POST `pulls/{n}/comments`, line 2 | 2xx, pass: `subject_type` `line`, `line` 2 | not measured |
| 2 | POST `pulls/{n}/comments`, line 3 | 2xx, pass: `subject_type` `line`, `line` 3 | not measured |
| 2 | POST `pulls/{n}/comments`, `subject_type` `file` | 2xx, pass: `subject_type` `file`, but `line` 1 and `position` 1 | not measured |
| 4 | GET `pulls/{n}/comments` after the push: `line` and `position` null only on the changed line | **fail**: the third comment is still `subject_type` `file`, but the changed line has `line` null but `position` **1** (`original_position` 2); unchanged line `line` 3, `position` 3; file comment `line` 1, `position` 1 | not measured |
| 5 | POST reply on own comment, `user.id` in `leerpunt.accounts` | 2xx, pass: `user.id` 282014853 | not measured |
| 6 | `user.type` `Bot` on a bot review comment | not measured: no bot review was requested and the scratch PR was closed after about 5 minutes, not the 15 the spec asks for; the owner click of the spec was not done (own comments: `user.type` `User`); rests on GitHub's documented `user.type` | not measured |
| 7 | `env.TMPDIR` of `gh api` against `echo $TMPDIR` | **differs**: shell `/tmp/claude-1000`, `gh api` `/tmp` | not measured |
| 7 | file under the sandbox `TMPDIR` read through `--input` | pass: all bodies above were read | not measured |
| 8 | GET `actions/jobs/{id}/logs` following its redirect | pass only with `--allow-escape-sequences`: 40.6 KB log of job 155490663121; the spec form without the flag fails (`the response contains terminal escape sequences`) | not measured |
| 9 | POST `issues` (target #1510, duplicate #1511) | 2xx, pass | not measured |
| 9 | POST `issues/{n}/comments` | 2xx, pass | not measured |
| 9 | PATCH `issues/{n}` closed as duplicate | 2xx, pass: `state` `closed`, `state_reason` `duplicate` | not measured |
| 9 | `leerpunt-check` run conclusion after the close | pass: run 50397619814 `success` (an earlier run of the same issue was `cancelled` by the concurrency group; both lessons carry `leerpunt-onvolledig`, as the bodies only imitate the template fields) | not measured |
| 10 | PATCH `pulls/{n}` closed | 2xx, pass: `state` `closed`, `merged` false | not measured |

## Findings

- **Outdated is not "line and position null".** After the push the comment on the changed line has `line` null and
  `position` 1, not null. The thread rule of spec github-route (Reuse and UX) and ADR 0120 point 3 call a thread outdated only
  with `line` and `position` both null, so it would treat this thread as not outdated. A reading that fits the data is
  `subject_type` `line` with `line` null alone; the data holds one outdated comment, so that is a proposal for the owner,
  not a result. A file-level comment reports `line` 1 and `position` 1, so it is never null on either, as the rule needs.
- **`TMPDIR` is not the sandbox's for an excluded command.** `gh api` (an excluded command, outside the sandbox) sees
  `TMPDIR=/tmp`; the shell sees `/tmp/claude-1000`. It reads a file in the sandbox `TMPDIR` fine, but a script that resolves
  `TMPDIR` from its own environment gets `/tmp`, which the file rules refuse. The spec names this outcome: the `TMPDIR`
  branch lapses and the no-root messages replace the root copy.
- **Failed-log read needs `--allow-escape-sequences`.** The card form `gh api "repos/{owner}/{repo}/actions/jobs/<id>/logs"`
  failed on the first try (`the response contains terminal escape sequences`); with the flag the redirect is followed and
  the log arrives. The flag is not in the free-reads rule of the spec (options only `--paginate`, `--jq`, `-q`).
- **Cloud not measured.** This run had no cloud session, so every cloud cell is open. Spec: run "locally and in the cloud".

## Conclusion

This record is partial: the cloud column and the `Bot` row are open, so `build follows` is not possible from it. Local step 4
fails, so the conclusion is `stop`; ADR 0120 returns to the owner (Test plan 1). A later measurement that includes the cloud
replaces the open cells.

stop
