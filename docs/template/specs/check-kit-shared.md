---
status: approved
namespace: check-kit-shared
---

# No shared file or own config changes the kit unseen

Ticket 55 of the plan `framework-refactor`, piece 3 (D26; `docs/plans/backlog/app-updates.md` §3 and §6). Ultra: it is a safeguard, and it runs code on `pull_request_target`. The tester writes the tests of the ACs marked **risk** first; the owner lands the PR.
No new ADR: the decisions stand in D26 and D46. Piece 2, the check itself, is [check-kit](check-kit.md); its words, its order of trust and its call stay as they are. This is a file of its own, because together they would be over 80 KB.

## Goal

In an app, no PR changes a required check or a setting of the kit through a file that app and kit share, or through an own config that hides the kit's, without a red `check:kit` that names it and the way out; and the normal work of an app stays green.

Words, besides those of [check-kit](check-kit.md): a **shared file** has the class `merged`. A **tied script** is a script of the kit that a required check, a git hook or the landing runs. A **tied package** has the same version in a file of the kit. An **own config** is a file of the app that a tool of the kit reads.

## Roles and who sees what

| Who | What |
|---|---|
| Anyone with a PR in an app | sees in `check:kit` which key, line or file is the kit's and what to do instead |
| Owner of the app | still lands every PR on a shared file; the check now says whether the kit's part is whole |
| Owner of the kit | lands every change to this policy, on route ultra |

The check stops mistakes and quiet edits, not a determined owner account (`starter/docs/landing-boundary.md`, "Remaining risk").

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route or permission; the messages are under Edge cases.

## Integration

n/a — no new connection: the job, its two fetches and its token stay those of [check-kit](check-kit.md).

## Copy the shape of

- `scripts/kit/kit-compare.mjs` — pure functions that give lines, `shown()` around every text of the PR, a table of places as a pattern
- `scripts/kit/check-kit.mjs` — versions compared as numbers with `BigInt`
- `starter/scripts/github-ruleset.mjs` — `rulesetProblems()`: what a ruleset must have before it goes to GitHub
- `test/scripts/check-kit-fixture.ts` — releases and an app on disk, and what green and red look like

## Reuse and UX

Command line and CI, no screen. One new module, `scripts/kit/kit-merged.mjs`: the rules of the four shared files. It imports only `node:` modules and `kit-card.mjs`, and ships like its neighbours. `check-kit.mjs` writes the whole of `scripts/kit/` of the release before it starts the comparison (`writeScripts()`), so the call and its contract do not change.
The table of own configs stays in `kit-compare.mjs`, next to `MISE_PLACES`. `shown()` moves to `kit-card.mjs`, because both need it.

### All shared files

- What the app may add comes from `appMayAdd` in `.kit/classes.json` of the release. A shared file or a list there for which the code has no rule ends the run as "could not finish": a new one never passes unseen. So does a release from which the tied scripts cannot be read: without `lefthook.yml`, or with a ruleset that has not exactly one rule of required checks, with at least one check.
- The owner lands every PR on a shared file: all four are in the fixed floor of `starter/scripts/kit/pr-merge.mjs` and in `starter/github/CODEOWNERS`. The rest of that list is in [app-landing-floor](app-landing-floor.md).
- A shared file that is missing, a symlink, a submodule, or has another executable bit gives the line of a kit file.
- Every rule looks at the result, against the release that the PR names. So an update is judged by the values of the new release.

### `package.json`

1. **Plain form.** The text equals `JSON.stringify(<parsed>, null, 2)` with one newline. pnpm and Prettier write it so, and the kit's own file is in this form (counted). It closes a key that stands twice, `\u` in a key, CRLF and a BOM in one rule.
2. **Free keys**, and only these: `name`, `version`, `description`, `author`, `contributors`, `license`, `homepage`, `repository`, `bugs`, `keywords`, `funding`. Three have rules of their own: `scripts`, `dependencies`, `devDependencies`. Every other key is there exactly when the kit has it, with the same value. The order of keys does not matter.
3. **`"packageManager"` stands once in the text**, quotes included. `mise.toml` of the kit does not parse the file: it takes what follows the *last* one. A script, a package or a keyword with that name moved pnpm to a folder of the app while the key itself was untouched (tried, three ways), and that folder then went first on the `PATH` of this very check.
4. **Tied scripts** equal the kit's. Derived from the release, never a list by hand. A script of the kit is tied when
   - its name is a required check in the `ruleset.json` of the release; or
   - a line that is no comment in a workflow of class kit or in `lefthook.yml` holds `pnpm <name>` or `pnpm run <name>`, the whole name; or
   - its command starts a file in `scripts/kit/`, which adds `issue:leerpunt`, `pr:merge`, `new:resource` and `kit:update`; or
   - a tied script calls it with `pnpm <name>` or `pnpm run <name>`.

   Today that gives 17 (AC-40). The other ten, such as `dev`, `start` and `db:seed`, an app may change or drop.
