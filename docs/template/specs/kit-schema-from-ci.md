---
status: approved
namespace: kit-schema-from-ci
---

# The generated schema from the CI log, in an app

Piece 3 of ticket 58 of the plan `framework-refactor` (`docs/plans/backlog/app-updates.md` §9). Ultra: a command that writes files from a CI log and runs outside the sandbox, and a change in the guard. The tester writes the tests first,
the skill `security-review` runs next to the reviewer, and the owner lands the PR. The right to run it is in [ADR 0131](../adr/0131-schema-from-ci-in-an-app.md); for the template [ADR 0119](../adr/0119-pr-snapshot-outside-the-sandbox.md) stays.

A spec of its own and not a part of [kit-migrations](kit-migrations.md): that one is about which migration an app may take, this one about a command.

## Goal

An agent without docker, such as one in a cloud session, can finish a PR with a migration in an app made from the starter, also a kit update: one command takes the generated schema from the log of the red `check:snapshot` and puts it in the right files.

Words: **kit**, **starter** and **kit file** as in [app-knows-its-kit](app-knows-its-kit.md). **The two files**: `db/schema.snapshot.sql` and `src/api/db/schema.ts`. **The core schema**: `src/core/api/db/schema.ts`, generated too, but a kit file.

## Roles and who sees what

| Who | Notices |
|---|---|
| Main session or `developer` in an app, without docker | `pnpm schema:from-ci`, after a red `check:snapshot` on a pushed commit |
| The same, with docker | nothing new: `pnpm db:generate` |
| `tester`, `reviewer` | the guard refuses the command, as every command outside their list |
| Owner | lands the PR with the migration, as now. The command commits, pushes and lands nothing |
| The template, and an app made with `pnpm app:init` | nothing: they keep `pnpm pr:snapshot <nr>` |

No permission in the app, route or screen.

## Data changes (with grants)

n/a — no migration, table, grant or policy. The command has no connection to a database.

## Routes and error codes

n/a — no API route or permission. The messages are under "Reuse and UX".

## Integration

n/a — GitHub is no partner of the app here, but the place where its code stands. The three reading calls are under "What it reads".

## Copy the shape of

- `starter/scripts/kit/pr-merge.mjs` — a script that ships by itself: only `node:` imports, `gh api` to read, exported functions with a `main()` behind `import.meta.main`
- `scripts/kit/snapshot-from-ci.mjs` — the reader of the numbered lines (`candidates`, `blockFrom`) and the write without following a link (`requireNoSymlink`, `writeSnapshot`)
- `rails/hooks/lib/authority-context.mjs` — `repositoryName`, copied whole: which `origin` is a repository on github.com
- `scripts/kit/github-evidence.mjs` — `logLines`, the `PATH` of `WITHOUT_BIN`, and the second try of `jobLog` when `gh` refuses a log with escape sequences
- `scripts/kit/starter-overlays.mjs` — `deriveCheckSnapshotOverlay` and `deriveDbGenerateOverlay`: a cut that must match exactly once
- `test/scripts/snapshot-cloud-route.test.ts` — the real shell script with a simulated runner, and its output read back as a job log

## Reuse and UX

- Existing components: no new package. One new file ships, `starter/scripts/kit/schema-from-ci.mjs`.
- States, focus order and keyboard: n/a, no screen.

### Why a new, small script

None of `pr-snapshot.mjs`, `snapshot-from-ci.mjs`, `pr-log.mjs`, `github-evidence.mjs`, `field.mjs` and `rails/hooks/lib/authority-context.mjs` ships (`.kit/starter.json`), and the last one imports the role gate of the template (`objects.mjs`, `task-authority.mjs`).
So the starter gets its own script with only `node:` imports. Not chosen: shipping those modules, which brings gate code into every app; or a derived copy of `snapshot-from-ci.mjs`, where nearly every line would be a cut (three written paths, a PR number, a Dutch form, a fallback for old logs).

The name is `pnpm schema:from-ci`, without arguments. Not chosen: `pr:snapshot`, because that asks for a number; a name that starts with `check:`, because the guard lets those through as checks and this one writes.

### What it reads

The repository is what `repositoryName` makes of `remote.origin.url`; the commit is the local `HEAD`. Three calls, each `gh api --hostname github.com <endpoint>` without an option that writes:

