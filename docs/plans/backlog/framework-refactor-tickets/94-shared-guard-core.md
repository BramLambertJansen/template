# 94: One shared core for the two guards

**What to build:** the role gate of the kit and the guard of an app judge the hard core with the same code, so a repair is made once and neither
falls behind the other. Each keeps its own file and its own rules.

**Blocked by:** nothing for piece 1. Any other open PR on a guard lands first

**Lands:** the owner, every piece (`rails/hooks/**`, `starter/hooks/**`). Risk work: a separate tester

**Status:** cut in five pieces (agreed by the owner on 27 December 2026, D54), each its own PR, all ultra, each with its own plan card and yes:

1. Both guards refuse the same list of forbidden commands, in two PRs (agreed by the owner on 27 December 2026): the list and the rules on git, then package
   launchers (`pnpm`, `npx`, `mise`). Both are on `main` (#1860, #1863)
2. Both guards read a command with the same reader, in two PRs: 2a, the kit reads a command that a shell gets as text (spec `guard-text-commands`, on `main`: #1867), then 2b, the one reader. Blocked by 1
3. The rules for git and GitHub exist once. Blocked by 2 and 4: piece 4 lands first (agreed by the owner on 27 December 2026)
4. The rules for secrets and for writing outside the worktree exist once. Blocked by 2
5. Kit rules that protect nothing go. Blocked by 3, and by the owner's yes per rule

After each piece both guards work, so the work can stop there.

**Source:** P9, D23, D54, §4 stage G and §9 candidate 13 of `../framework-refactor.md`; the known gaps in the role gate (`docs/operations/gate-limits.md`, "Known gaps in the role gate"); `../guard-test-strength.md`; idea 4 of `../external-sweep-2026-12-25.md`

**Holds for every piece**

- [ ] Every existing test of both guards stays green; a row goes only as `framework-refactor.md` §3 says
- [ ] Landing a PR gives no prompt in an app (§4, stage G); the landing floor it needs is there (ticket 56)
- [ ] A throwaway script gives the old and the new guard the same commands and prints every different verdict. A looser verdict is a stop. Being equal is not
      being right, so the reader is also compared with what bash really does, in the cage

**Piece 1**

- [x] One list of commands of the hard core (push to `main`, skipping hooks, writes into `.git/`, another repository or worktree; secrets and writes outside the worktree wait for piece 4), and one test that gives
      each to both guards. First sort where the two differ: a difference that a profile makes on purpose, that an existing test expects, or that is left to another
      layer (the sandbox, the permission list) stays. A difference on purpose stands in the list with its reason; what waits for another layer or a later piece
      is kept apart. For every other difference the stricter verdict holds (spec `guard-hard-core`)
- [x] The spec names the differences that stay, and the owner sees them before the push (27 December 2026)
- [x] A command behind a package launcher gets the verdict of that command (spec `guard-package-launchers`)
- [x] A command that is allowed in daily work stays allowed in both (`test/hooks/guard-hard-core.test.ts`, AC-4 and AC-5)

**Piece 2a**

- [x] The kit gives a command that a shell gets as text the verdict of that command, also when such texts are nested, and nothing gets looser (spec `guard-text-commands`)

**Piece 2b**

- [x] One reader follows quotes, substitutions and here-documents for both guards, and refuses what it cannot follow. A profile may refuse more: an
      app refuses every substitution, the kit judges the command inside it (spec `guard-one-reader`; launchers moved to piece 3, agreed by the owner on 27 December 2026)
- [x] The starter ships the shared files, and everything of an app that names the guard file knows them too: the kit classes, the update, and the questions about changed hook files
- [x] The kit still runs its guard as it is on `main` of the remote (`test/rails/guard-imports.test.ts`)

**Pieces 3 and 4**

- [ ] Each known gap of the role gate (`docs/operations/gate-limits.md`, "Known gaps in the role gate") that a shared rule touches is weighed for both profiles: refuse, ask or leave, with a test
- [ ] Piece 3: both guards find the command behind a launcher (`timeout`, `env`, `npx`) with the same code
- [ ] Each shared rule stands in one place, and both guards call it. What differs per profile is a setting, not a copy
- [ ] A test shows that the app profile refuses what the kit profile allows

**Piece 5**

- [ ] Per kit rule: what it stopped in real work, what else protects against the same, and a proposal. The owner decides per rule
- [ ] A test proves that the protection holds without the rule

**Not known yet:** which kit rules can go (piece 5). The refusals per rule in the retros of merged PRs have to show it.

**Left out:** one guard file for both; a wider role check in the app (its own row in "Planned, no ticket yet"); a change to the permission lists.
