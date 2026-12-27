# 94: One shared core for the two guards

**What to build:** the role gate of the kit and the guard of an app judge the hard core with the same code, so a repair is made once and neither
falls behind the other. Each keeps its own file and its own rules.

**Blocked by:** nothing for piece 1. Any other open PR on a guard lands first

**Lands:** the owner, every piece (`rails/hooks/**`, `starter/hooks/**`). Risk work: a separate tester

**Status:** cut in five pieces (agreed by the owner on 27 December 2026, D54), each its own PR, all ultra, each with its own plan card and yes:

1. Both guards refuse the same list of forbidden commands. Open
2. Both guards read a command with the same reader. Blocked by 1
3. The rules for git and GitHub exist once. Blocked by 2
4. The rules for secrets and for writing outside the worktree exist once. Blocked by 2
5. Kit rules that protect nothing go. Blocked by 3 and 4, and by the owner's yes per rule

After each piece both guards work, so the work can stop there.

**Source:** P9, D23, D54, §9 candidate 13; the known gaps in the role gate on `docs/roadmap.md`; `../guard-test-strength.md`; idea 4 of `../external-sweep-2026-12-25.md`

**Holds for every piece**

- [ ] Every existing test of both guards stays green; a row goes only as `framework-refactor.md` §3 says
- [ ] A throwaway script gives the old and the new guard the same commands and prints every different verdict. A looser verdict is a stop. Being equal is not
      being right, so the reader is also compared with what bash really does, in the cage

**Piece 1**

- [ ] One list of commands of the hard core (secrets, push to `main`, skipping hooks, writes outside the worktree, unreadable commands), and one test that gives
      each to both guards. Where the two differ today, the stricter verdict holds
- [ ] A command that one profile leaves to another layer on purpose (the sandbox, the permission list) stands in the list with that reason
- [ ] A command that is allowed in daily work stays allowed in both

**Piece 2**

- [ ] One reader follows quotes, substitutions, here-documents and launchers for both guards, and refuses what it cannot follow. A profile may refuse more: an
      app refuses every substitution, the kit judges the command inside it
- [ ] The starter ships the shared files, and everything of an app that names the guard file knows them too: the kit classes, the update, and the questions about changed hook files
- [ ] The kit still runs its guard as it is on `main` of the remote

**Pieces 3 and 4**

- [ ] Each shared rule stands in one place, and both guards call it. What differs per profile is a setting, not a copy
- [ ] A test shows that the app profile refuses what the kit profile allows

**Piece 5**

- [ ] Per kit rule: what it stopped in real work, what else protects against the same, and a proposal. The owner decides per rule
- [ ] A test proves that the protection holds without the rule

**Not known yet:** which kit rules can go (piece 5). The refusals per rule in the retros of merged PRs have to show it.

**Left out:** one guard file for both; a wider role check in the app (its own row in "Planned, no ticket yet"); a change to the permission lists.
