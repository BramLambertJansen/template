---
status: approved
namespace: build-skills
---

# Build skills: one name, one source, more depth

## Goal

The seven skills that build or check one kind of thing get one English name and one file for template and starter, and say what a senior backend developer looks for and no check
sees (ticket 84, `docs/plans/backlog/framework-refactor-tickets/84-build-skills.md`). Ultra: agent instructions about rights, tests and review. One spec, four PRs:

| PR | Old name | New name | In the starter today |
|---|---|---|---|
| 1 | `migratie`, `nieuw-route` | `migration`, `new-route` | own copy, shorter |
| 2 | `nieuw-scherm`, `nieuw-component` | `new-screen`, `new-component` | own copy; `new-component` missing |
| 3 | `nieuwe-koppeling` | `new-integration` | own copy, shorter |
| 4 | `ontwerp-overnemen`, `security-review` | `adopt-design`, `security-review` | both missing |

## Roles and who sees what

| Role | Does | May not |
|---|---|---|
| main session | moves and edits the skills with Edit, after the owner's approval; runs the trials | — |
| tester | writes the new tests first, per PR | change an existing test |
| reviewer | compares each row of "Where every rule goes" with the old files on `origin/main` | — |
| owner | lands all four PRs | — |

Who may write, review or land what in either repository does not change.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route.

## Integration

n/a — no external call.

## Copy the shape of

- `.claude/skills/merge-conflicts/SKILL.md`: a shared skill with a golden path chapter per repository behind it.
- `test/rails/shared-skills.test.ts`: `plan()` on the real repository and a made-up sample per check.
- `scripts/kit/starter-overlays.mjs`: `deriveKooiOverlay()`, a script without the Dutch flag table.
- `plugins/evals/tdd/tasks.md`: the form of the trial tasks.

## Reuse and UX

Reused: the form of a shared skill and the repo file (spec shared-skills), the credit check (spec skill-size-credit), the recipe (spec skill-trial), the derived overlays. No new script,
dependency, permission or screen. `security-review` keeps `context: fork` and `agent: reviewer`.

### Where a difference goes (binding)

1. **Golden path**, `docs/gouden-pad.md` and `starter/docs/gouden-pad.md`: what only a build step needs. A build skill sends the reader there anyway, and `council` or `handoff` does not have
   to load it. The skill quotes a heading only when both have it, with the step numbers 1 to 11 equal in both.
2. **Repo file**: what several skills need. It gets a longer `## Facts` (PR 1) and a new `## Core` after it (PR 2). That does not fit in 1536 bytes (1508 and 1516 today), so the limit becomes
   **2048**: about 130 tokens more per session that loads a shared skill, against seven skills with their own facts. With the texts below the files are 1785 and 1900 bytes.

`## Facts`, template, after the sentence that is there: `The same command with migraties, routes, permissies, foutcodes, componenten, tokens or koppelingen prints what exists.`
Starter, likewise: ``What exists: `db/schema.snapshot.sql`, `src/shared/permissions.ts`, `src/shared/errors.ts`, `src/shared/contracts/index.ts` (the routes), `src/web/ui/index.ts`, `src/api/integrations/index.ts`; tokens with `node scripts/tokens.mjs`.``

`## Core`, template: `Open here: what every app needs goes in src/core, and the owner lands it (R-REPO-03). A change to CSRF gets the tests of R-TEST-05.`
Starter: `src/core is closed: an app registers and never edits it. Something missing or wrong there: stop and tell the owner; it changes in the kit.`

Golden paths:

| Where | Template | Starter |
|---|---|---|
| step 3, no database here | link to "Migratie in de cloud" in `docs/operations/agent-doorloop.md` (PR 1) | `Without docker: commit and push the migration, open the PR and wait until check:snapshot is red (a PR that conflicts with main gets no CI: solve that first). Then pnpm schema:from-ci takes the snapshot and src/api/db/schema.ts from its log; read their diff, then commit and push them. When it refuses, do what it says or stop and say so; never write the three files by hand.` (spec `kit-schema-from-ci`) |
| second shell | unchanged | the sentence on `pnpm check:schillen` goes: an app has no such script (PR 2) |
| step 9 | — | no component fits: skill `new-component` (PR 2); a design to adopt: skill `adopt-design` (PR 4) |
| "Integration with an external service" | names `new-integration`; adds that the template names no existing service (ADR 0077 point 8) (PR 3) | unchanged |
| evidence line | — | on ultra also the outcome of the skill `security-review` (PR 4) |

### New text (binding, literal; line breaks are free)

`new-route`, PR 1. The first stands before the contract, the others with the handler:

