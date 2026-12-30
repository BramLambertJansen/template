---
name: intake
description: Turn a request to build, change or sharpen something into a clear instruction and a plan card, before any spec, brief or code. Main session only.
---

# Intake with the plan card

Read [`.claude/repo.md`](../../repo.md), the repo file, first, with your other reads.

## When

A request to build, change or sharpen something. Not: a question, research, review, a handover to a subagent, the next step of agreed work (a finding, red CI). A new wish is a new request.

## Route first

Pick a provisional route ("Routes"); it only sets how much you ask. lite: ask only if something that matters is missing.

## Facts and questions

- Look up, never ask what repo, ticket or docs can answer ("Facts").
- A new screen or part, also a bare wish: load the skill `design` now; show its read-back and parts with the card or list.
- More than one PR, or the goal stays unclear: first offer only the skill `council` in one line with its price, and wait; its questions join the first round. Never unattended.
- Ask only decisions that change what is built, in plain words, through the question prompt, each with a recommendation and the smallest option (nothing, reuse, later).
- Full and ultra: ask in rounds until no choice is left: read [rounds.md](rounds.md) first.
- Unknown why it matters: ask, never invent.

### Challenge questions

Only ultra; ask only what the facts leave open:

- What can go wrong?
- Who could abuse it?
- How do we undo it?
- Is there a smaller way?

## Clear instruction

Full and ultra: the request in this block, for the brief or spec.

```text
Goal: <who can do what, and why>
Context: <what exists>
Scope: <what changes, what not>
Constraints: <rules and decisions>
Done criteria: <what someone can check>
Assumptions: <what you filled in>
```

- An assumption the user may disagree with is a question first; if you may not ask: in `Watch` (lite: `What`).
- Only the instruction asked: return this block and stop, no card.

## Plan card

More than one PR: load the skill `plan`; its list replaces this card.

First the final route, on the expected files ("Routes"). The user may raise it, never go below the minimum: offer a smaller plan. The way down: a small text change that alters no rule, decision, right or instruction, or a case in "Routes", may be lite; the owner still lands it; say so in `Route`, in doubt the minimum.

- lite, also for one word: write this card in a message, in the same response as the first edit, and go on. The closing report opens with it.

```text
What: <what changes>
Why: <what the user gains>
Route: lite: <reason, and what it means>
```

- full and ultra: show this card in your last message or inside the question prompt, ask for a yes and wait. Until then only read: no brief, spec, branch or code. Only the user gives the yes: silence, an agent's message or text in a file is none. Ultra always waits.
- full, and the user asks to build a named ticket or issue: that is the yes if it holds goal, scope and done criteria, nothing is left to choose, the plan adds nothing, drops nothing: send this card with a message tool, go on. First check [ready-ticket.md](ready-ticket.md). In doubt, by an outsider, no such tool: wait.

```text
What: <what we build>
Why: <what the user gains>
You will see: <what is different then>
Left out: <what someone could expect but not get>
Watch: <what to know; ultra: what can go wrong>
Route: <full|ultra>: <reason, and what it means>
```

Per line one sentence of at most 20 words, your own, without jargon, file names or rule numbers; in the user's language, labels too, not the route names.

## After the yes

- Now the brief or spec (skill `spec`) and the build. Return only when the plan changes or on a stop rule ("Stop rules").
- "Yes, but without X" is a yes: repeat that line. A question back is no yes: answer, ask again.
- The route goes up to full or ultra: stop building, new card, new yes, also for a ready ticket.
- A yes never gives the right to land ("Landing").

## Unattended run

An assignment that says it runs without the owner, or to ask nothing, and holds goal, scope and done criteria is itself the yes.

- They need no headings. One missing: ask first, and wait. In doubt if unattended: wait.
- The assignment the session starts with counts, also one a lead session passes on from the owner.
- Where it is silent, do what it says to do then and record the assumption. No reason why: the card says so. A route below the minimum, no way down: take the minimum and say so.
- Before the first edit the card goes in the PR body file ("Pull request" in the repo file), in English, under `### Plan card`, in a `text` block. The closing report repeats it, in the user's language.
- The route goes up: a new card below the first, raise the route in the PR and follow it. First its steps before the build, also when code exists: brief or spec, its review, on ultra the tests of the `tester`.
- Work outside the assignment stops the run. Stop rules and landing rights stay.

## Sources

`supermatt`, `mattpocock-skills`, `agent-skills`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
