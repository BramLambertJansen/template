---
status: approved
namespace: production-database-guard
---

# Production database guard

## Goal

The scripts under `scripts/` that take a database URL refuse every database that is not local or the test database, so
an agent does not reach production or staging data by accident (ticket 32, fourth box). It is a safety net, not a
boundary (R-ROLE-10).

## Roles and who sees what

- **Agent** (any session, CI, any run without a terminal): local and test database only. Recognized by `CLAUDECODE` or
  `AI_AGENT`, both set in a Claude Code shell (measured 2026-12-22, which also had no terminal).
- **Person** in their own terminal: another database too, for three scripts, after typing the host name.
  This is slightly wider than rollout: it also covers `integration:switch` and the recovery options of `admin:create`.
- App users: n/a — no app code changes.

## Data changes (with grants)

n/a — no migration.

## Routes and error codes

n/a — no routes. A refusal is one line on stderr and exit code 1.

## Integration

n/a — no external service.

## Copy the shape of

- `scripts/seed.mjs` — the host check and its message; it moves to the helper.
- `scripts/db/schema-source.mjs` — house code in `scripts/db/` that the starter takes along.

## Reuse and UX

One helper, `scripts/db/database-guard.mjs`, Node built-ins only:

- `checkDatabase({ script, urls, allow, person, reason }, io)` resolves to `null` (allowed) or the refusal text. `urls` maps
  variable name to value, `allow` is `'local'` or `'local-and-test'`, `person` says whether the script has the person
  route, an optional `reason` says why not (added to the refusal), `io` is `{ env, interactive, ask }` (`interactive` a boolean, `ask(question)` a promise of the answer).
- `guardDatabase({ script, urls, allow, person, reason })` calls it with the real process (`isatty` on stdin and stderr, question on
  stderr), prints `✗ <text>` and exits 1 on a refusal.
- `checkMailTarget` in the same file uses the host lists for the mail server of `admin:create` and `account:recover`: spec [accountbeheer](accountbeheer.md),
  AC-38 to AC-40.

Hosts: local is `127.0.0.1`, `localhost`, `[::1]` (`.env.example`); test adds `test-db` (`db/test.env`). `test-pooler` and
the compose service `postgres` are not on the list: no script connects to them.

| Script | Variables | Guard |
|---|---|---|
| `scripts/admin-create.mjs` | `AUTH_DATABASE_URL`, `MIGRATOR_DATABASE_URL` | local and test; person route |
| `scripts/account-recover.mjs` (new) | `AUTH_DATABASE_URL`, `MIGRATOR_DATABASE_URL` | local and test; person route (spec [accountbeheer](accountbeheer.md), AC-57) |
| `scripts/integration-switch.mjs` | `MIGRATOR_DATABASE_URL` | local and test; person route |
| `scripts/db-migrate.sh`, through the new `scripts/db/migrate.mjs` | `MIGRATOR_DATABASE_URL` | local and test; person route only for `up`, `migrate` and `status` |
| `scripts/db-introspect.mjs` | `MIGRATOR_DATABASE_URL` | local and test; reachable outside the runner by setting two variables |
| `scripts/seed.mjs` | `AUTH_DATABASE_URL`, `MIGRATOR_DATABASE_URL` | local only, as today |
| `scripts/dev.mjs` | the four `*DATABASE_URL`: exported, else from `.env.local`, else (no such file yet) from `.env.example` | local only: it hands them to migrations, seed and API; `dev` passes only the variables it found, the rest is left to its user |
| `scripts/auth-schema.mjs` | none | not guarded: its `pg.Pool` never connects |
| `scripts/doctor.sh` | reads ports from `.env.local` | not guarded: compares numbers, never connects |
| `scripts/check-image.sh` | sets its own | not guarded: `db.invalid` or its own container |
| `scripts/kit/nieuwe-app.mjs` | `.env.example` | not guarded: `psql` connects, but only to the host in the committed `.env.example`, never `.env.local` |

`scripts/runner.sh`, `scripts/db-generate.sh`, `scripts/check-snapshot.sh` and the copies in `starter/scripts/` name no
URL and connect only inside `test-net`, which has no route out (`compose.yaml`). `scripts/kit/new-resource.mjs` uses no
database.

Texts, verbatim (`<script>` is `admin:create`, `account:recover`, `integration:switch`, `db-migrate <command>`, `db-introspect`, `seed` or `dev`):

- `<script> refuses: <NAME> is missing` (also when it is exported but empty)
- `<script> refuses: <NAME> is not a usable database URL (postgres://user:password@host:port/database; parameters only sslmode, sslrootcert, channel_binding, connect_timeout, application_name)`
- `<script> refuses: PGHOSTADDR or PGSERVICE is set and can redirect the connection; unset it`
- `<script> refuses: database on '<host>' is not local` (with `'local-and-test'`: `… is not local or test`)
- after that text, for a script with the person route: `; a person can run this in their own terminal, outside an agent session (docs/operations/eerste-admin.md)`
- the same place, for another `db-migrate` command: `; there only up, migrate and status are allowed`
- question: `<script> will connect to the database on '<host>'. This is not a local or test database.` and on the next line
  `Type the host name to continue, or press Enter to stop: `
