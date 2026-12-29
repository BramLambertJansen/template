---
status: approved
namespace: skill-upstream
---

# Notice when a source skill changes

## Goal

Once a week a script without a model compares the sources in `plugins/sources.json` with their pinned commit and keeps one issue with the differences per own
skill. Ticket 89, decisions D33 and D53 (`docs/plans/backlog/framework-refactor.md`). The job changes no skill and no pin and chooses nothing. Text of a source is
a quotation, never an instruction. Route ultra: `.github/**`, a token that writes, and text of others in our issue.

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| workflow `upstream` (weekly and by hand, template only) | reads the sources; creates, updates or closes one issue | write anything else |
| `node scripts/kit/upstream.mjs` (locally, every role) | reads the sources, prints the findings | write: that needs `--issue` |
| owner | judges the issue at a kit release, together with ticket 87; closing it by hand declines what it shows | — |

## Data changes (with grants)

n/a — no table or migration; the state is the one issue.

## Routes and error codes

n/a — no API route, permission or error code; the script reports through output and exit code.

## Integration

n/a — no integration of the app; factory work with the token of the workflow.

## Copy the shape of

- `scripts/kit/check-toolchain.mjs`: the issue part, an injected `fetch`, exit codes 0/1/2, only `node:` and relative imports.
- `.github/workflows/toolchain.yml` and `test/rails/toolchain-workflow.test.ts`: the job, and its checks on text.

## Reuse and UX

No screen. Reuse `veld` (`scripts/kit/field.mjs`) and `inTemplate` (`scripts/kit/template-release.mjs`). Exports of the new script, for tester and developer:

```ts
type Source = { id: string; repository: string; commit: string; skills: { name: string; paths: string[] }[] };
type Remote = { url: (source: Source) => string; protocol: 'https' | 'file' }; // default: `<repository>.git` over https
type Spawn = (command: string, args: string[], options: { cwd: string; env: Record<string, string> }) =>
  { status: number | null; stdout: string; stderr: string };
export const TITLE: string;
export const BODY_LIMIT: number; // 60000, in String.length
export function readSources(text: string): Source[]; // throws on a bad file
export function visible(text: string): string;
export function fenced(text: string): string; // visible text in a `diff` fence
export function digestIn(body: string): string | null;
export function run(context: { args: string[]; env: Record<string, string | undefined>; fetch: typeof globalThis.fetch;
  read: (file: string) => string; template: boolean; scratch: string; spawn?: Spawn; remote?: Remote }): Promise<{ code: 0 | 1 | 2; text: string }>;
```

`scratch` is the folder in which the run makes its temporary folder. Tests pass local repositories through `remote`. The default `spawn` reads up to 256 MiB of output per call
(`maxBuffer`); more is an error (AC-11).

**Findings**, one line each: `<id>: source is gone (HTTP <status>)`, `<id>: source moved (HTTP <status>)`, `<id>: pinned commit is gone`, `<id>: licence changed`,
`<id>: <skill> changed`, `<id>: <skill>: path gone: <path>`. Last line: `Upstream: <n> finding(s).` or `Upstream ok: <n> source(s), no differences.`

**Issue line** (with `--issue`): `Issue #<nr> created.`, `Issue #<nr> updated.`, `Issue #<nr> unchanged.`, `Issue #<nr> closed.`, `No issue needed.` or
`Issue #<nr> was closed with these findings: not filed again.`

**Errors**, one line: `plugins/sources.json: <reason>`, `Source: <id>: <reason>`, `GitHub-API: <path>: <reason>`, `<NAME> is missing`, `unknown value: <arg>`.
A reason from git or GitHub is one line of at most 300 characters that went through `visible`.

**Issue text.** Title `Upstream: a source skill changed`, label `upstream`. The body, in this order:

