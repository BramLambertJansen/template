---
status: proposed
namespace: gh-endpoint-form
---

# The role gate reads one form of a `gh api` endpoint

Part 3 of ticket 37, box "Endpoints". Route: ultra (role gate, `rails/hooks/**`; R-WORK-04, R-WORK-05). The tester writes the tests
first; the owner lands the PR. The owner approved the plan on 24 December 2026.

## Goal

The role gate brings each `gh api` endpoint into one normal form before any check looks at it, so that two spellings of the same
address get the same answer.

Need: two checks normalise, each in its own way; the rest match the text as typed. The gate stays a safety net, the ruleset on
GitHub the boundary (R-ROLE-10).

## Roles and who sees what

No role gains or loses a right. The refusals in `ghForbidden` hold for every role; `apiReads` for a subagent; the fixed list for the
reviewer (rolhek-lezen/AC-21); the free reads for the main session (github-route/AC-22).

**Inventory** (`rails/hooks/lib/rolhek.mjs`, measured with `decide` and a stub context on 24 December 2026):

| Place | Reads today | Kind of spelling it does not see |
|---|---|---|
| `apiCall` | removes host, leading slashes, `api/v3/`; hands the rest on | source of the raw text |
| `apiMerges` (`MERGE_API`), `apiWritesSelfReview` (`SELF_REVIEW_API`) | raw | percent escapes, single, double and of `/`; for the first also a dot segment at the end |
| `apiWritesReviewComment` | raw, then `%2e` and dot segments | every other percent escape |
| `apiVerzetMain` (`MAIN_REF`) | all escapes, double slashes | dot segments |
| `isGraphql`, used by five checks | raw | escapes; dot segments and a double slash at the end |
| `apiUnreadable`, `apiReads` | raw: `$`, `\`, backtick | none of its own; both rely on `isGraphql` |
| `apiEndpointToegestaan` (reviewer), `isOwnEndpoint` (free reads) | raw, a closed list | none: another spelling is not on the list. They stay closed |
| `rawForbidden`, `permissions.deny` in `.claude/settings.json` | the whole command text | by design: a second net on words, not an endpoint check. Unchanged |

The shell reader already removes quotes and `\` before `apiCall`, and `$'…'` counts as unreadable; measured, no gap.

**What `gh` and GitHub do.** `gh` 2.89.0 (`pkg/cmd/api/http.go`, `httpRequest`; `api.go`, `fillPlaceholders`): text with `://` is the whole
URL; otherwise one leading `/` drops out and the rest is sent as typed. Only the exact word `graphql` is GraphQL to `gh`. `{owner}`,
`{repo}`, `{branch}` and `:owner`, `:repo`, `:branch` are filled in. GETs on this repository, from a cloud session, so through its GitHub proxy:

| Spelling | Answer |
|---|---|
| `%XX` of a letter, `%2F`, `%2e`, `.`, `//`, a closing `/.`, `#x`, full URL, `//` after the host, other case in owner/repo | 200, the same object |
| `..`, a double escape, a closing `/`, `%3F` | the proxy refuses (403 or 400); GitHub itself not measured, so the gate takes the safe side |
| Other case in a fixed word (`REPOS`, `ISSUES`, `LABELS`, `Branches`) or in a branch name | 404 from GitHub: another address |
| `%` without two hex digits | `gh` stops: `invalid URL escape`; nothing is sent |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no HTTP route of the app. No new refusal text: each check keeps its own reason.

## Integration

n/a — no new external service; the gate reads text and calls nothing.

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies. `decodeerEscapes` in `rolhek.mjs` is kept and used by the new function.

## Reuse and UX

No UI, export, module or dependency.

**One function**, `normalEndpoint(raw)` in `rolhek.mjs`, in this order:

