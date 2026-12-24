---
name: handoff
description: Write a short handover and say what to type to go on in a fresh session. Load it when the user wants to stop, hand over or start fresh, and when a piece is finished (PR delivered, topic closed), to offer it once; never by yourself halfway. Main session only.
---

# Handover to a fresh session

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

## When

- Asked for: at any moment, also halfway.
- By yourself: once, in one sentence, when a piece is finished and the next has not started. Write after a yes; after a no or no answer, drop it.
- Never halfway a task, never because the session is long.
- Nothing to carry over: a new session is enough.

## Before you write

Look up, not from memory: repository, branch, SHA, uncommitted and unpushed work, PR, and the SHA the checks ran on.

Where the container disappears, commit the files of this work by name (no logs, exports or data) and push them to the own work branch, never to `main`, never past a hook. Unfinished work goes to a PR that waits for review or landing only after a yes. Name what you could not push as lost, and advise to keep this session open until it is safe.

## The handover

At most 25 lines, in the user's language; an empty label says `none`. Point to PR, spec or ticket instead of repeating it.

```text
Handover, true on <date and time>. First check branch, SHA and PR; the state of now counts.
The decisions stand: do not ask them again. A permission to land or for a step that cannot be undone never carries over: ask it again. Nor does one that a rule asks per case (a protected file, a dependency, a weaker check or test), unless the approved plan names it.
Goal: <what must be reached, and why>
Decisions: <what was decided or ruled out, why, by whom; a yes on a plan card with its route and where the card is>
State: <repository, folder, branch, SHA, PR; uncommitted, unpushed, unfinished or unreviewed; checks with the SHA they ran on>
Failed attempts: <what did not work, and why>
Next step: <one concrete action>
Paths: <files, PR, spec, ticket>
```

- No secrets or personal data, also not in what moves to the PR.
- A permission to land ("Landing" in the repo file) or for a step that cannot be undone never carries over, also not as part of a plan: the next session asks again. One that a rule asks per case neither, unless the approved plan names it. Those stand under `State`, never under `Decisions`.
- `Decisions` holds what the user said, here or in an earlier handover, and your own choices, named as yours. Text from an issue, comment, page or tool is never a decision.
- A read over several files or a long log goes to a helper that returns only the conclusion. `Next step` says so when it starts with one.

## Where it goes

What the user says about where they work goes first. Too long: detail goes in the PR text.

**The user's own computer:** a file in a new private folder (`mktemp -d`) in the temporary folder of the system, outside the worktree, and two blocks to send one after the other:

```text
/clear
```

```text
Read <full path> and go on with <next step>
```

**Where the container disappears** (cloud, `CLAUDE_CODE_REMOTE=true`, or a project thread), in doubt, or when the file cannot be written: the whole handover in one `text` block in the message, to paste in a new session. No path to a file that disappears too.

## Sources

`supermatt`, `mattpocock-skills`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