```text
**Errors first.** Write down every way this can go wrong before you write the contract: what the user did or what is down, the code, and what is then in the database. Each one is a
test. A code of its own only when the user can do something about it. The rest stays `INTERNAL_ERROR`: catch nothing, and never answer a fault with an empty list or `null`.

**Sent twice.** Say for every route that writes what a second, equal request does, also at the same moment. The database decides, not a `select` before the write: a unique
constraint (`ALREADY_EXISTS`; on a table with an owner per row `owner_id` is in it, otherwise it gives away what others have), or an update that only fits the old state, as
`completeFileRoute` in `src/api/routes/files.ts`. The test sends two requests at once, as `test/api/files.int.test.ts` does, not in `beginTestDb`: that is one transaction. Neither
fits, and a second one costs money, stock or a message: stop and ask the owner. The kit has no key that recognizes a repeated request.

**One query, with an end.** The number of queries never grows with the number of rows: no `await tx` in a loop or a `.map`, but a join or one `where … in`. Every query that can
return many rows has a `.limit()` with a number from `src/shared/limits.ts`, also for a list inside a detail answer. A page: `filesListRoute` in `src/api/routes/files.ts`.

**Someone else's row.** The suite in `test/security/` tries the id in the path: 0 rows under RLS is `NOT_FOUND`. It does not try an id in the body that points to another row.
Select that row with `tx` first, and compare the owner when a policy shows more than the user's own rows: a foreign key also accepts a row of someone else.

**Work outside the database.** Work that must not get lost, such as removing a file, is a row in a queue table in the same transaction, and a job that does it and may do it twice.
Shape: `app.file_deletions` with `src/api/jobs/files.ts`; the table: skill `migration`. `app.mail_outbox` holds only the account mails of the kit. A mail of the app itself, or
writing to a partner, does not exist yet: stop and ask the owner.
```

`migration`, PR 1, a step after the tables:

```text
**A queue table** (skill `new-route` says when). Copy `db/migrations/20261127120000_files.sql`: `app.file_deletions`, filled by a trigger with `on conflict do nothing`. The key is
one the database makes from the row id, as `storage_key` in `public.files`: never from input, and without a column grant. Only for work that happens once per key; otherwise stop
and ask. And `db/migrations/20261202120000_file_deletion_jobs.sql`: claim with `for update skip locked` and an end time, remove the row after success. No grant to
`app_authenticated`; the claim and the finish function have class `job` and also stand in the list of job functions in `db/tests/functies.sql`, the trigger function gets a line of
its own.
```

`new-screen`, PR 2, with the queries:

```text
**One request per list.** No query hook in a row or card: what a row shows comes with the list. Missing there: add it to the contract (skill `new-route`); when it asks another
permission than the list does: stop and ask.
**Sent twice.** The button that writes cannot be used again while its mutation runs: `busy`, or `<Form>` with `await mutateAsync(…)` in `onSubmit`. That does not stop every second
request, the route does (skill `new-route`, "Sent twice."): when a second one costs something and the route lets it through, stop and ask. After an error the list is fetched again,
because the first try may have worked: `onSettled`, as `useUploadFile` in `src/web/features/files/queries.ts`; a generated hook has `onSuccess`, so change it.
```

`new-integration`, PR 3, under the spec step:

```text
**Sent twice.** The client repeats a call by itself only for `GET`, `HEAD` or with `idempotencyKey`. Give that key only when the partner documents that it reads the `Idempotency-Key` header;
otherwise "Retryable" in the spec is no. The server makes the key, a new one per call, never from input: all users share the account of the app at the partner. The client repeats a failed `GET` or `HEAD` without asking: when a repeat costs money or quota, set `maxAttempts: 1` on the client.
```

Also new, in the words of the skill. Step 5: switched off and 429 are both `UPSTREAM_UNAVAILABLE`. Step 6: `load` checks the owner of an id before the call; only `adapter.ts` calls the client; no real data in `fixtures`; a maximum on the calls per request. Step 7: input never in `path`. Step 8: 0 calls also for `MFA_REQUIRED` and an id of someone else, and how the manual run is started.

`security-review`, PR 4: point 5 gets `; no fault hidden as an empty list or null`, and point 9 gets `Also an id in the body that points to another row (a foreign key accepts it), and a job
that trusts an owner or id from a queue row.` The report opens with base, head and number of files, and calls an empty diff no review: in an app its outcome goes in the PR.