5. **Scripts that run by themselves.** pnpm 12 runs `pre<name>` and `post<name>` around `pnpm <name>`, and at `pnpm install --frozen-lockfile` it runs `pnpm:devPreinstall`, `preinstall`, `install`, `postinstall`, `preprepare`, `prepare` and `postprepare` of the root (all tried). An app has none of these seven, and no `pre` or `post` of a tied script, unless the kit has the same one. `dependencies` did not run and is a free name.
6. **Packages of the kit.** Each stands in the section where the kit has it and in no other: with one name in both, pnpm takes the one in `dependencies` (tried), so a second one would replace the kit's. The version is the kit's, or higher in the same form: `x.y.z`, or `~x.y.z` when the kit has that. Compared as numbers, also over a major. Anything else is red: lower, a range, a tag, an alias, `file:`, `link:`, a URL, a pre-release.
7. **Tied packages** equal the kit's exactly: `@playwright/test` (the image in `compose.yaml`) and `better-auth` (`src/core/api/auth/purge.test.ts` wants exactly 1.7.31, because a clean-up time follows from the code of that version). §3 names only the first; the second meets the same definition, and today a raise is already red in `test:unit`, a file the app cannot change. A search of the real assembly found no third.
8. **No own package with the name of a tool that starts everything**: `node`, `npm`, `npx`, `pnpm` or `corepack`, in either section. `pnpm <script>` looks in `node_modules/.bin` first, so with an own package `node` every script check ran with that one (tried with a package on disk; `pnpm add -D node@runtime:<version>` writes such an entry according to the spec review; not tried, the download was blocked). `corepack` brings a command `pnpm` (tried).
9. **Own packages and own scripts** are otherwise free: any name and any value, except points 3, 5, 6 and 8.

**At the source.** `tsc` and `depcruise` are commands of packages with another name (`typescript`, `dependency-cruiser`). When an own package brings a command `tsc` too, pnpm links the first by alphabet: `a-own` won from `typescript` (tried). A second TypeScript under an alias does exactly that, by accident. A command with the name of its own package always won. So three scripts in `starter/package.json` start the file, as `lint` already does:

| Script | New command |
|---|---|
| `build` | `node node_modules/typescript/bin/tsc -b && vite build` |
| `typecheck` | `node node_modules/typescript/bin/tsc -b` |
| `check:layers` | `node node_modules/dependency-cruiser/bin/dependency-cruiser.mjs src --config .dependency-cruiser.mjs` |

### `pnpm-workspace.yaml` and `osv-scanner.toml`

No parser, so text. Both files first: no character of the Unicode category C but the newline, and no U+2028 or U+2029, comments included: a parser may start a new line there, or a reader does not see it. That covers CR, tab, U+0085 and a BOM. Then the lines that match `^ *(#.*)?$`, with only the ASCII space, drop out on both sides: the app may explain its entries. What is left are the **lines that count**.
Not `trim()` and not `\s`: those also take U+00A0, and for YAML and TOML that is text (tried: both parsers stopped on it).

**`pnpm-workspace.yaml`.** A line that counts belongs to the last top-level key above it. Without the entries of the app, each key has exactly the lines of the kit, and keys and lines stand in the kit's order. So a new header between a key of the kit and its entries is red: with `minimumReleaseAgeExclude:` below `trustPolicyExclude:` the entry of the kit moved to the other list (tried).
An entry stands in one of the three lists, anywhere in it, also before the kit's: `pnpm approve-builds` sorts them in and keeps the comments (tried).

| List | One line per entry |
|---|---|
| `allowBuilds` | `  <package>: true` or `false`, optionally `<package>@<versions>` |
| `trustPolicyExclude`, `minimumReleaseAgeExclude` | `  - <package>@<versions>` |

`<versions>` is one exact version, or more with ` || ` between. Quotes, single or double, go around the whole of `<package>` or `<package>@<versions>`; `pnpm approve-builds` wrote `"@swc/core": true` and `esbuild: true` (tried). After the entry a comment may follow, with at least one space before the `#`: without it, `true#x` is another value. A list that the kit does not have yet starts with its bare name and `:`, once.
**Twice** is the same package with the same `<versions>`, quotes aside, within one list. The same package with other versions is another entry: pnpm keeps both (tried). One exception: in `allowBuilds` a package of the kit's list does not come back at all, also not with a version.
So nothing can open a block string, an anchor, a merge key, a second document or another setting. pnpm itself refuses a key that stands twice and a second document, but took a merge key, `"*"`, a double entry, a block string that swallowed the entry of the kit, and `overrides` that replaced a kit package (tried).

**`osv-scanner.toml`.** The lines that count start with those of the kit, in order; after them come only blocks of four lines, in this order. A line of a block has no comment behind it. The first line that does not fit is named, once; when the file ends inside a block, that is its `[[IgnoredVulns]]` line.

```toml
[[IgnoredVulns]]
id = "GHSA-xxxx-xxxx-xxxx"
ignoreUntil = 2027-01-31T00:00:00Z
reason = "One line, without a double quote or a backslash."
```

`id` is capitals and digits, a `-`, then letters, digits and `-`; no id twice, those of the kit included. `reason` is not empty; how far the end date lies is for the owner, who lands it. Without the fixed form of a block, one `[[PackageOverrides]]` with `ignore = true` made the scanner skip every package (tried).

### `ruleset.json`

Read with `JSON.parse`, like `starter/scripts/github-ruleset.mjs`, so a key that stands twice counts here as it counts there. Without the list `required_status_checks`, the data equals the kit's; the order of keys does not matter. In the list every check of the kit is there, and each extra one is exactly `{ "context": <text>, "integration_id": 15368 }` with a name that is not empty and not there yet.

