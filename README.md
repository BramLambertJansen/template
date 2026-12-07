# App-template

Foundation for web apps that you build with code agents, with React, a Hono API and Postgres. The template includes login with two-factor authentication, account management, a UI kit and checks for code quality and data access.

Shared parts live in `src/core`; your own screens, routes and contracts go in the app layer. That way apps can take over updates from the template later.

Agents work with fixed instructions, feature specs, examples and checks. The owner decides what gets built and reviews changes. This way of working is part of the template.

## What is here

- React with Vite, TanStack Router and Query, React Hook Form and Tailwind.
- A Hono API with validated routes, permissions and fixed error responses.
- Better Auth with invitations, sessions and TOTP for admins.
- Postgres with migrations, role-based access and row-level security.
- A component catalog, forms and accessible navigation.
- A local database and mail server, tests and GitHub Actions.
- A container image that serves the web app and API on the same origin.

The foundation is still in development. Audit logging is built; extended account management, background jobs and privacy features are on the [roadmap](docs/roadmap.md). A first app must still prove that starting and template updates go smoothly. You choose hosting and a database provider per app.

## Documentation

Start at the [reading guide](docs/README.md).

| Document | When you need it |
|---|---|
| [Framework](docs/framework.md) | Architecture and development agreements |
| [Roadmap](docs/roadmap.md) | Open work, priorities and acceptance criteria |
| [Building a feature](docs/gouden-pad.md) | An extension from database to screen |
| [Definition of Done](docs/dod.md) | Checking and delivering a change |
| [Agent instructions](AGENTS.md) | Working with a code agent; Claude Code also reads [CLAUDE.md](CLAUDE.md) |

## Running locally

For the supported development environment you need Ubuntu 24.04 or 26.04 (native or in WSL2), Docker Engine, [mise](https://mise.jdx.dev), GitHub CLI, `bubblewrap` and `socat`. The Claude Code sandbox uses the last two. The tool versions are in `mise.toml` and `package.json`.

After cloning, run the installation once:

```sh
scripts/bootstrap.sh
```

Then start the local environment:

```sh
pnpm dev
```

This starts Postgres and Mailpit, applies migrations and starts the API and web app. By default the web app is at `http://localhost:5173`, the API on port 8787 and Mailpit at `http://localhost:54324`.

Ports are in `.env.local`. With several apps, `node scripts/kit/nieuwe-app.mjs poorten --env` picks a free set and writes a missing `.env.local` with the matching ports in the database URLs, `SMTP_URL` and the origin; `pnpm dev` stops if `API_PORT` or `WEB_PORT` is taken.

If the local environment does not start properly, run `scripts/doctor.sh`. It checks the toolchain, sandbox packages, Docker, git hooks, the consistency of the ports in `.env.local` and whether the local stack can be reached, with a repair step per problem; the result is also in `.template/doctor-full.json`.

### Local accounts

`pnpm dev` creates the demo accounts below. The password is `lokaal-demo-wachtwoord`.

| Account | Role |
|---|---|
| `admin@template.test` | Admin, with TOTP |
| `gebruiker@template.test` | User |

Add the local admin to your authenticator app with this URI:

```text
otpauth://totp/localhost:admin%40template.test?secret=NRXWWYLBNQWWIZLNN4WXI33UOAWXG3DFOV2GK3BNGAYDAMBQGAYA&issuer=localhost&digits=6&period=30
```

These accounts and values are for local use only. For a first admin or account recovery in another environment, follow the [admin runbook](docs/operations/eerste-admin.md).

## Cloud

Giving tasks from a phone or browser (claude.ai/code, Code tab in the app) goes through a cloud session: a fresh clone in a VM from Anthropic. This setup is for Claude Code; other runtimes do not run the hooks and permission rules from `.claude/`, see the [agent instructions](AGENTS.md).

Once per account: one environment for all repos from the template, with network access **Trusted** and the content of `scripts/cloud-omgeving.sh` in the field "Setup script" (the field runs in the folder above the clone and installs every repo below it with `scripts/cloud-setup.sh`), and each session with one repo. The steps, what a cloud session does differently from local, the boundary of the sandbox and the problem diagnosis are in [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).

## Checks

| Command | Checks |
|---|---|
| `pnpm gate:fast` | Formatting, lint, types, architecture rules and unit tests |
| `pnpm gate:slow` | Database and integration tests, screen tests and schema snapshot |
| `pnpm ratchet` | Architecture and documentation checks against the existing baseline |
| `pnpm check:catalogus` | Reachable UI examples and finite string variants |
| `pnpm check:schillen` | Contract test per shell and a shell under every layout route |
| `pnpm check:storage-adapters` | Contract test suite on every storage adapter (`defineFileStorage`) |
| `pnpm build` | TypeScript and the production build of the web app |
| `scripts/doctor.sh` | The local development environment |
| `node scripts/kit/feiten.mjs` | Available checks, registrations and document statuses |

Database and screen tests run in the runner container. See [ADR 0044](docs/template/adr/0044-tests-buiten-de-sandbox.md) for the setup and [the DoD](docs/dod.md) for checks per change. GitHub Actions runs the checks; branch protection is set up separately.

The [agent procedure](docs/operations/agent-doorloop.md) describes task-bound core development, status bookkeeping based on owner decisions and automatic runner/CI follow-up. The agent processes the evidence; the owner decides on the content and merges.

## Starting a new app

Before installing, check the [supported operating systems](START-NIEUWE-APP.md#supported-operating-systems).

Start a new app through [START-NIEUWE-APP.md](START-NIEUWE-APP.md): that is the only start route, with the installation steps, the curl block and the task for Claude Code. The execution after that is in the [setup playbook](docs/nieuwe-app.md), which the agent follows to create the app, rename it and connect it to the template history.

The owner must enable **Settings → Template repository** before **Use this template** is available. A new app then gets a merge commit once that connects the history. Later updates go through the merge of a release tag (`git merge --no-edit template-v<x.y.z>`) on a branch and through a PR; see "Een template-update binnenhalen" in [`docs/nieuwe-app.md`](docs/nieuwe-app.md). Merge such updates with **Create a merge commit**, so the connection is kept; see [ADR 0040](docs/template/adr/0040-template-app-en-grens-core-app.md).

App-specific architecture decisions are in `docs/adr/`, with their own numbering; those of the template are in `docs/template/adr/`. The choice of hosting and a managed database follows at the first release.
