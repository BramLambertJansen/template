# App-template

Foundation for web apps that you build with code agents, with React, a Hono API and Postgres. The template includes login with two-factor authentication, account management, a UI kit and checks for code quality and data access.

The foundation is still in development. You choose hosting and a database provider per app.

Shared parts live in `src/core`; your own screens, routes and contracts go in the app layer. That way apps can take over updates from the template later.

Agents work with fixed instructions, feature specs, examples and checks. The owner decides what gets built and reviews changes. This way of working is part of the template.

To report a bug or an idea, or to read our AI policy, see [CONTRIBUTING.md](CONTRIBUTING.md). For a security weakness, follow [SECURITY.md](SECURITY.md).

## What is here

- React with Vite, TanStack Router and Query, React Hook Form and Tailwind.
- A Hono API with validated routes, permissions and fixed error responses.
- Better Auth with invitations, sessions and TOTP for admins.
- Postgres with migrations, role-based access and row-level security.
- A component catalog, forms and accessible navigation.
- A local database and mail server, tests and GitHub Actions.
- A container image that serves the web app and API on the same origin.

## Documentation

Start at the [reading guide](docs/README.md).

| Document | When you need it |
|---|---|
| [Framework](docs/framework.md) | Architecture and development agreements |
| [Open work](https://github.com/BramLambertJansen/template/issues) | What is planned and why |
| [Building a feature](docs/golden-path.md) | An extension from database to screen |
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

If something does not start, run `scripts/doctor.sh`: it gives a repair step per problem. `pnpm dev` says when a port is taken; how to choose other ports is in the [reference](docs/app-reference.md#reference-daily-work).

### Local accounts

`pnpm dev` creates an admin and a user, for local use only. Their addresses, the password and the code for your authenticator app are in the [reference](docs/app-reference.md#local-accounts).

## Cloud

You can also give tasks from a phone or browser, through a cloud session of Claude Code. Set up one environment for all repos from the template once, with the content of `scripts/cloud-environment.sh` as its setup script. The steps are in [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md#setup).

## Checks

| Command | Checks |
|---|---|
| `pnpm gate:fast` | Formatting, lint, types, architecture rules and unit tests |
| `pnpm gate:slow` | Database and integration tests, screen tests and schema snapshot |
| `pnpm ratchet` | Architecture and documentation checks against the existing baseline |
| `pnpm check:catalog` | Reachable UI examples, finite string variants, `@purpose` lines and style book rows |
| `pnpm check:shells` | Contract test per shell and a shell under every layout route |
| `pnpm check:storage-adapters` | Contract test suite on every storage adapter (`defineFileStorage`) |
| `pnpm build` | TypeScript and the production build of the web app |
| `scripts/doctor.sh` | The local development environment |
| `node scripts/kit/facts.mjs` | Available checks, registrations and document statuses |

Database and screen tests run in the runner container. See [ADR 0044](docs/template/adr/0044-tests-buiten-de-sandbox.md) for the setup and [the DoD](docs/dod.md) for checks per change. GitHub Actions runs the checks; branch protection is set up separately.

The [agent procedure](docs/operations/agent-walkthrough.md) describes task-bound core development, status bookkeeping based on owner decisions and automatic runner/CI follow-up. The agent processes the evidence; the owner decides on the content and merges.

## Starting a new app

Check the [supported operating systems](START-NEW-APP.md#supported-operating-systems) first. Then start through [START-NEW-APP.md](START-NEW-APP.md), the only start route. The [setup playbook](docs/new-app.md) has the steps after that. An app is made from [app-starter](https://github.com/BramLambertJansen/app-starter), not from this repository, and cannot take over a newer version yet.

A first app must still prove that starting goes smoothly; open work is in the [issues](https://github.com/BramLambertJansen/template/issues).

The template has the [MIT licence](LICENSE). An app keeps that text for the code of the starter, and chooses its own licence for its own code, or none.