1. `repos/<owner>/<repo>/actions/runs?head_sha=<HEAD>&event=pull_request&per_page=100`
2. `repos/<owner>/<repo>/actions/runs/<run id>/jobs?per_page=100`
3. `repos/<owner>/<repo>/actions/jobs/<job id>/logs`

**The run** counts when its `path` is `.github/workflows/ci.yml`, its `event` is `pull_request`, its `head_sha` is `HEAD`, and both `repository.full_name` and `head_repository.full_name` are the repository of `origin` (capitals make no difference). The answer is checked, not only the question. Of more than one, only the one with the highest `id` counts: an older one is never a fallback.
**The job** is the one in that run named exactly `check:snapshot` (`starter/github/workflows/ci.yml`), with a positive whole number as `id`. Ids come only from the answers of GitHub, never from the log or from the user.

There is no call for the PR and no PR number: a run for `pull_request` on exactly this commit, from this repository, is what ties it to the branch. Not chosen: look the PR up by branch first, which adds a call and proves nothing more.

`gh` and `git` run with a `PATH` that holds only absolute folders and none that ends in `node_modules/.bin`, because `pnpm` puts that one first and a package could bring its own `gh`. Each call to `gh` stops after 120 seconds. When `gh` refuses the log because it holds terminal escape sequences, the call is repeated once with
`--allow-escape-sequences`; the log itself is never printed. A log above 64 MiB is refused; that is the one size limit, and it bounds each file too.

### What `check:snapshot` prints in the starter

Now it prints only a `diff -u` of three lines around each change (`starter/scripts/check-snapshot.sh`), from which no file can be made with certainty. It gets the blocks of the template back, in English, only when the first comparison differs **and** `GITHUB_ACTIONS` is `true`, after the diffs and before the message:

```text
::stop-commands::<token>
schema-from-ci inputs <id> <id> <id> <id> <id>
>>> schema-from-ci begin <path> sha256=<64 hex>
schema-from-ci b64 <path> <n> <at most 76 characters of base64>
<<< schema-from-ci end <path>
::<token>::
```

- The three blocks come in this order: `db/schema.snapshot.sql`, `src/api/db/schema.ts`, `src/core/api/db/schema.ts`. Each holds the bytes that `pnpm db:generate` would write, so the snapshot without the `\restrict` lines and with the version lines.
- `inputs` is the output of `git rev-parse HEAD:db/migrations HEAD:db/ids.json HEAD:db/init HEAD:scripts/db HEAD:scripts/db-introspect.mjs` on one line: the ids that git gives to the migrations, the id columns, the roles and the generator. Together **the inputs**. When git cannot give them, the line is left out and the command refuses the log.
  Not in it, because they hardly change and the next `check:snapshot` catches them: the images and settings in `compose.yaml` and `db/docker`, `scripts/runner.sh`, and the packages, such as Prettier, which formats the schema.
- After the blocks everything goes to stdout, as in the template, so that no line of the script itself lands in a block.
- No blocks: when the check is green, outside CI, when a build fails, and when only the second build (order of arrival) differs. In those last two cases there is no schema that may be taken over.

**Other lines in between.** GitHub mixes stdout and stderr of a step per line. The reader therefore takes only the lines with the prefix and path of the block, and their numbers must run from 0 without a gap or a double.
**Length.** The three files of the kit are 92,670 bytes now, so about 1,630 lines and 200 KB of log. I found no documented limit for the log of a job, and the design does not lean on one: a log that is cut off has no end marker, a gap or another sha256, and is refused.
**What becomes public.** In a public repository others can read this log. The blocks hold nothing that is not in the repository: the runner builds an empty database from the files in the commit, on a network without a way out, and `pg_dump` runs with `--schema-only` (`compose.yaml`, `gen-snapshot`). New is only the version line of Postgres,
and that is in the snapshot too. The diff that is printed now shows the same content.

### The order of the checks

All of it before the first write; the first that fails stops the command.

1. No arguments; `origin` and `HEAD` can be read.
2. The paths of all three generated files: every folder on the way is a real folder, and the file is a regular file or not there. This comes before any git call on these paths, because `git rev-parse HEAD:db/migrations` fails without a useful word when `db` is a link.
3. The inputs are in the commit and unchanged since: `git rev-parse` gives five ids, and `git status --porcelain --untracked-files=all` is empty for them.
4. The run, the job and its result.
5. The log: exactly one `inputs` line with five ids; exactly one block for each of the three paths and none for another; each with its end marker, all its lines, and content that has the sha256 of its begin line, counted over the bytes.
6. The `inputs` line equals the ids of step 3. CI builds the branch **together with `main`**: when `main` has a migration that the branch lacks, the result holds that one too, and does not belong to this branch.
7. The block of the core schema has the bytes of the local file. It is never written: a difference means that a migration of the app changed a table of the kit, and then the other two files are of no use either.

