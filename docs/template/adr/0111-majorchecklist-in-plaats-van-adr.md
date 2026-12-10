# 0111 — A toolchain major goes via the major checklist, without an ADR

Status: proposed

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

An ADR because it makes a rule lighter (A3): R-PROV-04 asked for an ADR for every major of Node, pnpm or TypeScript.
Changes [0039](0039-stack-provider-neutraal-en-toolchain.md) points 5, 6 and 7 and the consequence line "Another major
version of Node, pnpm or TypeScript needs a new ADR". Assignment from the owner (24-11-2026, plan "update and keep up the
toolchain", PR 2). Proposal by the main session; the merge by the owner is the decision.

## Context

ADR 0039 recorded the majors as text: "Node 26", "pnpm 11", "TypeScript 6.0". As a result every major asked for an ADR,
even if only the version number changed. And every version was in three places: `mise.toml` or `package.json`, ADR 0039
and `AGENTS.md`. Those drifted apart. With pnpm 12 (ADR 0110, PR #984) it became clear what a major really needs:
reading the changelog, the full CI plus `gate:slow`, the cloud setup and `app:init`, the version the same everywhere,
and knowing how to roll back. That is a fixed list. What a major needs in code or configuration is in the PR and the
review; an ADR adds nothing to that (owner decision 25-11-2026).

## Decision

1. **Policy: highest within the trusted major.**

   | Tool | Rule |
   |---|---|
   | Node | Newest patch of the current LTS line. The next major only once it is LTS. |
   | pnpm | Newest version of the current major that is at least 7 days old (`minimumReleaseAge`). |
   | TypeScript | Newest version within the `peerDependencies` of the pinned typescript-eslint. |

2. **A major goes via the major checklist** in the PR description. The checklist is in one place:
   `.github/pull_request_template.md`, section "Major checklist".
3. **No ADR for a toolchain major**, not even if code or configuration changes along with it; the checklist and the
   review cover that. The general ADR rules of the framework still apply.
4. **The source of the version** is `mise.toml` (Node) and `package.json` (pnpm in `packageManager`, TypeScript). Rules
   and ADRs name no version: ADR 0039 points 5–7 and `AGENTS.md` refer to those files. Derived pins (the Node images in
   the Dockerfile and `compose.yaml`) stay equal to the source; checklist item 4 and `test/scripts/dockerfile.test.ts`
   guard that.
5. Unchanged: no Corepack, `package.json` is the only source for the pnpm version, Renovate hides no major but opens it
   as its own PR with label `major`, and Postgres 18 only once all intended providers offer it. A Postgres major does not
   fall under the checklist and still needs an ADR ([0042](0042-database-en-datapad.md)).

## Alternatives

- **Keep an ADR per major:** a lot of text for a version number, and three places that drift apart.
- **The checklist in the skill `opleveren`:** only Claude Code reads it; every runtime and the owner see the PR template.
- **No checklist, only CI:** CI does not cover the cloud setup and the changelog.

## Consequences

- `docs/framework.md` R-PROV-04 gets the new text and refers to the checklist.
- `AGENTS.md` no longer names versions.
- In `renovate.json` the descriptions refer to the checklist instead of "mergen pas na een ADR".
- What the checklist does not enforce (point 2) is a convention. Backlog and a ready next major are guarded by
  `pnpm check:toolchain` (plan PR 4).
- Done when: R-PROV-04, ADR 0039 (via this ADR) and `AGENTS.md` no longer name a fixed version and the checklist is in
  one place.