- `<script> refuses: the typed host name does not match; nothing was changed`

## Acceptance criteria

- **production-database-guard/AC-1** — Given `checkDatabase` with `person: false`, when the host is `127.0.0.1`,
  `localhost` or `[::1]`, then the result is `null`; `test-db` gives `null` only with `'local-and-test'`; every other host
  (also `postgres`, `127.0.0.1.example.com`, `localhost.`, `127.1`) gives the "not local" text with that host.
  Test: `test/scripts/database-guard.test.ts`
- **production-database-guard/AC-2** — Given a URL whose host the drivers could read differently, then the "not a usable
  database URL" text, also on a local host and also with the person route: not parseable, a protocol other than
  `postgres:` or `postgresql:`, an empty host, a socket path (`%2Fvar%2Frun`), several hosts (`a,b`), any parameter outside
  the five (`host`, `hostaddr`, `port`, `service`, …), a `#`, a backslash, whitespace or a control character, or a path
  that is not one database name. `PGHOSTADDR` or `PGSERVICE` non-empty in `io.env` gives its own text.
  Test: `test/scripts/database-guard.test.ts`
- **production-database-guard/AC-3** — Given any refusal of AC-1, AC-2, AC-4 or AC-5, then the text contains neither the
  URL, the password, the user nor a parameter name or value; the host appears only in the texts that name `<host>`.
  Test: `test/scripts/database-guard.test.ts`
- **production-database-guard/AC-4** — Given another host and `person: true`, when `CLAUDECODE` or `AI_AGENT` is non-empty
  in `io.env`, or `interactive` is false, then the "not local or test" text with the pointer, and `ask` is never called.
  No argument or environment variable lifts this. Test: `test/scripts/database-guard.test.ts`
- **production-database-guard/AC-5** — Given another host, `person: true`, no agent variable and `interactive`, then `ask`
  is called once per distinct host outside the list, after all URLs passed AC-2; exactly the host name (outer spaces
  ignored) gives `null`, anything else, an empty answer or a closed input gives the "does not match" text.
  Test: `test/scripts/database-guard.test.ts`
- **production-database-guard/AC-6** — Given `admin-create`, `integration-switch`, `db-introspect`, `seed` (`APP_ENV=local`) and `dev`, each started without a terminal
  with a variable from the table on `db.example.invalid`, then exit code 1 with the refusal and no connection attempt.
  The guard comes right after the argument check, so before the registry check of `integration-switch` and before docker
  in `dev`. For `dev` the refusal holds for a value from `.env.local`, for one from `.env.example` when `.env.local` is
  missing, and for an exported one in both cases; with only local values and no `.env.local` it goes on to docker,
  also when `JOBS_DATABASE_URL` is in neither place or neither file exists. Test: `test/scripts/database-guard.test.ts`
- **production-database-guard/AC-7** — Given `scripts/db-migrate.sh <env file> <command>` with a fake `mise` and `dbmate`
  on `PATH`, then it runs `mise exec -- node scripts/db/migrate.mjs …`, which starts `dbmate` directly, so no mise `[env]`
  can replace the value after the check; `dbmate` gets exactly the checked value: an exported `MIGRATOR_DATABASE_URL` wins over the file (as
  dbmate and `node --env-file` do today), `${VAR}` in the file is not expanded, and `--env-file /dev/null` keeps dbmate
  from reading a file itself. With a refused value `dbmate` never starts. A missing env file is an error only when the
  variable is not exported; exported but empty counts as exported ("is missing"); a command that starts with `-` is refused. The exit code of `dbmate` is passed on (128 plus the number when a signal ended it);
  without `dbmate` on `PATH` it is 1 with "dbmate did not start". An env file argument with `://` in it is refused without echoing it.
  Test: `test/scripts/db-migrate.test.ts`
- **production-database-guard/AC-8** — Given all files under `scripts/` and `starter/scripts/`, then those that contain
  `DATABASE_URL` or import `pg` are exactly the scripts in the table plus `scripts/db/migrate.mjs`, and each guarded one
  imports and calls the helper (`db-migrate.sh`: calls `migrate.mjs`). A new script that names `DATABASE_URL` or imports `pg` is red
  until it is guarded or listed with a reason. Test: `test/rails/database-guard-scripts.test.ts`
