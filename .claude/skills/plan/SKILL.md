---
name: plan
description: Cut work that does not fit in one PR into pieces with their order, each useful on its own, and file them. Called by `intake`; never for work that is one PR. Main session only.
---

# Plan: cut large work into pieces

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

The result is a list, not a design: how a piece is built is decided when it is its turn.

## When

`intake` has asked its questions and the work is more than one PR. One PR, also a large one, or a cut that leaves one piece: write no list, say so in one sentence and go on with the plan card of `intake`.

## Cut

- A piece is one PR after which the user can do or check something new. It is a thin slice through every layer it needs: data, rights, API, screen and tests together. Work that only lays a table, an API or a screen belongs in the first piece that uses it.
- The first piece is the smallest version that is already useful. Later pieces widen it.
- `Blocked by` holds only what a piece cannot start without, and only the direct one. Pieces without a blocker can be built side by side.
- One mechanical change through the whole codebase cannot be a thin slice: first the new form next to the old, then the users of it in batches, then the old form goes. The checks stay green after each piece.
- Look up what exists ("Facts" in the repo file). A piece that already has an open issue keeps it.
- Per piece the route on the files you expect ("Routes" in the repo file) and who lands it ("Landing" in the repo file).

## What is still open

- A decision that changes the cut itself: ask it now, as in `intake`, before you show the list.
- A decision that can wait or that the user leaves open: under `Open decisions`, with your recommendation. It stands in `Blocked by` of each piece that needs it; never build on the recommendation as if it were the answer.
- What nobody can know yet: under `Not known yet`, with what will show it. Make no pieces for it.

## The list

Show it in the user's language, in everyday words, without file names or rule numbers. Then ask one yes on the cut, the order and the open decisions, and wait. List and question stand together, inside the question prompt or in your last message: text before a tool call reaches the user only as a summary.

```text
Goal: <who can do what, and why it matters>
Open decisions: <none, or per decision a number, the question, your recommendation with its reason, and the pieces that wait for it>
Not known yet: <none, or what, and what will show it>
Left out: <what someone could expect and does not get>
Assumptions: <none, or what you filled in yourself that the user could see differently, and the piece it touches>
```

Then per piece, blockers first:

```text
<number>. <what the user can do after this piece>
Gives: <what the user gets>
Blocked by: <pieces and open decisions, or nothing>
Done when: <two to five things someone can check>
Route: <lite|full|ultra>: <reason>
Lands: <the owner or the main session>
```

A piece with a new screen or part: below the list, and in that piece when you file it, the source, read-back and table of parts from the skill `design`, whole.

## After the yes

"Issues" in the repo file says whether the pieces become issues or go in a file; a file also when the user asks for one, where they say or in `docs/plans/<name>.md`. File nothing before the yes.

- Issues: one per piece, in English, blockers first. First search the open issues, so a second run files nothing twice. The title is that of the piece; the body holds its lines, `Done when` as `- [ ]` items, and blockers as `#<nr>`. Last comes one issue for the whole: the first block, and the pieces in order as `- [ ] #<nr>`.
- Title and body go in through files, never on the command line. No secrets, personal data or names of customers: an issue can be public.
- A file: the same list in the same order, in one file, in English as everything in git. It lands first, in a PR of its own: a fresh session has nothing else to build from.
- A fresh session builds a piece from its issue or its part of the file alone: put in what it needs from this conversation, such as the goal, the answers that touch it, and an open decision in full with its recommendation.
- Report where each piece is and which one can start.
- The yes is about the list. Each piece starts with `intake`, in a session of its own when possible, with its own card and, on full and ultra, its own yes; on full the user's request for a ready piece can be that yes (`intake`).
- A piece that landed, or an answered decision, can change what comes after it: look at the rest of the list before the next piece, and ask again when the user gets something else than agreed.

## Unattended run

When `intake` counts the assignment as the yes, file the list without asking (a file: open its PR and do not wait for it), and go on with the first piece that no open decision blocks. Pieces that wait for a decision stay unbuilt; the closing report opens with those decisions.

## Sources

`supermatt`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
