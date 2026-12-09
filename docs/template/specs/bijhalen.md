---
status: approved
namespace: bijhalen
---

# Bring in main and fast-forward without writing protected paths

## Goal

An agent in the sandbox can bring `main` into its PR branch, or move its branch forward to a newer commit, even when
that step changes files the sandbox cannot write. The worktree, the index and the refs never end up in a half-finished
state.

## Trigger

- **Lesson #789** (18 November 2026, plus comments of 24 November 2026). `git merge origin/main` and `git merge --ff-only`
  abort in the sandbox when `main` changes something under `.claude/skills`, `.claude/agents`, `.claude/hooks` or
  `.claude/settings.json`. Git reports `unable to unlink old '…': Read-only file system`. Afterwards the worktree is half on
  the new version, HEAD on the old one, and untracked files are left behind. That happened three times (#772, #771 and
  #742; #930; #952), each time with questions to the owner or a manual workaround.
- **Current convention.** `.claude/skills/opleveren/SKILL.md` step 1 now says: do not merge, but tell the owner. The PR
  then falls behind; at #952 that was 12 to 23 commits.
- **Measured on 24 November 2026 in a cloud session:**
  1. `git commit-tree -S` fails in the sandbox, because the signing service is unreachable.
  2. `git merge --no-commit` followed by `git commit -F <bestand>` gave a signed merge commit.
  3. The pre-commit hook (lefthook 2.1.16) puts unstaged changes aside with `git checkout --force -- <pad>`. For a
     protected file whose index differs from the worktree that fails with `Read-only file system`, and with it the whole
     hook. The measurement: only the index of `.claude/skills/spec/SKILL.md` changed, then `pnpm exec lefthook run pre-commit`,
     then the index restored.

  From 2 it follows: a merge that is only in the index and `MERGE_HEAD` can be completed with the permitted
  `git commit -F`. From 3 it follows: that only works if the protected files in the worktree have first been made equal to
  the index with Edit.
- **Parts of #789.** Parts (a) and (c) are solved in spec cloud-werkmap-herstel. This spec is part (b).

## Roles and who sees what

Only the main session and the owner; there are no user roles. The role gate does not change.

## Data changes (with grants)

n/a — no table and no migration; the script works only on the git checkout.

## Routes and error codes

n/a — no API route; a script for the main session (see "Reuse and UX").

## Integration

n/a — no external service of the app; the script works with git on its own checkout and `origin`, outside the integration pattern of ADR 0077.

## Copy the shape of

- `scripts/kit/worktree-install.mjs`: a pure core separate from the facts, a `git()` helper without `GIT_*` from the
  environment, and a short error message without a stack trace.
- `test/scripts/cloud-werkmap-herstel.test.ts`: real git fixtures, also with a merge in progress.

## Reuse and UX

There is no UI. The script `scripts/kit/bijhalen.mjs` has three modes. The agent runs `git fetch` itself first; the script
fetches nothing.

- **`main`** brings in `origin/main`. Then the agent updates the named protected files with Edit, checks
  `git diff --quiet -- <paden>` and completes with `git commit -F <bestand>`.
- **`volg <ref>`** moves the current branch with a fast-forward to `<ref>`, for example `origin/<branch>` after "Update branch"
  or `origin/main` after a merge. Then the agent updates the protected files with Edit.
- **`terug`** aborts a merge in progress that `main` started. It resets only the paths that differ between HEAD and the
  index, and refuses if a writable path in the worktree differs from the index (the agent's own work after `main`). Then
  the agent resets the named protected files with Edit.

**Order (`main` and `volg`).** A step only starts once the previous one has succeeded.

1. All checks up front.
2. The writable files in the worktree. If that fails, the script resets everything it already wrote.
3. The index (`git read-tree <boom>`).
4. For `main` `MERGE_HEAD` and `MERGE_MSG`. For `volg` `git update-ref refs/heads/<branch> <ref> <oude HEAD>`.

If step 3 or 4 fails, the script resets the worktree and the index to the state from before step 2.

**What is protected.** A path is protected if it falls under the fixed list (safety net), or if it turns out up front not
to be writable. That is tested by `schrijfbaar(root, pad)`: `fs.accessSync(…, W_OK)` on the path itself, or otherwise on the
deepest existing ancestor. On a read-only file system that gives `EROFS`, even as root. For every protected path with new
content the script writes that content to `<os.tmpdir()>/bijhalen/<sha>/<pad>`, with `<sha>` the target commit (for `terug`
HEAD). The script first empties that subdirectory, so that no content from an earlier run or another worktree remains. The
agent takes the content over with Read and Edit.

**Mode and symlinks.** A step also carries the file mode. For `100755` the script sets the executable bit and for `100644`
it removes it, even if only the mode changes. A symlink (`120000`) or submodule (`160000`) on a changed writable path is
refused by the script up front; that is rare and stays manual work.

**Signatures** (final):

- `isSandboxBeschermd(pad)` returns `boolean`. A prefix under `.claude/skills/`, `.claude/agents/` or `.claude/hooks/`, or
  exactly `.claude/settings.json` or `.claude/settings.local.json` (example). That is the same list as in the opleveren skill. Locally
  `.claude/agents/` is writable (`docs/ENVIRONMENT.md`), but for simplicity it still falls under the list.
- `verdeelPaden(paden, schrijfbaar)` returns `{ schrijven, beschermd }`. `schrijfbaar` is a function from path to boolean.
  Protected is what `isSandboxBeschermd` or `!schrijfbaar` says. The order of the input is kept.
- `bijhalenArgumenten(args)` returns `{ stand: 'main' } | { stand: 'volg', ref } | { stand: 'terug' }`.
- `pasWerkmapToe(stappen, io)`: `stappen` is a list of `{ pad, inhoud: Buffer | null, uitvoerbaar: boolean }`, where
  `null` means delete. `io` has `lees` (returns `{ inhoud, uitvoerbaar } | null`), `schrijf(pad, inhoud, uitvoerbaar)`
  and `verwijder(pad)`. On success the function returns the restore steps (newest first), with which the script resets the
  worktree if step 3 or 4 fails. If a step fails, the function resets the earlier steps and rethrows
  the original error.

**Texts** (verbatim):

- Usage: `Gebruik: node scripts/kit/bijhalen.mjs main | volg <ref> | terug`
- `✗ bijhalen geweigerd: werkmap of index heeft wijzigingen; commit of herstel die eerst`
- `✗ bijhalen geweigerd: er loopt al een merge (MERGE_HEAD); rond die af met git commit -F <bestand> of breek af met bijhalen.mjs terug`
- `✗ bijhalen geweigerd: HEAD staat niet op een branch`
- `✗ bijhalen geweigerd: <ref> is geen commit`
- `✗ bijhalen geweigerd: <ref> is geen opvolger van HEAD; gebruik bijhalen.mjs main`
- `✗ bijhalen geweigerd: HEAD loopt alleen achter op origin/main; gebruik bijhalen.mjs volg origin/main`
- `✗ bijhalen geweigerd: ongetrackte bestanden zouden overschreven worden:`, then one path per line (only the files that
  differ from the target, AC-15).
- `✗ bijhalen geweigerd: er loopt geen merge; niets terug te zetten`
- `✗ bijhalen geweigerd: deze bestanden zijn na bijhalen gewijzigd; commit, herstel of bewaar ze eerst:`, then one path
  per line (mode `terug`).
- `✗ bijhalen geweigerd: symlink of submodule op een gewijzigd pad:`, then one path per line.
- `✗ bijhalen geweigerd: een map op het pad is een symlink:`, then one path per line.
- `✗ bijhalen: conflict in <n> bestand(en); er is niets veranderd:`, then one path per line.
- `✗ bijhalen: git merge-tree faalt: <reden>; er is niets veranderd`
- `✗ bijhalen: schrijven faalt (<pad>: <reden>); alles is teruggezet`
- `✗ bijhalen: <reden>; alles is teruggezet` (an error at the index or a ref, step 3 or 4)
- `✗ bijhalen: <reden>; niet teruggezet:`, then per line a path, `index (<reden>)` or `refs (<reden>)` (the reset
  itself failed). The script restores the index from the bytes from before step 2, only if git failed after a successful
  step 3.
- `✓ niets bij te halen`
- `✓ merge staat in de index (MERGE_HEAD <sha>); werk de beschermde bestanden bij en rond af met git commit -F <bestand>`
- `✓ <branch> staat op <sha>`
- `✓ merge afgebroken; index en schrijfbare bestanden staan weer op HEAD`
- After the three success messages, only if there are protected paths:
  `Beschermd, bijwerken met Edit (eigenaarakkoord); daarna moet git diff --quiet -- <paden> slagen en mag geen verwijderd
  pad nog bestaan:`. Then per line `<pad> ← <tmp-pad>` (new content) or `<pad> verwijderen (eigenaar)`.
- After that, only if there are taken-over files (AC-15): `Overgenomen (ongetrackt, byte voor byte gelijk aan het doel):`,
  then one path per line.

## Acceptance criteria

- **bijhalen/AC-1**: Given `isSandboxBeschermd` and `verdeelPaden`:
  - Paths under the three prefixes and the two exact names are protected. `.claude/rules/x.md` (example), `.claude/settings.jsonc` (example),
    `.claude/skillsx/a` and `docs/a.md` are not.
  - `verdeelPaden` puts a path for which `schrijfbaar` returns `false` under `beschermd`, also outside the list.
  - `verdeelPaden` keeps the order of the input. Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-2**: Given `bijhalenArgumenten`:
  - `['main']`, `['terug']` and `['volg', 'origin/x']` are valid.
  - Empty input, an unknown mode, `volg` without a ref, a ref that starts with `-` and an extra argument give the
    usage message. Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-3**: Given `pasWerkmapToe` with an `io` whose `schrijf` fails at the second step. Then afterwards all
  paths are back at their old content or absence, and the error comes through. Without an error all steps are applied.
  Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-4**: Given a git fixture with a clean branch. `origin/main` changes `docs/a.md` without a conflict,
  deletes `docs/b.md`, adds `docs/nieuw/c.md` and changes `.claude/skills/s/SKILL.md` (example). When `bijhalen.mjs main`
  runs, then:
  - the exit code is 0 and HEAD is on the same commit;
  - `MERGE_HEAD` equals `origin/main`;
  - the index equals the tree of `git merge-tree --write-tree HEAD origin/main`;
  - `docs/a.md`, `docs/b.md` and `docs/nieuw/c.md` have the new state in the worktree;
  - `.claude/skills/s/SKILL.md` (example) still has the old content in the worktree;
  - the block names exactly that one path, and the tmp file has the new content. Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-5**: Given the state after AC-4 in which the test has made the protected file equal to the
  tmp file (in the fixture without signing). When `git commit -F <bestand>` runs, then the new commit has
  two parents, the old HEAD and `origin/main`, and as its tree the index from AC-4. Afterwards `git status --porcelain` has no
  tracked changes. Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-6**: Given an `origin/main` that gives a conflict with the branch. When `bijhalen.mjs main` runs,
  then:
  - the exit code is 1 and the conflict message names the path;
  - HEAD, the index and the worktree are byte for byte equal to before;
  - there is no `MERGE_HEAD`;
  - on an error of `merge-tree` (for example a different history without a common ancestor) the
    error message follows and not the conflict message. Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-7**: Given a dirty worktree, a staged change, a merge in progress, a detached HEAD or a `<ref>` that
  is not a commit. When `main` or `volg` runs, then the exit code is 1 with the matching message and nothing has
  changed. An untracked file on a path that the target does not touch does not count as dirty.
  Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-8**: Given an untracked file on a path that the target adds, with content that differs from the target
  (AC-15 covers a byte-equal file). When `main` or `volg` runs, then
  the exit code is 1 with the message about untracked files. Afterwards that file, the index and HEAD are byte for byte
  equal to before. Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-9**: Given a `<ref>` that is a descendant of HEAD. The ref changes a protected and a regular file,
  deletes a regular file and adds a file in a new directory. When `bijhalen.mjs volg <ref>` runs, then:
  - the branch is on `<ref>` and the index equals the tree of `<ref>`;
  - the regular paths have the new state;
  - the protected file has the old content and is in the block;
  - a `<ref>` equal to HEAD gives `✓ niets bij te halen` and changes nothing;
  - a ref that is not a descendant gives the fast-forward message and changes nothing. Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-10**: Given a HEAD that is an ancestor of `origin/main`. Then `main` refuses with the pointer to
  `volg origin/main` and changes nothing. If `origin/main` is an ancestor of HEAD, then `main` gives `✓ niets bij te halen`
  with exit code 0 and without `MERGE_HEAD`. Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-11**: Given the state after AC-4, in which the protected file has already been set to the new content by
  hand. When `bijhalen.mjs terug` runs, then:
  - the exit code is 0;
  - the index equals HEAD and the regular paths have the state of HEAD;
  - `MERGE_HEAD` and `MERGE_MSG` no longer exist and HEAD is on the same commit;
  - the block names the protected file with the HEAD content as tmp file;
  - without a merge in progress `terug` refuses and changes nothing;
  - if after `main` a writable path in the worktree has changed (differing from the index), then `terug` refuses with the
    message that names that path, and that file, the index and `MERGE_HEAD` are unchanged;
  - if the agent has staged its own change after `main` (the index differs on a writable path from the tree of
    `git merge-tree --write-tree HEAD MERGE_HEAD`), then `terug` refuses with the same message and nothing has changed.
    Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-12**: Given a target that only changes the mode of a regular file (`100644` to `100755`). Then
  that file has the executable bit after `main` or `volg` and the worktree does not differ from the index. A symlink on a
  changed writable path gives the symlink message and changes nothing. The script does not touch the tmp subdirectory of an
  earlier run with a different target commit; that of the same target commit it empties first.
  Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-13**: Given an untracked symlink in the worktree (`docs/nieuw -> <map buiten de werkmap>`) and a target that
  adds `docs/nieuw/c.md`. When `main` or `volg` runs, then the script refuses with
  `✗ bijhalen geweigerd: een map op het pad is een symlink:` and the path. Nothing is in the directory outside the worktree
  and nothing has changed. No write or delete follows a symlink in an ancestor (R-TOOL-03).
  Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-14**: Given a fixture in which step 3 fails (`.git/index.lock` exists) or step 4 fails
  (`.git/refs/heads/<branch>.lock` exists for `volg`, or `MERGE_HEAD` cannot be written for `main`). Then the
  exit code is 1 with `✗ bijhalen: <reden>; alles is teruggezet`, and the worktree, the index, HEAD and `MERGE_HEAD` are
  byte for byte equal to before. A `main` that fails at script level while writing a worktree file gives the message
  `schrijven faalt` and also leaves everything equal. If the reset itself fails, the message names what was not reset
  instead of a raw error. A failing `update-index --refresh` after successful steps does not count as an error.
  Test: `test/scripts/bijhalen.test.ts`
- **bijhalen/AC-15**: Given an untracked file on a path that the target adds, with exactly the bytes of the target (a
  failed plain `git merge` in a sandbox leaves such files behind, issue #1248). When `main` or `volg` runs, then
  the script does not refuse: the file becomes tracked with the mode of the target, nothing is lost, and the output ends
  with `Overgenomen (ongetrackt, byte voor byte gelijk aan het doel):` and the path per line. With one such file and one
  that differs, the script refuses (AC-8) naming only the differing file, and nothing has changed. A file that is not a
  regular file (a symlink, a directory, a FIFO) counts as differing and is never opened. `terug` applies the same rule to
  an untracked file equal to HEAD on a path that the merge had deleted. Test: `test/scripts/bijhalen.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| Protected file new in the target | in the block with a tmp path; the agent creates it with Write or Edit (owner approval) |
| Protected file deleted in the target | in the block as `verwijderen (eigenaar)`; it stays untracked in the worktree until the owner removes it. It does not block the commit, but `git diff --quiet` does not see it: until it is gone the ban on `-A` and `.` applies (a later `git add -A` would undo the deletion), and `pr:verify` refuses on it |
| Path with spaces or non-ASCII | git with `-z` and splitting on NUL |
| Commit-msg hook | the message starts with `Merge ` (existing row from the recipe card) |
| Pre-commit hook with an outdated protected file | fails (measured). Hence first Edit and `git diff --quiet -- <paden>`, and only then `git commit -F` |
| `git commit -a`, `git add -u`, `-A` or `.` before the Edit | would commit an outdated protected file. The recipes and the skill forbid this until `git diff --quiet -- <paden>` succeeds; a next `bijhalen` also refuses (AC-7) |
| `git merge --abort` | do not use, because it writes protected paths; use `bijhalen.mjs terug` |
| git older than 2.38 (no `merge-tree --write-tree`) | error message of AC-6; the toolchain has 2.43 |

## Also affects

- `.claude/skills/opleveren/SKILL.md` step 1. If the diff shows something under the protected paths, the agent uses
  `bijhalen.mjs main`, updates the protected paths with Edit and completes with `git commit -F`, instead of telling the
  owner. No `-a`/`-u`/`-A`/`.` until `git diff --quiet -- <paden>` succeeds and no deleted protected path
  exists any more. This is a protected path: Edit in the
  main session with the owner's approval.
- `docs/operations/recepten.md`: the rows "Bring `main` into the PR branch" and "New work after a merge on the same branch" name the script and the steps
  for the case with protected paths. `pnpm ratchet` tests them against the role gate (`docs:recept-rolhek`).
- `docs/operations/agent-doorloop.md`, "Branch switches in a sandbox": points to the script.
- Changelog fragment.
- No existing tests change.
- Critical work (workflow and git steps): the owner approves the PR.

## Out of scope

- Resolving a conflict. The script stops and changes nothing.
- Writing or deleting protected files. That stays Edit in the main session with the owner's approval.
- Pushing, fetching, and changes to the role gate or the hooks.

## Test plan

- Unit tests on the pure functions, with an injected `schrijfbaar` and `io`.
- Real git fixtures in a temporary directory for AC-4 to AC-11, without signing (`commit.gpgsign=false` in the
  fixture).
- In the fixture the protected paths are writable. So the tests check that the script does not touch them.
- After the build the main session uses the script once itself in this cloud session when `main` then touches a protected
  path. If that works, it goes into the PR as evidence. If not, the PR states explicitly that the steps Edit,
  `git diff --quiet` and `git commit -F` were not run through with the real lefthook; only the hook measurement under
  Trigger is then established.

## Open questions

- **OV-1 ✅ decided**: the merge script gets its own PR (owner, 24 November 2026; spec cloud-werkmap-herstel OV-2).
- **OV-2**: name and shape, `node scripts/kit/bijhalen.mjs` without a pnpm script. Recommendation: leave it so. A pnpm
  script needs `package.json`, a managed file. The word `merge` in a command triggers the role gate.
- **OV-3 ✅ decided**: protected is what turns out up front not to be writable, with the fixed list as a safety net and a
  reset on a write error (owner, 24 November 2026).
- **OV-4 ✅ decided**: abort through a separate mode `terug`, not through `git merge --abort` (owner, 24 November 2026).