A change in the two files that is not committed is overwritten, as `pnpm db:generate` does: they are generated, so nothing of value is in it, and a second run does no harm.

Then it writes the two files, opened without following a link. The two paths are constants in the script; a path from the log is only compared, never used and never printed.

### What this proves, and what not

**The sha256 proves that the content arrived whole. It does not prove where it comes from.** A PR decides itself what its CI runs and prints. Whoever can push to the repository can print other blocks with a matching sha256: in this branch, or in a second PR from the same commit to a base branch of their own, without touching this one. A PR of a fork does not count (AC-14).
So the source is everyone with push rights, and `src/api/db/schema.ts` is code that the tests of the git hooks can load before the next check judges it. That is why "Written" asks to read the diff first; ADR 0131 accepts the rest.

The boundary is the next CI run: `check:snapshot` builds the schema again from the migrations and compares it with what was committed. Only that green check proves the files, and the owner lands the PR with the migration. That is why the command never says that the schema is right.

### The messages

A refusal goes to stderr as `✗ schema:from-ci: <text> Nothing was written.` with exit code 1. `<sha>` is the first seven characters of `HEAD`. One text per thing to do, so causes with the same way out share one.

| Id | When | `<text>` |
|---|---|---|
| E1 | an argument | `this command takes no arguments: pnpm schema:from-ci.` |
| E2 | `origin`, `HEAD` or the ids of the inputs cannot be read | `this is not a checkout of an app with a commit and an origin on github.com.` |
| E3 | a path is no regular file or folder | `<path> is a symlink, or not a regular file or folder. Put a regular one back first.` |
| E4 | inputs not committed | `<path>, <path> not committed. CI builds only what is pushed: commit and push, wait for check:snapshot, then run this again.` |
| E5 | `gh` or GitHub gives no answer that can be used | `GitHub cannot be read with gh (<why>). Check that gh is installed and signed in to github.com, and run this command bare, as the only command: otherwise it stays in the sandbox.` |
| E6 | no run that counts | `there is no CI run on <sha> for a PR from this repository. Push this commit and open a PR for this branch. GitHub starts no run while the PR conflicts with main: bring main in first ("Merge conflicts" in docs/golden-path.md).` |
| E7 | the job is not completed, or not there yet in a run that is not completed | `check:snapshot is not finished on <sha>. Wait until it is done, then run this again.` |
| E8 | the job has no result that can be taken over | `check:snapshot has no usable result on <sha>: <why>. Run it again on GitHub or push a new commit, wait until it is done, then run this again.` |
| E9 | red, and no `inputs` line and no block at all | `check:snapshot is red on <sha>, but its log holds no schema to take over. Read that log ("Red CI" in .claude/repo.md).` |
| E10 | the inputs differ | `CI made the schema from other files than this branch has (migrations, db/ids.json, roles or generator), because it builds the branch together with main. Bring main in ("Merge conflicts" in docs/golden-path.md), push, wait for check:snapshot, then run this again.` |
| E11 | the core schema differs | `src/core/api/db/schema.ts would change, and that file is the kit's: a migration of this app changed a table of the kit. Undo that with a new migration. If this PR brings a kit release, or that file was changed here, put it back as the release has it.` |
| E12 | green, but a generated file here differs from the commit | `check:snapshot is green on <sha>, but <path>, <path> here differ from that commit. Put back what the commit has.` |

- `<why>` in E5: `gh not found`; `not signed in` (`gh` ends with exit code 4, or GitHub answers 401); `HTTP <nnn> on <endpoint>`; `no usable answer on <endpoint>`.
- `<why>` in E8, the job: `it ended as <conclusion>`, `the run has no such job`, `the run has that job twice`, `its log is gone` (404 or 410: GitHub keeps a log for a limited time).
- `<why>` in E8, the log, each after `its log is incomplete or changed, `: `the line with the inputs is missing, double or odd`, `<path> is missing`, `<path> is there twice`, `<path> has no end`, `<path> misses a line or has one twice`, `the content of <path> does not have its sha256`,
  `it names a file that this command does not write`, `it is larger than 64 MiB`. `<path>` is one of the three constants.

