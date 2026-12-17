# Token baseline

Refactor rollout step 3 (`docs/plans/backlog/framework-refactor.md` §6, §9 R1/R21, §10). This page holds the fixed
baseline task, how it is measured, and today's numbers. It sets no targets: D3 is decided after R1.

## What can be measured where (R21)

- **A cloud session can measure itself.** Claude Code writes the transcript of the running session, and of each
  subagent with its role, under `~/.claude/projects/<repo root, non-alphanumerics as "-">/` in the container.
  `pnpm meting:tokens` (`scripts/kit/meting-tokens.mjs`) reads it and reports tokens per role. Run it as the last step
  of the session: the container and its transcripts are gone when the session is reclaimed.
- **History of cloud sessions is lost.** Past cloud containers keep no transcripts, so a 14-day look-back covers only
  sessions on the owner's laptop. Those are measured with the owner block below.
- **The fixed load** (system prompt, tools, MCP and skill listings, always-loaded files) shows as the context of the first
  call (`Min ctx` in `pnpm meting:tokens`).

## The baseline task (D5)

One fixed task, the same every time, built through the normal route (spec, spec review, build, review, CI green). Run it
in a fresh cloud session on a fresh branch from `main`. The PR is opened as a draft and is closed afterwards. It does
not land.

Brief, given verbatim as the session's first message:

> Build the feature "manage customers" in the template, by the full route of framework §8. A signed-in user manages
> their own customers. A customer has a name (required, at most 200 characters), an email address (optional, valid
> format) and a note (optional, at most 2,000 characters). The user lists their customers (newest first, cursor
> paging), creates one, edits one and deletes one after confirmation. A user never sees or changes the customers of
> someone else; an admin has no extra rights here. New permissions `customers:read` and `customers:write` for the roles
> `user` and `admin`. Deleting an account deletes its customers. Retention: as long as the account exists. Use only
> existing kit components. Do not ask the owner anything: every decision is in this brief; where it is silent, choose
> the option closest to the existing `files` resource and record it in the spec. Stop when the draft PR is green, then
> run `pnpm meting:tokens --json` and put the output in the PR description.

## How it is measured

| Measure | Source |
|---|---|
| Tokens per role: input plus cache creation, cache read, output, calls | `pnpm meting:tokens --json` at the end of the run |
| Tokens per accepted task | The sum over all roles, for a run that ends green; a run that does not end green is reported, not counted |
| Rounds | Review rounds and CI runs until green, from the PR |
| Owner questions | Questions the session asks; the brief allows none, so each one is a defect in the brief or the route |
| First-time-right | Green on the first CI run, yes or no |

Product versus factory: the baseline task is product work. Factory work is measured per factory PR with the same
command, and labelled as factory work in its report.

## Owner block: 14 days of local transcripts

Only needed when the owner works locally as well. In a terminal on the laptop, in the template repository:

```
1. git pull
2. pnpm meting:tokens --json > token-history.json
3. Upload token-history.json to the lead session.
```

The command reads every local session of this repository; transcripts older than 30 days are deleted by Claude Code
itself (setting `cleanupPeriodDays`).

## Results

### Static load, 17 December 2026 (`main` at a2861c37)

| Item | Value |
|---|---|
| Fixed context at the first call of a cloud lead session | about 94K tokens |
| Always loaded: `CLAUDE.md` + `AGENTS.md` + `docs/app.md` | 12,465 bytes |
| Reading path new feature / light fix / review (`pnpm leespad`) | 116,498 / 28,255 / 37,402 bytes |
| Agent models | architect opus/high, reviewer opus/high, developer sonnet/medium, tester sonnet/medium, docs sonnet/low |

### Baseline task run

Not run yet. The run follows once this page is on `main`.
