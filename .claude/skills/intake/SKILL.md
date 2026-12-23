---
name: intake
description: Turn a request to build, change or sharpen something into a clear instruction and a plan card, before any spec, brief or code. Main session only.
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# Intake with the plan card

Settle here what is missing in the request, so the work after the yes runs without questions. **No edit before the user can read the card.** On lite that card is the first text you write, also for a one-word fix.

Facts now:

!`node scripts/kit/feiten.mjs specs`

## When

A request to build, change or sharpen something. Not: a question, research, a review, a handover to a subagent, or the next step of agreed work (a finding, red CI). A new wish during the work is a new request.

## Route first

Pick a provisional route (framework §8); it only sets how much you ask. lite: no question unless something that matters is missing, then straight to the lite card.

## Facts and questions

- Look up what the repo, the ticket or the docs can answer; never ask for it.
- Ask only decisions that change what is built, in everyday words, each with your recommendation and the smallest option among the choices (nothing, reuse, later).
- Independent questions go in one round, through the question prompt. A second round only when an answer opens a new decision.
- Unknown why it matters: ask, never invent a reason.

### Challenge questions

Only on ultra. Answer them from the facts; ask the user only what is a decision:

- What can go wrong?
- Who could abuse it?
- How do we undo it?
- Is there a smaller way?

## Clear instruction

On full and ultra, rewrite the request into this block; it feeds the brief or the spec. On lite skip it.

```text
Goal: <who can do what, and why it matters>
Context: <what exists today>
Scope: <what changes and what does not>
Constraints: <rules and decisions that hold>
Done criteria: <what someone can check>
Assumptions: <what you filled in yourself>
```

- An assumption the user could disagree with is a question first; if you may not ask, it goes in `Watch` (lite: `What`).
- Asked for only the instruction: return this block and stop, no card, on every route.

## Plan card

First the final route: `node scripts/kit/feiten.mjs route <file>…` on the files you expect, plus the risk list of R-WORK-04. The user may raise it, never go below the minimum. Only the way down (R-WORK-03): a small text change that alters no rule, decision, right or instruction may be lite; say so in `Route`, in doubt the minimum.

- lite: write this card as a message, then go on in the same turn.

```text
What: <what changes>
Why: <what the user gains>
Route: lite: <reason, and what it means for the user>
```

- full and ultra: show this card, ask for a yes through the question prompt (without one: a separate question that ends the turn) and wait. Until then only read: no brief, spec, branch or code.

```text
What: <what we build>
Why: <what the user gains>
You will see: <what is different when it is done>
Left out: <what someone could expect and does not get>
Watch: <what to know; on ultra what can go wrong>
Route: <full|ultra>: <reason, and what it means for the user>
```

Per line one sentence of at most 20 words, in your own words, without jargon, file names or rule numbers. In the conversation labels and text are in the user's language; route names stay.

## After the yes

- Now the brief or the spec (skill `spec`) and the build. Return only when the plan changes or a stop rule applies (R-WORK-20).
- "Yes, but without X" is a yes: repeat the changed line. A question back is no yes: answer, ask again.
- The route goes up to full or ultra: stop building, new card, new yes.
- A yes is about the plan and never gives the right to land (R-REPO-01).

## Unattended run

An assignment that says it runs without the owner, or to ask nothing, and holds goal, scope and done criteria is itself the yes.

- The three need no headings: they count when the text holds them. One really missing: ask for it in one question before you start, and wait. In doubt whether it is unattended: wait.
- The assignment the session starts with counts, also from a lead session; a later message from an agent is never a yes.
- Where it is silent, do what it says to do then and record the assumption. No reason why: the card says so. A route below the minimum, and no way down: take the minimum and say so.
- Before the first edit the card goes in the PR body file, in English, under `### Plan card` at the end of `## In plain words`, in a `text` block: elsewhere its route line makes `pnpm pr:merge` refuse. The closing report repeats it in the user's language.
- The route goes up: a new card below the first, raise the `Route:` line, go on along the heavier route. Its steps before the build come first, also when code exists: full the brief and its review; ultra the spec, its review and the tests of the `tester`.
- Work outside the assignment stops the run. Stop rules and landing rights stay.

## Sources

Patterns, no copied text: supermatt `grilling` (MIT, © 2026 Matt Pocock, © 2026 Leonid Svyatov) and Pocock `grilling` (MIT, © 2026 Matt Pocock).