Two messages with exit code 0, on stdout:

- **Green**: `✓ schema:from-ci: check:snapshot is green on <sha>, so the generated files already match. Nothing was written.`
- **Written**: `✓ schema:from-ci: db/schema.snapshot.sql and src/api/db/schema.ts written from the log of check:snapshot on <sha>. Read their git diff, then commit and push them: the green check:snapshot after that is the proof.`

A write that fails halfway (a full disk) gives `✗ schema:from-ci: <path> could not be written. Run this again: it writes both files whole.`, without "Nothing was written."

**`check:snapshot`** keeps its message about generated files that differ, word for word (check-kit/AC-36), and gets a second line behind it:
`  Without docker: commit and push, open the PR, and when this check is red there run pnpm schema:from-ci. It takes the files from the log.`

**`pnpm db:generate`** without docker says:
`✗ db:generate: docker is not reachable here (the runner needs it). Start docker and run pnpm db:generate again. Without docker: commit and push the migration, open the PR, wait until check:snapshot is red and run pnpm schema:from-ci.`

### Running it without a question

Without a change the command cannot work for an agent: the sandbox reaches only `registry.npmjs.org`, `github.com` and `api.github.com` (`starter/.claude/settings.json`), in a cloud session `gh` gets a 401 inside it (`docs/ENVIRONMENT.md`, "Cloud: commit, push, PR and evidence"), and the guard asks for every `pnpm` script it does not know
(`scriptPlan` in `starter/hooks/guard.mjs`). The decision is ADR 0131 (OV-1):

- `starter/.claude/settings.json`: `pnpm schema:from-ci` in `sandbox.excludedCommands` and `Bash(pnpm schema:from-ci)` in `permissions.allow`, both without `*`.
- `starter/hooks/guard.mjs`: `scriptPlan` lets it through only when the whole line is `pnpm schema:from-ci` and the session stands in the root of the app: another folder, or a clone inside it, has a `package.json` of its own. The guard asks git for the worktrees of the repository it stands in itself, without the `GIT_` variables, and the session folder has to be one of them; so a linked worktree of the app counts as the app, and a `.git` file in another folder changes nothing. `SAFE_SCRIPT` does not change, because it also lets `pnpm run`, `npm` and `yarn` through. Everything else asks: an argument, a redirect, a pipe, another command beside it, a variable or a program such as `timeout` before it.

pnpm runs a `preschema:from-ci` or `postschema:from-ci` from `package.json` around it (tried with 12.30.1). `check:kit` refuses both, because the script is tied (check-kit-shared, "`package.json`", point 5), but only in the PR. It gives nothing that a changed copy of the script does not give; ADR 0131 names both.

## Acceptance criteria

"Refused with En" means: the text of that row on stderr, with its cause where the row has one, exit code 1, and all three generated files keep their bytes. The tests start the real script in a fixture repository with a fake `gh` first on the `PATH`.

**The command**

- **kit-schema-from-ci/AC-1** (risk) — Given the output of the real `starter/scripts/check-snapshot.sh` in CI, made into a job log with timestamps, a BOM, CRLF and foreign lines inside each block, when the command runs, then the two files hold byte for byte what `starter/scripts/db-generate.sh` writes from the same runner output, the core schema is untouched, and the text is "Written". Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-2** (risk) — Given a run that ends with "Written", then `gh` was called exactly three times, with exactly the arguments of "What it reads"; the only exception is the repeated call of AC-12. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-3** — Given an older red run and a newer green one on the same commit, then the text is "Green", exit code 0, and no log is read. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-4** — Given an argument, then refused with E1 without a call to `gh`. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-5** — Given a checkout that cannot be used, then refused with E2 without a call to `gh`. A named case each: no `origin`; `https://github.com.example.org/a/b`; `https://notgithub.com/a/b`; `git@notgithub.com:a/b.git`; no commit; no `db/ids.json` in the commit. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-6** (risk) — Given a change in the inputs that is not committed, then refused with E4 and its path, without a call to `gh`. A named case each: a changed migration, a new one, `db/ids.json`, a file in `db/init`, a file in `scripts/db`, `scripts/db-introspect.mjs`. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-7** — Given two files that differ from the commit, as after an earlier run, when the command runs, then both hold the content of the log and the text is "Written". Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-8** — Given no `gh` on the `PATH`, then refused with E5 and `gh not found`. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-9** — Given a `gh` that ends with exit code 4, or that reports HTTP 401, then refused with E5 and `not signed in`; one named case each. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-10** — Given HTTP 403, an answer that is no JSON, or one without the list, then refused with E5 and the endpoint; one named case each. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-11** (risk) — Given a `gh` in `node_modules/.bin` that comes first on the `PATH`, then that one is not started. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-12** — Given a `gh` that refuses the log because of escape sequences, then the log is asked once more with `--allow-escape-sequences` and the text is "Written". Test: `test/starter/schema-from-ci.test.ts`