### Own configs that hide one of the kit

Red when the release does not name the file. An entry in a folder that holds only kit files keeps the line of that folder, so one line per file.

| Place | Tool | Proof |
|---|---|---|
| `eslint.config.{js,mjs,cjs,ts,mts,cts}`, every folder | ESLint, `lint` and the hook | tried: each one, nested, switched the rails off |
| `.prettierrc`, `.prettierrc.*`, `prettier.config.*`, `package.yaml`, `.editorconfig`, every folder | Prettier, `format:check` and the hook | tried: nested each one wins; in the root `.prettierrc` and `package.yaml` go before `.prettierrc.json` |
| `package.json` in a folder | Prettier and Node, by the keys `prettier`, `imports` and `type` | tried: `#shared/*` in `src/api` then pointed to other code |
| `tsconfig.json`, `jsconfig.json` in a folder | the lint rules that need types, `lint` | tried: with `noResolve` a real violation turned green |
| `vite.config.js`, `vite.config.mjs` in the root | Vite, `typecheck`, `image` and `ui:check` | tried: both go before `vite.config.ts` |
| `tsr.config.json` in `src/web/` and in the root | the router plugin of Vite, in the same checks and in `new:resource` | tried: it sets what `vite.config.ts` leaves out. In `src/web/`, the root of Vite, it dropped a page from the build with exit 0; the one in the root counts only for `new:resource` |
| `lefthook-local.*`, `.lefthook-local.*`, `.config/lefthook-local.*` | Lefthook, the git hooks | tried: the secret scan was gone |
| `.pnpmfile.cjs`, `.pnpmfile.mjs` in the root | pnpm, `pnpm install` in every job | tried: both are run |
| `.gitleaksignore`, `.betterleaksignore` in the root | Betterleaks, `secrets` and the hook | tried with Betterleaks 1: a found key turned green. Version 2 no longer loads them by itself; the refusal stays (ci-bewijs OV-5) |
| `Dockerfile.dockerignore` in the root | the build of the image, `image` | read (Docker docs): it goes before `.dockerignore` |
| `node_modules`, as a folder or an entry, everywhere | every import, in all checks | tried: a nested one replaced a package of the kit |
| `.claude/settings.local.json` (example) | Claude Code | read (its docs): it goes before `.claude/settings.json` and can switch hooks off |

**Not refused, because they hide nothing** (AC-35): `vitest.config.*`, `vitest.workspace.*` and `playwright.config.*` with another extension, `.lefthook.yml` and `lefthook.toml`, `.npmrc` with settings (pnpm 12 ignored them; a registry of the app goes there), a nested `.prettierignore`, `.gitattributes`, `.gitleaksignore`, and `.gitleaks.toml` (all tried).
Read only: `compose.override.yaml` (`scripts/runner.sh` names `-f compose.yaml`), another Renovate config (`renovate.json` goes first), and `postcss.config.*` (the kit has none).

### Renovate in the app

The assembly ships the kit's own `renovate.json`, which skips nothing, so an app would get PRs on the tied versions that stay red forever. A derived overlay `starter/renovate.json` adds one manager to `customManagers` and three rules at the end of `packageRules`. The first rule:

```json
{
  "description": "The kit ties these to a version in one of its files, and check:kit refuses another one: they come with a kit release",
  "matchManagers": ["npm"],
  "matchPackageNames": ["@playwright/test", "better-auth", "pnpm", "node"],
  "enabled": false
}
```

`pnpm` and `node` are how Renovate names `packageManager` and `engines.node`. A PR for a known vulnerability comes all the same (Edge cases).

The second rule skips the kit files in which Renovate finds a version, by name: `mise.toml`, `Dockerfile`, `compose.yaml`, `db/docker/Dockerfile` and the workflows `ci.yml`, `kit.yml` and `osv.yml`. By name, so an own workflow or image of the app keeps its updates. `test/scripts/starter-renovate.test.ts` is red when the kit gets another such file of a shape that it knows (images, compose, mise, workflows, version files, packages); a file for another manager of Renovate gets its shape there first.

The manager reads `starter` and `tag` from `.kit/owned.json` and looks for a newer tag of the form `template-v<x.y.z>` in the starter. The third rule gives that release a PR of its own, also for a major: no group, no weekly schedule and no waiting time, also when GitHub marks the release as a pre-release, as with 0.5.0 (without `ignoreUnstable: false` Renovate skipped it in silence: tried, 26 December 2026). The PR is a notice: it changes only the tag, `check:kit` stays red on it, and its text says not to land it and names the command: `pnpm kit:update <tag> --apply` on a new branch from `main`. Renovate must be switched on per app (`starter/docs/landing-boundary.md`, "Setup").

### Output

The first green line stays. The last line, green and red, becomes:

```text
Not compared: <the generated files without the core schema, from .kit/classes.json>. Their own commands make them.
```

Red, not to a newer tag:

```text
What to do: put back what is the kit's: a file, or a key, line or entry in a shared file. Your own change goes beside it, in a file of the app, under a name of its own, or in an extension (docs/app-skills/). Does the kit itself lack something: stop and report it as a kit lesson, do not patch it here.
```

