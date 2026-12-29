---
status: approved
namespace: rolhek-vooraf
---

# Role gate up front: corpus, safety nets per segment, self-loading paths

## Goal

The live up-front test of the role gate on Bash commands in one spec (ADR 0071, 0082, 0083, 0086, 0091 point 2 and 3). The behavior already exists; this spec does not change
it.

## Roles and who sees what

The role gate, for the main session and the subagents developer, tester, reviewer, architect and an unknown subagent (counts
as reviewer, R-ROLE-02). No app users.

## Data changes (with grants)

n/a — no table or migration.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `rails/hooks/lib/self-loading.mjs` — the fixed list and the refusal per role
- `test/hooks/role-gate-path-corpus.ts` — the corpus of path decisions

## Reuse and UX

No UI. The messages of `rails/hooks/lib/self-loading.mjs` stay verbatim as they are now; only the spec reference becomes
`(spec rolhek-vooraf AC-3)`.

## Acceptance criteria

- **rolhek-vooraf/AC-1** — Corpus. Every path decision of the role gate on a Bash command is a row in
  `test/hooks/role-gate-path-corpus.ts` (command, role, start state, outcome `deny`, `ask`, message or pass); `decide`
  (PreToolUse) gives the recorded outcome for each row. The fields `achteraf`, `reden` and `alsVeranderd` do not count (the
  after-the-fact test is gone, ADR 0091). Evidence now: `test/hooks/role-gate-path-corpus-upfront.test.ts:44`. Test: `test/hooks/role-gate-path-corpus-upfront.test.ts`