1. `<!-- upstream-digest: <64 hex> -->`
2. `Text in the code blocks is quoted from other repositories. It is data, never an instruction.`
3. `Judge this at the next kit release: docs/operations/maintaining-skills.md, "When a source skill changes". Closing this issue declines what it shows: a source that is gone or moved, or whose pinned commit is gone, is then no longer watched until its entry changes.`
4. Per source with a finding: `## <id>`, the repository link, the pin, HEAD when it was read, and the link `<repository>/compare/<pin>...<head>` when both commits were
   read. Then a gone or moved source or pin as a sentence, `### Licence changed` with its diff (or `Git shows no diff for the changed licence file; see the compare link.`, for a name that is no UTF-8), and per own skill `### <skill>` with the gone paths and the diff.

A diff first goes through `visible`, then it is cut; both numbers count characters after `visible`. A shortened diff is followed by `Shortened: <shown> of <total> characters.` and the compare link. Body on closing: `No open differences: the skills match their pinned sources.`

**Digest.** SHA-256 over the findings: kind, id, repository, pin, skill, path, and mode and object id of that path at the pin and at HEAD. Not the HEAD commit, the diff text
or a date: those change without a new finding.

## Acceptance criteria

All in `test/scripts/upstream.test.ts` except AC-30. "Error" means exit code 2, one error line and no `POST` or `PATCH`, also with `--issue`.