The line for a newer tag stands in [check-kit](check-kit.md), "Output": it names the kit's part of each shared file too.

## Acceptance criteria

"Red" is the line of Edge cases and no other difference; "green" is no difference. The ACs on the content of a shared file (1 to 16, 18 to 33) call `mergedLines()` with the text of the release and of the result, because that costs a millisecond and a whole run a second; per shared file one red and one green case, and every other AC, run `check-kit.mjs` offline as the workflow does ([check-kit](check-kit.md)), with exit 1 or 0. Where a line of `pnpm-workspace.yaml` or a required check of the kit is *changed*, or a kit entry moved to another list where it does not fit, there are two lines: the kit's that is missing, and the other one that is not allowed. When the new text is a valid entry of the app, such as a renamed check, only the first. "Each" means one named test per case. The tests do not ship.

**`package.json`, what an app may do**

- **check-kit-shared/AC-1** (risk) — Given an app with each free key changed or added, and its keys in another order, then green. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-2** (risk) — Given own packages in `dependencies` and `devDependencies`, each as an exact version, `^`, `npm:` and a git URL, then green. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-3** (risk) — Given a kit package with a higher patch, minor, major, `0.9.0` to `0.10.0`, and `~x.y.z` raised in that form, then each is green. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-4** (risk) — Given an own script, a changed and a removed script of the kit that is not tied, `predev` and `dependencies`, then each is green; also when a comment in a workflow of the kit holds `pnpm dev`. Test: `test/scripts/check-kit-package.test.ts`

**`package.json`, what is the kit's**

- **check-kit-shared/AC-5** (risk) — Given a changed `packageManager`, `engines`, `type`, `imports`, `sideEffects` or `browserslist`, a removed `private`, or an added `devEngines`, `prettier`, `exports`, `overrides`, `optionalDependencies` or `pnpm`, then each is red with the key. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-6** (risk) — Given an unchanged `packageManager` and a script, an own package, a keyword or a `description` that is exactly `packageManager`, then each is red with the line for mise; a `description` with that word in a sentence is green. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-7** (risk) — Given a key twice, `\u0061` in a key, four spaces, CRLF, a BOM, or no newline at the end, then each is red as not in its plain form. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-8** (risk) — Given a `package.json` or a `ruleset.json` that is no JSON, or a list, then each is red as no JSON object. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-9** (risk) — Given a tied script that is changed, and one that is removed, then red with its name; each for a name that is tied only by the ruleset, only by a workflow, only by `lefthook.yml`, only by a file in `scripts/kit/`, and only by another tied script. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-10** (risk) — Given an added `pre` or `post` of a tied script, then each is red with its name. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-11** (risk) — Given one of the seven scripts that an install runs, then each is red with its name; given a release in which the kit has the same one, then green. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-12** (risk) — Given a kit package that is gone, moved to the other section, or in both, then each is red with the package and its section. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-13** (risk) — Given a kit package with a lower patch, minor or major, and `0.10.0` to `0.9.0`, then each is red as older. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-14** (risk) — Given a kit package as `^`, `>=`, `*`, `latest`, `1.2`, a pre-release, `npm:other@1.2.3`, `file:`, `link:`, a git URL, `~` where the kit has none, or a number that is no text, then each is red as no plain version. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-15** (risk) — Given a higher `@playwright/test` or `better-auth`, then each is red as tied. Test: `test/scripts/check-kit-package.test.ts`
- **check-kit-shared/AC-16** (risk) — Given an own package `node` as `runtime:26.15.0`, `node` as a version, `npm`, `npx`, `pnpm` or `corepack`, each in `dependencies` and in `devDependencies`, then each is red with the line for a tool; `node-pg` is green. Test: `test/scripts/check-kit-package.test.ts`

**The three lists**

