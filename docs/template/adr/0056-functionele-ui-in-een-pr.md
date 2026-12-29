# 0056 — Functional UI changes in one PR

Status: accepted

Revised: 2026-10-30 (#385): in point 5 the sentence about the source code mandate lapses, which is withdrawn with
[0063](0063-compacte-kennisbasis-en-lichtere-werkstraat.md).
Revised: 2026-11-03 (#469): changed by [0058](0058-beperkte-fixroute-en-volledige-featurestraat.md) (the
mini spec duty, only for the light route)
Revised: 2026-11-16 (#744): shortened to what still applies; the point numbers are unchanged, the old text is in git
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Revised: 2026-12-23: by [0128](0128-brief-for-full-work.md): points 1, 2 and 4, the brief replaces the mini spec for new work

Changes [0046](0046-werkstraat-en-beslisroute.md) points 8–9 and 12–15 for functional UI changes in the template.
Threshold: A3 (relaxing the existing lane exclusion and the prior source code mandate) and A4 (changing 0046).

## Context

The owner asks for toast improvements: notifications on all screens, reachability in a dialog and use with existing
actions. This needs no new architecture choice. Yet the current procedure first asks for a decision PR with a spec and a
source code mandate on main, followed by a build PR, exclusively because the components live in `src/core`.

Trigger (framework §1): concrete friction in the session of 2026-10-23. The owner asks to drop this extra round
for small functional changes. The existing ADR thresholds already tell architecture, security and workflow apart;
the automatic exclusion of all core UI makes that distinction useless for ordinary component improvements.

## Decision

1. **Functional UI in one PR.** In the template, presentation, interaction, accessibility and bug fixes of
   existing UI components may go in one PR with their mini spec, implementation, tests and user documentation. This also applies to
   `src/core/web/ui/**` and the related fixed UI texts in `src/core/web/copy/**`. The file path alone does not make this an
   architecture decision. There is no arbitrary limit in lines of code or number of files.
2. **No prior mandate for this scope.** This PR needs no spec merged beforehand. The main session describes the requested behavior and the acceptance criteria in the mini spec, builds and
   collects evidence. The owner decides with the merge of the complete PR. Open functional choices are put forward first;
   a mini spec is no permission to fill in undecided product choices on its own.
3. **Architecture and safeguards keep their own route.** The ADR thresholds from 0046 point 4 still apply. Auth, identity,
   sessions, roles/RLS, existing data, dependencies, providers, contracts between zones and widening permissions or
   weakening checks do not fall under this exception. Rails, scripts, CI, configuration and agent instructions stay
   outside this exception. A mixed PR gets the strictest applicable route.
4. **Existing tests may follow changed behavior.** A related existing UI test may be updated in the same PR
   when the task and the mini spec change exactly the tested behavior, or when the existing render setup must be
   adjusted because of that change. The PR names every changed test file with its reason and the replacing evidence.
   Deleting, skipping or weakening a test to get green is still not allowed without separate owner approval; a test that
   seems wrong without a change in behavior is put to the owner. Test configuration, shared fixtures and setup get
   no wider permissions. All other exclusions for existing tests and migrations still apply.
5. **Core stays with the template.** This exception applies exclusively in the template repository. A derived app
   still changes core only through a template update according to ADR 0040. App extensions keep going through registration and
   app code.
6. **Evidence and owner review stay.** The required checks, substantive test coverage, catalogue and contrast coverage,
   real-stack e2e, CODEOWNERS and the owner merge still apply. An agent does no self-review and no merge.

## Alternatives

- **Two PRs for every core change:** the path is easy to recognize, but it causes an extra decision round for
  functional changes without an architecture choice.
- **Open up all of core and all gate paths:** too wide; database, auth and workflow changes have other consequences.
- **Only a limit on diff size:** a short change can widen permissions; size does not determine the right route.

## Consequences

- Toast improvements and similar changes to existing UI can go in one PR, with a mini spec and without a separate
  source code mandate. A new shared capability still needs a concrete trigger.
- The framework, the mini spec template, AGENTS.md and the agent walkthrough then describe the same boundary. UI usage agreements are in
  ordinary user documentation; agent instructions point to it, so a functional improvement does not need a change of
  agent permissions or agent instructions.
