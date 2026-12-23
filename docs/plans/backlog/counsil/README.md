# Counsil: intake council (parked draft)

**Status: parked, not built; ticket 82 builds it.** Written 18 December 2026. It becomes part of the orchestrator work in stage F of
`docs/plans/backlog/framework-refactor.md` ("Intake becomes step 0 of the `spec` skill"). Nothing here is live: the
draft is not under `.claude/skills/`, `AGENTS.md` carries no reference to it, and no rule depends on it.

## What it is

At intake of a new idea, especially a large or unclear one, several read-only members each look at it through one lens,
blind to each other. The main session then writes an intake note: shared starting points, tensions, blind spots, open
questions for the owner and a proposed route. It is research, never review (R-ROLE-05), and the owner decides
(R-WORK-20). Members are `Plan` subagents (no Edit or Write; an unknown subagent also gets the strictest role,
R-ROLE-02). `--debate` adds a rebuttal round.

The draft is `skill-draft.md` in this folder. Roles: `product`, `fit`, `risk`, `scope`, `ux`, `lasting`, `devil`
(always in).

## Source and what was taken

Pattern taken from `https://github.com/hex/claude-council` (MIT licence, plugin version 2026.12.3, read on 18 December
2026 through `gh`, nothing installed). Nothing is copied verbatim; if text from that repo is ever copied, keep its MIT
notice. Taken over:

- blind, parallel members in one message, with a fixed return format (`skills/local-council-execution`);
- the honest framing: members share one model, so agreement is a starting point to stress-test, not corroboration;
- `OBSERVED` / `NOT VERIFIED` before convening (`commands/ask.md`, step 0.5);
- the debate round and its synthesis section (`docs/USAGE.md`, "Debate Mode");
- the calibration rules: one strong recommendation, unanimity is a caution, a failed member is left out of any claim
  of agreement (`prompts/synthesis.md`).

## Why not install the plugin

- Its skills use `source`, pipes and `${CLAUDE_PLUGIN_ROOT}`, which the role gate refuses (one simple command per call).
- Its roles are for code review (security, performance, maintainability, and so on); intake needs product, scope and fit.
- Its local members are `general-purpose` subagents, not read-only.
- With keys filled in, its mod puts the API keys in the environment of every command in the session.
- Its main mode sends prompt and repo context to third parties (Gemini, OpenAI, Grok, and others); the sandbox blocks
  that, and the privacy rules would need an explicit owner decision per use.
- Not read: `query-council.sh`, `providers.sh`, `roles.sh`, `pane.tsx`, `council.js`. A judgment on the cross-vendor mode
  is therefore incomplete.

## To decide when this is picked up

1. Where it hooks in: as a skill the orchestrator calls on its own, at intake, when an idea is unclear, contradicts a
   spec or ADR, has more than two open design questions, or is large (more than one PR, a migration, a new permission,
   an integration, a new feature area). The trigger text is in the `description` of the draft.
2. Cost: five members is five contexts, and `--debate` doubles that. Measure it against the token targets in §5 of the
   plan before it is on by default; set a size limit on skill and description in `check:budget`.
3. One line in the `AGENTS.md` workflow ("for a large or unclear idea first the skill `counsil`"). It is an owner path
   and counts against the `AGENTS.md` budget (framework §9); it was drafted and removed again.
4. Whether a cross-vendor mode is wanted at all. If so, it needs an owner decision on what may leave the machine
   (R-SEC-09, the privacy rules), and a read of the unread files above first.
5. Landing: `.claude/skills/**` is a `voorReview` path, so the main session writes it and the owner merges; name it in
   the PR.