- **check-kit-shared/AC-17** (risk) — Given each shared file missing, as a symlink, as a submodule and with the executable bit, then red with the word of a kit file. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-18** (risk) — Given in `pnpm-workspace.yaml` an entry in each list, one before the kit's, `'@own/x': true`, `"@own/x@1.2.3": false`, `- '@own/x@1.2.3 || 1.2.4'`, a comment behind and above an entry, a list the kit does not have, `- semver@5.7.2` next to the kit's `semver@6.3.1`, and changed comments of the kit, then each is green. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-19** (risk) — Given in `pnpm-workspace.yaml` a kit line that is changed, removed or moved, then each is red with that line. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-20** (risk) — Given the header `minimumReleaseAgeExclude:` directly below `packages:`, `trustPolicyExclude:` or `allowBuilds:`, before the kit's entry, then each is red with that entry as a missing kit line, and for `packages` and `allowBuilds` also as a line that is not allowed; between two keys, with an own entry, it is green. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-21** (risk) — Given an extra line `overrides:`, `patchedDependencies:`, `dangerouslyAllowAllBuilds: true`, `---`, `...`, `<<: {a: true}`, `- |`, `- &a own@1.2.3`, `minimumReleaseAgeExclude: [own@1.2.3]`, an entry in `packages`, one with four spaces, `"*": true`, `- "@own/*"`, `- own`, `- own@^1.2.3`, `"@own/x"@1.2.3: true`, `own: true#x` or a text with two kinds of quotes, then each is red with that line. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-22** (risk) — Given a second `lefthook` in `allowBuilds`, bare, quoted or with a version, `- 'semver@6.3.1'` next to the kit's, an own entry twice, once quoted, or a list twice, then each is red as standing there twice. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-23** (risk) — Given in `pnpm-workspace.yaml` and in `osv-scanner.toml` a CRLF, a BOM, and a comment with CR, a tab, U+0085, U+2028 or U+202E, then each is red with the number of the character. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-24** (risk) — Given, below `trustPolicy: no-downgrade` and at the end of `osv-scanner.toml`, a line with only U+00A0 and one with U+00A0 before `#`, then each is red as a line that is not allowed. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-25** (risk) — Given one and two own blocks after those of the kit in `osv-scanner.toml`, with comments and blank lines, then each is green. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-26** (risk) — Given in `osv-scanner.toml` a line of the kit that is changed or gone, or an own block before the kit's, then each is red with the first kit line that is not in its place. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-27** (risk) — Given an own block without `ignoreUntil`, without `reason` with a block after it, without `reason` at the end of the file, with a comment behind a line, with a fifth line, with an empty reason or one of only spaces, with a `"""` text, with `id = "*"`, with `ignoreUntil = 2027-01-31`, or a `[[PackageOverrides]]`, then each is red with the first line that does not fit. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-28** (risk) — Given an own block with the id of the kit's or of another own block, then each is red as standing there twice. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-29** (risk) — Given an own required check first, in the middle or last in the ruleset, and other spaces and order of keys, then each is green, and `rulesetProblems()` of `starter/scripts/github-ruleset.mjs` finds nothing in it. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-30** (risk) — Given a ruleset without a check of the kit, or with another `integration_id` for one, then each is red with that check as missing. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-31** (risk) — Given a bypass actor, `bypass_actors` twice of which the last holds one, another `strict_required_status_checks_policy`, or a second rule of required checks, then each is red as another part of the ruleset. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-32** (risk) — Given an own check without `integration_id`, with another one, with a third key, or with an empty name, then each is red with the line for its form. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-33** (risk) — Given an own check with the name of one of the kit or of another own one, then each is red as standing there twice. Test: `test/scripts/check-kit-lists.test.ts`

**Own configs**

- **check-kit-shared/AC-34** (risk) — Given an own file at a place of the table "Own configs", then red with its path and the tool; each for every full name in that table, for `.prettierrc.toml`, `prettier.config.ts` and `lefthook-local.toml`, nested where the table says so, and `node_modules` as a nested folder and as a symlink in the root. Test: `test/scripts/check-kit-shadow.test.ts`
- **check-kit-shared/AC-35** (risk) — Given an own file at each tried place that hides nothing, then green; also `docs/vite.config.js`, `docs/tsr.config.json`, `src/web/tsconfig.app.json` (example) and `test/node_modules.test.ts` (example). Test: `test/scripts/check-kit-shadow.test.ts`
- **check-kit-shared/AC-36** (risk) — Given the installed ESLint, Prettier and Vite and a folder with the config of the kit, then for each name that the docs of that tool list, in the root and nested, the tool itself says that it uses another config than the kit's only where `check:kit` is red (`findConfigFile()`, `resolveConfigFile()`, `loadConfigFromFile()`; for `.editorconfig` the settings of `resolveConfig()`). The names are typed in the test, not read from the table. Test: `test/scripts/check-kit-shadow-tools.test.ts`

**Release and update**

- **check-kit-shared/AC-37** (risk) — Given an update to a release that changes a value in each shared file, with the entries of the app kept, then green; with the old value kept, then red with the line for a newer tag; each per shared file. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-38** (risk) — Given a release with a shared file without a rule, named in `appMayAdd` or only of class `merged`, or a list in `appMayAdd` without a rule, then each is exit 1 as "could not finish". Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-48** (risk) — Given per shared file a release whose `appMayAdd` misses one list, then an own entry in that list is red; the same entry with the list there is green. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-49** (risk) — Given a release without `lefthook.yml`, or whose ruleset has no required check, no rule for them, or two such rules, then exit 1 as "could not finish"; one named test per case. Test: `test/scripts/check-kit-lists.test.ts`
- **check-kit-shared/AC-39** (risk) — Given the real assembly and an app on it with an own package, own scripts, an entry in each list, an own ignored advisory and an own required check, then green. Test: `test/scripts/check-kit-real.test.ts`
- **check-kit-shared/AC-40** (risk) — Given the real assembly and a PR that changes every script of it, then red for exactly `build`, `check:catalogus`, `check:layers`, `check:migrations`, `check:secdef`, `check:snapshot`, `format:check`, `issue:leerpunt`, `kit:update`, `lint`, `new:resource`, `pr:merge`, `schema:from-ci`, `test:db`, `test:unit`, `typecheck` and `ui:check`. The list is read by hand from the workflows, the ruleset, `lefthook.yml` and the scripts in `package.json` that start a file in `scripts/kit/`. Test: `test/scripts/check-kit-real.test.ts`
- **check-kit-shared/AC-41** (risk) — Given the real assembly and a PR with every kit package one patch higher, then red for exactly `@playwright/test` and `better-auth`. Test: `test/scripts/check-kit-real.test.ts`
- **check-kit-shared/AC-42** (risk) — Given the real assembly, then `compose.yaml` holds the version of `@playwright/test` and `src/core/api/auth/purge.test.ts` that of `better-auth`, and no other kit file outside `docs/` holds the version of a kit package on a line that is no comment. Test: `test/scripts/check-kit-real.test.ts`
- **check-kit-shared/AC-43** (risk) — Given each command in a tied script of the starter, then it is `node`, a file of the kit, or the name of a kit package; so no `tsc` and no `depcruise`. Test: `test/scripts/starter-started-scripts.test.ts`

