---
status: approved
namespace: gh-endpoint-form
---

# The role gate reads one form of a `gh api` endpoint

Part 3 of ticket 37, box "Endpoints". Route: ultra (role gate, `rails/hooks/**`; R-WORK-04, R-WORK-05). The tester writes the tests
first; the owner lands the PR. The owner approved the plan on 24 December 2026.

## Goal

The role gate brings each `gh api` endpoint into one normal form before any check looks at it, so that two spellings of the same
address get the same answer.

Need: two checks normalise, each in its own way; the rest match the text as typed. The gate stays a safety net (R-ROLE-10).

## Roles and who sees what

`ghForbidden` holds for every role, `apiReads` for a subagent, the fixed list for the reviewer (rolhek-lezen/AC-21), the free reads for the
main session (github-route/AC-22). No role gains a right.

**Inventory** (`rails/hooks/lib/rolhek.mjs`, measured with `decide`):

| Place | Reads today | Kind of spelling it does not see |
|---|---|---|
| `apiCall` | removes host, leading slashes, `api/v3/`; hands the rest on | hands on raw text |
| `apiMerges` (`MERGE_API`), `apiWritesSelfReview` (`SELF_REVIEW_API`) | raw | percent escapes, single, double and of `/`; the first also a closing dot segment |
| `apiWritesReviewComment` | raw, then `%2e` and dot segments | every other percent escape |
| `apiVerzetMain` (`MAIN_REF`) | all escapes, double slashes | dot segments |
| `isGraphql`, used by five checks | raw | escapes, dot segments, a double closing slash |
| `apiUnreadable`, `apiReads` | raw: `$`, `\`, backtick | dot segments |
| `apiEndpointToegestaan` (reviewer), `isOwnEndpoint` (free reads) | raw, a closed list | none: another spelling is not on the list |
| `rawForbidden`, `subagentTokens` (curl and wget), `permissions.deny` in `.claude/settings.json` | the whole command text | nets on words, not endpoint checks. Unchanged |

The shell reader removes quotes and `\` before `apiCall`; `$'…'` counts as unreadable. No gap.

**What `gh` and GitHub do.** `gh` 2.89.0 (`pkg/cmd/api/http.go`, `api.go`): text with `://` is the whole URL; otherwise one leading `/` drops out and the
rest is sent as typed. Only the exact word `graphql` is GraphQL. `{owner}`, `{repo}`, `{branch}` and the `:` forms are filled in. GETs on this
repository, through the GitHub proxy of a cloud session:

| Spelling | Answer |
|---|---|
| `%XX` of a letter, `%2F`, `%2e`, `.`, `//`, a closing `/.`, `#x`, full URL, `//` after the host, other case in owner/repo | 200, the same object |
| `..`, a double escape, a closing `/`, `%3F` | the proxy refuses (403 or 400); GitHub itself not measured |
| an escaped space at the end (`merge%20`, `main%20`) | 404: another name, so the checks need not drop it |
| an escaped line break at the end (`%0A`), `graphql%20` | the proxy refuses (403); GitHub itself not measured |
| Other case in a fixed word (`ISSUES`, `Branches`) or a branch name | 404 from GitHub: another address |
| `%` without two hex digits | `gh` stops, nothing is sent |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no HTTP route of the app. No new refusal text.

## Integration

n/a — no external service; the gate only reads text.

## Copy the shape of

n/a — no app code, so no path from `docs/gouden-pad.md` applies.

## Reuse and UX

No UI, no dependency.

**One function**, `normalEndpoint(raw)` in `rolhek.mjs`, in this order:

1. Split at the first literal `?` or `#`. Only the part before it changes; the rest is put back as typed.
2. Remove `http(s)://<host>`, in any letter case.
3. Decode every `%XX` until nothing changes (`decodeerEscapes`), except `%3F` and `%23` in either letter case: decoded, those would look like
   the start of a query, while for GitHub they are characters in a name.
4. `path.posix.normalize('/' + …)`: dot segments and repeated slashes; then drop the closing `/`, the leading `/` and `api/` or `api/v3/`.

