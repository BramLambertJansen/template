---
status: approved # #663
namespace: codeql-bewaking
template: mini
---

# Closing the CodeQL alerts in the hooks

## Goal

The two open CodeQL alerts in the safeguards disappear through a real fix, not through suppression: #10
(`js/incomplete-url-substring-sanitization`, `subagentTokens` in `rails/hooks/lib/role-gate.mjs`) and #4
(`js/file-system-race`, `gitDir` in `rails/hooks/lib/metrics.mjs`). Assignment by the owner 2026-11-06; the merge of this
decision PR is the decision.

## Roles and who sees what

n/a — tooling for the main session and subagents in Claude Code; no app users.

## Routes and error codes

| Method | Path | Permission | Error codes |
|---|---|---|---|

n/a — no routes.

## Copy the shape of

- `test/hooks/role-gate-gh-allowlist.test.ts` — the table `SUB` in "review-omzeilingen" (deny per subagent role) and the
  separate allow test "subagent mag een letterlijke URL zonder token of config ophalen"
- `test/hooks/metrics.test.ts` — the tests "zonder METING_DIR, gewone repo" and "zonder METING_DIR, worktree met gitdir en
  commondir" (repo or worktree in a temporary directory, the script as a process)

## Acceptance criteria

- **codeql-bewaking/AC-1** — Given a subagent that runs curl or wget, when the arguments contain "github" anywhere
  (case-insensitive, no host parsing: every form counts) and a token form, then the role gate refuses with the existing
  message `subagent: the GitHub API with a token via curl/wget bypasses the gh allowlist; use a reading gh command`. The
  substring test on `github.com` disappears. Token forms: the existing words (`authorization`, `bearer`, `token`, `--user`,
  `-u`), plus `-u` in a cluster of short options (`-su`, `-uuser:x`) and the wget forms `--http-user`, `--http-password`
  and `--password` (owner decision 2026-11-06, after the spec review). Tests in `test/hooks/role-gate-gh-allowlist.test.ts`,
  deny per subagent role; the test checks the message literally (`toContain`), not only that there is a deny:
  `curl -H "Authorization: token x" https://raw.githubusercontent.com/o/r/main/f`,
  `curl -u user:x https://github.example.org/api/v3/user`, `curl -su user:x https://uploads.github.com/x`,
  `curl -uuser:x https://github.com/x` and `wget --http-user=u --http-password=x https://github.example.org/x`. All these
  cases are allowed on the current code (red tests). Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **codeql-bewaking/AC-2** — Given a subagent, when it runs `curl -u user:x https://example.com/x` (token, no
  "github"), then the role gate gives no deny. This is a regression test: green on the current code too. The existing cases
  in that test file (among them `wget --header="Authorization: token x" https://api.github.com/x` deny and
  `curl https://example.com/x` allow) stay unchanged and green; the main session gets no new deny on these forms.
  Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **codeql-bewaking/AC-3** — Accepted false positive (R-ROLE-11): a subagent read without credentials whose URL
  contains "github" and a token word, such as `curl https://raw.githubusercontent.com/o/r/main/src/tokens.ts`, is refused
  after this change (allowed today). A test in `test/hooks/role-gate-gh-allowlist.test.ts` records that in the form
  the file already uses for accepted false positives; the subagent then uses a reading gh command.
  Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **codeql-bewaking/AC-4** — `gitDir(root)` no longer does a `statSync` before reading: it reads `<root>/.git` directly; an
  `EISDIR` error (a directory: ordinary checkout) returns the directory itself; a file (worktree) follows `gitdir:` as now; every
  other error propagates. The existing tests in `test/hooks/metrics.test.ts` stay unchanged and green: the directory case via
  "zonder METING_DIR, gewone repo" and "branch uit .git/HEAD", the file case via "zonder METING_DIR, worktree met gitdir en
  commondir". That there is no `statSync` any more is checked by the review and CodeQL (evidence in the build PR; AC-5 is withdrawn by ADR 0100), not by a behavior test.
  Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **codeql-bewaking/AC-5** — Withdrawn by ADR 0100 (process evidence is no acceptance criterion). Was: In the CodeQL analysis of the build PR, #10 and #4 are closed and there is no new alert in the
  touched files (not on `commonDir` in `meting.mjs` either, which keeps `existsSync` before `readFileSync`). The build PR
  adds no `codeql` suppression, `eslint-disable` or exception in the CodeQL config. After the merge the
  main session reports that #10 and #4 are `fixed` on `main` (not `dismissed`).

## Reuse and UX

n/a — no UI. The refusal message of AC-1 is the existing text, literally.

## Out of scope

- No other change in `rails/hooks/lib/role-gate.mjs` than the condition in `subagentTokens`. The open PR #596 changes
  the same file elsewhere (`decideBash`, `rawForbidden`, safety nets), not `subagentTokens`; whoever merges later resolves
  any conflict without changing either of them.
- api.github.com via raw access and `$` expansion in curl/wget are already covered elsewhere in the role gate; those rules stay.
- Alert #1 (`test/ui/contrast.test.ts`) is a separate light PR, outside this spec.
- Known gap, separate small PR: curl `-n` (netrc) is not in `CURL_CONFIG` (`rails/hooks/lib/role-gate.mjs`, outside
  `subagentTokens`); curl then reads a credential from a file the agent does not see.

## Route

Critical work (R-WORK-05): both files are `rails/hooks/**`, level `besluit-pr`. First this decision PR (only
`docs/specs/`), merged by the owner. Then one build PR in `rails/`: tester first (AC-1 and AC-3 fail on the current
code, AC-2 is a regression test), then developer, independent reviewer, merge by the owner; no `agent-merge`. No
roadmap item: no new feature, route or mechanism. The JSDoc and the comment at `subagentTokens` ("een substring,
geen hostcontrole") go along; the build PR searches `docs/` and `test/hooks/` for text that describes the old `github.com` rule
(R-WORK-15).

## Data changes (with grants)

n/a — no table or migration; the fix is in `rails/hooks/lib/role-gate.mjs` and `rails/hooks/lib/metrics.mjs`.

## Open questions

- **OV-1** — Host parsing or a broad match? Recommendation: a broad match on "github" (deny side): parsing a host from free
  curl arguments is itself a source of circumvention; a false positive only for subagent curl/wget with "github" and a token word.
  The merge of this decision PR records the choice.
