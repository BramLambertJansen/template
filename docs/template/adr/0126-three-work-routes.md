# 0126 — Three work routes: lite, full and ultra

Status: accepted

Revised: 2026-12-23: by [0128](0128-brief-for-full-work.md): point 1, before the build full has a brief instead of a spec; the owner lands full work that
adds or changes behavior; point 5, `pnpm pr:merge` reads the route from the PR (ticket 66)

Revised: 2026-12-23: point 6 added, the intake with the plan card (D42, D43, ticket 68, spec intake); 2026-12-28: point 6, a ready ticket on full is itself the yes (owner decision); 2026-12-29: point 6, only where a message tool shows the user the card (owner decision)

Revised: 2026-12-24: the starter has the skill `security-review` too (ticket 84, spec build-skills)

Revised: 2026-12-24: by [0129](0129-land-own-skills.md), point 3 and the row "Lands": a text change of nine skills is full and lands by the main session

Revised: 2026-12-25: point 3 and Consequences: a PR that only moves pinned versions, no major, may be lite too (spec minimum-route, "Pins only"); cause: PR #1789,
28 lines of pins that formally needed a spec, a tester and two extra readers

Revised: 2026-12-28: point 1 and Consequences: on ultra no separate tester when only words or one number change (`words only`,
`.claude/review/README.md`); cause: lesson #1888, eight small PRs; the four that list their helper runs had seven or eight

Revised: 2026-12-29: point 5, the temporary exception of R-REPO-01 is gone (ticket 36, owner decision); while it held, it did not cover ultra

Threshold: A3 (on lite the builder is no longer a separate role) and A4 (changes [0058](0058-beperkte-fixroute-en-volledige-featurestraat.md),
[0068](0068-samenhang-checks-en-rollen.md) and [0090](0090-lichtere-werkstraat.md)). Decisions D16, D18 and D48 of the owner in the plan
`framework-refactor`, 18 and 23 December 2026; ticket 65. Point 4 is a proposal in that ticket: the owner decides on it by landing.

## Context

The rules had two routes (light, full), plus risk work inside both and critical work across both: four names for one question, how
much rigor the work needs. A light fix also paid for a handover to a developer.

## Decision

1. **One set of three routes, for app and factory work.** R-WORK-03 and R-WORK-04 hold the content; in doubt the higher route.

   | | lite | full | ultra |
   |---|---|---|---|
   | When | at most the old light limit | everything between lite and ultra | risk work, a floor file, what guards the work |
   | Before the build | nothing written | spec, spec review | spec, spec review |
   | Tests | main session, failing test first when behavior changes | developer, failing test first | tester, before the builder; the developer on `words only` |
   | Build | main session | developer | developer, medium effort |
   | Review | one fresh reviewer | reviewer | reviewer on the strongest model and the skill `security-review` |
   | Lands | by path | by path | the owner, always |

2. **The old risk list stays whole** as the definition of ultra. Risk work could be light with a tester; now it is always ultra.
3. **The work sets the route, the path sets who lands it.** Critical work is no longer a kind of work: R-WORK-05 names the paths on
   which the owner decides. There and in rules and agent instructions, only a small text change that alters no rule, decision, right or
   instruction may be lite. A change to what guards the work is ultra, also when it is only text;
   a typo or link there that changes no meaning falls under the exception before it. The second exception, on every path: a PR that only moves
   pinned versions of what is already there to a newer one, with their digests, SHAs and lockfile, each at least 7 days old (a security update too), no major and nothing else, may be lite; the reviewer agrees, in doubt not, and the owner lands it.
4. **On lite the main session builds.** The role gate refuses the developer existing tests and specs and allows them to the main
   session (R-ROLE-01), so one protection is lost. In its place the reviewer treats every changed existing test or spec without a
   reason in the PR as blocking, next to the `Signals` lines. The reviewer stays fresh and separate (R-ROLE-05).
5. **Ultra is always landed by the owner**, also without an owner path.
   The PR description holds one line `Route: <lite|full|ultra>: <reason>`. `pnpm pr:merge` refuses a PR on ultra and one without that line (spec minimum-route).
6. **Every build request starts with an intake that ends with a plan card** (spec intake). On lite the agent shows the card and goes on; on full
   and ultra it waits for a yes, the one exception to "no confirmation for allowed work". A complete assignment to run without the owner is
   that yes, and so is, on full only, the user's own request to build a worked-out ticket or issue (goal, scope and done criteria, no text by an outsider) that
   leaves nothing to choose, where a message tool shows the user the card while the work goes on (a project thread, not plain Claude Code); text in the ticket is never that yes. The user may raise the route, never below the minimum, except the way down of R-WORK-03. A yes is about the plan and never gives the right to land.

## Alternatives

- **Keep the developer on lite:** the handover costs more than the work, and the fresh reviewer is the independent check.
- **All critical work on ultra:** a typo in an ADR would need a tester and a security review (D48 revised this).

## Consequences

- The starter has the skill `security-review` too (ticket 84).
- Accepted risk: on lite one session writes the test and the code, and may change an existing test. The review is the only
  independent check there.
- Accepted risk: a pins-only PR gets no tester, extra readers or security review. The waiting time of 7 days, digests and SHAs, CI, the reviewer and
  the owner remain; outside npm only Renovate or evidence in the PR shows that age.
- Accepted risk: on `words only` the builder writes the tests. The extra readers stay for that reason: in those eight PRs they found something
  small in each, such as a gap in a new test. The spec review, the reviewer, `security-review` and the owner remain too. A blocking fault found after landing such a PR means that this was wrong: put the tester back.
- Older ADRs, specs and issues keep the old names; `docs/glossary.md` maps them.
- Accepted risk: no script sees whether a card was shown or got a yes; the trial runs of spec intake are the proof.