**Output and around it**

- **check-kit-shared/AC-44** (risk) — Given a newline with `::error::`, `##[error]`, an escape character, `%0A` and 300 characters, each in a key, a script name, a package name, a line of `pnpm-workspace.yaml` and a name of an own check, then the output has one line per difference, written as in [check-kit](check-kit.md), "Output". Test: `test/scripts/check-kit-output.test.ts`
- **check-kit-shared/AC-45** — Given `starter/renovate.json`, then it equals the derivation from `renovate.json`, with one manager for the kit release and, last, the three rules of "Renovate in the app"; the packages of the first rule are the tied ones with `pnpm` and `node`. Test: `test/scripts/starter-overlays.test.ts`
- **check-kit-shared/AC-46** (risk) — Given `scripts/kit/kit-merged.mjs`, then the path table gives it the level `besluit-pr` by its own entry, `.github/CODEOWNERS` names it, and it ships as a kit file. Test: `test/scripts/starter-release-boundary.test.ts`
- **check-kit-shared/AC-47** — Given `starter/docs/landing-boundary.md`, then it has the texts of "Also affects", and no longer asks the owner to look at `packageManager`. Test: `test/docs/starter-release-docs.test.ts`
- **check-kit-shared/AC-50** (risk) — Given a PR in an app that touches `osv-scanner.toml`, then `pnpm pr:merge` refuses it, also when the `CODEOWNERS` on `main` does not name the file; and `starter/github/CODEOWNERS` names it. Test: `test/starter/landing-boundary.test.ts`

## Edge cases

`<tool>` is the word in the second column of "Own configs" before the first comma. `<entry>` is `<package>` or `<package>@<versions>` without quotes, the name of a list, the id of an advisory or the name of a check. `<hex>` is at least four capitals or digits (`U+000D`). An exact version where the kit has a `~` is another form; a tied package with any other version gets its own line, also when it is lower.

One line per difference, each after `- `, first the card and then the files in the order of `.sort()`; within a file in the order of this table. `<x>` always goes through `shown()`.

| Difference | Line | AC |
|---|---|---|
| Not plain | `package.json: not in its plain form (two spaces, every key once, no \u, one newline at the end). A key that stands twice counts too.` | 7 |
| No JSON object | `<file>: is no JSON object` | 8 |
| Closed key | `package.json: <key> is not as the kit has it. An app changes only its name, version, description, author, contributors, license, homepage, repository, bugs, keywords, funding, scripts and packages.` | 5 |
| Second `"packageManager"` | `package.json: "packageManager" stands there more than once. mise takes the version of pnpm after the last one, so nothing else may have that name.` | 6 |
| Tied script | `package.json: script <name> is not as the kit has it, and a check, a hook or the landing runs it. Give your own command another name.` | 9 |
| Script that runs by itself | `package.json: script <name> runs by itself, around a script of the kit or at every install. Give it another name and call it yourself.` | 10, 11 |
| Kit package gone | `package.json: <package> is missing from <section>, and the kit needs it` | 12 |
| Kit package elsewhere | `package.json: <package> stands in <section>, and the kit has it in <section>. pnpm would take the wrong one.` | 12 |
| Tied package | `package.json: <package> must be <version>, the version in a file of the kit. A newer one comes with a kit release.` | 15 |
| Older | `package.json: <package> is older than <version> of the kit` | 13 |
| Name of a tool | `package.json: <package> is the name of a tool that starts the checks, and pnpm would take the one of the app. The versions of node and pnpm come with a kit release.` | 16 |
| Other form | `package.json: <package> must be a plain version, <version> or higher` | 14 |
| Character | `<file>: holds the character U+<hex>, which can start a new line or hide. Use plain spaces and newlines.` | 23 |
| Kit line | `<file>: the line of the kit is missing or in another place: <line>` | 19, 20, 26 |
| Extra line | `pnpm-workspace.yaml: not allowed: <line>. An app adds only entries to allowBuilds, trustPolicyExclude and minimumReleaseAgeExclude, each with an exact version (allowBuilds also without).` | 19, 20, 21, 24 |
| Extra line | `osv-scanner.toml: not allowed: <line>. An app adds only [[IgnoredVulns]] after those of the kit, with id, ignoreUntil (2027-01-31T00:00:00Z) and reason, one line each.` | 24, 27 |
| Twice | `<file>: <entry> stands there twice` | 22, 28, 33 |
| Check of the kit gone | `.github/ruleset.json: the required check <name> of the kit is missing` | 30 |
| Other part of the ruleset | `.github/ruleset.json: only required checks may be added; the rest is as the kit has it` | 31 |
| Form of an own check | `.github/ruleset.json: an own required check has a context and integration_id 15368, nothing else: <name>` | 32 |
| Own config | `<path>: hides a setting of the kit from <tool>. Take it out; does the kit lack something, report it as a kit lesson.` | 34 |