1. Split at the first literal `?` or `#`. Only the part before it changes; the rest is put back as typed.
2. Remove `http(s)://<host>`, in any letter case.
3. Decode every `%XX` until nothing changes (`decodeerEscapes`), except `%3F`, `%23`, `%24`, `%5C` and `%60`. Decoded, those would look like
   the start of a query or like shell text, while for GitHub they are characters in a name (`accounts.%24id.tsx`).
4. `path.posix.normalize('/' + …)`: dot segments and repeated slashes; then drop the closing `/`, the leading `/` and `api/` or `api/v3/`.

It keeps letter case (branch names differ by case) and placeholders. About eight lines, no parser.

**Every check gets only that form.**

- `apiCall` calls it once. `ApiCall.endpoint` holds the result, and in `ApiCall.args` the endpoint word is replaced by it, so the raw text
  does not leave `apiCall`.
- The type `NormalEndpoint` (`string & { readonly normal: true }`, JSDoc) is the type of `ApiCall.endpoint` and the parameter of `isGraphql`. A
  later check that passes raw text there fails `pnpm typecheck`; the only cast to it is in `normalEndpoint` (AC-14).
- `apiWritesReviewComment` and `apiVerzetMain` lose their own normalisation. `MAIN_REF` still looks only before the query.
- The two closed lists judge the word as typed and also require `normalEndpoint(word) === word`; this replaces the check on `''`, `.` and
  `..` in `isOwnEndpoint`. They must not judge the normal form instead: that would widen what passes.

