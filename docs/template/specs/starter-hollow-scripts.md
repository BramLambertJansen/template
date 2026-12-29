---
status: approved
namespace: starter-hollow-scripts
template: mini
---

# No hollow scripts in the starter

## Goal

Every command in the `package.json` of a new app does something, so a green command is never false proof.

Today `pnpm check:policies` (`starter/package.json:46`) starts `scripts/kit/check-policies.mjs`, which only has exports: it prints nothing and
exits 0, whatever the database holds. The line goes. The real check stays as it is and also ships: `test/data-path/policies.int.test.ts` in
`pnpm test:db` (every policy named by a pgTAP assert) and `test/rails/pgtap-repo.test.ts` (the form of the pgTAP files). A test keeps a next
hollow command out.

Out of scope: how `check-policies.mjs` works, what `.sh` scripts do, the scripts of the template's own `package.json`, and apps already made
(such an app has nothing to do; the changelog fragment says where the real check is).

## Roles and who sees what

n/a — no user or permission; a developer or agent in a new app no longer sees `check:policies`.

## Routes and error codes

n/a — no route.

## Copy the shape of

- `test/scripts/starter-started-scripts.test.ts` — extend this file: `listFiles()` (an overlay in `starter/` wins), a named exception list, `inTemplate` before every test on the real repository, and a `describe` that tests the check on samples.
- `scripts/kit/floor-tests.mjs` — reading a file with the TypeScript syntax tree; `typescript` is already a dependency.

## Acceptance criteria

**Which file a script starts.** The script starts with `node`; the file is the first word after it that does not start with `-`. A file in
`node_modules/` is not checked. A command with `&`, `&&`, `||`, `;` or `|` gives no file: AC-6 freezes its whole text instead.

**When a file acts.** At least one statement at the top level is an expression (not a bare string such as `'use strict'`), `if`, `try`, `throw`,
`switch`, a loop or a block. Everything else does not count: imports, exports, functions, classes, types, and every variable declaration, also
one with a call or `await`. `check-policies.mjs` itself fills constants with `new RegExp(…)`, so counting calls there would let it through. All
11 scripts that stay pass this strict form. A script that would only act in a declaration writes the call as a statement.

- **starter-hollow-scripts/AC-1** — For every script in `starter/package.json` that starts a file with `node`, that file is in the assembled starter and acts. Test: `test/scripts/starter-started-scripts.test.ts`
- **starter-hollow-scripts/AC-2** — A sample in the form of `check-policies.mjs` (imports, exported and own functions, constants with a plain value, a call, `new` and `await`), one with only types and a class, one with only `'use strict'` and an empty file are each hollow. Test: `test/scripts/starter-started-scripts.test.ts`
- **starter-hollow-scripts/AC-3** — Each of these forms, alone after an import and a function, acts: `if (import.meta.main) main();`, `if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) { … }`, `await main();`, `main();`, a `try`, and a `for` loop. Test: `test/scripts/starter-started-scripts.test.ts`
- **starter-hollow-scripts/AC-4** — The file is found in `node a.mjs`, `node --env-file=.env.local a.mjs`, `node --env-file-if-exists=.env.local a.mjs --flag` and `node src/a.ts`; `tsc -b`, `vite preview`, `scripts/a.sh db` and `node --max-old-space-size=4096 node_modules/x/bin/x.js .` give no file, and nor do `node a.mjs && node b.mjs` and `node a.mjs & node b.mjs`. Test: `test/scripts/starter-started-scripts.test.ts`
- **starter-hollow-scripts/AC-5** — The scripts with a checked file are exactly this list, written out in the test with their full command text, so that a flag such as `--check`, which only parses the file, is red too: `dev`, `start`, `check:catalogus`, `check:secdef`, `check:migrations`, `db:seed`, `admin:create`, `account:recover`, `integration:switch`, `new:resource`, `github:ruleset`, `pr:merge`, `issue:leerpunt`, `schema:from-ci`, `kit:update`. Test: `test/scripts/starter-started-scripts.test.ts`
- **starter-hollow-scripts/AC-6** — The other scripts are exactly this list, written out with their full command text: `build`, `preview`, `lint`, `format:check`, `typecheck`, `check:layers`, `check:snapshot`, `test:unit`, `test:db`, `test:e2e`, `ui:check`, `db:generate`. A new script in a form the check cannot read, such as `X=1 node a.mjs`, or a `node` command added to an existing one is therefore red until someone looks at it. Test: `test/scripts/starter-started-scripts.test.ts`
- **starter-hollow-scripts/AC-7** — On made-up scripts and files, a script whose file is hollow is reported with script name and path. Test: `test/scripts/starter-started-scripts.test.ts`
- **starter-hollow-scripts/AC-8** — On made-up scripts and files, a script whose file is not there is reported with script name and path, and a script whose file acts is not. Test: `test/scripts/starter-started-scripts.test.ts`

Limit: the check sees that a statement stands there, not that it does the right thing; `if (false) {}` passes.

Proof in the PR description: AC-1 run before the line is removed fails and names `check:policies: scripts/kit/check-policies.mjs`.

## Reuse and UX

n/a — no UI. Reuse the existing test file and `typescript`; no new script, check or dependency.

The build also corrects the name in `docs/template/specs/afbeeldingen.md` ("Also affects"): `check:policies` becomes `check-policies`, as in
`.claude/rules/database.md`, and takes the command out of the end proof in `docs/template/specs/kit-and-app-parts.md`, whose job `test:db` runs
the real check; the main session does this. The changelog fragment says: the command is gone, it never checked anything, the proof
is in `pnpm test:db`, and an existing app has nothing to do.

## Data changes (with grants)

n/a — no table and no migration.

## Open questions

- **OV-1** — Remove the script, or make it work? Working means a command that starts the database and repeats a part of `pnpm test:db`; another name would still check nothing. Recommendation: remove it; the owner's merge decides.