- **production-database-guard/AC-9** — Given `db-migrate.sh` with a command other than `up`, `migrate` or `status` (`drop`,
  `down`), when the host is not local or test, then the "there only up, migrate and status" text, without a question, and
  `dbmate` never starts; on a local or test host the command goes to `dbmate`. Test: `test/scripts/db-migrate.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Pooler and direct host differ at a provider | two questions, one per host | n/a |
| A person starts the script from an agent session (`!` command, inherited terminal) | refused: open a separate terminal | n/a |
| `ssh` without a terminal | refused; use `ssh -t` | n/a |
| A remote host as an IPv6 address | "not a usable database URL": use the host name | n/a |
| `PGHOST` is set | ignored: the URL always names a host, and that wins in `pg` and dbmate | n/a |

## Also affects

One build PR; the owner lands it (`scripts/**`, `.kit/**`):

- `docs/framework.md` R-REL-01, added before `(fw)`: "; the database scripts under `scripts/` refuse a database that is not
  local or test; only `admin:create`, `account:recover`, `integration:switch` and `db-migrate.sh` accept another one, after a person types the
  host name in their own terminal (a safety net, spec production-database-guard)".
- `docs/framework.md` R-DB-07 (and its copy in `.claude/rules/database.md`): "never by hand on production" gets the exception of a
  person with `scripts/db-migrate.sh` as a step of an approved release.
- `docs/operations/eerste-admin.md`: the question, a separate terminal, `ssh -t`, and migrations by the same route
  (only `up`, `migrate` and `status`).
- Specs `accountbeheer` (Roles, and the edge row "`admin:create` does work elsewhere") and `koppelingsregister` ("Set without a
  screen"); the headers of `scripts/admin-create.mjs` and `scripts/integration-switch.mjs` ("Works in every environment").
- `.kit/starter.json`: `scripts/db/database-guard.mjs` and `test/scripts/database-guard.test.ts`. `scripts/db-migrate.sh`,
  `scripts/db/migrate.mjs` and their test are on that list too, because `scripts/dev.mjs` calls the first.
- `.kit/floor.json` and spec `floor-list` AC-4 (two of the test files), and a changelog fragment with
  "Bij een update": `admin:create` and `integration:switch` outside local now need a terminal.
- `test/scripts/dev.test.ts`: its fixture also copies `scripts/db/database-guard.mjs` (Test plan).
- Ticket 32, fourth box: it promises more than this. When ticking, narrow it to "A check, with tests on the floor list,
  keeps the database scripts away from every database that is not local or test" and point to Out of scope here.
- `docs/ENVIRONMENT.md` says nothing about this and stays as it is. No ADR: no check is weakened
  (R-WORK-06); the exception in R-DB-07 is the owner's decision under OV-3.

## Out of scope

What this does **not** stop, for an agent that sets out to do it or simply takes another road:

- a self-written script, `psql`, or dbmate called directly; clearing the agent variables and faking a terminal;
- `src/api/server.ts`, `pnpm test:e2e` or the integration tests started directly with another URL;
- a provider login through MCP or a CLI, a dump or export, and a tunnel or proxy that listens on localhost;
- an agent runtime that sets neither variable but does give its shell a terminal.

Real protection comes from separate passwords that never reach an agent's machine and closed network access; that
follows with the choice of host.

Later, with a trigger: the first deploy job has no terminal and needs its own route (its identity plus the owner's
approval, R-REL-01, not a flag). That is a new spec.

## Test plan

Risk work: a separate tester writes the three test files first; the developer first adds stubs with the final signatures.
Every spawned test sets `CLAUDECODE`, `AI_AGENT`, `PGHOSTADDR`, `PGSERVICE` and the URLs itself, so the outcome does not
depend on the session that runs it. Hosts in tests end in `.invalid`. The `dev` cases of AC-6 run
in a temporary folder with a fake `docker` on `PATH`, otherwise they could start the real stack. `database-guard.test.ts`
goes to the starter, so it imports no factory test helper (`test/scripts/starter-manifest.test.ts`).

Titles for the floor list: `production-database-guard/AC-1 only a local or test database passes: $label`,
`production-database-guard/AC-4 an agent or a run without a terminal cannot approve another database: $label`,
`production-database-guard/AC-6 $script refuses another database before it connects` and
`production-database-guard/AC-8 every script that takes a database URL is guarded or listed with a reason`.

Existing tests that change (R-TEST-02): `AC4_FILES` in `test/rails/floor-list.test.ts`, and the fixture of
`test/scripts/dev.test.ts`, which copies `dev.mjs` into a temporary folder and so needs its new import too; its assertions stay. `test/auth/roles.int.test.ts` (the seed texts stay,
`admin:create` runs on `test-db`) and `test/integrations/script.int.test.ts` stay green unchanged. Once by a person, because
no test has a real terminal: `scripts/db-migrate.sh` with `db.example.invalid`, a wrong and a right answer.

## Open questions

- **OV-1 ✅ decided** — Strictness: only local and test; every other database is refused, staging too. The exception for
  rollout is worked out in this spec, and the owner merges the PR (owner, 2026-12-22).
- **OV-2 ✅ decided** — Form of that exception, under OV-1: a person types the host name in their own terminal. It does not
  loosen OV-1 for an agent; the owner confirms it by merging.
- **OV-3 ✅ decided** — A person may migrate a real app's database from their own terminal, only as a step of an approved
  release: after typing the host name, with only `up`, `migrate` and `status`, not `drop` or `down`. R-DB-07 gets that
  exception (owner, 2026-12-22).