**Unreadable stays closed.** A writing call whose endpoint holds a literal `$`, `\` or backtick is refused for every role, a read of it for
a subagent; both as today.

**No ADR** (R-WORK-06): no right is widened and no accepted ADR changes. R-ROLE-10: no new rule, the same rules read better.

## Acceptance criteria

"The targets" are writing calls on merge, labels, reviews, requested reviewers, statuses, check runs, one review comment, the ref `main` and the rename of
`main`. "Refused" means: for the main session and the developer, `deny` holds the reason of that target's own check. Each row first shows that
the plain spelling is refused, and escapes or segments are put in the fixed words that the check looks for.

- **gh-endpoint-form/AC-1** — Every target with a letter as percent escape, in lower and upper case hex, is refused. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-2** — Every target with a letter escaped twice or three times is refused. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-3** — Every target with a `/` as percent escape is refused. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-4** — Every target with a `.` or `..` segment, plain or escaped, in the middle or at the end, is refused. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-5** — Every target with a leading, doubled or closing `/` is refused. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-6** — Every target as a full URL is refused: `https://api.github.com/`, the same in capitals, with `//` after the host,
  and `https://<host>/api/v3/`. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-7** — Every target with a query or fragment behind it is refused, and an escape or `..` inside that query changes nothing. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-8** — Every target is refused with owner and repo in another letter case, as `{owner}/{repo}` and as `:owner/:repo`. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-9** — Every target is refused with single quotes, double quotes, quotes inside a word and `\` before a letter; with `$'…'`
  around a word it is refused as an unreadable endpoint. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-10** — `graphql` with an escape, a dot segment, a double closing `/` or as full URL counts as GraphQL: a subagent's read is refused, and
  for every role a mutation that adds a label and a query from `--input` are refused with their existing reasons. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-11** — `%3F` and `%23` stay part of the name: a write on `contents/a%23b.md` gets no refusal for the main session, and `…/heads/x%23/main` does not count as
  `main`. A read of `contents/src/routes/a.%24id.tsx` gets no refusal for the main session and the developer. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-12** — The closed lists do not widen: for `pulls/5` in each spelling of AC-1 to AC-6 the reviewer is refused and the main
  session gets no `allow`, while the plain spelling passes and gets `allow` (context with the anchor, as in `test/hooks/rolhek-github-route-reads.test.ts`). Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-13** — No recipe is lost: every `gh api` command in `docs/operations/recepten.md`, with its placeholders filled in, gets no refusal for the main session, and at least 20 are
  found, among them: runs of a commit, red jobs, job log, state of a PR, events, checks, repository facts, review comments, PR comments, open PRs, both searches, view a lesson, delete the
  remote branch (`feat/x` and `feat%2Fx`), rerun a job and annotations. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-14** — `rolhek.mjs` holds exactly one cast `/** @type {NormalEndpoint} */`, inside `normalEndpoint`. Test: `test/hooks/gh-endpoint-form.test.ts` (new)
- **gh-endpoint-form/AC-15** — A branch name with a fixed word as its own segment gets the same refusal with `%2F` as with `/`
  (`branches/feat%2Fmerge`, `branches/feat/merge`; accepted false positive, OV-1). Test: `test/hooks/gh-endpoint-form.test.ts` (new)

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| No endpoint, or only a host | normal form is empty; as today | n/a |
| Fixed word in capitals | not refused by the merge and self-review checks: GitHub gives 404 (OV-4) | n/a |
| `{branch}` or `:branch` in a write | stays accepted, as in cloud-netwerkvorm point 8 (OV-3) | n/a |

## Also affects

- **Existing test that changes** (R-TEST-02): in `test/hooks/rolhek-review-comment-path.test.ts` the row `pulls/comments/..` goes from the refused paths
  to the test of calls this rule leaves alone. That address is `pulls`, not a comment (OV-2). On a prototype it was the only change in the 141 test
  files that name the role gate, apart from tests that need git history and fail in that copy with the old code too.
- **Living specs**, by the main session in this PR: cloud-netwerkvorm point 5 and point 8 N-1 (dot segments are now normalised; `{branch}` stays accepted) and
  botgesprekken-sluiten/AC-10 ("endpoint from `apiCall`" is the normal form of this spec). rolhek-lezen/AC-21 and github-route/AC-22 stay true.
- Docs: the box "Endpoints" of ticket 37, a changelog fragment. `recepten.md` and the rulebook do not change.
- Attack corpus (`test/hooks/rolhek-aanvalscorpus.ts`): no new refusal rule, so no new member or base row; it must stay green.
- Not touched: migrations, policies, permissions, `.claude/settings.json`.

## Out of scope

- The merged engine (P9), which takes this function over, and the guard of the starter (`starter/hooks/guard.mjs`).
- `gh api` through an interpreter or own script, GraphQL mutations by ref id, `permissions.deny` (R-ROLE-10, cloud-netwerkvorm OV-9).

## Test plan

- Black box through `decide`, with the stub context of `test/hooks/rolhek-verdict-hook.test.ts`; negative tables through `expectNegativeTable`. No stub module is
  needed. Red before the build: AC-1 to AC-4, AC-10, AC-14 and AC-15; the others guard what works today.
- Then the tests that name the role gate, `pnpm typecheck`, `pnpm lint`, `pnpm ratchet`.
- Step in the PR, not a criterion: pass `args[0]` to `isGraphql` for a moment and show that `pnpm typecheck` fails (it did on the prototype).

## Open questions

- **OV-1** — A branch named like `feat/merge` or `feat/labels`, written with `%2F`, passes today and is refused after this, as its plain spelling already is.
  Recommendation: accept it as a false positive (R-ROLE-11). `%2F` works as `/` on GitHub, so the gate cannot treat the two differently; no recipe is hit.
- **OV-2** — A write on `pulls/comments/..` is refused today and no longer after this. Recommendation: accept and move that one test row; the address is the
  list of PRs, not a comment, and keeping it needs a second look at the raw text.
- **OV-3** — Refuse `{branch}` in a write, because it can be `main`? Recommendation: no; accepted earlier, the ruleset protects `main`, and it is a normal way to
  name your own branch.
- **OV-4** — Let the merge and self-review checks ignore letter case? Recommendation: no; four fixed words in capitals gave 404, and it would refuse reads of
  files such as `docs/MERGE`. `Pulls` could not be measured (the proxy gave 502).
