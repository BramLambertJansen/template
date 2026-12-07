# 0039 — Stack, provider neutrality and toolchain

Status: accepted

Revised: 2026-11-03 (#469): gewijzigd door [0057](0057-risicogestuurde-werkstraat.md) punt 8 (de organisatievoorwaarde)
Revised: 2026-11-12 (#696): door ADR 0089 punt 2 en 10, in punt 8 is de GitHub App de identiteit waarmee de agent pusht en PR's opent; het installatietoken is kortlevend en de sleutel van de App staat buiten het bereik van de agent
Revised: 2026-11-18 (#796): gewijzigd door [0093](0093-agent-onder-eigenaaraccount.md) punt 1, punt 8 vervalt: er is geen GitHub App of bot-account; de agent werkt onder het account van de eigenaar, met diens rechten
Revised: 2026-11-24: punt 7, Renovate blokkeert TypeScript 7 niet meer maar opent hem, zoals elke major, als eigen PR met label `major`; CI test hem meteen, mergen blijft pas na een ADR. Een verborgen major viel niemand op (eigenaarbesluit, aanleiding #967)
Revised: 2026-11-24: punt 6, pnpm 12 in plaats van 11, gewijzigd door [0110](0110-pnpm-12.md)
Revised: 2026-11-25: gewijzigd door [0111](0111-majorchecklist-in-plaats-van-adr.md) punt 1–4: punten 5–7 noemen geen versie meer (bron: `mise.toml` en `package.json`) en de gevolgregel vervalt: een major gaat via de majorchecklist, zonder ADR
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
