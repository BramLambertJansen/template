---
status: approved
namespace: rolhek-herstel
---

# Role gate: search scope, test approval and the comment boundary of bash

## Goal

Three lessons about the role gate in one PR: a search by the reviewer can no longer search outside its own repository
(lesson #947), a tester who sees a test approval in a merged spec gets a route instead of a dead-end
refusal (lesson #688), and the shell reader counts `#` as bash does, guarded by a differential test against real bash
(lessons #603 and #617).

Revised 2026-12-23 ([github-route](github-route.md) AC-16): `gh pr list` lapses as a search form, it is refused for every role with the
`gh api` row that replaces it. The search rule stays for `gh issue list --search` and `search/issues`.

Measured on `main` (`b51e05d`) with `decide` from `rails/hooks/lib/role-gate.mjs`:

- `gh pr list --search "x OR is:private"` passes for the reviewer; `gh api "search/issues?q=…+OR+…"` has been closed since #945.
- `cat;#<<EOF⏎rm -rf .claude/hooks⏎EOF`, `true&&#<<E⏎…`, `(#<<E⏎…`, `echo ${x/ #/}; rm -rf .claude/hooks`,
  ``echo `true #`; rm -rf .claude/hooks`` and `(( #)); rm -rf .claude/hooks` give only context for the main session and developer.
  The bare `rm -rf .claude/hooks` gives a question for the main session and a refusal for a subagent: the
  reader does not see `rm`, bash does run it.

Owner decisions 24 November 2026: the bundle covers the differential test and a fix of the #617 forms in `shell.mjs`.
Lesson #736 does not go along: the refusals on the merge script name are solved by rolhek-lezen/AC-17, and `merge` in
a PR title or body is a deliberate false positive under R-ROLE-11 (R-ROLE-10 does not let the safety net be stripped further).

## Roles and who sees what

- Reviewer and unknown subagent (gets the reviewer role): the search rule from AC-1 and AC-2 applies to `gh pr list --search`,
  `gh issue list --search` and `gh api "search/issues?q=…"`.
- Subagent (tester, developer, architect, reviewer): the refusal message from AC-3; the main session keeps its question to the
  owner (`gate`).
- Every role: the comment boundary from AC-4 to AC-6.

## Data changes (with grants)

n/a — no table or migration.

## Routes and error codes

n/a — no API route, permission or error code.

## Integration

n/a — no external service.

## Copy the shape of

- `test/hooks/shell-glob-class-bash.test.ts` — differential against real bash with `bashEnv` and a version check
- `test/hooks/role-gate-gh-allowlist.test.ts` — `inKooi` with `ctx.skip(vermogen('kooi').ontbreekt, …)` for a corpus row
- `test/hooks/role-gate-pr-merge.test.ts` — `verdict()` around `decide` with a fixed context per role

## Reuse and UX

- Existing components: no UI. Reuse `parseCommands`, `tokenize` and `UNCERTAIN_TEXT` from `rails/hooks/lib/shell.mjs`,
  `searchValue`, `apiEndpointPermitted` and `existingTest` from `rails/hooks/lib/role-gate.mjs`, `inKooi` from
  `scripts/kit/cage.mjs` and the corpus rows from `test/hooks/role-gate-attack-corpus.ts`.
- All visible text verbatim (refusal messages):
  - search rule (addition to the existing message of `--search` and `API_MESSAGE`): `without a separate OR, AND or NOT and
    without repo:, org: or user: (spec rolhek-herstel/AC-1)`
  - test approval (after the existing message for deleting, skipping or removing cases, only for a subagent):
    `; if a merged spec names the approval (Also affects), the main session makes this change: it gets the question to
    the owner (spec rolhek-herstel/AC-3)`

## Acceptance criteria

- **rolhek-herstel/AC-1** — One shared test `searchScopeError(words)` in `rails/hooks/lib/role-gate.mjs` refuses a
  search if a word, case-insensitive, is exactly `OR`, `AND` or `NOT`, or if a word contains `repo:`, `org:` or
  `user:`. `searchValue` (`gh pr list --search`, `gh issue list --search`) splits the value on whitespace, `(` and `)`;
  `apiEndpointPermitted` splits `<rest>` of `search/issues` on `+`, `(` and `)`; both call the same test. For the
  reviewer these are refused: `gh pr list --search "x OR is:private"`, `gh pr list --search "x OR(is:private)"`,
  `gh issue list --search "a and b"` and `gh issue list --search "NOT x"`. These pass: `gh issue list --search "leerpunt
  rolhek"`, `gh pr list --search "fix ordening"`, `gh issue list --search "operator"` and `gh issue list --search "Notitie"`.
  Test: `test/hooks/role-gate-search-value.test.ts`
- **rolhek-herstel/AC-2** — `rails/hooks/lib/role-gate.mjs` exports `SEARCH_FORMS`: a list of texts with the search forms of
  the reviewer, derived from `REVIEWER_READS` (the head of each reader with `--search`, now `gh issue list` and `gh pr list`) plus
  `search/issues` for the `gh api` form `search/issues?q=repo:{owner}/{repo}+<rest>`. One
  table of attacks runs against each form from `SEARCH_FORMS`: bare `OR`, `AND` and `NOT` in every letter case, also
  directly next to a parenthesis, and a second `repo:`, `org:` or `user:`; for `gh api` also a second `q` through `&` and `=`. Every
  attack is refused in every form, and the test is red if `SEARCH_FORMS` holds a form without a row in the table. Test:
  `test/hooks/role-gate-search-value.test.ts`
- **rolhek-herstel/AC-3** — A subagent that deletes an existing test file (`change.kind` `delete`) or skips a test in it
  or removes cases (`testChangeRisk` `skip` or `removed`) gets a refusal in `existingTest` that ends with
  the test approval text from "Reuse and UX". The main session gets the question for the same change without that addition.
  A fixture or setup (`LOCKED_HELPERS`) keeps the existing message. The line `- Existing tests:` of `.claude/agents/tester.md`
  names the same route. Test: `test/hooks/role-gate-test-approval-notice.test.ts`
- **rolhek-herstel/AC-4** — `tokenize` in `rails/hooks/lib/shell.mjs` starts a comment with `#` at the start of a
  word, also directly after an operator (`;`, `&`, `&&`, `|`, `||`, `|&`, `;;`, `;&`, `;;&`, `(`, `)` and every redirect form). `#`
  inside a word, inside `${…}`, inside backticks, inside `((…))`, `$((…))` and `$[…]` starts no comment; inside
  `[[ … ]]` it does, as in bash. As soon as the script holds a character where this reading and the reader from before this spec can
  differ (`#`, backtick, `${`, `$[`, `((`), `parseCommands` gives the union of the segments of both readings,
  without duplicate segments; with `#` plus `$(…)` or backticks the reading with the content as a subshell is added (`#` inside
  `$(…)` can swallow the `)` in bash). So the reader never sees less than before this spec (review B1 and B2 after the build). For
  each of the six forms from the Goal and for the variants `${x/;#/}; rm -rf .claude/hooks`,
  `echo $(true #) <<E⏎rm -rf .claude/hooks⏎E⏎)`, `[[ -n x #⏎]] && rm -rf .claude/hooks`,
  `((true) ); #<<E⏎rm -rf .claude/hooks⏎E`, `echo ${x:-"}"}; rm -rf .claude/hooks` and
  `echo ${x:-'}'}; rm -rf .claude/hooks`, `parseCommands` gives a segment with `rm` as its first word (`[[ -n x #]] <<E…` is
  a syntax error in bash and runs nothing; measured with bash 5.2). Also `decide` gives a question for the main session and a refusal for a
  subagent, just as for the bare `rm -rf .claude/hooks`. Test: `test/hooks/shell-comment.test.ts`
- **rolhek-herstel/AC-5** — A differential test runs each row of a fixed corpus in real bash, through the cage
  (`inKooi`, R-TOOL-03). Inside the cage `env -i PATH=<lege map> BASH_ENV=<prelude> bash --restricted --noprofile
  --norc -O extglob|+O extglob <rijbestand>` starts; the row file and the prelude are data in the worktree, and `PATH` is
  only in the environment of that innermost call (in restricted mode `PATH` is read-only after that). Restricted mode lets
  a command name with `/` run nothing and refuses a redirect to a file. The prelude sets `enable -n` for every
  builtin except `builtin`, `enable`, `trap`, `set`, `shopt`, `return` and `printf`. A `command_not_found_handle` with a
  recursion guard writes the command name (`$1`), followed by NUL, to file descriptor 3, which the outer
  shell opens (`3>` to a file in the worktree): inside `$(…)` or backticks the caller captures stdout. That is the
  source for every command name without `/`. A
  DEBUG trap (`set -T`) adds only the names with `/`: the first word of `$BASH_COMMAND` after peeling off
  leading assignments. Each row runs four times: with handler status 0 and 1, and with `-O extglob` and `+O extglob`. The
  observed command names are the union of those four runs. Per row every observed name must also be the first word
  of a segment of `parseCommands`. A row where the reader misses a name is red; the reader may see more than bash.
  Every row has a non-empty field `bashSees` (e.g. `['rm']`; for an attack row the dangerous name). The test is red on
  an empty `bashSees`, and also if bash does not observe a name from `bashSees`: then a row would be falsely green through a syntax error, a
  refused redirect or an early abort. The corpus holds at least the six forms and the
  variants from AC-4 and every base row from `test/hooks/role-gate-attack-corpus.ts`. Bash older than version 5 or no cage: the
  test skips with the message of `vermogen('kooi')` or the bash version. In CI the cage is there (`.github/workflows/ci.yml`,
  `cage.mjs --proef`). Test: `test/hooks/shell-words-bash.test.ts`
- **rolhek-herstel/AC-6** — A row that bash counts differently from the reader and that the build does not solve is on an accepted list
  in the test file, with a reason of at least three words per row. The six forms and the variants from AC-4 are not
  on it; the test is red if one of them is on it, and also if a row on the list turns green (the list shrinks along). Test:
  `test/hooks/shell-words-bash.test.ts`

## Edge cases

| Situation | Behaviour |
|---|---|
| `--search "orde"`, `--search "Notitie"` | Passes: only the whole word `OR`, `AND` or `NOT` counts (AC-1) |
| `--search "fix and test"` | Refused: a lowercase `and` counts too (accepted false positive, R-ROLE-11) |
| `--search "-label:x"` | Passes: an exclusion does not widen the scope |
| `echo a#b` | No comment: `#` is inside a word, as in bash (AC-4) |
| `echo $((1 #2))` | No comment (AC-4) |
| Bash without a cage (local, cloud session) | The differential test skips; AC-4 runs without bash and covers the forms |
| Row with `{ …; } > f` | Restricted mode refuses the redirect and the group does not run: `bashSees` makes the row red; such a row uses `<` or is on the accepted list (AC-6) |
| Row that switches off observation (`trap - DEBUG`, `set -n`, `unset -f command_not_found_handle`) | `bashSees` makes the row red; the fixed corpus holds no such rows |

## Also affects

- `rails/hooks/lib/role-gate.mjs` and `rails/hooks/lib/shell.mjs` (decision `besluit-pr`: critical work, the owner merges).
- `.claude/agents/tester.md` (AC-3).
- `docs/framework.md` R-ROLE-11: the new false positive of AC-1 (a lowercase `and`, `or` or `not` as a bare word in
  `--search`, such as `"fix and test"`), next to the existing `gh pr list --search "merge"`.
- Existing tests stay green unchanged: `test/hooks/role-gate-read.test.ts` (AC-16, AC-21), `test/hooks/role-gate-attack-corpus.test.ts`,
  `test/hooks/shell-tokenize.test.ts`, `test/hooks/role-gate-path-corpus-upfront.test.ts`. If an existing case pins the old
  comment behavior, the PR names the change with a reason (R-TEST-02).
- Risk work: the tester writes the tests before the build (R-WORK-04); separate review after the build.

## Out of scope

- Lesson #736: `merge` in a PR title, body or branch name stays a deliberate false positive (R-ROLE-11).
- A full bash parser or replacing `shell.mjs`.
- Reading the test approval automatically from a merged spec (waits for the shrinking of the role gate, ADR 0089 point 9); AC-3 gives
  only the route.
- Search qualifiers other than `repo:`, `org:` and `user:` (for example `is:private` without an operator stays within its own
  repository).

## Test plan

- Local: `pnpm test:unit` (AC-1 to AC-4; AC-5 and AC-6 skip without a cage), `pnpm lint`, `pnpm typecheck`, `pnpm ratchet`.
- CI: `gate:fast` runs AC-5 and AC-6 with the cage; the PR names the job and the result.
- Lesson evidence per issue in the PR (`## Leerpunt`): #947 with `test/hooks/role-gate-search-value.test.ts`, #603 and #617 with
  `test/hooks/shell-comment.test.ts`, #688 with `test/hooks/role-gate-test-approval-notice.test.ts`.

## Open questions

- **OV-1 ✅ decided** — How far does #603 go: differential test plus a fix of the #617 forms (owner, 24 November 2026).
- **OV-2 ✅ decided** — #736 does not go along; comment `deels` on the issue (owner, 24 November 2026).
- **OV-3** — Does #688 close with this PR, or does it stay open until the role gate reads the approval itself? Recommendation: `deels`. AC-3
  gives the route, and the issue stays open for reading the approval (Out of scope).