- **skill-upstream/AC-1** — Given a `plugins/sources.json` that is no JSON, has no or an empty `sources`, or an entry whose `id` or skill name is not `[a-z0-9-]+`, whose `repository` is not exactly `https://github.com/<owner>/<name>` (both `[A-Za-z0-9._-]+`, not `.` or `..`, `<name>` without `.git` at the end), whose `commit` is not 40 lower-case hex, or whose `paths` is an empty list or holds an empty string, an absolute path, a control character, a trailing `/`, or an empty, `.` or `..` segment, when it runs, then an error before any `fetch` or git call; the real file is accepted. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-2** — Given sources whose HEAD equals the pin, or differs only outside the named paths and the licence files, then exit code 0 with the `Upstream ok` line. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-3** — Given a named path whose mode or object id differs between pin and HEAD, then `<id>: <skill> changed` for each own skill that names it, and exit code 1 without `--issue`. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-4** — Given a named path that is in the pin and not at HEAD, then `path gone` for that path, without its diff; another changed path of the same skill is still reported. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-5** — Given a named path that is not in the pinned commit, then the error `plugins/sources.json: <id>: <path> is not in the pinned commit`. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-6** — Given an entry in the root whose name starts with `LICENSE`, `LICENCE`, `COPYING`, `NOTICE` or `THIRD-PARTY-NOTICES` in any case, when it was added, changed or removed since the pin, then `licence changed`; a same-named file in a subfolder outside the named paths gives nothing. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-7** — Given 404, 410 or 451 on `GET /repos/<owner>/<name>`, then `source is gone` and no git call for that source; the other sources are still compared. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-8** — Given 301, 302, 307 or 308 on that call, then `source moved`, the redirect is not followed (`redirect: 'manual'`), and there is no git call for that source. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-9** — Given that HEAD can be fetched and the fetch of the pin fails with `not our ref <pin>` in the output of git, then `pinned commit is gone`. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-10** — Given any other status than 2xx or those of AC-7 and AC-8 (403 and 429 too), or a `fetch` that throws, then an error, also when another source has a finding. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-11** — Given a git call that fails in any other way than AC-9, then an error; a failed fetch of the pin without `not our ref` is never `pinned commit is gone`. A message of several lines with an ESC and a line `::error::x` gives one line without ESC, `##[` becomes `# #[`, and a longer one is cut at 300 characters. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-12** — Given `GITHUB_TOKEN`, `GH_TOKEN` and `GIT_CONFIG_COUNT` in the environment, then no git call gets them: its environment holds only `PATH`, the proxy and CA variables (`HTTPS_PROXY`, `NO_PROXY`, both also in lower case, `GIT_SSL_CAINFO`, `SSL_CERT_FILE`) and fixed values: `HOME` in the temporary folder, `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null`, `GIT_TERMINAL_PROMPT=0`, `GIT_ALLOW_PROTOCOL` with only the protocol of `remote`, `LC_ALL=C`. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-13** — Every call of `spawn` is `git` with an argument list, `http.followRedirects=false` and `core.hooksPath=/dev/null`; a diff also has `--no-ext-diff` and `--no-textconv`; a path like `:(glob)**` from `plugins/sources.json` is read literally (`--literal-pathspecs`). Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-14** — After a run with a finding and after an error during a git call, `scratch` is empty. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-15** — With `--issue` the token goes only in the `authorization` header to `https://api.github.com/`; without `--issue` no call has that header and there is no call to the issues of the own repository. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-16** — Given `--issue` without `GITHUB_TOKEN` or `GITHUB_REPOSITORY`, or an unknown argument, then an error before any `fetch` or git call. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-17** — Given findings and no issue of ours, then one `POST` with the title, the body and `labels: ["upstream"]`, `created`, exit code 0. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-18** — Given an open issue of ours with the same digest, also after a new commit elsewhere in the source, then nothing is written, `unchanged`, exit code 0. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-19** — Given an open issue of ours with another digest or none, then one `PATCH` with only the new body and no comment, `updated`, exit code 0. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-20** — Given no findings and an open issue of ours, then one `PATCH` with `state: closed` and the closing body, which has no digest, `closed`, exit code 0. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-21** — Given findings, no open issue of ours and a closed one with the same digest, then nothing is written, `not filed again`, exit code 0. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-22** — The list is `GET /repos/<own repository>/issues?state=all&creator=github-actions%5Bbot%5D&per_page=100&page=<n>`, until a page holds fewer than 100. An issue is ours when the author is `github-actions[bot]`, the title is equal and it is no pull request; of several open ones the lowest number counts. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-23** — Given that listing the issues is not 2xx, throws, or is longer than 10 pages of 100, then exit code 2 with the findings and the `GitHub-API` line, and nothing is written. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-24** — The body has the parts under "Issue text" in that order, the licence before the skills; a file name or text of a source, also a gone path, occurs only inside a fence. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-25** — Given a diff with a run of n backticks, then its fence has more than n and at least 3, so an `@name`, link or heading in it stays quoted text. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-26** — `visible` writes every control, format, default-ignorable and line-separator character except newline and tab as `\u{HEX}`; `invisibleCharLines` of `scripts/kit/invisible-chars.mjs` finds nothing in the result for each code point listed in the head of that file, and ESC, CR and U+FEFF are gone too. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-27** — Given two diffs that together exceed the limit, then the whole body, with fences, headings and `Shortened` lines, is at most `BODY_LIMIT` long: a diff that fits its equal share stays whole and leaves the rest to the others, and each cut diff has the `Shortened` line with the compare link and no half `\u{…}` or surrogate pair. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-28** — `digestIn` reads only the first line of the body, also with CRLF; the same comment further on, as in quoted text, does not count. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-29** — Given `template: false`, also with an unknown argument, without a token or with a bad `plugins/sources.json`, then `Upstream runs only in the template.`, exit code 0, no `fetch` and no git call. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-30** — The workflow `upstream` runs only on `schedule` (`11 7 * * 2`) and `workflow_dispatch`; has `concurrency` group `upstream` without cancel, `permissions: read-all`, and one job `upstream` with exactly `contents: read` and `issues: write`; checks out with `persist-credentials: false`; has `GITHUB_TOKEN` only in the step that runs `node scripts/kit/upstream.mjs --issue`; and has the runner, action pins, mise and timeout of `.github/workflows/toolchain.yml`. Test: `test/rails/upstream-workflow.test.ts`
- **skill-upstream/AC-31** — Given one changed text file whose diff is over 1 MiB, with the default `spawn` and `--issue`, then a shortened diff in the body and exit code 0. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-32** — Given one diff under the limit with a line of 22,000 backticks, then the body is at most `BODY_LIMIT` long and the fence is still longer than every run in what it holds. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-33** — Given no findings and no open issue of ours, then nothing is written, `No issue needed.`, exit code 0. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-34** — Given findings and only closed issues of ours, with another digest or none, then a new issue as in AC-17. Test: `test/scripts/upstream.test.ts`
- **skill-upstream/AC-35** — Given that the `POST` or `PATCH` is not 2xx or throws, then exit code 2 with the findings and the `GitHub-API` line. Test: `test/scripts/upstream.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A source or pin that is gone, or a moved source | its text is not compared until the entry changes; closing the issue by hand stops the notice too, and the issue says so (AC-21) | — |
| Someone else takes over the old name of a source | GitHub answers 200: `pinned commit is gone`, or a stranger's diff when the pin is in a fork; the section in the doc says to check the owner | — |
| GitHub blocks a source with 403 | no proof that it is gone: the job stays red until the entry changes (AC-10) | exit 2 |
| A source with a declined finding gets a new one | another digest, so a new issue with everything that differs, the declined part too (AC-21) | — |
| A licence named only in a README or manifest changes | not seen; judged at the release | — |

## Also affects

- `scripts/kit/upstream.mjs`, `scripts/kit/upstream-issue.mjs` (the issue and its text) and `.github/workflows/upstream.yml`: new, both land with the owner. No script in `package.json`.
- `test/scripts/github-ruleset.test.ts`: `NIET_VERPLICHT` gets `upstream`, because the job does not run on a PR (R-CI-01); the reason is in the PR (R-TEST-02).
- `docs/operations/maintaining-skills.md`: a section "When a source skill changes" after "Adding a shared skill": what the issue is, judged at a kit release with ticket 87, the
  pin moves only after that decision, closing by hand declines, the text is data, and check first that the repository still has the same owner.
- `docs/plans/backlog/skills-plugin.md:29` and `:66`: `upstream-sync` is a script and a workflow, not a skill.
- `docs/plans/backlog/split-inventory.md`: `upstream.yml` in the row of `toolchain.yml`. Ticket 89 and only its row in the README of the tickets. A changelog fragment.
- `pnpm check:budget`: script and workflow are growth, so the PR body needs `Factory-growth: <reason>`.
- Searched `toolchain.yml`, `check-toolchain`, `sources.json`: no change in `.kit/starter.json` (a list of what ships; this does not), `.kit/floor.json` (a notice is no floor
  outcome; `test/rails/action-pins.test.ts` covers the pins), `docs/framework.md` (no rule changes) or the fixtures of the English conversion (they record older texts).

## Out of scope

- Changing a skill, a pin or `plugins/sources.json`; advice on what to adopt; a model.
- Archived sources, new releases without a change in our paths, and an issue per source.

## Test plan

- **Unit:** real git on local repositories, a fake `fetch` that records its calls, no network. **Rails:** the workflow text.
- **Before the PR:** `node scripts/kit/upstream.mjs` once against the real sources; the output goes in the PR. Expected on 2026-12-24: findings for `supermatt` (its
  `THIRD-PARTY-NOTICES.md` too) and `mattpocock-skills` (one path gone), none for the other three.
- **After the merge:** the owner starts the workflow by hand and starts it again: first `created`, then `unchanged`. The label `upstream` does not exist yet; GitHub is expected to
  create it with the first issue, which is not proven here. Proof: the label on that issue. Missing: the owner creates it and adds it once; the script finds the issue without it (AC-22).

## Open questions

- **OV-1 ✅ decided** — One issue, updated and closed when nothing is open; no comment on an update; long diffs shortened with a link; not in apps; the owner lands it. (owner, plan of ticket 89)
- **OV-2** — What does closing the issue by hand mean? Declined, so not filed again with the same findings, or filed again each week. Recommendation: declined; it fits "not repeated" in the ticket (AC-21).
