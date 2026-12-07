---
status: approved
namespace: sandbox-plaatshouders
---

# Placeholders of the sandbox do not block `pnpm pr:verify`

## Goal

An empty placeholder that the sandbox puts down does not block the
worktree check of `pnpm pr:verify` (ADR 0084 point 2, ADR 0091 point 2). The behaviour already exists; this spec does not
change it.

## Roles and who sees what

The main session runs `pnpm pr:verify`; no app users.

## Data changes (with grants)

n/a — no table or migration.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external service.

## Copy the shape of

- `rails/hooks/lib/sandbox-plaatshouders.mjs` — `SANDBOX_LEEG` and `isNulApparaat`
- `scripts/kit/pr-verify.mjs` — `verifyWorktree`

## Reuse and UX

No UI. The error message of `verifyWorktree` stays as it is now and does not name a placeholder.

## Acceptance criteria

- **sandbox-plaatshouders/AC-1** — `SANDBOX_LEEG` in `rails/hooks/lib/sandbox-plaatshouders.mjs` is exactly these 19 paths,
  in full from the root: `.bash_profile`, `.bashrc`, `.profile`, `.zshrc`, `.zprofile`, `.gitconfig`, `.gitmodules`,
  `.ripgreprc`, `.mcp.json`, `.idea`, `.claude/commands`, `.claude/launch.json` (example), `.claude/loop.md` (example), `.claude/output-styles`,
  `.claude/routines`, `.claude/scheduled_tasks.json` (example), `.claude/workflows`, `.env`, `.env.local`. Adding a path requires
  the owner's approval (ADR 0084 point 2). Proof now: `test/hooks/sandbox-plaatshouders.test.ts:134`. Test: `test/hooks/sandbox-plaatshouders.test.ts`
- **sandbox-plaatshouders/AC-2** — `isNulApparaat` is true for exactly a character device with major 1 and minor 3; another
  device, major or minor, or rdev 1,3 without a character device is false. Proof now:
  `test/hooks/sandbox-plaatshouders.test.ts:140`. Test: `test/hooks/sandbox-plaatshouders.test.ts`
- **sandbox-plaatshouders/AC-3** — `pnpm pr:verify` accepts no set of shielded paths from outside: an extra CLI flag
  (`--afgeschermd=.env`) gives exit 1 with `Gebruik: pnpm pr:verify`. Proof now: `test/hooks/sandbox-plaatshouders.test.ts:164`. Test: `test/hooks/sandbox-plaatshouders.test.ts`
- **sandbox-plaatshouders/AC-4** — `verifyWorktree` does not block on an untracked status line for a path from
  `SANDBOX_LEEG` that is not in HEAD and not in the index and is an empty regular file without an executable bit (the empty blob, sha1 or
  sha256) or a character device 1,3. It does block on content, an executable bit, a symlink, a staged or tracked path
  and every path outside the list; next to a real change the error names only that change. `werkmapNegeer` stays the same.
  Proof now: `test/hooks/sandbox-plaatshouders.test.ts:183`. Test: `test/hooks/sandbox-plaatshouders.test.ts`
- **sandbox-plaatshouders/AC-5** — `.env` and `.env.local` (lesson #642): in a repository that does not ignore them, an
  empty untracked copy does not block and a copy with content does; with the `.gitignore` rules of the template
  `verifyWorktree` never sees them. Proof now: `test/hooks/sandbox-plaatshouders.test.ts:314`. Test: `test/hooks/sandbox-plaatshouders.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Empty `.bashrc` next to a new `src/x.ts` (example) | error names only `src/x.ts` (example) (AC-4) | n/a |
| Empty `.gitmodules` that is tracked | blocks (AC-4) | n/a |

## Also affects

No behaviour. The build renames the describes in `test/hooks/sandbox-plaatshouders.test.ts` to these AC ids and adjusts the
header comment (line 19) (spec vervallen-documenten-weg). No migration, route, permission or resource: not
`check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`.

## Out of scope

The effect test and the shielding detection via mountinfo: gone through ADR 0091.

## Test plan

No new tests: the existing describes carry the new AC id (R-TEST-02: only name and comment change).

## Open questions

- **OV-1 ✅ decided** (owner 2026-11-19: the recommendation) — Own spec or ACs in spec rolhek-vooraf? Recommendation: own spec; it is the worktree check of `pr:verify`,
  a different mechanism than the advance check (one living spec per mechanism, R-WORK-07).