- **One line ends the judgment of that file:** the first forbidden character, a `package.json` that is not in its plain form, and a file that is no JSON object. The rest of it is not judged, so CRLF gives one line and not one per line of the kit.
- **When a kit line of `pnpm-workspace.yaml` is gone, only that is named**, not every line after it: missing lines and extra lines are found apart, and the order is looked at only when both are fine. Then the first line of the kit that is not in its place is named, once, also when a whole key moved.
- **A kit package that the app holds back** is red as older. At an update the higher version wins (§3), so an app that cannot follow a major waits with the update.
- **Two PRs that cross.** As in [check-kit](check-kit.md): the next PR is red and names it.
- **Raising a kit package by hand** keeps its form: with the kit's settings `pnpm add zod@latest` wrote the exact version over an exact one, and `pnpm update --latest` kept the `~` of TypeScript (tried). Only a new package gets a `^`.
- **Limit: a security fix in a tied package** comes only with a kit release. Until then the advisory goes in `osv-scanner.toml` with a reason, by the owner. Renovate still opens a PR for it: `vulnerabilityAlerts` in `renovate.json` holds `"enabled": true`, which Renovate applies after the package rules and with force (read in its source, 26 December 2026; its docs do not mention this case). That PR stays red, and is the sign that the kit needs a release.
- **Limit: a command under another name.** An own package with any name can bring a command `node`, `git`, `docker` or `bash`, and a script then takes that one (tried). The check sees no packages, only the owner's landing of `package.json` stops it. One step in `ci.yml` after each install could: red when `node_modules/.bin` holds one of those names. Not in this piece.
- **Limit: an exception of the kit that ends.** Only a kit release moves the kit's own entry in `osv-scanner.toml`. `osv-scanner` is a required check, so when an entry that the scan still needs ends, every PR in every app is red until the update lands. The kit moves or removes such an entry in a release before that day. Today it has none.
- **Limit: `.gitignore`** is the app's, and Prettier skips a file that it names, also a committed one (tried). Only `format:check` reads it.
- **Limit: a staged secret.** A nested `.gitattributes` with `-diff` hides it from the hook (tried). The required check `secrets` still found it.
- **Limit: the lockfile** is generated and not compared. A PR that points a kit package elsewhere there is for the owner, who lands it.
- **Limit: an own workflow** with the name of a required check as job name can post a green one, and the owner's account can change the live ruleset. No text check without a YAML parser sees the first for sure.

## Also affects

**Kit.** `scripts/kit/kit-compare.mjs`, `scripts/kit/kit-card.mjs` (`shown()`), `scripts/kit/kit-merged.mjs` (new; under `files` in `.kit/starter.json`, `besluit-pr` in `.claude/gates.json`, `.github/CODEOWNERS`); `starter/package.json` (three scripts); `starter/scripts/kit/pr-merge.mjs` and `starter/github/CODEOWNERS` (`osv-scanner.toml`); `scripts/kit/starter-overlays.mjs` with `starter/renovate.json` (new; in `.claude/gates.json` and `.github/CODEOWNERS` like `renovate.json`). `check-kit.mjs` and the workflow do not change.

**[check-kit](check-kit.md), text that becomes untrue**; the main session changes it in this PR:

| Where | New text |
|---|---|
| "Reuse and UX", first lines | `both only with node: modules and kit-card.mjs` gets `; kit-compare.mjs also imports kit-merged.mjs` |
| the same table, `kit-compare.mjs` | `compares the card, the files, the shared files and own configs` |
| "What is compared", "Own files" | gets `, except at the places of [check-kit-shared](check-kit-shared.md), "Own configs that hide one of the kit"` |
| AC-1 | `changed merged and generated files` becomes `changed generated files` |
| AC-32 | the "Not compared" line names exactly `db/schema.snapshot.sql`, `pnpm-lock.yaml`, `src/api/db/schema.ts` and `src/web/routeTree.gen.ts` |
| AC-38 | `what it does not compare yet` becomes `what it does not compare` |
| "What is compared", last point | `**Not compared:** the other generated files. Merged files and own configs: [check-kit-shared](check-kit-shared.md).` |
| "Output" | the last line and the line "What to do", as here |
| "Edge cases", limit on `packageManager` | goes: AC-5 and AC-6 here close it |
| "Edge cases", Renovate on a kit file | changed in ticket 60: the app's `renovate.json` skips the kit files |
| "Out of scope", first point | only `a workflow of the app that takes the name of a check` stays |

[app-knows-its-kit](app-knows-its-kit.md), lines 11 and 17: PR 3 is worked out here.

**Existing tests that change**, because the behaviour does: `test/scripts/check-kit-fixture.ts` (shared files with real content and `lefthook.yml` instead of `{}` and `# none`, `appMayAdd` for all four, the two texts of "Output", and `kit-merged.mjs` in its releases, so one kit file more), the count in `test/scripts/check-kit-card.test.ts`, `test/scripts/check-kit-files.test.ts` (AC-1), `test/scripts/check-kit-real.test.ts` (AC-32), `test/docs/starter-release-docs.test.ts` (AC-38), and the old commands: `build`, `typecheck` and `check:layers` in the list of starter-hollow-scripts/AC-6 (`test/scripts/starter-started-scripts.test.ts:188-193`), and `check:layers` in `test/scripts/starter-layers.test.ts:41`. `tsc -b` in starter-hollow-scripts/AC-4 (`docs/template/specs/starter-hollow-scripts.md:47`, line 254 of the test) is a sample of a form without a file and stays; AC-6 there names only the scripts, so its text stays too.

