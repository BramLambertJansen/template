# 0082 — Self-loading paths: shielding by the sandbox, a read list beforehand

Status: accepted
Revised: 2026-11-05 (#566): punt 2, `./.git/commondir` blijft in `denyWrite`; S0 vervalt na meting M0 deel 2.
Revised: 2026-11-05 (#584): punt 2, een echt `.git/commondir` helpt niet; een agentsessie werkt in een worktree.
Revised: 2026-11-05 (#588): punt 2 en 4, gewijzigd door [0083](0083-bewaking-met-minder-wrijving.md): `./.git/commondir` gaat uit `denyWrite`, elke hook valt dicht bij een geplant bestand; de worktree is een keuze.
Revised: 2026-11-16 (#745): ingekort tot wat nog geldt; de puntnummers zijn ongewijzigd, de oude tekst staat in git
Revised: 2026-11-17 (#774): punt 1 vervalt, de lijst in `denyWrite` is nooit gebouwd (eigenaarbesluit)
Revised: 2026-11-19: verwijzingen naar verwijderde documenten wijzen naar de opvolger of zijn weg (spec vervallen-documenten-weg)
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Changes [0071](0071-rolhek-vooraf-vaste-lijst.md) point 2 and [0061](0061-claude-sandbox-werkstraat.md) point 3. Threshold: A3
(a boundary shifts from text to the operating system). Trigger: lesson #500 (PR #494, three review rounds with
new workarounds each time). Worked out in: [spec rolhek-vooraf](../specs/rolhek-vooraf.md)
rolhek-vooraf/AC-3.

## Context

0071 point 2 is already a read list, but only for words that literally name a self-loading path. For what a path does not
name literally (a folder above it, the implicit target of an extractor, a target option), the code enumerates programs and forms:
copying, extracting and deleting in `rails/hooks/lib/zelfladend.mjs`. Every review round found one that was missing. Invisible
remain `rm -rf "$PWD"`, `chmod -R 000 .claude` and `node -e` with a composed path.

What there is, measured on 4 November 2026 in the main checkout, through `/proc/self/mountinfo` from Bash:

- Claude Code itself mounts read-only: `.claude/settings.json`, `.claude/settings.local.json`, `.claude/hooks`
  (with `.cache`), `.claude/skills`, `.claude/agents`, `.git/hooks`, `.git/config` and per worktree `config.worktree` and
  `commondir`. `.mcp.json` it masks. That is built in and depends on the version.
- Writable are `lefthook.yml`, `node_modules` (the git hook stub falls back on the lefthook in it), `.git/refs`,
  `packed-refs`, `HEAD`, `index`, `info` and `objects`.
- The shielding applies to the whole session and to every role (a subagent gets the same mounts), but only to Bash.
  Hooks run outside the sandbox, as do the `sandbox.excludedCommands`.
- Git does not get around it: `git switch` and `git merge --ff-only` abort on a shielded `settings.json` (review
  2026-10-12 point 9).

0071 rejected `denyWrite` on self-loading files, because git then fails halfway and itself writes in `.git`. This decision
partly reverses that. For `settings.json` and the stubs the failing of git already applies, through Claude Code itself. New is only
`lefthook.yml`. All of `.git` stays outside `denyWrite`.

## Decision

1. *(withdrawn: the list in `denyWrite` was never built; the implementation lapsed with 0091
   point 3. What remains is the check in advance of point 3 and what Claude Code shields itself, see Context.)*
2. *(withdrawn, see 0083)*
3. **A read list beforehand, also for what no path names literally.** A word can point to a self-loading path:
   literally, as a glob, as a folder above it, or as an irreducible expansion. A command with such a word goes through only
   for a program from a fixed read list, or for git according to the existing git rules. Every other program fails closed.
   The implicit target of extractors and of `find` without a start path stays a rule. For an irreducible expansion
   (`rm -rf "$PWD"`) that has not been built; that step lapses with 0091 point 3.
4. **The boundary is named, not closed.** What falls outside the boundary:
   - a program that composes a path itself; no text rule sees that, not even for git itself (`git update-ref`,
     `git push . HEAD:refs/remotes/origin/main`);
   - refs, `HEAD` and `index`; those load no code. They are seen by the stub loader (which reads its anchor) and the remote;
   - `node_modules`;
   - `settings.local.json` and `.mcp.json`, which Claude Code loads but git does not track. They go into `zelfladend` and so get
     the rule beforehand, but not into `denyWrite`;
   - a `.git` that an agent plants itself (`x/.git` with `core.fsmonitor`, then `cd x`). The status line runs `git status` there outside
     the sandbox, because the hook root deliberately follows the cwd (for worktrees). That is an existing residual risk. It
     gets closed when every hook starts git with safe options (`-c core.fsmonitor=false` and the like); that is a separate
     lesson;
   - the git that Claude Code itself runs outside the sandbox, without a hook in between (the `gitStatus` context at start,
     resume or compaction). Measured (M0 part 2, only in `claude -p`): it reads the config from a new
     `.git/commondir` and sets on every call `core.fsmonitor=`, `core.hooksPath=/dev/null` and `hook.*.enabled=false`. That
     is behaviour of that version, not something the repo enforces; see 0083 point 1;
   - what an excludedCommand does outside the sandbox, git included. Those commands are protected only by the role gate beforehand.
     If one of them writes a self-loading path, the replaced stub runs the check itself. Then no check stands
     in between any more, only the question to the owner beforehand (`permissions.ask`).

## Alternatives

- **Keep closing the enumeration.** Every round a new form, and `node -e` never gets closed.
- **All of `.git`, or `node_modules`, in `denyWrite`.** Then `commit`, `fetch` and `pnpm install` fail.
- **Protecting `./.git/commondir` with S0 or a real file.** Withdrawn after measurement; see 0083.
- **Only the sandbox, no rule beforehand.** Then for `.git/refs` only a check afterwards remains, and that does not see them.
- **Restricting Bash of subagents entirely to the read list.** Then developer and tester can no longer run tests.
- **A sandbox per role.** Claude Code does not know that.

## Consequences

- `git merge origin/main`, `pull` and `checkout` fail in the sandbox if they take `.claude/settings.json` or the stubs along:
  Claude Code shields those (see Context). That restricts 0061 point 3, spec claude-sandbox-werkstraat AC-6 and the conflict route
  of R-WORK-12.
