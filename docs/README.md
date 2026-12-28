# Documentation

This template is meant for building web apps with coding agents. The documentation helps you and the agents start an app, build changes and maintain the shared foundation.

## Where do you start?

| You want to… | Read |
|---|---|
| Understand what the template contains | [README](../README.md) |
| Know the parts, the routes and the terms we use | [How it works](how-it-works.md) |
| Follow the framework refactor | [Refactor plan](plans/backlog/framework-refactor.md), the only living plan |
| Start the local environment | [Running locally](../README.md#running-locally) |
| Set up or repair a cloud environment for Claude Code | [Cloud environment](ENVIRONMENT.md) |
| Report a bug or an idea, or read the AI policy | [Contributing](../CONTRIBUTING.md) |
| Have a new app created | [Start instruction for coding agents](../START-NIEUWE-APP.md) → [setup playbook](nieuwe-app.md); the start instruction describes the order, the playbook the execution |
| Try out the template with a real app | [ST-09 field trial](operations/st-09-praktijkproef.md): a generic protocol; the choice of app, the app data and the results stay in the separate app repo |
| Build a feature | Full: a brief of at most 20 lines, ultra: a spec from the [spec template](specs/_template.md); the skill `spec` holds both. Look for a fitting [app spec](specs/) or [template spec](template/specs/) first. The [workflow](framework.md#8-workflow) gives the order of review, tests and implementation. The golden path gives [example files per layer](gouden-pad.md#steps). |
| Build a resource with an owner per row | The [resource generator](gouden-pad.md#start-with-pnpm-newresource-naam) creates the skeleton when the spec is missing and the base code when the spec is approved. |
| Build an integration with an external service | Skill `new-integration`; [Golden path](gouden-pad.md#integration-with-an-external-service) |
| Find and try out UI components | [UI catalog](design-system-catalogue.md) |
| Adopt a design or house style | Skill `adopt-design`; mapping documents in [ontwerp/](ontwerp/_template.md) |
| Use tables, tabs, galleries and filters | [Data display and navigation](ui-data-display.md) |
| Split a form over several steps | [Step form](ui-stappenformulier.md) |
| Show a point in time relatively ("3 minuten geleden") | [Relative time](ui-relative-time.md) |
| Show an error reference for support | [Error reference](ui-error-reference.md) |
| Know what the app does when the network drops or when printing | [Offline notice and printing](offline-en-print.md) |
| Understand the architecture or the rules | [Framework](framework.md) |
| Review a PR | [Definition of Done](dod.md) |
| Run checks and collect CI results | [Agent workflow with evidence](operations/agent-doorloop.md#development-and-runner-checks) |
| Follow the steps of a route: lite, full or ultra | [Steps per route](operations/agent-doorloop.md#steps-per-route) |
| Read what a measurement of a session or PR means | [Measuring](operations/measurements.md) |
| Know what the role gate refuses and what the hooks do not see | [Limits of the role gate and the hooks](operations/gate-limits.md) |
| Change a shared skill or agent, handle a changed source skill or correct an accepted ADR | [Upkeep of shared skills, agents and ADRs](operations/maintaining-skills.md) |
| Know how the tests run in parallel | [Test execution](operations/testuitvoering.md) |
| Try a new skill, or prove that a changed text solves a lesson | [Trying a skill, and proving a text fix](operations/gedragsbaseline.md) |
| Measure tokens per role or run the baseline task | [Token baseline](operations/token-baseline.md) |
| Know what is still missing | [Open work](https://github.com/BramLambertJansen/template/issues) |
| Follow the conversion of the repository to English, or look up a Dutch term | [English conversion](english-conversion.md), [glossary](glossary.md) |
| Know what a template update changes | [Template changes](template-changelog.md) |
| Know which template version a server runs | `GET /api/health` returns `version` and, with `BUILD_SHA` in the image, `build` (`src/core/shared/template-version.ts`) |
| Create or recover an administrator, or recover a user who lost phone and codes | [Administrator runbook](operations/eerste-admin.md) |
| Handle an outage, abuse or a possible data breach | [Incidents](operations/incidents.md) |
| Replace `AUTH_SECRET`, or end every session at once | [Rotating `AUTH_SECRET`](operations/auth-key-rotation.md) |
| Know why a core part behaves the way it does | [Login logging and MFA](operations/loginregistratie.md), [focus of the error summary](operations/formulierfocus.md), [date picker](operations/datumkiezer.md), [error logging of idle database connections](operations/databasefoutlogging.md) |

## Agreements and background

Architecture decisions are in [template/adr/](template/adr/) and, for an app, in [adr/](adr/). A decision or spec with status `voorstel` describes intended work and is not yet permission to build. The agent procedure describes [the scope of core UI in the template](operations/agent-doorloop.md#routes-and-mini-spec-adr-0046) and [how you establish approval and build status](operations/agent-doorloop.md#finishing-the-pr-and-statuses).

## Working with agents

[AGENTS.md](../AGENTS.md) is the starting point for every coding agent. For Claude Code, [CLAUDE.md](../CLAUDE.md) and the rules, skills, roles and hooks under `.claude/` come on top of that. Other runtimes do not run those hooks automatically. In case of a difference the [framework](framework.md) applies (R-DOC-03).

Read the spec of the feature you build or review. Consult the [README](../README.md), this reading guide, decisions and reviews only when your task calls for it (R-DOC-05). A decision records the why. The owner assesses proposals and changes along the decision route of the framework.

## Maintaining the documentation

Describe how things currently work in concrete English: what a part does and what the reader must do, without marketing words or empty phrases. A technical term may stay if it is needed to understand the code. Planned work belongs in an issue, choices with their reason and consequences in decisions, and changes for app builders in the changelog.

Put agent procedures with the development instructions. Name the rule, the command and the expected outcome. Keep examples, edge cases, pitfalls, recovery steps, information for whoever takes over the work and the reason behind limitations where the builder needs them. Keep them findable from the reading guide or the agent instructions. When shortening, check that lessons from reviews and discussions are kept, also for agents that load an instruction on its own. When in doubt, the information stays.
