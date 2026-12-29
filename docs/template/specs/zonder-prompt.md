---
status: approved
namespace: zonder-prompt
---

# A claim "zonder prompt" matches `.claude/settings.json`

## Goal

`check-docs` fails if the rulebook, an ADR or an operational document calls a command outside the sandbox
(`sandbox.excludedCommands`) "zonder prompt" that is not in `permissions.allow`, or that is in `ask` or `deny`
(lesson #873).

## Roles and who sees what

- **Main session, architect, developer:** see the message in `pnpm ratchet` (and so `gate:fast` and CI).
- **Reviewer:** no longer has to hold such a claim against `allow` by hand; what is under Out of scope they still check themselves.
- **Owner:** nothing new to do.

## Data changes (with grants)

n/a — no table or migration; the check reads documents and `.claude/settings.json`.

## Routes and error codes

n/a — no API route, permission or error code; `check-docs` reports with a key (see Reuse and UX).

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/kit/check-docs.mjs` — `docsViolations` adds a list `{ key, message }` per sub-check; `CODESPAN` and `FENCE`
  for code between backticks and code blocks; `ADR_STATUS` for the status of an ADR.
- `test/rails/check-docs-worktree-ignore.test.ts` — a temporary git repo per fixture, filtered on the key.

## Reuse and UX

No UI. New file `scripts/kit/without-prompt.mjs` (`check-docs.mjs` is already long) with one export
`withoutPromptViolations(files, read)`, called from `docsViolations`.

How it works:

1. **Documents:** tracked `.md` files: `docs/framework.md`, `docs/ENVIRONMENT.md`, `docs/operations/**`,
   `docs/template/adr/*.md`, `docs/adr/*.md` (not `docs/adr/archief/`), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/**` and
   `.claude/agents/**`. An ADR counts only with status `voorgesteld` or `geaccepteerd`. Specs and the changelog do not count:
   they record metrics and history.
2. **Text:** fenced code blocks drop out; a paragraph becomes one line. A sentence runs to `;` or a sentence end (`.`, `!`
   or `?` followed by whitespace), outside code spans.
3. **Claim:** every hit of "zonder prompt" as whole words (case-insensitive, not "zonder prompttekens"), outside
   code spans. Claimed are the code spans in the contiguous enumeration directly before it, separated only by `,`, `en`, `of` and
   whitespace, that look like a command (at least two words, the first starts with a lowercase letter; so `pr:verify` does
   not count). A sentence with the whole word `rolhek`, `hook` or `hooks` (a hyphen belongs to the word: "lefthook-hooks" does not count) skips the check: there a hook decides (OV-1).
4. **Test:** a claimed command gives a message if a rule `Bash(<patroon>)` from `permissions.ask` or `permissions.deny`
   covers it; otherwise only if a pattern from `sandbox.excludedCommands` covers it and no rule from `permissions.allow`. Inside
   the sandbox a command already runs without a permission prompt (`autoAllowBashIfSandboxed`; if that is not `true`, every command counts
   as outside the sandbox). A pattern covers as in Claude Code: `*` is any text, a trailing ` *` also covers the bare
   command. The claim (also a `*` or `<nr>` in it) is checked literally.

Messages verbatim, key `docs:zonder-prompt:<bestand>:<commando>`:

- `<bestand>:<regel>: \`<commando>\` is called zonder prompt, but is not in permissions.allow of .claude/settings.json`
- `<bestand>:<regel>: \`<commando>\` is called zonder prompt, but is in permissions.<ask|deny> of .claude/settings.json`

Without a tracked `.claude/settings.json` the check gives nothing; unreadable JSON gives one message with key
`docs:zonder-prompt:settings`.

## Acceptance criteria

- **zonder-prompt/AC-1** — Given `docs/framework.md` with "`gh api *` zonder prompt", `gh api *` in `excludedCommands` and not in
  `allow`, when `check-docs` runs, then a message with key `docs:zonder-prompt:docs/framework.md:gh api *` and "is not in
  permissions.allow"; with `Bash(gh api *)` in `allow` no message. Test: `test/rails/check-docs-without-prompt.test.ts`
- **zonder-prompt/AC-2** — Given "`git commit`, `git push origin HEAD` en `pnpm pr:verify *` zonder prompt", all three in
  `excludedCommands` and covered by `allow`, when `check-docs` runs, then no message; with `Bash(pnpm pr:verify *)` also in
  `ask` there is one, with "is in permissions.ask". Test: `test/rails/check-docs-without-prompt.test.ts`
- **zonder-prompt/AC-3** — Given "`git status --short` zonder prompt", not in `excludedCommands` and not in `allow`, when
  `check-docs` runs, then no message; with `autoAllowBashIfSandboxed: false` there is one. Test: `test/rails/check-docs-without-prompt.test.ts`
- **zonder-prompt/AC-4** — Given an ADR with status `geaccepteerd` and a claim outside `allow`, when `check-docs` runs, then
  a message; with status `vervangen door 0001`, in a spec or in a code block none. Test: `test/rails/check-docs-without-prompt.test.ts`
- **zonder-prompt/AC-5** — Given each of these sentences with `gh api *` outside `allow`, when `check-docs` runs, then no message:
  "`git commit *` en `gh api *` draaien buiten de sandbox, de eerste en `pr:verify` zonder prompt"; "`gh api *` volgens de regels;
  `git commit` zonder prompt"; "Het rolhek staat `gh api *` toe zonder prompt"; "`gh api *` zonder prompttekens"; "`gh api *` draait zonder prompt".
  Test: `test/rails/check-docs-without-prompt.test.ts`
- **zonder-prompt/AC-6** — Given a claim broken over two lines, when `check-docs` runs, then the message names the
  line of "zonder prompt"; an unreadable `.claude/settings.json` gives key `docs:zonder-prompt:settings`.
  Test: `test/rails/check-docs-without-prompt.test.ts`
- **zonder-prompt/AC-7** — Given the tracked files of the template itself, when `withoutPromptViolations` runs, then no
  message. Test: `test/rails/check-docs-without-prompt.test.ts`

## Edge cases

| Situation | Behavior | Error code |
|---|---|---|
| Claim with a wildcard against a narrower deny (`gh api *` against `gh api *merge*`) | Literal check: no message | — |
| "zonder prompt" in a code span | Does not count | — |

## Also affects

n/a — the only affected existing file is `scripts/kit/check-docs.mjs` (`docsViolations` calls the new
check), described under Reuse and UX; `.claude/settings.json` is only read.

## Out of scope

- Claims via a hook (`rolhek`) that itself skips a prompt, such as ADR 0069 point 4 and ADR 0044 point 5: the reviewer checks them.
- A claim with a word between the enumeration and "zonder prompt" ("`git push origin HEAD` slagen zonder prompt").
- A claim in a heading with the commands in the next sentence (ADR 0044 point 5), and other wordings ("houden hun prompt,
  behalve", "zonder vraag").

## Test plan

Unit tests with temporary git repos in `test/rails/check-docs-without-prompt.test.ts`; `pnpm ratchet` green on the template.

## Open questions

- **OV-1 ✅ decided** — A claim that names the role gate as its source is not checked; the role gate has no readable list
  of commands without a permission prompt (owner, 2026-11-20).
- **OV-2 ✅ decided** — Only commands outside the sandbox must be in `allow` (spec review B2): inside the sandbox
  everything already runs without a permission prompt, and #873 is about `excludedCommands` (owner, 2026-11-20).
- **OV-3 ✅ decided** — The check does not read `sandbox.enabled`; only `autoAllowBashIfSandboxed` counts (owner, 2026-11-20).