**`starter/docs/landing-boundary.md`, "The kit check".** Under "Compared" come three points:

- `the four files that app and kit share: package.json, pnpm-workspace.yaml, osv-scanner.toml and .github/ruleset.json. Yours are the name and description, own packages, newer versions of the kit's packages, own scripts, entries in the lists for exceptions, and own required checks. The rest is the kit's;`
- `the scripts that a required check, a git hook or the landing runs, and that nothing runs by itself around them;`
- `own configs that hide one of the kit, such as an eslint.config.js or a package.json in a folder, or lefthook-local.yml.`

"Not compared yet" becomes `Not compared: the generated files except src/core/api/db/schema.ts. Their own commands make them.` The sentence that asks the owner to look at `packageManager` goes. "Remaining risk", point 3, gets: `The same goes for an own workflow whose job has the name of a required check: check:kit does not see it, so the owner looks at job names in a PR on .github/workflows/.`

**Plan.** `app-updates.md` §3: a key outside the free ones always has the kit's value, instead of "takes that change"; `better-auth` joins the tied keys; the kit's packages keep their section. §6: piece 3 is built, and the row on own configs points here. Ticket 55: piece 2 "On `main` (#1801)", piece 3 "Spec: `../../../template/specs/check-kit-shared.md`. Built, the owner lands it", its boxes on shared files, scripts, `eslint.config.js` and added entries, and the README row. Ticket 56: `osv-scanner.toml` is in the floor already. Ticket 60: the overlay and the tied keys are there; the kit files remain.

**Ticket 59 gets one line:** after its merge, `kit:update` runs the rules of `kit-merged.mjs` of the new tag, so it writes what the check wants:

- `package.json` in its plain form, with every closed key and tied script of the new release; a package that became the kit's leaves the app's other section;
- the lists: first the kit's lines, then the app's entries, without those that the kit has now;
- an own config that the new release refuses blocks the update and is named.

**Docs and checks.** `docs/how-it-works.md` (row "Kit check"), a changelog fragment, `pnpm ratchet`, `check:budget`. The prohibitions in [check-kit](check-kit.md) ("Prohibitions that the new files meet") hold for `kit-merged.mjs` too. Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, the role gate and any `allowed-tools`.

## Out of scope

- The merge itself at an update (ticket 59), the check in the starter ([check-kit-starter](check-kit-starter.md)), comparing generated files.
- Judging what an own package or an own check does.

## Test plan

1. Commit this spec. Then a stub of `kit-merged.mjs` with its final signatures, the tester's ACs marked risk, and the build.
2. **On GitHub**, together with step 2 of [check-kit](check-kit.md): in the first app, a PR with an own package, an own script and a raised kit package is green, and one with a `postinstall` is red.

Tried on 26 December 2026 on the real assembly in a temporary directory, with pnpm 12.30.1, mise 2026.9.18, ESLint 10.17.0, Prettier 3.10.3, Vite 8.4.4, Vitest 5.1.2, Lefthook 2.3.3, Betterleaks 1.10.1 and osv-scanner 2.8.0: everything marked "tried" above, the derivation of the tied scripts, the line rules on the real `pnpm-workspace.yaml`, and the three new commands. `devEngines.packageManager` made pnpm switch to another version; the key `pnpm` in `package.json` is ignored.
Not tried: Docker (no daemon), what osv-scanner does with a second entry for one id (no network), the download of a `runtime:` package (no network), and Renovate (source and docs) and Claude Code (docs).

## Open questions

No question is open. OV-1 and OV-2 follow the recommendation of the architect; the owner has not decided them. The PR names both, and the owner can still change them before landing.

- **OV-1 ✅ decided** — For now closed, although a real app could want them. In `package.json`: `browserslist`, `sideEffects`, `optionalDependencies`, `peerDependencies`. In `pnpm-workspace.yaml`: `overrides` (`pnpm audit --fix` writes them), `patchedDependencies` (`pnpm patch-commit` writes them), `catalog`, `packageExtensions`, and a release-age exception for all own packages (`@own/*`). The way out is a kit lesson. Opening one later breaks no app, closing one later does. Chosen by the main session on the advice of the architect; the owner decides by landing.
- **OV-2 ✅ decided** — For now refused, although a real app could want them: `lefthook-local.yml` (own git hooks), `.betterleaksignore` (a false alarm in the secret scan) and a `package.json` in a folder (a second package). The first can switch off a check of the kit unseen, the second could until Betterleaks 2 (ci-bewijs OV-5), the third too, and the kit is one package. Chosen by the main session; the owner decides by landing.
- **OV-3 ✅ decided** — Technical choices, not decisions of the owner: `better-auth` counts as tied, because a kit file holds its version; tied scripts are derived; three scripts of the starter start their tool by its file; the rule for Renovate comes in this PR; only a kit release moves the kit's own exception in `osv-scanner.toml`. The PR names them.
