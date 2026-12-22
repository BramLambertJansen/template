# 0098 — The main session closes an answered and outdated bot conversation with a script of its own

Status: accepted

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-08: the quoted roadmap item follows its English name in `docs/roadmap.md`; no change in decision
Revised: 2026-12-22: changed by [0120](0120-one-github-route.md) points 1, 3 and 7, points 1 to 4, 6 and 7: the close script is
gone; `pnpm pr:reply` answers a bot thread and `pnpm pr:merge` itself checks that every thread is answered or outdated. Point 5 stays

Changes [0093](0093-agent-onder-eigenaaraccount.md) point 6 and [0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md)
point 6 (only: reviews via the API); supplements [0069](0069-agent-merge-niet-kritiek.md) point 4 (the anchor check also
applies to this script; the merge routes themselves do not change). Threshold: A3 (the role gate lets through a write
action that was closed for every role) and A4. Elaboration: [spec](../specs/botgesprekken-sluiten.md). Decisions of the
owner, 2026-11-18.

## Context

Since 0093 the main session merges a PR without a protected path itself with `pnpm pr:merge`. The ruleset on `main`
requires resolved conversations (R-REPO-02). With PR #803 (18 November 2026) the merge script let everything through, but
GitHub refused with HTTP 405 "A conversation must be resolved before this pull request can be merged": the Codex review
bot had opened a conversation. The finding had been handled in a new commit and answered, but the role gate refuses every
GraphQL mutation with `Review` in its name, for every role (0063 point 6). The owner had to click. So every free PR with a
bot finding asks for a click by the owner, which is exactly what 0093 wanted to remove.

Owner and agent share one account (0093 point 1). Who opened a conversation can therefore only be told apart as bot or
human: GitHub gives a bot the type `Bot`, a person the type `User`. Changing or deleting a review comment via the REST
API was still open, and hiding via `minimizeComment` too; with that an agent can delete the first comment of a human, so
that a bot becomes the first, or delete or hide a later bot comment.

## Decision

1. **One script of its own.** `pnpm pr:resolve <nummer>` reads the review conversations of the PR at GitHub, checks the
   conditions of point 2 per conversation, closes only what meets them and names every other open conversation with the
   reason. All reads happen before the first write action; what cannot be read is never closed.
2. **Conditions per conversation, all three:** (a) the first comment comes from a bot; (b) after the last comment of a
   bot there is an answer from a `User` with write access (`OWNER`, `MEMBER` or `COLLABORATOR`); (c) GitHub reports the
   conversation as outdated (the line has changed since the comment). The script never closes a conversation that a
   human opened. A bot finding that the agent rejects without changing the code stays for the owner.
3. **Not on a PR with a protected path.** The script uses the same path check as the merge script, on the same head of
   `main` as the mode. If the PR touches a protected path, or the files or the path table cannot be read, it closes
   nothing: those conversations are closed by the owner, who also merges the PR.
4. **The role gate lets through only exactly `pnpm pr:resolve <nummer>`, only for the main session, under the same anchor
   check as the merge script** (0069 point 4): mode `niet-kritiek` in the anchor, scripts, rails and host files equal to
   the anchor, from the repo root. Every other form that recognisably starts the script it refuses for every role. The
   bare mutation `resolveReviewThread` via `gh api` stays refused for every role.
5. **The delete and hide routes close.** The role gate refuses for every role every writing `gh api` call on a review
   comment (`repos/<repo>/pulls/comments/<id>`: every method other than `GET`, or a field), and the mutation
   `minimizeComment` (and with it `unminimizeComment`) falls under the refusal of review mutations (decided 2026-11-18):
   a bot finding does not vanish from view unseen. That applies to the direct `gh` form, also with `-R`, a full path or
   `command`; via a wrapper (`bash -c`, `env -i`) in the main session, or via an interpreter or a script of its own in
   every role, the role gate does not see a review write action (R-ROLE-10; no new safety net, decided 2026-11-18).
   Answering in a conversation (`…/pulls/<nr>/comments/<id>/replies`) stays open for the main session.
6. **What 0093 point 6 becomes:** the rules against merging, approving, labels and statuses stay for every role; the only
   write actions on reviews outside the owner are answers and closing a conversation via this script.
7. The script merges nothing and is no condition of `pnpm pr:merge`; that stays the only route to merge (0069 point 4).

## Alternatives

- **A bare exception in the role gate** (allow `gh api graphql` with `resolveReviewThread`): the role gate sees only the
  text of the command, not who opened the conversation or whether it is outdated. Then the agent also closes a human's
  conversation.
- **Bot and answered, without outdated:** an answer alone proves nothing; the agent can talk away every finding.
- **Close every bot conversation:** the finding then vanishes from view unread.
- **Also close on a PR with a protected path:** saves the owner a click, but there he wants to see every bot finding open.
- **Switch off the review bot:** the findings are useful (#803 delivered a real improvement); a free reader would then
  disappear.
- **Remove the requirement of resolved conversations from the ruleset:** then the agent also merges with an open
  conversation of the owner.
- **Build closing into the merge script:** the merge script is the narrowest route to `main` and keeps one write action
  at the end; adding closing makes it bigger and mixes two decisions. A script of its own can be checked and refused
  separately.
- **A safety net against wrappers in the main session:** that is the open roadmap item "Wrappers with options and xargs option values in the
  role gate"; the role gate gets no new rule per program (R-ROLE-10).

## Consequences

- A free PR with a handled and answered bot finding reaches `main` without a click by the owner.
- Accepted risk: "outdated" proves that the line changed, not that the finding is resolved: an agent that only touches a
  line and answers "handled" removes the block. What stops that: the answer and the change are visible in the PR, a
  closed conversation stays readable, the fresh reviewer reads the diff before the push (convention), every agent merge
  is a sample (0069 point 5) and the owner merges a PR with a protected path, with his conversations open (point 3). A
  safety net, not a boundary.
- Accepted risk: owner and agent share one account, so an answer by the owner himself in a bot conversation, even an
  objection, counts as an answer.
- Accepted risk: a bot that responds again between reading and closing still sees its conversation closed; the comment
  stays readable. A conversation also becomes outdated if the line changes for another reason (a merge of `main`); the
  answer then stays the condition.
- Accepted risk: the script writes via `gh` in a process of its own, out of sight of the role gate, just like the merge
  script. The boundary is the anchor check: a script that was changed on its own branch gets no right.
- Accepted risk: an agent (every role via an interpreter or a script of its own, the main session also via a wrapper) can
  close a conversation, change, delete or hide a review comment, or start the script without the anchor check; the role
  gate does not see that (R-ROLE-10). Outside a protected path only the review of the diff and of the PR sees it; a
  closed conversation and a hidden comment stay readable in the PR.
- Window: until a session has an anchor with this change, the role gate does not know `pnpm pr:resolve`. The role gate
  rule of point 4 then does not apply, not in the build PR either; only the script's own check stays (mode, PR, path
  check).
- What the role gate refuses in Claude Code, for the direct form: closing a human's conversation, closing a conversation
  without an answer or without a changed line (only via the script, which checks that), changing, deleting or hiding a
  review comment, and starting the script in another form or as a subagent. The role gate works only in Claude Code and
  is a safety net, not a boundary (R-WORK-23, R-ROLE-10, as 0069 point 4); elsewhere an agent does not merge itself.
- R-ROLE-08 and R-WORK-12 follow this ADR; R-ROLE-10, R-REPO-01, R-ROLE-12 and R-REPO-02 do not change. R-DOC-09
  applies: the new exception in the role gate gets a lesson and a table test.