**Which run counts**

- **kit-schema-from-ci/AC-13** (risk) — Given only runs that differ in one point from a run that counts, then refused with E6, which names a PR that conflicts with `main`. A named case each: no run at all, another workflow file, the event `push`, another `head_sha`, another `repository`. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-14** (risk) — Given only a run of a fork, so with another `head_repository` or none, then refused with E6 and no log is read. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-15** — Given a job that is queued or running, or a running run without that job yet, then refused with E7; one named case each. An older red run beside it does not change that. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-16** — Given a completed run without that job, with two of them, or with one that ended as `cancelled` or `timed_out`, then refused with E8 and its cause; one named case each. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-17** — Given a log that answers 410 or 404, then refused with E8 and `its log is gone`; one named case each. Test: `test/starter/schema-from-ci.test.ts`

**The log**

- **kit-schema-from-ci/AC-18** — Given a red job whose log has no `inputs` line and no block, then refused with E9. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-19** (risk) — Given a log without one of the three blocks, then refused with E8 and `<path> is missing`; one named case per path. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-20** (risk) — Given a log with one block twice, also when both are whole and equal, then refused with E8 and `<path> is there twice`. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-21** (risk) — Given a log that stops halfway in the last block, then refused with E8 and `<path> has no end`. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-22** (risk) — Given a block in which a numbered line is gone, is there twice, or has a number that is no number, then refused with E8 and `<path> misses a line or has one twice`; one named case each. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-23** (risk) — Given a block of which one character of the base64 differs, then refused with E8 and `the content of <path> does not have its sha256`; one named case per path. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-24** (risk) — Given three good blocks and a fourth for another path, then refused with E8 and `it names a file that this command does not write`; that path is not created and not printed. A named case each: `package.json`, `../outside.txt`, `/tmp/outside.txt`. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-25** (risk) — Given an `inputs` line that is missing, is there twice, or has four ids, then refused with E8 and its text; one named case each. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-26** — Given a log above 64 MiB, then refused with E8 and `it is larger than 64 MiB`. Test: `test/starter/schema-from-ci.test.ts`

**What belongs to this checkout**

- **kit-schema-from-ci/AC-27** (risk) — Given a whole log of a build that had other inputs than `HEAD`, then refused with E10. A named case each: one migration more, as when `main` has it; another `db/ids.json`; another file in `scripts/db`. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-28** (risk) — Given a whole log in which the core schema differs from the local file, then refused with E11. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-29** (risk) — Given a committed symlink in place of a generated file or of a folder on the way, then refused with E3 without a call to `gh`, and what the link points to keeps its content. A named case each: `db`, `db/schema.snapshot.sql`, `src/api/db`, `src/api/db/schema.ts`, `src/core/api/db/schema.ts`. Test: `test/starter/schema-from-ci.test.ts`

**The shell scripts of the starter**

- **kit-schema-from-ci/AC-30** (risk) — Given CI and a difference, then `starter/scripts/check-snapshot.sh` ends with exit code 1 and prints the lines of "What `check:snapshot` prints" once, in that order, between the `stop-commands` lines, with the ids that `git rev-parse` gives in that repository. The message and its second line come after them on stdout, and stderr is empty. Test: `test/scripts/starter-schema-blocks.test.ts`
- **kit-schema-from-ci/AC-31** — Given a difference outside CI, then the same script prints the message and its second line on stderr, and no line of a block. Test: `test/scripts/starter-schema-blocks.test.ts`
- **kit-schema-from-ci/AC-32** — Given CI and no block to take over, then the same script prints no line of a block. A named case each: green, the first build fails, the second build fails, only the order of arrival differs. Test: `test/scripts/starter-schema-blocks.test.ts`
- **kit-schema-from-ci/AC-33** — Given no docker that answers, then `starter/scripts/db-generate.sh` ends with exit code 1 and the text of "The messages". Test: `test/scripts/starter-schema-blocks.test.ts`