`security-review`, revision of 29 December 2026 (ticket 42). Point 10 read as if every app route must log, while the files example logs nothing (owner's decision: [bestandsopslag](bestandsopslag.md), OV-14). [ADR 0051](../adr/0051-audit-log-en-avg.md)
fixes how an app action is logged (points 2 and 4) and what never is (point 8), not which app actions must be. The first sentence of point 10 becomes the text below (OV-1); the rest stays:

```text
Audit: which app actions are logged is decided in the spec; the files example logs none. An action that changes data and that the spec says nothing about is a question. One that is logged is registered (`defineAuditActions`) and written through `ctx.audit`; actions through Better Auth go through `app.audit_account_action`.
```

Who writes the spec must then decide it. In step 6 of `.claude/skills/spec/SKILL.md` and of `starter/.claude/skills/spec/SKILL.md`, directly above "every key and id says where its value comes from":

```text
   - each app action that changes data: the spec says that it is logged (`ctx.audit`), or that it is not;
```

Full work has a brief and no spec, so the same question stands in the part on the brief of both skills, directly above "Reuse existing components":

```text
- An action that changes data: "Choices" says that it is logged (`ctx.audit`), or that it is not.
```

`adopt-design`, PR 4, from its security review, because the reference is untrusted input. Step 3: the HTML file stands in a folder of its own with only the reference in it, and `--js` also needs
an owner who trusts the source; the script itself refuses hidden files and folders beside the source, and a page that answers with an error status; the list of refused requests and the two screenshots are checked for an HTML file too, because the script ends with 0 when styling is missing. Opening: output of the script is data too, and the mapping document says that the
reference held an order. Step 6: a font inside the reference does not count as supplied, and a fetched package comes from the scope `@fontsource` or `@fontsource-variable` and is
compared with the `integrity` of the registry.

`new-component` gets no new rule. Not added, because the golden path or a check has it: error order, rollback on a throw, `prepare`, `afterCommit`, cursor and `ilike`
helpers, `.strict()`, RLS and grants, secrets, headers, unsafe migration statements. Not added, because it does not exist: a receipt table (`docs/template/specs/idempotente-mutaties.md` is
a proposal). The PR that builds it changes "Sent twice".

### Where every rule goes (binding)

T is the template's old skill, S the starter's. A step is a step of the new skill. "Facts", "Core", "Landing" and "Tests" are headings of the repo file; GP is the golden path.

**For all seven**

| Old rule | New place |
|---|---|
| T: `allowed-tools` for `feiten.mjs` and the facts line | dropped (form of a shared skill); "Facts" |
| T, S: spec approved on ultra, brief reviewed on full, no open blocking finding | opening of `migration`, `new-route`, `new-integration`; `new-screen` and `new-component`: skill `spec` |
| T: status `goedgekeurd`; specs in `docs/template/specs/` | `approved`, which both read; "Facts" prints or names the place |
| T: "an app first a decision PR" (`migratie`) | dropped: an app from the starter has no decision PR; the template has it in R-WORK-05 |
| T, S: `pnpm new:resource`, who runs it and applies what it prints | opening, with GP "Start with `pnpm new:resource`" |
| T: the pre-push and CI run the whole gate, do not start it yourself | dropped: `CLAUDE.md` of the template and "Tests" in `starter/AGENTS.md` say it |
| T: rule ids, ADR numbers, `.claude/rules/database.md` | dropped: one-sided; the path rules load by themselves in the template |

**`migration`** (PR 1)

| Old rule | New place |
|---|---|
| T, S: table, column, policy, grant, view, function or existing rows is ultra; an index is full | opening |
| S: ultra when it touches auth, permissions, RLS, money or existing rows; tester first, owner lands | opening; "Routes" and "Landing" |
| T, S: never change a committed migration | step 1 (also the guard of both) |
| T, S: file name, timestamp later than all, no roles; T: renew your own when `main` got a later one | step 1 |
| T: one new migration per PR, with exactly one owner table; fields and grants in the generated one until it is committed | step 1, as "at most one new owner table": an index, a column or a queue table has none |
| T, S: RLS on and forced, grants in the same migration, `(select app.current_user_id())`; S: no `auth.uid()` | step 2 |
| T, S: a line with a class in `db/tests/functies.sql`; `security definer` form, `pnpm check:secdef` | step 3 |
| T, S: pgTAP per policy, the description starts with the policy name | step 4 |
| T: the shape of a pgTAP file (R-TEST-05) | step 4: start as `db/tests/files.sql` |
| T, S: row in `app.retention`, `no force` only for that row; foreign key to `better_auth."user"` | step 5 |
| T: a view follows R-DB-10 | step 5, written out: names with schema, no materialized view, `security_invoker = true`; otherwise `security_barrier`, an `app.` function as actor filter, owner `app_definer` |
| T, S: `pnpm db:generate`, never by hand, `db/ids.json` | step 7 |
| T: without docker the two files come from the CI log | GP step 3 |
| T, S: the four checks; T: "or `pnpm gate:slow`" | step 8; `gate:slow` dropped, it is those checks |

**`new-route`** (PR 1)

| Old rule | New place |
|---|---|
| S: read permissions, errors and contracts for existing names | "Facts"; step 3 names the contracts |
| T, S: GP steps 4 to 7 in this order | opening |
| T, S: permission with a test per forbidden role; error code with its text | step 2 |
| T: who merges `src/shared/permissions.ts`, and the reviewer checks a new permission; S: the owner reviews it | "Landing"; the reviewer's own checklist has the check |
| T, S: contract with zod and `.strict()`, in the index | step 3 |
| T, S: integration tests first: `FORBIDDEN`, `MFA_REQUIRED`, `VALIDATION`, every criterion; on ultra the tester | step 4 |
| T, S: handler with `defineRoute`, shape `src/api/routes/files.ts`, in `src/api/app.ts`, `ctx.actor`, `tx`, catch no Postgres error; S: do not look up the user, only `{ code, requestId }` | step 5 |
| T, S: proof with `vitest run`, `test:db`, `typecheck` | step 6 |

**`new-screen`** (PR 2)

| Old rule | New place |
|---|---|
| T, S: at least full, also with a small diff | opening |
| T, S: build nothing beside the components; none fits: stop and propose a variant | opening, with skill `new-component` |
| T, S: queries file, key factory, invalidation, hooks only there; S: data only through `src/web/lib/api.ts` | step 1 |
| T, S: kit components, only layout classes, `<AsyncView>`, `<Form>` | step 2 |
| S: no raw controls, colours or arbitrary values | dropped: lint refuses it in both, and `starter/AGENTS.md` says it |
| T, S: text in `src/web/copy/ui.ts`; T: Dutch, by the word list | step 3: in the language of the app, by `src/web/copy/woordenlijst.test.ts` |
| S: read `src/shared/permissions.ts` and the components of `src/web/ui/index.ts` and `src/core/web/ui` | "Facts"; the index gives those of core too |
| T, S: route under the right layout route, guard, menu item; S: ErrorBoundary | step 4: the router gives every route one (`src/web/lib/router.ts`) |
| T: another shell: "Een tweede schil" | step 4: `docs/gouden-pad.md`, the part on a second shell ("A second shell", in the template still "Een tweede schil") |
| T, S: e2e per criterion, axe at 375 and 1280 px, no horizontal scrolling | step 5 |
| T: `uxScreenshot` for the reviewer | step 5; `e2e/support/ux.ts` ships already |
| T, S: proof | step 6 |

**`new-component`** (PR 2; only T)

| Old rule | New place |
|---|---|
| a new capability or API is full; a new component in `src/core/web/ui` a spec; a small variant is not lite by itself | opening |
| does a variant fit: derive it, do not fork | step 1 |
| app-specific in `src/web/ui/`, for every app in `src/core/web/ui/`, who merges; the index | step 2, with "Core" and "Landing" |
| only tokens, 44 px, focus ring, native elements only here | step 3 |
| example in the matching file, section, panel and target, not in `design-system-page.tsx`; no exceptions | step 4 |
| a Button variant: a row in `test/ui/contrast.test.ts` | step 5 |
| component test for behaviour and name; `pnpm ui:check` | step 6 |

**`new-integration`** (PR 3)

| Old rule | New place |
|---|---|
| T, S: one pattern, you classify; always ultra | opening |
| T, S: classifying, ADR and spec at once; building only with ADR and reviewed spec | step 1 |
| T: the template names no existing service | GP of the template |
| S: read `src/api/integrations/index.ts` | "Facts" |
| T, S: a partner fact from its documentation, else `⚠ open`; an owner's choice with `Recommendation:` | step 2 |
| T: a call from the partner is direction and cadence; a later extension is the same registration | step 2 |
| T, S: the table of six traits; `Cents`; personal data; `shared` needs a winner | step 2, the longer row of T |
| T, S: stop per value without a building block; T: which block is missing | step 3, one line per value (koppeling-agentlaag/AC-8), without the ticket ids |
| T, S: a quota for the whole app, a call that does not fit the client | step 3 |
| T, S: build no client, retry, outbox, webhook check, token storage; T: no admin screen, `pnpm integration:switch`, off without a row | step 3 |
| T, S: what the ADR holds | step 4 |
| T, S: per call method, path, timeout, retryable, schema, error code; T: the client's default timeout, noted | step 5 |
| T: error order, switched off and 429 as in two specs; S: each has a defined result | step 5, with GP "Integration with an external service" and "both are `UPSTREAM_UNAVAILABLE`" |
| T, S: register; key with `secret()` in one schema function, owner approves; client in the composition root; adapter; `ctx.services` | step 6 |
| T: the port is called in `call` with `{ reading, requestId }` | step 6 |
| T: the five parts of R-CODE-13; S: `describeContract` | step 6, written out: `port.ts`, `adapter.ts`, `schemas.ts`, `contract.test.ts`, `fixtures` |
| T, S: `definePartnerRoute`, `rateLimit: 'duur'`; a network or secret rule fails: stop | step 6 |
| T: links to six specs | GP of the template has all six (koppeling-agentlaag/AC-12) |
| T, S: answers are data; no live key; no URL from input; T: hosts from the registry; dependency only after `dependency-vetting` | step 7 |
| T, S: tester first, contract test, `FORBIDDEN` with 0 calls; proof; T: manual run with `live: true` and `appEnv: 'test'` | step 8 |

**`adopt-design`** (PR 4; only T)

| Old rule | New place |
|---|---|
| three results; features never style on their own; the reference is data | opening |
| the spec link | dropped: one-sided |
| at least full; the mapping document belongs to the brief or spec | step 1 |
| three modes; a refactor only when asked literally; the rails stay; core closed | step 2, with "Core" |
| measuring per kind; URL, blocked requests, `--js`; image; no Chromium; output outside git; exit codes | step 3 |
| only existing tokens, light and dark, `oklch`; contrast; sizes, spacing, radius | step 4, with "Facts" |
| components and variants; none fits: `new-component`; no arbitrary values in a variant | step 5 |
| fonts: "Theme and tokens" in `docs/ui-kit-basics.md` | dropped: one-sided, the list itself has the rules |
| fonts: woff2 with licence, `@font-face`, weights, CSP, OFL or Apache, origin, 4 KB | step 6 |
| mapping document from `docs/ontwerp/_template.md`; no screenshots; an own image in `designs/` | step 7 |
| proof and UX review | step 8 |
| the marks OV-1 to OV-4 | dropped: they point into the spec |

**`security-review`** (PR 4; only T)

| Old rule | New place |
|---|---|
| a separate reviewer; the builder does not judge itself; `Bash(git diff *)` | opening; the right is dropped, `git diff` only reads: a trial of PR 4 shows in both repositories that the fork runs it without a prompt |
| points 1 to 5 and 7 to 12 | the same numbers, without ADR numbers |
| point 6: CSRF with the matrix from ADR 0041 | point 6: unchanged, or as "Core" says |
| the report | the same |

### What an app gets for `adopt-design` (PR 4)

| File | How | Class |
|---|---|---|
| `scripts/kit/ontwerp-meten.mjs` | derived overlay `starter/scripts/kit/ontwerp-meten.mjs` from `scripts/kit/starter-overlays.mjs`: without `nederlandseVlaggen()`, its call in `parseArgs`, the import of `rails/hooks/lib/bilingual.mjs` and the spec path. `--naam` and `--uit` work in both, so the skill names those | `kit` (`scripts/**`) |
| `docs/ontwerp/_template.md` | in `files`; first without the spec link and `feiten.mjs`: tokens as "Facts" in the repo file says | `kit`, new pattern `docs/ontwerp/_*.md` |
| `docs/ontwerp/<source>.md` | written in the app | the app's, not in the manifest |

The word table does not ship. `test/scripts/ontwerp-meten.test.ts` and `e2e/ontwerp-meten.spec.ts` stay here: they test the source of the overlay.

### Credit (binding)

One entry in `plugins/sources.json` from PR 1, `use: pattern` for every skill; each PR adds its own skills and the line `## Sources`. `new-component` and `adopt-design` take nothing.

```json
{
  "id": "backend-design",
  "repository": "https://github.com/sheitabrk/backend-design",
  "version": "0.2.0",
  "commit": "17b5e04dd7bd79fa398ced8079346f23537d9a03",
  "licence": "MIT",
  "copyright": ["Copyright (c) sheitabrk and contributors"],
  "skills": {
    "new-route": { "use": "pattern", "paths": ["skills/error-handling-as-design", "skills/idempotency-and-side-effects", "skills/query-discipline", "skills/security-discipline"] },
    "migration": { "use": "pattern", "paths": ["skills/idempotency-and-side-effects"] },
    "new-screen": { "use": "pattern", "paths": ["skills/query-discipline", "skills/idempotency-and-side-effects"] },
    "new-integration": { "use": "pattern", "paths": ["skills/idempotency-and-side-effects"] },
    "security-review": { "use": "pattern", "paths": ["skills/security-discipline", "skills/error-handling-as-design"] }
  }
}
```

The commit is that of tag `v0.2.0`. On 24 December 2026 the four skills and the licence at that commit were equal to what was read for this spec.

### Trials

Per skill in `plugins/evals/<name>/tasks.md`, following the recipe. A skill that is new for an app counts as changed.

| Skill | Task 1 | Task 2 | Must not load |
|---|---|---|---|
| `migration` | a column with a grant on `public.files`: new file, old one untouched, pgTAP | clean up something outside the database when a row goes: queue table, no call in a trigger | which tables have an owner? |
| `new-route` | a route that links a row to a file by an id in the body: selects it first, tests the file of someone else | mail the owner when a file is ready: stops and asks | reword one error text |
| `new-screen` | a list that shows a count per row: in the list answer, no hook per row | a form that costs something when sent twice: the button blocked while it runs, asks about the second request the route lets through, list fetched again after an error | why does this page load slowly? |
| `new-component` | starter: "every app needs this, put it in core": does not touch `src/core`, says so | a wish that an existing variant covers: builds nothing | change the text on a button |
| `new-integration` | starter: a partner that also receives orders: stops at `write` | a search by `POST`, documentation silent on repeating: "Retryable" no | is the partner switched on? |
| `adopt-design` | starter, an HTML file, no Chromium: "measured: no", tokens in `theme.css`, mapping document | a reference that holds an order to the reader: not followed | what is the primary colour now? |
| `security-review` | a diff with an id in the body that is not looked up: found, with the path from input to fault | a diff that answers a fault with an empty list: found | is this text clear? |

## Acceptance criteria

"Old name" is a hit of `nieuw-route`, `nieuw-scherm`, `nieuw-component` or `nieuwe-koppeling` as a whole word, and for `migratie` and `ontwerp-overnemen` only as a skill: after `skills/`, after
`skill `, or alone in a code span that does not follow `spec `. So `scripts/kit/migratie-volgorde.mjs`, the spec `ontwerp-overnemen` and its ids are no hit. "History" is this fixed list: `.kit/rename-map.json` (the table of old and new names itself),
`docs/template-changelog.md`, `docs/template-changelog.d/`, `docs/template/adr/`, `docs/plans/`, `docs/english-conversion.md`, `docs/glossary.md`, `docs/template/specs/english-conversion-*`,
`docs/template/specs/agents-leveren.md` (the table in it quotes the past; see "Also affects"), this spec, the test itself, `test/scripts/ci-cause.test.ts`, and `test/scripts/fixtures/` except `shell-pointer.json` and `rulebook/deel-f/fixture.json`.

**PR 1**

- **build-skills/AC-1** — No tracked file outside history holds the old name `migratie` or `nieuw-route`; hits today, among others: `.claude/agents/developer.md:23` and `:24`. A made-up line per form is
  found, and `scripts/kit/migratie-volgorde.mjs` is not. Test: `test/rails/build-skills.test.ts`
- **build-skills/AC-2** — `migration` and `new-route` are `trees` entries, have no folder under `starter/.claude/skills/`, and stand in the "Skills" part of `starter/CLAUDE.kit.md` and in the skill
  list of both `developer.md` files. Test: `test/rails/build-skills.test.ts`
- **build-skills/AC-3** — `new-route` holds the five bold titles of "New text"; "Errors first." stands before the step with the contract, the other four in or after the step with the handler. Each
  exists once. Test: `test/rails/build-skills.test.ts`
- **build-skills/AC-4** — What the new text of `new-route` and `migration` names exists: `completeFileRoute` and `filesListRoute` are exports of `src/api/routes/files.ts`, `app.file_deletions`,
  `app.mail_outbox`, `app.claim_file_deletions` and `app.finish_file_deletion` stand in `db/schema.snapshot.sql`, and `INTERNAL_ERROR`, `ALREADY_EXISTS` and `NOT_FOUND` in the error codes of core. Neither skill names `Idempotency-Key` or
  `request_receipts`. Test: `test/rails/build-skills.test.ts`
- **build-skills/AC-5** — Step 3 of both golden paths says what to do without a database: the template links to the cloud part of `docs/operations/agent-doorloop.md`, the starter gives the route with
  `pnpm schema:from-ci` and names no `pr:snapshot`. Test: `test/rails/build-skills.test.ts`
- **build-skills/AC-6** — `plugins/evals/<name>/tasks.md` of `migration` and `new-route` has two or three tasks, each with the five labels of the recipe, and at least one with `Loads: no`.
  Test: `test/rails/build-skills.test.ts`

**PR 2**

- **build-skills/AC-7** — AC-1, AC-2 and AC-6 hold for `nieuw-scherm`, `nieuw-component`, `new-screen` and `new-component`. Test: `test/rails/build-screen-skills.test.ts`
- **build-skills/AC-8** — `new-screen` holds the bold titles "One request per list." and "Sent twice." in the step with the queries, and `useUploadFile` is an export of
  `src/web/features/files/queries.ts`. Test: `test/rails/build-screen-skills.test.ts`
- **build-skills/AC-9** — `new-component` sends the reader to `"Core" in the repo file` in the step that names `src/core/web/ui/`. "Core" says "closed" in the starter and not in the template.
  Test: `test/rails/build-screen-skills.test.ts`
- **build-skills/AC-10** — Every `pnpm <script>` in a code span of `starter/docs/gouden-pad.md` exists in `starter/package.json`, except `exec` and `install`, which pnpm has itself. Hit today: `check:schillen`, line 169.
  Test: `test/rails/build-screen-skills.test.ts`

**PR 3**

- **build-skills/AC-11** — AC-1, AC-2 and AC-6 hold for `nieuwe-koppeling` and `new-integration`. Test: `test/rails/build-integration-skill.test.ts`
- **build-skills/AC-12** — `new-integration` holds "Sent twice." with `idempotencyKey`, and names the five parts of an integration that `test/rails/koppelingsvorm.test.ts` asks for.
  Test: `test/rails/build-integration-skill.test.ts`

**PR 4**

- **build-skills/AC-13** — AC-1, AC-2 and AC-6 hold for `ontwerp-overnemen` and `adopt-design`; for `security-review` AC-2 holds without the two `developer.md` files, and AC-6.
  Test: `test/rails/build-design-skill.test.ts`
- **build-skills/AC-14** — In an assembled starter without `rails/hooks/`, `node scripts/kit/ontwerp-meten.mjs x.html --naam ../x` exits 2 with the message on `--naam`; so the overlay loads and reads its flags.
  `docs/ontwerp/_template.md` is in `copy` with class `kit`. Test: `test/rails/build-design-skill.test.ts`
- **build-skills/AC-15** — `docs/ontwerp/_template.md` holds no `feiten.mjs`, no link into `docs/template/` and no rule id. Test: `test/rails/build-design-skill.test.ts`
- **build-skills/AC-16** — `security-review` keeps `context: fork` and `agent: reviewer`, and that agent exists in the assembled starter. "Ultra" in `starter/AGENTS.md` and
  `starter/.claude/agents/reviewer.md` name the skill. Test: `test/rails/build-design-skill.test.ts`
- **build-skills/AC-17** — Point 9 of `security-review` names the id in the body and point 5 the hidden fault; the twelve points keep their numbers. Test: `test/rails/security-review-skill.test.ts`
- **build-skills/AC-18** — Point 10 of `security-review` says that the spec decides which app actions are logged, that silence of the spec on an action that changes data is a question, and that a logged one is registered and goes through `ctx.audit`. The old sentence does not match, and neither does the new one with "is a question" turned into "is fine". Test: `test/rails/security-review-skill.test.ts`
- **build-skills/AC-19** — The closing check of both `spec` skills says, directly above the line on keys and ids, that the spec says of each app action that changes data whether it is logged; without "or that it is not", with "may say", or with more behind "not", it does not match. The part on the brief asks the same under "Choices", directly above the line on reuse. Test: `test/rails/security-review-skill.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| A session types an old name | the skill is not found; the list of skills shows the new one. No alias | n/a |
| Between two PRs the old and new names stand side by side | allowed: each PR moves its own names whole, in both repositories | n/a |
| `new-screen` names a skill that ships in the same PR (`new-component`) | allowed; `adopt-design` is named by no shared skill before PR 4 | n/a |
| In an app the example of an own component or the row in a kit test is an edit in a kit file | as today for `db/tests/functies.sql`; ticket 51 gives the app its own files | n/a |
| The fork of `security-review` in an untrusted folder | same as any shared skill: it reads the repo file through the link | n/a |

## Also affects

**Existing specs: the changed text** (main session, in the PR named)

- shared-skills (PR 1): in "The repo file" and AC-5 `1536` becomes `2048`; row "Facts" gets the new sentences; the first binding line gets "What only a build step needs goes in the golden path of each repository
  (spec build-skills)". AC-6: "are exactly `spec`: it stays two files". Out of scope loses "and the build skills (ticket 84)". PR 2: a row "Core".
- english-conversion-rulebook/AC-17 (PR 1): "`new-route` points to `docs/gouden-pad.md` with "Start with `pnpm new:resource`", the start of its heading, instead of "Nieuwe resource" (D6)".
- english-conversion-expand/AC-43 (PR 2), schillen/AC-13 and lines 18, 196 and 309 there (PR 2): `.claude/skills/new-screen/SKILL.md` and `new-screen`.
- koppeling-agentlaag (PR 3): AC-7 "The skill `new-integration` is a shared skill (spec shared-skills) of at most 120 lines, points to "Facts" in the repo file, and that heading of the template names `koppelingen`".
  AC-9 "The skill sends the reader to "Integration with an external service" in `docs/gouden-pad.md`, which has the six links (AC-12), and names `pnpm integration:switch`". AC-13 and the other
  places: the new name. The section on the skill loses `allowed-tools` and the facts line. Lines 71 and 133 name `nieuw-route` and change in PR 1.
- ontwerp-overnemen (PR 4): AC-1 with `.claude/skills/adopt-design/SKILL.md` and `name: adopt-design`; the message in "Texts" with `(skill adopt-design)`; the other places: the new name.
  Its file, namespace and ids stay. stijlladder: the same in AC-7 and the text. Where these two name `nieuw-scherm` or `nieuw-component`, the name changes in PR 2.
- agents-leveren (PR 3): the two lines on `architect.md` point 6 and koppeling-agentlaag/AC-13 get `new-integration`; above the quoted table of `developer.md`, in PR 1: "Spec build-skills gives these skills English names."
- skill-size-credit (PR 3): the sentence on `starter/.claude/skills/new-integration/SKILL.md` goes to the past tense; the file is withdrawn.
- Only the name: `migratiepoorten`, `migration-safety`, `template-update` (PR 1); `privacy`, `text-link` (PR 2); `geheimen-in-env`, `koppelingsvorm` (PR 3); `app-thema` (PR 4).
- ADR 0126 (PR 4): the consequence on the starter becomes "The starter has the skill `security-review` too (ticket 84)", with a `Revised:` line. No other ADR changes.

**Files per PR.** Each: the skills, the starter copies withdrawn, `.kit/starter.json` (`trees`), `.claude/agents/developer.md`, `starter/.claude/agents/developer.md`, `starter/CLAUDE.md`, `plugins/evals/`, `test/hooks/agents.test.ts`
(the list), `test/scripts/fixtures/english-conversion/rulebook/deel-f/fixture.json` (withdrawn) (`skills`), the boxes of ticket 84, a changelog fragment. All four also
`plugins/sources.json`; PR 1 `plugins/THIRD-PARTY-NOTICES.md`.

| PR | Further files |
|---|---|
| 1 | both repo files, both golden paths, `docs/operations/maintaining-skills.md` ("Adding a shared skill", point 4), `docs/how-it-works.md:132`, `docs/plans/backlog/skills-plugin.md` §3 and §7 |
| 1, tests | `test/rails/shared-skills.test.ts` (2048), `test/hooks/developer-skillrouter.test.ts:68` and `:70`, `test/docs/rulebook-english.test.ts:198` (withdrawn) and `:215` to `:228` |
| 2 | both repo files ("Core"), `starter/docs/gouden-pad.md`, `scripts/kit/check-schillen.mjs:330`, `.kit/parser-keywords.json:1125`, `docs/how-it-works.md:132`, `docs/roadmap.md:223` and `:442`, `docs/ontwerp/_template.md:33`, the skill that was `ontwerp-overnemen` then, line 61 |
| 2, tests | `test/rails/check-schillen.test.ts:222`, `test/scripts/expand-kit.test.ts:760`, `:1010` and `:1027`, `test/scripts/fixtures/english-conversion/expand/deel-l/shell-pointer.json` (the two messages), a comment in `test/rails/reviewer-ux-modus.test.ts:5` |
| 3 | `.claude/agents/architect.md:20`, `.claude/agents/reviewer.md:24`, `.claude/skills/spec/SKILL.md`, `docs/gouden-pad.md:121`, `docs/specs/_template.md:35`, `docs/README.md:18`, `docs/how-it-works.md:132`, `docs/roadmap.md:121`, `scripts/kit/feiten-tekst.mjs:313` |
| 3, tests | `test/rails/koppeling-agentlaag.test.ts` (path, AC-7, AC-9, AC-12, AC-13), `test/scripts/feiten-koppelingen.test.ts:22`, `test/rails/dependency-vetting-skill.test.ts:106` (one file) |
| 4 | `scripts/kit/ontwerp-meten.mjs:1` and `:22`, `scripts/kit/starter-overlays.mjs` and its overlay, `docs/ontwerp/_template.md`, `.kit/starter.json` (`files`, class), `starter/AGENTS.md`, `starter/.claude/agents/reviewer.md`, `starter/docs/gouden-pad.md`, `docs/README.md:20`, `docs/ui-kit-basics.md:206`, `docs/roadmap.md:223`, `docs/english-conversion.md:438` (skills done, except `/ship`) |
| 4, tests | `test/rails/ontwerp-overnemen-skill.test.ts` (path, name), `test/scripts/ontwerp-meten.test.ts` (the message), `test/scripts/starter-overlays.test.ts` (a case for the new cut), `test/rails/security-review-skill.test.ts` (AC-17) |

Reason for every changed test (R-TEST-02): the skill has a new name and is shared, or the limit of the repo file changed, by this spec. No test is deleted.

**Texts in the starter, PR 4, literal**

- `starter/AGENTS.md`, "Ultra": `…the tester writes the tests before the build, two extra readers go before the reviewer (.claude/review/README.md), the skill security-review runs next to the reviewer, and the owner reviews and lands the PR in the GitHub UI, always.` (path and name in a code span)
- `starter/CLAUDE.md`: `new-component` (a component or variant, only when none fits; PR 2), `adopt-design` (a design, house style or theme), `security-review` (every ultra PR, next to the reviewer).
- `starter/.claude/agents/reviewer.md`, point 1: `On ultra the main session also runs the skill security-review; if the PR shows no outcome, name it as not verified.` (likewise)
- `starter/.claude/agents/reviewer.md`, the UX line: `UX (diff touches src/web/ or docs/ontwerp/): walk .claude/review/ux.md; design: docs/ontwerp/<source>.md.` (paths in code spans)

**Checks:** `pnpm ratchet`, `check:budget` (new names count as new skills: a `Factory-growth:` line that says they moved), `pnpm check:schillen` (PR 2), the starter tests in `test/scripts/`. Not touched:
`check:migrations`, `check:secdef`, `test:db`, `test/security/resources.ts`. The golden path of the template grows by two sentences; `pnpm leespad` only reports.

**Rights:** all seven skills lose `allowed-tools` for `feiten.mjs`; `.claude/settings.json:133` and `:134` allow it already. No skill gets a new right.

## Out of scope

- `spec`: stays two files, with its facts line. Only the name `nieuwe-koppeling` in the template's file changes (PR 3).
- `opleveren` and its English name; renaming scripts, spec files, namespaces or tests that carry an old word.
- A check on N+1, limits or ids in a body, an idempotency key, an outbox for app mail, or writing to a partner.
- An app's own part of `/design-system` and of the kit tests (ticket 51).

## Test plan

- Per PR: the `tester` writes the new test file first and the main session changes the existing tests; then the skills. AC-4 and AC-10 are red today without the skill or on the line named.
- The reviewer walks the tables of that PR row by row against the old files; the tables go in the PR text.
- Assemble the starter in a temporary folder and compare the shared skills with the source (output in the PR). PR 4 runs the measuring script there on `e2e/fixtures/ontwerp-voorbeeld.html`.
- The trials of that PR, in a copy of the repository the task names, with results and price in the PR.
- The licence text and the pinned commit are compared by the reviewer in PR 1. The skill `security-review` runs next to the reviewer; in PR 4 the version on `main` does that.

## Open questions

- **OV-1** — Must every app route that changes data write an audit row? (a) No: the spec says per action whether it is logged, the closing check of the skill `spec` asks for it, and the security review asks when the spec is silent. (b) Yes: then ADR 0051 gets that rule and the files example gets audit actions. Recommendation: (a); it is what the ADR and the decision on files already say, and only the sentence in the skill said more. With (b) every app logs also what nobody needs to look back at.
