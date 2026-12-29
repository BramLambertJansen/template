# 0039 — Stack, provider neutrality and toolchain

Status: accepted

Revised: 2026-11-03 (#469): changed by [0057](0057-risicogestuurde-werkstraat.md) point 8 (the organization condition)
Revised: 2026-11-12 (#696): by ADR 0089 points 2 and 10, in point 8 the GitHub App is the identity with which the agent pushes and opens PRs; the installation token is short-lived and the key of the App is out of the agent's reach
Revised: 2026-11-18 (#796): changed by [0093](0093-agent-onder-eigenaaraccount.md) point 1, point 8 lapses: there is no GitHub App or bot account; the agent works under the owner's account, with the owner's rights
Revised: 2026-11-24: point 7, Renovate no longer blocks TypeScript 7 but opens it, like every major, as its own PR with label `major`; CI tests it right away, merging still only after an ADR. A hidden major was noticed by nobody (owner decision, trigger #967)
Revised: 2026-11-24: point 6, pnpm 12 instead of 11, changed by [0110](0110-pnpm-12.md)
Revised: 2026-11-25: changed by [0111](0111-majorchecklist-in-plaats-van-adr.md) points 1–4: points 5–7 no longer name a version (source: `mise.toml` and `package.json`) and the consequence rule lapses: a major goes through the major checklist, without an ADR
Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Supersedes 0001, 0002 and
0005. Threshold: A4. Consolidation without a change in substance (owner decision 2026-10-21,
0038 Consequences); the zones in `src/core` are in [0040](0040-template-app-en-grens-core-app.md).

## Context

One web app per repository, built by agents. Every screen sits behind a login; development is fully local. The
template is the base for every app, and the hosting and database provider differ per app. Agents follow the rules literally,
so the toolchain is fixed and the rules are short and firm.

## Decision

1. **One package: SPA plus API** (was 0001). Vite + React SPA and a Hono API in one package (`src/web`, `src/api`,
   `src/shared`, with the core zone from 0040), on plain Postgres. The browser talks only to the API; the API reaches Postgres
   only via `withUser()` under the identity of the user ([0042](0042-database-en-datapad.md)). Details:
   `docs/framework.md` §2 and §6.
2. **No provider in the template** (was 0002 point 1). No provider SDK, config or workflow. Locally, plain
   Postgres and Mailpit run in compose.
3. **Plain Postgres** (was 0002 point 2). Roles, RLS and `app.current_user_id()` live in own migrations and `db/init/`;
   no `auth.uid()` or other provider functions.
4. **Hosting and managed Postgres are ports** (was 0002 point 3). An app picks them per ADR and adds an adapter in
   `deploy/<host>/` (`docs/framework.md` §3). Supabase and Vercel are the default preference of the owner, not of the
   template.
5. **Node 26** (was 0005), pinned exactly in `mise.toml`. No Corepack.
6. **pnpm 12** (was 0005; 12 since [0110](0110-pnpm-12.md)), only via `packageManager` in `package.json`; supply chain settings in `pnpm-workspace.yaml`.
7. **TypeScript 6.0** (was 0005). Move to 7 only with an ADR, not while typescript-eslint does not support it; Renovate does open
   the major as a PR, so that CI shows what breaks.
8. **Bot identity: a GitHub App** (was 0005) instead of a fine-grained token of a bot account: short-lived tokens,
   no extra seat, permissions per installation. No `workflows` permission, no admin. The owner pushes workflow changes from the template,
   not the bot (was 0005 Consequences). Until the App exists, the transition from 0017 applies.
9. **Tone of the rules** (was 0005). Short, firm instructions with a reason, without shouting in capitals: overly aggressive
   language leads to overreaction. Checks enforce, not the tone.

## Alternatives

- **Monorepo with three packages** (was 0001): more upkeep (configs, workspace links, build order) for the same guarantee.
- **Full-stack framework with server functions** (TanStack Start, React Router framework mode; was 0001): just as safe, but
  tied more tightly to the host; Hono keeps the exit route open.
- **Server rendering** (was 0001): gains nothing behind a login.
- **Supabase and Vercel in the template** (was 0002): faster for the first app, but every other choice means tearing things out first.
- **The full Supabase stack locally** (was 0002): closer to one provider, a lot of memory, and provider functions creep into
  migrations.

## Consequences

- Dependency-cruiser guards the boundaries between directories (was 0001).
- Release workflows, a smoke test against the provider and runbooks are work per app, at the provider choice (was 0002).
- Another major version of Node, pnpm or TypeScript needs a new ADR (was 0005).
