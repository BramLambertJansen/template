---
status: approved
namespace: gh-endpoint-form
---

# The role gate reads one form of a `gh api` endpoint

Part 3 of ticket 37, box "Endpoints". Route: ultra (role gate, `rails/hooks/**`; R-WORK-04, R-WORK-05). The tester writes the tests
first; the owner lands the PR. The owner approved the plan on 24 December 2026.

Extended on 24 December 2026 (same route, own PR, owner's yes): "Labels and branch names in a write", AC-19 to AC-30, OV-3 revised and OV-5 to OV-7. It also covers the starter guard (`starter/hooks/guard.mjs`).

Extended again on 24 December 2026 (same route, own PR): "Deleting a repository", AC-31 to AC-36, in both gates.

## Goal

The role gate brings each `gh api` endpoint into one normal form before any check looks at it, so that two spellings of the same
address get the same answer.

Need: two checks normalise, each in its own way; the rest match the text as typed. The gate stays a safety net (R-ROLE-10).

## Roles and who sees what

`ghForbidden` holds for every role, `apiReads` for a subagent, the fixed list for the reviewer (rolhek-lezen/AC-21), the free reads for the
main session (github-route/AC-22). No role gains a right.

**Inventory** (`rails/hooks/lib/role-gate.mjs`, measured with `decide`):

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
| something behind or before the number of an issue or PR (`1720%20`, `1720abc`, `1720.5`, `01720`, `%201720`) | 200, issue 1720 |
| Other case in a fixed word (`ISSUES`, `Branches`) or a branch name | 404 from GitHub: another address |
| `%` without two hex digits | `gh` stops, nothing is sent |

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no HTTP route of the app. Two new refusal texts, one per gate, under "Labels and branch names in a write", and one for the role gate under "Deleting a repository".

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
- OV-3 (revised 24 December 2026): `{branch}` or `:branch` in a write is refused, AC-23. The first answer, to accept it because the ruleset protects
  `main`, covered `main` only.
- OV-4: the merge and self-review checks stay case-sensitive. Capitals gave 404; ignoring case would refuse a read of `docs/MERGE`.
- OV-5: `--input` on one issue or PR is refused also when the file sets no label; the gate does not read the file, and `-f` and `-F` cover every normal update.
- OV-6: a query in the URL of such a write is refused; no flow uses one, and it saves decoding the query.
- OV-7: `{branch}` in a GraphQL `query` through `-F` is included; it is one condition in an existing check.

**No ADR** (R-WORK-06): no right is widened, no accepted ADR changes. R-ROLE-10: no rule per program.

**Labels and branch names in a write** (extension, in `rolhek.mjs`; the starter guard at the end). "A writing call" is here: a given method other than `GET`, or no method and a field or
`--input`. With `-X GET`, `gh` puts the fields in the query, so that is a read and keeps today's answer.

*Attached values.* `gh` drops one `=` between a short option and its value (`-f=title=x`, `-X=PATCH`), so `shortCluster` does the same when more text follows it. On a short
option without a value the text behind `=` is its value too (`-i=t`, measured with `gh`), so the word ends there and takes no word behind it. Behind `--` the next word is the endpoint, also when it starts with `-`; both gates read it so.

*Labels on one issue or PR.* `SELF_REVIEW_API` sees only `/labels` in the path, while a write to the issue or PR itself can set them too (R-ROLE-08; an issue number can
be a PR). A writing call is refused when its normal form, before the first `?` or `#`, is `repos/<o>/<r>/` or `repositories/<id>/`, then `issues/` or `pulls/` and one last
segment, and it has one of:

- a field whose name is not a plain word, optionally with `[…]` parts behind it that hold only word characters, `-` or nothing, or whose first word is `labels` (any letter
  case). The name ends at the first `=`, or at the end of the word when there is none (`labels[]` alone sends an empty list). One pattern of allowed names, so
  `labels[]`, `labels[][name]`, a name that starts with `[` and a shell variable are all refused;
- `--input`: the gate does not read the file;
- a query in the URL: whether GitHub reads `labels` there on a write is not measured, and no such write needs a query.

The last segment is any text, not a number: GitHub reads `1720abc` as 1720. The reason, for every role:

> `gh api: a write to one issue or pull request with a labels field, --input, a query or a field name that is not a plain word can set labels, and only the owner does that (R-ROLE-08); give each field with -f or -F`

*Labels through GraphQL.* A call that holds the word `mutation` and has a field with `label` in its name (any letter case, any bracket form, with or without `=`) is refused with the
existing reason `gh api: only the owner sets labels, reviews and statuses`. The names inside a GraphQL input are fixed, so the word cannot be left out. A query without a mutation may
filter on labels.

*The name of the `query` field.* `apiUnreadable` counts every field as the query unless its name fits the same pattern of allowed names, with `query` in the place of `labels`. What it then checks stays the same.

*The branch name that `gh` fills in.* `gh` replaces `{branch}` and `:branch` after the check, so the gate does not know the target. `apiCall` notes on the typed word
whether it holds one of them, next to `ApiCall.unreadable` and not in it, because `apiReads` must not change. A writing call with it is refused with the existing unreadable reason.
`gh` also fills them in the value of `-F`, not of `-f` (`magicFieldValue` in `fields.go`). In a REST body that is only a value and stays allowed; in the `query` field of a GraphQL call it
can become the name of a mutation, so there it counts as a non-literal query, with that existing reason.

*A `-R` that is a value.* `gh api` has no `-R`, so in `-t -R -f …` it is the value of `-t`. The role gate checks both readings, with and without `-R x`, and a subagent's read must be a read in both.

*The starter guard* gives the same answers (AC-28 to AC-30), with the smallest change in `ghApi` and its helpers. It keeps its own copy, because the starter ships without `rails/`:

- the words after `gh api` are read once, as `apiCall` does, into the options with their values and the endpoint: clusters (`-iiX PATCH`), attached values and one `=` after a short
  option included. The method, the field names, `--input` and the endpoint all come from that one result, so the value of another option (`-t -XGET`) is never read as a method or an
  endpoint. The last method counts, as in `gh`. `apiMethod`, `apiFieldNames`, `BODY_FLAG` and `API_VALUE_FLAGS` go or merge into it;
- `apiEndpoint` takes the four steps of `normalEndpoint`, in lower case as now;
- a write to a non-literal endpoint also means `\`, a backtick, `{branch}`, `:branch`, a `..` segment or a closing `.`; its reason stays;
- `API_WRITES` gains requested reviewers and one review comment, with the existing reason for reviews, and reads any text as the number of a PR;
- the rule for one issue or PR gets the conditions above; its reason stays;
- `ghGraphql` refuses `{branch}` or `:branch` in a `query` field through `-F`, with `gh api graphql with a branch name in the query is refused (#8)`.

It still refuses more than the role gate: every GraphQL mutation, a GraphQL field from a file, and writes to refs, branches and contents. Four kinds of harmless call that it refuses today pass: a read
with `-X=GET`; a read with `-X PATCH -X GET`, where `gh` sends the last method; a fixed word behind a `#`, which `gh` does not send; and a read where the value of another option
looked like a method or a field (`-t -f`, `-q -XPOST`).

No ADR and no change to R-ROLE-08: the rule already covers labelling through `gh api`. R-ROLE-10: no rule per program.

**Deleting a repository** (extension). It cannot be undone, so an agent does not do it, in any role. No normal flow does (searched: `docs/`, `scripts/`, `.claude/`, `starter/`).

*Role gate*, for every role, with one reason for both forms:

> `deleting a repository cannot be undone, so no role does it; the owner does it in the settings on GitHub (R-ROLE-08)`

- `apiForbidden`: the method that `gh` sends is `DELETE` (the last one given, any letter case) and the normal form, before the first `?` or `#`, is exactly `repos/<o>/<r>` or
  `repositories/<id>`. Owner, name and id are any text, so placeholders count too; the fixed word is matched in any letter case, because no other address has this form. An address below the repository is not
  this check's concern. `apiMutates` and `apiWrites` do not fit: they count every write.
- `ghForbidden`: the first two words of `ghCommandWords(rawArgs)` are `repo` and `delete`. Both come from there, so an option with its value in front of either word changes nothing, and a
  `delete` further on (`gh repo autolink delete`, a repository with that name) does not count.

*Starter guard*, both with the reason that exists there:

- the pattern for the repository itself in `API_WRITES` also takes `repositories/<id>`; as for `repos/<o>/<r>`, that holds for every write;
- `GH_ADMIN` is tested on the group and action as today and also on the first two words that `gh` finds, by the same rules as `ghCommandWords` in the role gate (a small copy). Both readings count,
  so nothing that is refused today passes.
- `gh` passes an option in front of `api` on to it, so the reader of `gh api` must see it. `api`, in today's reading or as `gh` finds it, that is not the first word behind `gh` is refused, for a read too:
  "gh api: an option in front of api is refused, write it behind api (#8)". The role gate already refuses that form.

No ADR: no right is widened. R-ROLE-10: no rule per program; both gates already read `gh`. R-ROLE-08 gets the words, see "Also affects".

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
  session gets no `allow`, while the plain spelling passes and gets `allow` (context of `test/hooks/role-gate-github-route-reads.test.ts`). Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-13** — No recipe is lost: every `gh api` command in `docs/operations/recepten.md`, placeholders filled in, gets no refusal for the main session. At least 20
  are found, among them: runs, red jobs, job log, PR state, events, checks, comments, both searches, view a lesson, delete the remote branch (`feat/x`,
  `feat%2Fx`), rerun a job. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-14** — `rolhek.mjs` holds exactly one cast `/** @type {NormalEndpoint} */`, inside `normalEndpoint`. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-15** — A branch name with a fixed word as its own segment gets the reason of the own check with `%2F` as with `/`
  (`branches/feat%2Fmerge`, `branches/feat/merge`; accepted, OV-1). Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **gh-endpoint-form/AC-16** — A writing call is refused as unreadable for every role with a `$`, `\` or backtick in the path, in the query, or in a segment that
  `..` or `%2e%2e` removes again (`a$b/../issues/1`); a subagent's read of it is refused. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-17** — A writing call with a `..` segment or a closing `.`, plain or escaped, is refused as unreadable for every role, also when the
  address is no target: `pulls/comments/..`, `pulls/comments/.`, `issues/1/labels/..`, `…/heads/{branch}/../../main`. Test: `test/hooks/gh-endpoint-form.test.ts`
- **gh-endpoint-form/AC-18** — A read of `pulls/x/../1` is refused for a subagent, not for the main session. A `.` in the middle (read of `pulls/./1`, main
  session's reply on `pulls/7/./comments/1/replies`) and `..` in a query make nothing unreadable. A write
  on `pulls/comments/1%2Freactions` gets the same answer as on `pulls/comments/1/reactions`: no refusal for the main session. Test: `test/hooks/gh-endpoint-form.test.ts`

"One issue or PR" in the next criteria is `repos/o/r/issues/1` and `repos/o/r/pulls/1`; "the label reason" is the text above. Refusals hold for the main session, the
developer and the reviewer, by that exact reason; passes are "no refusal for the main session" (a subagent's writes stay refused by their own rule).

- **gh-endpoint-form/AC-19** — A writing call on one issue or PR gets the label reason with a field `labels`, `labels[]`, `labels[][name]`, `Labels[]`, `[labels][]`, `"a[$K]"` or `"$K"`, and `labels[]` without `=`, through
  `-f`, `-F`, `--field`, `--raw-field`, attached, attached with `=` (`-f=…`, `-F=…`) or not, with `-X PATCH`, `-X=PATCH` and without a method; and with `--input <file>`, `--input=-`, `?labels[]=x` or `?%6Cabels=x`; also behind `-i=t`, `-t -R`, `-t -Rx` or `-q -R`. Test: `test/hooks/gh-write-target.test.ts`
- **gh-endpoint-form/AC-20** — With `-f 'labels[]=x'` the label reason also comes for `issues/1%20`, `issues/1abc`, `issues/1.json`, `issues/01`, `issues/%201`, `issues/1/`, `issues/%31`, `issues/1#a/b`, `issues/1?x=a/b`, a full URL,
  `repos/{owner}/{repo}/issues/1` and `repositories/9/issues/1`. Test: `test/hooks/gh-write-target.test.ts`
- **gh-endpoint-form/AC-21** — These pass as today: on one issue or PR `-F body=@b.md`, `-f title='labels[]=x'`, `-f=title=x`, `-f state=closed`, `-f 'assignees[]=x'`, `-f 'assignees[]'`, and `-X GET` with `-f 'labels[]=x'`; `POST …/issues` with
  `labels[]` or `--input` (ADR 0059); `--input` on `POST …/pulls`, `…/issues/1/comments` and `…/contents/issues/a.md`; DELETE on `…/heads/issues/5`. Test: `test/hooks/gh-write-target.test.ts`
- **gh-endpoint-form/AC-22** — Accepted false positives (R-ROLE-11): on one issue or PR `--input` with a file that sets no label, and a label on an issue that is no PR, get the label
  reason. Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **gh-endpoint-form/AC-23** — A writing call whose typed endpoint holds `{branch}` or `:branch` is refused as unreadable: DELETE and PATCH on `…/git/refs/heads/{branch}`, DELETE on `…/heads/:branch`,
  `…/branches/{branch}/rename` with a field and no method, `:branch` in the query, and `-t -R` before `-X DELETE`. Test: `test/hooks/gh-write-target.test.ts`
- **gh-endpoint-form/AC-24** — Unchanged: a read of `commits/{branch}` passes for the main session and the developer, also for the main session as `-X GET` with `-f per_page=5`; for the reviewer it stays
  refused. A write with `{owner}/{repo}` or `:owner/:repo`, on a branch named `branch` or `a:branches`, or with `-F 'head={branch}'` as a body field passes. Test: `test/hooks/gh-write-target.test.ts`
- **gh-endpoint-form/AC-25** — A GraphQL call whose `query` field through `-F` or `--field` holds `{branch}` or `:branch` gets the existing reason for a non-literal query. The same text through `-f`, and
  `-F b='{branch}'` beside a literal query, pass. Test: `test/hooks/gh-write-target.test.ts`
- **gh-endpoint-form/AC-26** — A GraphQL call that reads `[query]`, `[][query]`, `query[]` or `Query` from `@file`, or `query` through `-F=query=@file`, or has a field `"i[$K][]=x"`, gets the existing reason for a non-literal query. `-F body=@b.md` and
  `-F 'i[body]=@b.md'` beside a literal query pass. Test: `test/hooks/gh-write-target.test.ts`
- **gh-endpoint-form/AC-27** — A GraphQL call with a literal mutation and a field `i[labelIds][]`, `i[labelIds]`, `[i][labelIds][]` or `i[LabelIds][]`, or `i[labelIds][]` without `=`, through `-f`, `-F`, `-f=`, `-F=` or `--raw-field=`, before or after
  the query, gets the existing reason for labels. These pass: the same mutation with `i[state]=CLOSED` or `i[title]=label`, and a query without a mutation with `labels[]=bug`. Test: `test/hooks/gh-write-target.test.ts`

AC-28 to AC-30 are about the starter guard, for its main session. "Refused" is there: `deny` holds the reason of the rule itself, also where another net refuses the call too.
For a `..` segment, a closing `.`, the endpoints of AC-16 and those of AC-23 that is the reason for a non-literal endpoint; for `$'…'` the existing one for an unparsable command, because the
shell reader of the starter stops there; for AC-27 the one for mutations.

- **gh-endpoint-form/AC-28** — Every target in every spelling of AC-1 to AC-9 and AC-17, and the endpoints of AC-16, are refused. A write on `pulls/comments/1/reactions` passes. Test: `test/starter/guard.test.ts`
- **gh-endpoint-form/AC-29** — One issue or PR is refused in every form of AC-19 and AC-20, also with `-i=t`, `-iX PATCH`, `-iiX PATCH`, `-if`, `-X GET -X PATCH`, `-t -XGET` before and after `-X PATCH`, `-p -XGET`
  after it, and `-t -X <endpoint> --method PATCH`; so is `PUT …/issues/1/labels` with `-t -XGET` behind it. These pass: the forms of AC-21 except the writes on contents and refs, and a label field with
  `-X=GET` or `-X PATCH -X GET`. Test: `test/starter/guard.test.ts`
- **gh-endpoint-form/AC-30** — The endpoints of AC-23, the queries of AC-25 and AC-26 and the calls of AC-27 are refused; for a field name with `$` in GraphQL any refusal is enough. These pass: the reads of
  AC-24, `-F 'head={branch}'` on `POST …/pulls`, `{branch}` in a query through `-f`, and a query without a mutation with `labels[]=bug`. Test: `test/starter/guard.test.ts`

AC-31, AC-32 and AC-35 are about the role gate: refused is for the main session, the developer and the reviewer, by the exact reason under "Deleting a repository"; passes are "no refusal for the main
session". AC-33, AC-34 and AC-36 are about the starter guard, read as AC-28 to AC-30.

- **gh-endpoint-form/AC-31** — DELETE on `repos/o/r` and on `repositories/9` is refused: as `-X DELETE`, `-X=DELETE`, `-XDELETE`, `-iX DELETE`, `--method delete`, `--method=DELETE`, `-X GET -X DELETE` and behind `-t -R`; and with
  `-X DELETE` for the address with a letter or `/` as escape, a leading, doubled or closing `/`, a `.` in the middle, `REPOS/O/R`, a full URL, `?x=1`, `#x`, `{owner}/{repo}` and `:owner/:repo`. These pass: a read of both addresses, also with
  `-X DELETE -X GET` and `-t -XDELETE`; PATCH with `-f description=x` on both; DELETE on `git/refs/heads/x` below both. Test: `test/hooks/gh-write-target.test.ts`
- **gh-endpoint-form/AC-32** — `gh repo delete` is refused: bare, with `o/r`, with `--yes` before or behind `o/r`, as `gh -R o/r repo delete`, `gh repo --yes=true delete o/r`, `gh repo -d -R delete o/r` and `gh repo --yes o/r delete`. These pass: `gh repo clone o/delete`, `gh repo clone o/r delete`, `gh repo create o/r --private`, `gh repo edit o/r --template`, `gh repo autolink delete 1` and `gh help repo delete`. Test: `test/hooks/gh-write-target.test.ts`
- **gh-endpoint-form/AC-33** — In the starter guard DELETE and PATCH on `repositories/9` are refused with `gh api: repository settings through the API`: plain, and in the method and address spellings of AC-31 that fit it (for PATCH
  read PATCH in place of DELETE; the placeholder forms are for `repos/` only). A read of `repositories/9` passes. Test: `test/starter/guard.test.ts`
- **gh-endpoint-form/AC-34** — In the starter guard every refused form of AC-32 and `gh repo --yes delete o/r` (today's reading) are refused with `gh repo delete changes the repository itself`, and `gh release -Ro/r --yes v1 delete` with the reason of `gh release delete`. These
  pass: `gh repo view o/delete`, `gh repo clone o/r delete` and `gh repo autolink delete 1`. Test: `test/starter/guard.test.ts`
- **gh-endpoint-form/AC-35** — `gh repo delete --help` is refused in the role gate: an accepted false positive (R-ROLE-11). Test: `test/hooks/role-gate-gh-allowlist.test.ts`
- **gh-endpoint-form/AC-36** — In the starter guard an option in front of `api` is refused, whatever it is: `gh -XDELETE api repos/o/r`, `gh --method=DELETE api repositories/9`, `gh -q api api -X DELETE repos/o/r`,
  `gh -q pr api -X DELETE repos/o/r` and `gh -i api repositories/9`. The same option behind `api` gets the answer of the other criteria. Test: `test/starter/guard.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| No endpoint, or only a host | normal form is empty; as today | n/a |

## Also affects

- **Existing test that changes** (R-TEST-02): `test/hooks/role-gate-review-comment-path.test.ts`. Only the row `pulls/comments/..` moves: its reason is
  now the unreadable one (AC-17). On a prototype no other test of the role gate changed. `role-gate-gh-allowlist.test.ts` only gains rows.
- **Living specs**, by the main session in this PR: cloud-netwerkvorm point 5 and point 8 N-1 (dot segments are read);
  botgesprekken-sluiten/AC-10: "endpoint from `apiCall`" is the normal form of this spec, and "Keep the original match as well" (#822) lapses.
- Docs: the box "Endpoints" of ticket 37, a changelog fragment.
- Attack corpus: no new rule, so no new row.
- **Extension**: no existing test changes (prototype, the 172 test files that name the role gate or the starter); `role-gate-gh-allowlist.test.ts` and
  `test/starter/guard.test.ts` only gain rows.
  Attack corpus: no new member; the check stands in `ghForbidden`, whose shell forms the corpus already runs.
  Living text, by the main session in that PR: cloud-netwerkvorm point 8 N-1, "Also accepted (review): the gh placeholder `{branch}`." becomes "A writing call with the gh placeholder
  `{branch}` or `:branch` is refused as unreadable (gh-endpoint-form/AC-23)."; the comments above `apiUnreadable` and `shortCluster`; a changelog fragment that also names
  `starter/hooks/guard.mjs`. The starter has no changelog or README of its own.
  No flow in `recepten.md`, `.claude/skills` or `AGENTS.md` is refused, and the kit scripts are not affected. Steps 9 to 11 of
  `docs/operations/github-rest-meting.md` close an issue or PR with `--input`; that is a finished measurement and stays as the record. Again, it would need `-f state=closed`.
- **Extension "Deleting a repository"**: no existing test changes; the three test files only gain rows. Attack corpus: no new member, for the same reason as above. By the main session in that PR: a changelog fragment that also names
  `starter/hooks/guard.mjs`, and in R-ROLE-08 of `docs/framework.md`, behind "changing, deleting or hiding a review comment through `gh api` (0098),", the words "deleting a repository,". No recipe, skill or script is refused.

## Out of scope

- The merged engine (P9), which takes this function over.
- What R-ROLE-10 already accepts, and `permissions.deny`.

## Test plan

- Black box through `decide` with the stub context of `role-gate-verdict-hook.test.ts`. Every row checks the plain spelling beside it, or names the exact reason. Red before the build: AC-1 to AC-5, AC-10, AC-14, AC-15, AC-17 and AC-18; the others guard what works today.
- Extension: red before the build are AC-19, AC-20, AC-22, AC-23 and AC-25 to AC-30; AC-21 and AC-24 guard what passes today, and so do the passing rows of AC-25 to AC-30, except the reads with `-X=GET` and
  `-X PATCH -X GET` in AC-29, which are red.
  `"$K"` and `"a[$K]"` are refused today for another reason as well, so those rows compare the exact reason; `"i[$K][]"` has its reason today already and guards it. In AC-28 to AC-30 the rows that the starter refuses today, such as
  `-t -XGET` behind the method, guard that.
- AC-28 to AC-30 run `decide` of the guard with the fake environment of its test file and compare the reasons in `deny`: `verdict()` there returns only "deny", and the nets on the word
  `merge` and on `$` would hide a missing rule.
- AC-31 to AC-36: red before the build are the refusals of AC-31, AC-32, AC-33, AC-35 and AC-36, and in AC-34 the forms with a value of an option before the action; the other refusals of AC-34 and every passing row guard what
  works today. Each refusal has a passing form beside it and compares the exact reason. The tests only call `decide` with text: no row is ever run as a command.
- Step in the PR: pass `args[0]` to `isGraphql` for a moment and show that `pnpm typecheck` fails.

## Open questions

None.
