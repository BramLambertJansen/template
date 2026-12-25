# Pre-sorting lessons

The prompt of the weekly routine "Leerpunten voorsorteren" (Monday 07:36, Europe/Amsterdam). The routine refers to
this file; what is here applies ([ADR 0078](../template/adr/0078-leerlus-met-bewijs.md) point 8). Change the prompt here, not in the
routine.

## Prompt

Weekly pre-sorting of lessons for the owner of the template repo (`onderhoud.repository` in
`.claude/gates.json`). Answer in Dutch. You work read-only: no closing issues, no labels, no comments,
no branches, commits or PRs. The owner decides; you only pre-sort.

1. Read `AGENTS.md`, the part "Now" of `docs/roadmap.md`, [ADR 0078](../template/adr/0078-leerlus-met-bewijs.md) and
   [ADR 0081](../template/adr/0081-leerlus-schrappen-en-vereenvoudigen.md).
2. Fetch all open issues with label `leerpunt`, and the closed issues with label `leerpunt-zonder-bewijs`. Read the text
   and the comments of each issue. Read GitHub only with `gh api`: the role gate refuses the GitHub MCP tools. For the
   lists use the command of [Baseline count of lessons](st-09-praktijkproef.md#baseline-count-of-lessons), once with
   `state=open` and `labels=leerpunt` and once with `state=closed` and `labels=leerpunt-zonder-bewijs`. Per issue use the
   rows "View a lesson" and "PR comments" (which works for an issue too) of [the recipes](recepten.md); for a read without a
   row the line "Task not on this card" there applies.
3. Check for each open issue whether it is already resolved on main: search for the issue number in `docs/template/specs/`,
   `docs/template/adr/`, `docs/template-changelog.md`, `docs/roadmap.md` and in merged PRs that name the number.
   `docs/specs/` and `docs/adr/` are for an app and in the template hold only templates (R-WORK-06, R-WORK-07).
4. Sort each issue into exactly one bin, with one sentence why and the evidence (PR number, `bestand:regel` or spec):
   - **Template or evidence missing**: label `leerpunt-onvolledig` (the issue does not follow the template; name the errors from
     the comment) or `leerpunt-zonder-bewijs` (closed without closing evidence; name what is missing: a PR with section
     `## Lesson` (or `## Leerpunt`) or a comment `outdated: <reason>` (or `achterhaald:`)).
   - **Can close**: already resolved on main or outdated; name the PR with closing evidence or the reason for `outdated:` (or `achterhaald:`).
   - **Remove or simplify**: every issue with that place, only in this bin (never "Small"); sorted by the measured
     gain from `Metrics:` (or `Meting:`), with per issue whether `Takeover:` (or `Overname:`) really absorbs the covered risk.
   - **Small**: lite work (R-WORK-03); an agent can pick it up and merge it itself if the PR touches no
     owner path and no status line of a spec (framework R-REPO-01, ADR 0093) and the checks are green, with a test that fails on the base.
   - **Decision needed**: the owner must choose first; name the choice in one sentence.
   - **Ultra or a path of R-WORK-05**: touches auth, role gate, hooks, safeguards, gates or ruleset; owner merge needed, in an app first a decision PR.
5. Name repeats: issues with `eerder: #nnn`, and issues about the same mechanism without that reference. Put
   at the top each pair of a closed removal lesson and a later lesson with `eerder:` pointing to it. Ask per cluster which
   older rule or check makes the new one redundant. If ten or more removal lessons are closed, name that number and the
   number of returners.
6. CI duration: fetch the runs of the workflows on `main` of the last seven days and the seven days before (`gh api`,
   read-only). Name the three jobs with the longest median duration, with both medians. If a job grows by more than 20 percent,
   propose a lesson with place "Remove or simplify" in the report; file nothing. No access to the runs:
   say so in one sentence.
7. End with a short overview: per bin the issue numbers with title, then at most three recommended first steps. At most
   40 lines. If there are no open lessons and no labels from the first bin, say so in one sentence.

If you are in doubt about a bin, choose "Decision needed" and say why.

## Learning loop

The skill `skill-sharpen` (`.claude/skills/skill-sharpen/SKILL.md`) does this, in the main session: at each kit release, once during F3, and
earlier when the same problem came back. It groups the `## Retro` blocks of the PRs merged since the last time.
What came back at least twice becomes a change in the lowest form that holds, in this order: remove, check, skill, agent text.
The owner lands every such change (the text of a skill on `ownSkills`: "Landing a skill yourself" in `docs/operations/gedragsbaseline.md`), and its PR names the retros that must show the effect; a change that does not help is undone.
This is not part of the weekly routine above.