**What ships, and who may run it**

- **kit-schema-from-ci/AC-34** — Given the real assembly, then `scripts/kit/schema-from-ci.mjs` (example) is in it with class `kit`, imports only from `node:`, and `package.json` has `"schema:from-ci": "node scripts/kit/schema-from-ci.mjs"`. Test: `test/scripts/starter-schema-blocks.test.ts`
- **kit-schema-from-ci/AC-35** — Given the real assembly, then that script, `scripts/check-snapshot.sh` and `scripts/db-generate.sh` do not hold the name of the template repository, `snapshot-van-ci` or `pr:snapshot`, and every path of a doc they name is in the assembly. Test: `test/scripts/starter-schema-blocks.test.ts`
- **kit-schema-from-ci/AC-36** (risk) — Given the guard of the starter, then `pnpm schema:from-ci` passes without a question; one named case for the main session and one for the `developer`. Test: `test/starter/guard-schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-37** (risk) — Given the same guard, then it refuses `pnpm schema:from-ci` to the `tester` and to the `reviewer`. Test: `test/starter/guard-schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-38** (risk) — Given `starter/.claude/settings.json`, then exactly one entry of `excludedCommands` and one of `allow` name `schema:from-ci`, both without `*`. Test: `test/starter/guard-schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-40** (risk) — Given the same guard, then it asks for every other form. A named case each: `pnpm schema:from-ci 5`, `pnpm run schema:from-ci`, `npm run schema:from-ci`, `yarn schema:from-ci`, `./pnpm schema:from-ci`, a redirect, a pipe, `git status &&` before it, `TZ=x` before it, `timeout 5` before it, a no-break space behind it. Test: `test/starter/guard-schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-39** — Given "Merge conflicts" in `starter/docs/golden-path.md`, then it holds the sentence of "Also affects" about schema files without docker. Test: `test/rails/merge-conflicts-skill.test.ts`
- **kit-schema-from-ci/AC-41** — Given a green job, and a generated file here that differs from the commit or is gone, then refused with E12 and its path. A named case each: one changed file; one deleted and one changed. Test: `test/starter/schema-from-ci.test.ts`
- **kit-schema-from-ci/AC-42** (risk) — Given the same guard started as a process from a repository, then the bare command passes in its root and in a linked worktree, and asks in a subfolder, in a repository cloned inside it, in a folder with a `.git` file that points to it, in a folder outside git, and in a subfolder with `GIT_DIR` and `GIT_WORK_TREE` set; one named case each. Test: `test/starter/guard-schema-from-ci.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| Kit update with a new migration of the kit | the release brings the core schema, so it is equal; the two files are of the app and are taken from the log | n/a |
| Run the command twice in a row | the same files are written again | n/a |
| The PR conflicts with `main` | GitHub starts no run for `pull_request`, so waiting does not help: E6 says so and points to "Merge conflicts" | n/a |
| Another job of the run was started again, so there is a second attempt | the call for the jobs gives those of the last attempt, with new ids. `check:snapshot` keeps its log there: tried on 26 December 2026, "Written" with the same bytes | n/a |
| Detached `HEAD`, or another branch on the same commit | the same: only the commit counts | n/a |
| PR closed, or its base is not `main` | the log still belongs to this commit; the inputs line stops a build with other migrations | n/a |
| `main` got a migration after the run | not seen here: the inputs are those of the run. The next run builds with the new `main` and can be red (the command then gives E10), or does not start because of a conflict (E6) | n/a |
| `main` changed something outside the inputs that alters the schema, such as the image of the database | not seen here; the next `check:snapshot` is red | n/a |
| The check stays red after the push, now on the order of arrival | that build runs only when the first comparison is equal; no blocks, so E9 | n/a |
| A branch with the old `check-snapshot.sh`, from before this release | no blocks: E9 | n/a |
| Someone runs `node scripts/kit/schema-from-ci.mjs` | the same script, but inside the sandbox, where GitHub cannot be read: E5 | n/a |

### Known limits

- The content of the two files is what a CI run on this commit printed ("What this proves, and what not").
- A commit without `db/schema.snapshot.sql` cannot be repaired this way: `check-snapshot.sh` stops before its comparison, so there are no blocks and the command gives E9. Take the file back from the history first.
- Only the first 100 runs of a commit and the first 100 jobs of a run are read. The workflow of the kit has far fewer.
- A process of the branch that runs at the same moment can swap a folder for a link between the check and the write, and a hard link is written through. Accepted for the template in ADR 0119; both need code of the branch that already runs.
- A session that cannot reach GitHub with `gh` cannot use this route.
- E10, and E6 on a conflict, stop an unattended session: the guard asks a yes for the merge of `main` ("Merge conflicts" in the golden path). With a conflict in a generated file it stops anyway.
- Two open PRs from one commit, with another base, have a run each. The newest counts, whichever PR it is of. With other inputs a red one gives E10 and a green one gives Green, also when the other PR is red; with the same inputs the result is the same.
- The next `check:snapshot` catches what is not in the inputs, such as another image of the database on `main`; the command does not see it.

## Also affects

- New: `starter/scripts/kit/schema-from-ci.mjs`. `.kit/starter.json` does not change: everything in `starter/` ships, and `scripts/**` has class `kit`. So `check:kit` keeps the app from editing it.
- `scripts/kit/starter-overlays.mjs`: `deriveCheckSnapshotOverlay` no longer cuts the part between `# Lessons #1079 and #1047` and `fail=0`, but rewrites it (its comment, the markers, the `inputs` line); the check on the order of the two stays. `deriveDbGenerateOverlay` gets the new text. The two header lines of `shellHeader` no longer say "without
  the kit-only snapshot-from-CI route" but name `scripts/kit/schema-from-ci.mjs` (example); they stay two lines, because the test skips two. Then `node scripts/kit/starter-overlays.mjs --write`. The scripts of the template do not change.
- `starter/package.json`: the new script. It starts a file in `scripts/kit/`, so it is a tied script (check-kit-shared, "`package.json`", point 4).
- `starter/hooks/guard.mjs` and `starter/.claude/settings.json`: "Running it without a question".
- `starter/docs/golden-path.md` (there each command, path and check name stands in backticks):
  - step 3, the sentence "Without a local database: …" becomes: `Without docker: commit and push the migration, open the PR and wait until check:snapshot is red (a PR that conflicts with main gets no CI: solve that first). Then pnpm schema:from-ci takes the snapshot and src/api/db/schema.ts from its log; read their diff, then commit and push them. When it refuses, do what it says or stop and say so; never write the three files by hand.`
  - "Merge conflicts", after "Schema files: `pnpm db:generate`.": `Without docker: none of them in conflict, then pnpm schema:from-ci after the push and a red check:snapshot; one in conflict, then stop and report it.`
- `starter/docs/landing-boundary.md`, "The kit check": "Their own commands make them." gets ` Without docker, pnpm schema:from-ci takes the two schema files from the CI log; the green check:snapshot after that proves them.`
- The skill `migration` does not change: step 7 already points to step 3 of the golden path when there is no database. Nor do the five always-loaded files of the starter, `.claude/repo.md` and `ruleset.json`.
- ADR 0131, new, and the `Revised:` line in ADR 0119 that points to it (R-CI-05). Both are in this PR with the spec.
- Living specs, changed with this one: `check-kit-shared` (AC-40 and "Today that gives 14": the list gets `schema:from-ci`, so 15; and the last sentence of AC-40 becomes: `The list is read by hand from the workflows, the ruleset, lefthook.yml and the scripts in package.json that start a file in scripts/kit/.`), `starter-hollow-scripts` (AC-5: the same name) and `build-skills` (AC-5 and the row "step 3, no database here").
- Existing tests that change, because the behaviour does:
  - `test/scripts/check-kit-real.test.ts` (`TIED_SCRIPTS`) and `test/scripts/starter-started-scripts.test.ts` (the list of AC-5, and `TIED` of check-kit-shared/AC-43);
  - `test/scripts/starter-assemble.test.ts`, "carry no kit wording or kit-only route": the row `print_generated` goes, because that function ships now. The rows `--van-pr` and `snapshot-van-ci` stay;
  - `test/rails/build-skills.test.ts`: `STARTER_STOP` is the new sentence. The refusal of `pr:snapshot` stays.
- Unchanged and still green: check-kit/AC-36 (the messages of both scripts keep their line), the derivation tests of `test/scripts/starter-overlays.test.ts`, and `test/scripts/check-snapshot-order.test.ts`, which holds `print_generated` nowhere.
- `docs/plans/backlog/split-inventory.md`, the point "Resolved: `db-generate.sh --from-pr`…": the template route stays cut, the starter has its own. `docs/plans/backlog/starter-design.md`, "Scripts that pass by name": plus exactly `pnpm schema:from-ci`. `docs/plans/backlog/app-updates.md` §9, "Without docker": it says now that the route ships
  and names the command. Ticket 58: the status line and the box of piece 3.
- A fragment in `docs/template-changelog.d/`, kind `added`, named after the branch.
- Checks: `check:snapshot` in the starter. `check:budget`: `scripts/kit/starter-overlays.mjs` grows, so the PR body has a line `Factory-growth: <reason>`; what is in `starter/`, `test/` and `docs/` does not count. Unchanged: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, permissions.

## Out of scope

- `kit:update` (ticket 59), which brings the release and may later name this command.
- Writing the core schema or any other kit file, and any other generated file (`pnpm-lock.yaml`, `src/web/routeTree.gen.ts`).
- Solving a merge conflict in a generated file without docker.
- Committing, pushing, starting a job again, or waiting for CI.
- One script for the template and the starter. The template keeps `pr:snapshot` with its own markers.
- The artifact `runner-output-<n>` that the starter uploads when a job fails holds the same files. Not used: it needs unpacking an archive, and the owner chose the log.

## Test plan

**Permanent.** The criteria above. The tester writes them first; the developer first puts `schema-from-ci.mjs` there as a stub that ends with exit code 1. AC-31 (no blocks), AC-32, AC-37 and AC-40 can pass before the build: they guard what must not change. A criterion with named cases has one test title per case. The fixture repository of AC-1 has a real commit,
because the `inputs` line needs one. A write that fails halfway has no criterion: that needs a full disk. The reader and the printer are tested against each other in AC-1, so neither can change its form alone.

Commands: `pnpm exec vitest run test/starter test/scripts/starter-schema-blocks.test.ts test/scripts/starter-overlays.test.ts test/scripts/starter-assemble.test.ts test/scripts/starter-started-scripts.test.ts test/scripts/check-kit-real.test.ts test/scripts/check-snapshot-order.test.ts test/rails/build-skills.test.ts test/rails/merge-conflicts-skill.test.ts`,
then `pnpm typecheck`, `pnpm lint` and `pnpm ratchet`.

**Once, on the real GitHub:** a draft PR in the starter repository that never lands, as in [kit-migrations](kit-migrations.md). It needs a session where `gh` is signed in and may read and push there.

1. In a throwaway worktree of the kit branch, never committed there: a trial migration, newer than every other, that adds one empty column to `public.files`, so that both files change.
2. `node scripts/kit/starter-assemble.mjs <folder> --trial --commit <SHA>` from that worktree. The result goes on the branch of the draft PR.
3. **First run:** `check:snapshot` is red and prints the blocks. While it still runs, `pnpm schema:from-ci` in a checkout of that branch gives E7.
4. When it is red, start only the job `lint` again on GitHub, wait, and run the command: it shows what a second attempt does to the log of `check:snapshot` (Edge cases). If it gives E8, start `check:snapshot` again too. Then it gives "Written", and `git status --short` shows exactly the two files. Commit and push.
5. **Second run, the evidence:** `check:snapshot` is green on that commit. The command now gives "Green".
6. Other checks may be red there: `check:kit`, because the card names no release, and `test:db`, when a test wants a grant for the column. Neither is evidence here. Close the PR and delete the branch. The PR of this spec names both runs and the SHA.

This proves what a fake `gh` cannot: the form of the real log, the answers of GitHub, and the redirect to where it keeps logs. It does not prove the sandbox and the guard: when the session has them, step 4 also shows that no question comes; otherwise the PR says that this was not measured.

## Open questions

- **OV-1 ✅ decided** — An agent in an app may run `pnpm schema:from-ci` outside the sandbox and without a question, only in that bare form (ADR 0131). Decided by the owner on 26 December 2026. Otherwise an unattended cloud session stops on the question, as the template did before ADR 0119. The cost: the script runs with the rights of the user, and an agent can change its
  copy in the branch before it runs. That is no wider than now: `git commit` already runs outside the sandbox without a question and starts code of the branch (`starter/lefthook.yml`, `commit-msg`). Not chosen: outside the sandbox with a question each time.