It keeps letter case and placeholders.

**Every check gets only that form.**

- `apiCall` calls it once. `ApiCall.endpoint` holds the result; in `ApiCall.args` the word at the endpoint's position (not every word with the
  same text) is replaced by it.
- The type `NormalEndpoint` (`string & { readonly normal: true }`, JSDoc) stops raw text in `isGraphql` and `ApiCall.endpoint` at `pnpm typecheck` (one
  cast, AC-14). A check with its own pattern on other words is not stopped; AC-1 to AC-10 guard that.
- `apiWritesReviewComment` and `apiVerzetMain` lose their own normalisation. `MAIN_REF` still looks only before the query.
- The two closed lists judge the word as typed and also require `normalEndpoint(word) === word`; this replaces the check on `''`, `.` and
  `..` in `isOwnEndpoint`. The normal form would widen what passes.

**Unreadable is judged on the typed word**, in `apiCall`, before normalising; only the boolean `ApiCall.unreadable` goes on. Unreadable is an endpoint with:

- a literal `$`, `\` or backtick anywhere, also in the query, as today. An escape such as `%24` is a
  character in a name (`accounts.%24id.tsx`) and does not count;
- in the path (before the query), after decoding, a `..` segment anywhere or a closing `.` segment (also with `/` behind it). New: GitHub's handling of `..` is not
  measured. A `.` in the middle is only normalised.

A writing call to it is refused for every role with the existing reason, next to that of the target's own check; a subagent's read too. A read by the
main session passes as today.

**What is refused today stays refused**, with two harmless exceptions. A fixed word as the very first segment after a `.` (`./labels`, no
`repos/…`) gets the answer of its plain form; it is no address to write to. And an escape refused today while the plain form of the address passes gets
the plain form's answer (`pulls/comments/1%2Freactions`). 120,000 generated calls, old code against prototype, gave the second only, 200,000 of the reviewer both.

**Decided** in the spec review; the owner's merge confirms it.

- OV-1: a branch named like `feat/merge`, written with `%2F`, is refused as its plain spelling is today, also in a read such as `contents/x%2Fmerge`.
  Accepted false positive (R-ROLE-11): GitHub reads `%2F` as `/`.
- OV-2: lapsed, see AC-17.
- OV-3: `{branch}` in a write stays accepted; the ruleset protects `main`. With `..` it is unreadable.
- OV-4: the merge and self-review checks stay case-sensitive. Capitals gave 404 (`Pulls` not measurable); ignoring case would refuse a read of `docs/MERGE`.

**No ADR** (R-WORK-06): no right is widened, no accepted ADR changes. R-ROLE-10: no rule per program.

## Acceptance criteria

"The targets" are writing calls on merge, labels, reviews, requested reviewers, statuses, check runs, one review comment, the ref `main` and the
rename of `main`. "Refused": for the main session and the developer, `deny` holds the reason of that target's own check. Each row first shows that the
plain spelling is refused; escapes and segments go into the fixed words.

- **gh-endpoint-form/AC-1** — Every target with a letter as percent escape, in lower and upper case hex, is refused. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-2** — Every target with a letter escaped twice or three times is refused. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-3** — Every target with a `/` as percent escape is refused. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-4** — Every target with a `.` or `..` segment, plain or escaped, in the middle or at the end (`/.`, `/x/..`), is refused. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-5** — Every target with a leading, doubled or closing `/` is refused. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-6** — Every target as a full URL is refused: `https://api.github.com/`, the same in capitals, with `//` after the host,
  and `https://<host>/api/v3/`. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-7** — Every target with a query or fragment behind it is refused, and an escape or `..` inside that query changes nothing. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-8** — Every target is refused with owner and repo in another letter case, as `{owner}/{repo}` and as `:owner/:repo`. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-9** — Every target is refused with single quotes, double quotes, quotes inside a word and `\` before a letter; with `$'…'`
  around a word it is refused as an unreadable endpoint. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-10** — `graphql` with an escape, a dot segment, a double closing `/` or as full URL counts as GraphQL: a subagent's read is refused, and
  for every role a mutation that adds a label and a query from `--input` are refused with their existing reasons. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-11** — An escaped `?`, `#`, `$`, `\` or backtick stays part of a name, in upper and lower case hex. For the main session these writes get no
  refusal: DELETE on `…/heads/main%23x`, `main%3Fx` and `main%3fx`; PUT on `contents/a.%24id.tsx`, `contents/a%5Cb`, `contents/a%5cb` and `contents/a%60b`. A read of
  `contents/a.%24id.tsx` by the developer gets none either. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-12** — The closed lists do not widen: for `pulls/5` in each spelling of AC-1 to AC-6 the reviewer is refused and the main
  session gets no `allow`, while the plain spelling passes and gets `allow` (context of `test/hooks/rolhek-github-route-reads.test.ts`). Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-13** — No recipe is lost: every `gh api` command in `docs/operations/recepten.md`, placeholders filled in, gets no refusal for the main session. At least 20
  are found, among them: runs, red jobs, job log, PR state, events, checks, comments, both searches, view a lesson, delete the remote branch (`feat/x`,
  `feat%2Fx`), rerun a job. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-14** — `rolhek.mjs` holds exactly one cast `/** @type {NormalEndpoint} */`, inside `normalEndpoint`. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-15** — A branch name with a fixed word as its own segment gets the reason of the own check with `%2F` as with `/`
  (`branches/feat%2Fmerge`, `branches/feat/merge`; accepted, OV-1). Test: `test/hooks/rolhek-gh-allowlist.test.ts`
