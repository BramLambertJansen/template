# 0101 — Updating and closing lessons by the main session

Status: accepted

Revised: 2026-11-23: bij de bouw (eigenaar, 23 november 2026). Punt 2: sluiten alleen als duplicaat; "completed met
`opgelost door #<pr>`" vervalt, want spec leerlus-bewijs AC-1 maakt de job al rood als `## Leerpunt` een issue noemt dat de
PR niet sluit, dus een opgelost leerpunt sluit GitHub zelf via `Closes #<nr>`. Punt 3 (bewijs zonder sluitwoord) vervalt
daarmee. Punt 1 en 5: lokaal geen labels; R-ROLE-08 weigert `gh issue edit` met een label-optie voor elke rol en blijft
ongewijzigd; labels alleen via de MCP-issuetool in de cloud, na de doelcheck. Punt 6: de zoektocht en de uitkomst
`opgelost` horen vóór het openen van de PR (CI loop until green stap 1 van `opleveren`), want stap 8 draait na de merge
Revised: 2026-11-24: gewijzigd door [0109](0109-leerpunt-sluiten-met-verwijzing.md), in punt 2, 4 en 5: de hoofdsessie mag een
leerpunt ook sluiten als completed, na de doelcheck en een comment `opgelost: <verwijzing>` naar een gemergde PR, een SHA of
een geaccepteerd ADR op main; lokaal via `gh issue close <nr> --reason completed`, in de cloud via de MCP-issuetool
Revised: 2026-11-24: het open punt over de cloud-auteur is getoetst (proef #941, als duplicaat van #940): de MCP in de cloud
is aangemeld als het GitHub-account dat aan Claude gekoppeld is (`get_me`), en de duplicaat-comment kwam van dat account met
`author_association` COLLABORATOR; de sluiting telde als duplicaatsluiting en `leerpunt-check` zette geen
`leerpunt-zonder-bewijs`. Besluit van de eigenaar (24 november 2026): niet elke auteur met schrijfrecht telt, alleen de
accounts van de eigenaar in `leerpunt.accounts` van `.claude/gates.json`, op vast GitHub-id (BramLambertJansen 282014853, privé; Jan-Bramsen 194213038, werk);
dat geldt voor `achterhaald:`, `duplicaat van #<nr>` en `opgelost:` (spec leerlus-bewijs AC-22)
Revised: 2026-12-06: references to the translated heading "CI loop until green" of `opleveren` and to its English closing
line "no open lesson touched" updated; no change in decision
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision
Revised: 2026-12-23: changed by [0127](0127-stricter-learning-loop.md), in point 6: the lesson step runs while CI runs, not after the merge; in force once ticket 69 is built
Revised: 2026-12-23: by [0120](0120-one-github-route.md) point 8 (spec [issue-leerpunt](../specs/issue-leerpunt.md)): points 4 and 5: the `gh issue` forms, their allow rules and the MCP issue tools are refused; updating and closing run through `pnpm issue:leerpunt`, which sets no other label

Changes [0078](0078-leerlus-met-bewijs.md) points 4 and 5 and [0059](0059-leerlus-van-app-naar-template.md) insofar as it
only allows `gh issue create`; supplements R-WORK-13, R-ROLE-07, R-ROLE-12 and R-SEC-09. Threshold: A3 (an exception to
"MCP read-only" and to the role gate) and A4 (an accepted ADR changes). Trigger: request of the owner, 2026-11-20, with the
choices "close as duplicate or as completed after merge", "comment, title/body and labels", "gh and MCP", "read the target
first"; adjusted at the build (see Revised). Elaboration: spec [leerlus-bewijs](../specs/leerlus-bewijs.md) AC-11 to AC-15.

## Context

The main session may only create a lesson: `gh issue create` with exactly one `--label leerpunt` (role gate, R-ROLE-07),
or in the cloud the MCP issue tool, create only (R-ROLE-12). ADR 0078 point 5 already allows an agent to close a lesson
with closing evidence or as outdated, but no write path has been agreed for that: `gh issue close`, `comment` and `edit`
ask for permission, and in the cloud MCP is otherwise read-only. Result: a duplicate stays open, an incomplete lesson
(`leerpunt-onvolledig`) waits for the owner to fill in a field, and a partly fixed lesson does not say what is still
open.

## Decision

1. **Updating.** The main session may post a comment on an issue with label `leerpunt` in the template repo
   (`template.repository` in `.claude/gates.json`) and change its title and body. It sets labels only via the MCP issue
   tool in the cloud (point 5); it never removes the label `leerpunt` and does not touch `leerpunt-onvolledig` and
   `leerpunt-zonder-bewijs`, because the issue check manages those (0078 point 3). The body stays in the form of
   `.github/ISSUE_TEMPLATE/leerpunt.yml`, without app code, app data or secrets.
2. **Closing, closed list.** The main session closes a lesson only as a **duplicate** of another lesson, with the reason
   duplicate and a comment `duplicaat van #<nr>`. The issue check (0078 point 3) accepts that closing as evidence, just like
   `achterhaald: <reden>`, if the comment comes from an author with write access and `#<nr>` is itself a lesson. A fixed
   lesson closes via the PR (`Closes #<nr>` plus `## Leerpunt`, 0078 point 1). Closing as outdated or "not planned" stays
   triage by the owner (0078 points 2 and 5). The owner reopens.
3. Withdrawn at the build (see Revised).
4. **Target check first.** Before every write action the main session reads the number (`gh issue view <nr> --repo <repo> --json
   labels,state,url` or the MCP read tool) and stops if it is not an issue with label `leerpunt`: issues and PRs share
   numbers. This is an agreement, not a boundary: the role gate is offline and cannot see the label.
5. **Channels.** The role gate lets three forms of the main session through without a prompt, as a separate command with
   `--repo`/`-R` exactly once equal to `template.repository`, without `GH_REPO`/`GH_HOST` and without command substitution: `gh issue comment
   <nr>` with text only via `--body-file`/`-F`; `gh issue edit <nr>` with only `--title`/`-t` and
   `--body-file`/`-F`; `gh issue close <nr>` with only `--duplicate-of <nr>`. Every other form of comment, edit or close is
   ask; a label option on `edit` stays refused for every role (R-ROLE-08). `.claude/settings.json` gets an allow rule for
   the three forms in the form `gh issue <actie> --repo <repo> <nr> …`; another valid form gets the ordinary permission
   prompt, because the role gate itself gives no allow. In the cloud the main session may use the MCP issue tool for the
   same actions, plus setting labels according to point 1; the target check from point 4 is the only substantive brake
   there, and the role gate asks per MCP write action. Subagents write no issues (unchanged).
6. **Aligning.** Before opening the PR (`opleveren` CI loop until green step 1) and again before a new lesson (step 8, after the
   merge) the main session searches the open lessons that the work of the session touches: `gh issue list --repo <repo> --label leerpunt --state open --search <trefwoord>`, with
   keywords from the touched paths and rules, not the whole list (R-DOC-09). Per touched lesson:
   - **fixed**: before opening, the PR gets `Closes #<nr>` and the section `## Leerpunt` with evidence (0078 point 1);
     without evidence only a comment. Only in the template: in an app `#<nr>` points to an app issue, so no closing keyword
     there; a workaround in the app is **partly fixed**;
   - **partly fixed**: a comment `deels: <wat gedaan is>; open: <wat nog moet>` with the PR, and if needed the body updated
     so that it describes only what remains;
   - **same lesson again**: a comment with the new reproduction on the existing lesson instead of a new issue.
   The closing line of step 8 names per touched lesson which of the three it became, or "no open lesson touched".

## Alternatives

- **Comments only.** Rejected by the owner: duplicates and incomplete lessons then stay with the owner.
- **Also "not planned" and outdated.** Rejected: that is triage, and it stays with the owner (0078 point 5).
- **Role gate asks GitHub for the label.** Rejected: the role gate is offline and deterministic; a network call makes
  every call slow and unpredictable (R-DOC-09).
- **Completed after merge with `opgelost door #<pr>`.** Rejected at the build: duplicates `Closes #<nr>`, and the job
  would then also have to check non-closing references, which reverses AC-1 of leerlus-bewijs.
- **Labels locally too.** Rejected at the build: that weakens the refusal of R-ROLE-08, and the role gate cannot tell a PR
  from an issue.

## Consequences

- Role gate: the three forms from point 5 in `rails/hooks/lib/rolhek.mjs`, with a table test in `test/hooks/`.
- `.claude/settings.json`: allow rules for the three forms; `test/rails/leerpunt-settings.test.ts` binds them to
  `template.repository`. A fork adjusts them along (`docs/nieuwe-app.md`).
- `scripts/kit/leerpunt-check.mjs` accepts a closing as duplicate with `duplicaat van #<nr>`; without that acceptance it
  sets `leerpunt-zonder-bewijs` on every duplicate.
- `opleveren` step 8 gets the target check, the duplicate rule and the aligning from point 6.
- Fewer duplicate lessons (now `eerder: #nnn` afterwards); per delivery one to a few extra targeted searches.
- Residual risk: `--body-file <pad>` can put any readable file in a public issue, just as with `gh issue create`; the
  Bash sandbox refuses `.env*`, elsewhere it is an agreement (owner, 23 November 2026).
- Tested (trial #941, 24 November 2026): a duplicate comment from the cloud MCP comes from the linked GitHub account as
  COLLABORATOR and counts, because the id of that account is in `leerpunt.accounts`. Another account does not count, not
  even with write access.
- Residual risk: in the cloud an agent can label a PR via MCP or edit the wrong issue; the issue check sets
  `leerpunt-zonder-bewijs` on closing without evidence, and the owner can reopen.