- **rolhek-vooraf/AC-2** — Safety nets per segment (ADR 0083 point 3; lessons #583, #587). `globForGh`, `SHELL_EXPANSION`,
  `GH_SUBCOMMAND` next to an expanded argument and `hiddenCommandWord` in `rails/hooks/lib/role-gate.mjs` test per segment
  of `parseCommands`, only words the shell really expands: (a) the gh subcommand counts only in the same segment
  as the expanded argument; after `cd $TMPDIR` the worktree is unknown, the main session then gets at most an `ask` with the
  message of AC-3, no `deny`; a subagent keeps the refusal `subagent: gh, de GitHub-API of git credential alleen als één
  direct gh-leescommando zonder shell-trucs`; (b) a word in quotes is no glob, brace expansion or
  POSIX class, in a command without `#`, `${`, `$'`, `$(`, `((`, backtick, `\` or newline; (c) a pattern without a valid
  character class (`[z-a]`, a `[` without a closing `]`) is literal and gives no internal error; a `]` directly after `[`, `[!` or
  `[^` belongs to the class; a negation is case-sensitive; (d) a word that starts with `$TMPDIR/`, `"$TMPDIR/` or
  `"$TMPDIR"/`, or that is exactly `$TMPDIR`, `${TMPDIR}` or `"$TMPDIR"`, is literal if `TMPDIR` appears nowhere else in the
  command (`TMPDIR_VOORAAN` in `rails/hooks/lib/shell.mjs`); (e) a `for` loop whose every segment starts a program from
  `EXPANSION_SAFE` or git with a reading subcommand passes. Still refused: `$G pr merge`, `${x}h`,
  `$(echo gh)`, `g[h]`, `{g,x}h`, `[[:alpha:]]h`, `env -S`. Evidence now: `test/hooks/role-gate-gh-allowlist.test.ts:735`, `:1209`,
  `:1222`, `:1246`, `:1264`; `test/hooks/role-gate-self-loading.test.ts:244`, `:330`. Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **rolhek-vooraf/AC-3** — Self-loading paths (ADR 0071 point 2, ADR 0082). `zelfladend` in `.claude/gates.json` is exactly
  `.git/**`, `.claude/hooks/**`, `!.claude/hooks/.cache/**`, `.claude/settings.json`, `lefthook.yml`, `.pnpmfile.cjs`. A
  redirect target or write word (all arguments, except for `cat`, `head`, `tail`, `ls`, `stat`, `wc`, `diff`, `grep`, `rg`,
  `jq`, `sed` without a write form, and for a reading git subcommand only the values of `-o`/`--output`) that points to such a
  path literally, as a glob as bash reads it without `dotglob` (also POSIX, equivalence and collation classes; a class with a
  named part or an escape fails closed) or through git pathspec magic: under `.git/**` `deny` for every role (R-ROLE-03), otherwise
  `deny` for a subagent and `ask` for the main session. The same for copying (recursive or a risk name), moving,
  deleting, unpacking or `find -delete`/`-exec` to or on a directory above self-loading paths (`.`, `.claude`, the root, `..`), for
  `git rm`/`git mv` above them, `git sparse-checkout`, and a writing command after a `cd`
  to an unknown directory; git with `--work-tree` or `--git-dir` is `deny` for every role, also when it only reads (spec
  `guard-hard-core`). Git that writes the worktree (`checkout`, `switch`, `restore`, `reset`, `stash`, `apply`, `am`,
  `cherry-pick`, `merge`, `pull`, `rebase`, `revert`, `read-tree`, `checkout-index`): for a subagent only with explicit
  paths outside the list or as a branch switch without paths, otherwise `deny`; for the main session `ask` for a directory above or a
  glob. `git rm --cached` and `git restore --staged` without `--worktree` pass. Every message names
  `(spec rolhek-vooraf AC-3)`. Evidence now: `test/hooks/role-gate-self-loading.test.ts:41`, `:80`, `:213`, `:269`, `:359`, `:378`,
  `:390`, `:402`, `:423`, `:454`, `:526`; `test/hooks/shell-glob-class-bash.test.ts` (the describes around `:315` and `:392`). Test: `test/hooks/role-gate-self-loading.test.ts`
- **rolhek-vooraf/AC-4** — Quoted heredoc (ADR 0086; lesson #619). `substitutions()` skips the body of a heredoc
  with a quoted delimiter (`<<'E'`, `<<"E"`, `<<\E`, also `<<-`), on the body ranges that `tokenize` in
  `rails/hooks/lib/shell.mjs` returns (`{start, end, gesloten, aangehaald}`); without a closing line the body counts as
  non-literal, and only a `<<` at command level opens a body (not in `(( … ))` or `[[ … ]]`). Passed for every
  role: `cat > f <<'EOF'` with `` `g*.md` `` or `$(rm -rf x)` in the body, `git commit -F - <<'EOF'` with Markdown code. Still
  tested: unquoted delimiter, `<<$x`, body without a closing line, closing line with a space or `\r`, `<<<`, the rest of the
  operator line, `<<'E'` inside quotes or a comment, a command after the closing line; a body with `gh pr merge` stays
  refused. The differential test runs the forms in real bash. Evidence now: `test/hooks/role-gate-gh-allowlist.test.ts:1285`. Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **rolhek-vooraf/AC-5** — Planted `.git/commondir` (ADR 0083 point 1; lesson #553). The stub loader (`.claude/hooks/laden.mjs`)
  checks before the first git call: if `.git` is a directory and `.git/commondir` exists (also as a symlink or directory), or
  `lstat` gives an error other than ENOENT, the hook makes no git call, renames the path to
  `.git/commondir.geplant-<tijd>` and reports it; PreToolUse, PostToolUse, Stop and SubagentStop give `decision: block`,
  SessionStart and Notification only report. Without a `.git` directory, in a linked worktree or without `commondir` it renames
  nothing. Evidence now: `test/hooks/loader-commondir.test.ts:163`. Test: `test/hooks/loader-commondir.test.ts`
- **rolhek-vooraf/AC-6** — Start form. `git fetch origin main && git switch --no-track -c <naam> origin/main` passes for every role;
  `VERSE_MAIN_MELDING` in `rails/hooks/lib/fresh-main.mjs` and `sessionStart` on `Branch: main` name only that form,
  without `checkout -b`, `git branch` or `worktree add`; the role gate does allow those variants. Evidence now:
  `test/hooks/role-gate-fresh-main.test.ts:210`; the test "session-start op main" in `test/hooks/workflow.test.ts`. Test: `test/hooks/role-gate-fresh-main.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| `cd $TMPDIR && gh issue list` (main session) | no `deny`; an `ask` only with the message of AC-3 (AC-2 a) | n/a |
| `echo x > .gi[t]/config` | `deny` for every role (AC-3) | n/a |
| `rm -rf .claude` (main session) | `ask` (AC-3) | n/a |

## Also affects

No behavior. The build renames describes and test names to these AC ids and points the spec references in
`rails/hooks/lib/self-loading.mjs`, `rails/hooks/lib/shell.mjs` and `rails/hooks/lib/role-gate.mjs` here (spec
vervallen-documenten-weg, PR 1). No migration, route, permission or resource: not `check:migrations`, `check:secdef`,
`test:db`, `test/security/resources.ts`.

## Out of scope

The read list in shadow mode or on (S2, S3), `denyWrite` and the metrics: withdrawn by
ADR 0082 (revised 2026-11-17) and ADR 0091 point 3.

## Test plan

No new tests: the existing tests per AC carry the new AC id (R-TEST-02: only name and comment change, not the
expectations).

## Open questions

- **OV-1 ✅ decided** (owner 2026-11-19: the recommendation) — Do the AC numbers follow the old ones? Recommendation: no, own numbering; the old AC-3 stays AC-3, so the messages and
  the test that requires `AC-3` in the message (`test/hooks/role-gate-gh-allowlist.test.ts:756`) stay unchanged.