- **gh-endpoint-form/AC-16** — A writing call is refused as unreadable for every role with a `$`, `\` or backtick in the path, in the query, or in a segment that
  `..` or `%2e%2e` removes again (`a$b/../issues/1`); a subagent's read of it is refused. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-17** — A writing call with a `..` segment or a closing `.`, plain or escaped, is refused as unreadable for every role, also when the
  address is no target: `pulls/comments/..`, `pulls/comments/.`, `issues/1/labels/..`, `…/heads/{branch}/../../main`. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-18** — A read of `pulls/x/../1` is refused for a subagent, not for the main session. A `.` in the middle (read of `pulls/./1`, main
  session's reply on `pulls/7/./comments/1/replies`) and `..` in a query make nothing unreadable. A write
  on `pulls/comments/1%2Freactions` gets the same answer as on `pulls/comments/1/reactions`: no refusal for the main session. Test: `test/hooks/gh-endpoint-form.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| No endpoint, or only a host | normal form is empty; as today | n/a |

## Also affects

- **Existing test that changes** (R-TEST-02): `test/hooks/rolhek-review-comment-path.test.ts`. Only the row `pulls/comments/..` moves: its reason is
  now the unreadable one (AC-17). On a prototype no other test of the role gate changed. `rolhek-gh-allowlist.test.ts` only gains rows.
- **Living specs**, by the main session in this PR: cloud-netwerkvorm point 5 and point 8 N-1 (dot segments are read; `{branch}` alone stays accepted);
  botgesprekken-sluiten/AC-10: "endpoint from `apiCall`" is the normal form of this spec, and "Keep the original match as well" (#822) lapses.
- Docs: the box "Endpoints" of ticket 37, a changelog fragment.
- Attack corpus: no new rule, so no new row.

## Out of scope

- The merged engine (P9), which takes this function over, and the guard of the starter (`starter/hooks/guard.mjs`).
- `gh api` through an interpreter or own script, GraphQL mutations by ref id, `permissions.deny` (R-ROLE-10, cloud-netwerkvorm OV-9).
- A GraphQL query in the URL (`graphql?query=…`): stays as typed; GitHub's handling is not measured.

## Test plan

- Black box through `decide` with the stub context of `rolhek-verdict-hook.test.ts`. Every row checks the plain spelling beside it, or names the exact reason. Red before the build: AC-1 to AC-5, AC-10, AC-14, AC-15, AC-17 and AC-18; the others guard what works today.
- Step in the PR: pass `args[0]` to `isGraphql` for a moment and show that `pnpm typecheck` fails.

## Open questions

None.
