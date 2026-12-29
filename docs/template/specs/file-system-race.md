---
status: approved
namespace: file-system-race
template: mini
---

# Lint rule: no check of a path followed by a read or write of it

## Goal

`pnpm lint` reports the form that CodeQL calls "Potential file system race condition" (`js/file-system-race`) before the first CI run, in the template and in every app (issue #1891; PRs #1818, #1829, #1830, #1831, #1833 and #1858 were red on it).

Route: ultra (a new gate for all code, and the guard of an app). The tester writes the tests first; the owner lands the PR.

**The rule** `rails/file-system-race`, module `rails/eslint/file-system-race.mjs`, imports nothing. It has its own block in `eslint.config.js`, after the one of `klassen-kit`: level `error`, `files: ['**/*.{js,mjs,ts,tsx}']`, no `ignores`; the global ignores stay as they are.

- **Functions**, only through an ES import of `fs` or `node:fs`: named, with an alias, namespace or default. Checks: `existsSync`, `statSync`, `lstatSync`. Uses: `readFileSync`, `writeFileSync`, `appendFileSync`, `openSync`. These four are the synchronous uses in the CodeQL query (`javascript/ql/src/Security/CWE-367/FileSystemRace.ql`, read on 2026-12-28); `readdirSync`, `rmSync`, `copyFileSync`, `mkdirSync` and the like are not in it, so they are not reported.
- **Allowed, as in CodeQL:** `readFileSync` after only `existsSync`. The query leaves this pair out ("a read after an exists check is fine"). All six red PRs had `lstatSync` before `readFileSync`, in one function and on one variable, so the rule reports each of them; none had this pair. On 33ec396c3 it is 122 of the 123 places the rule would otherwise report. A write or `openSync` after `existsSync` is reported.
- **Same path:** the first argument of both calls is a name that resolves to the same variable, or a fixed string (literal, or template text without expressions) with the same value.
- **Same place:** both calls have the same nearest function, or both are at module level. A block (`if`, `try`, loop) is no boundary; a nested function or callback is.
- **Order:** the check starts earlier in the source than the use. Each such use gives one report, on the call of the use, however many checks precede it. A check that is allowed with this use does not count.
- **Message:** `{{use}} after {{check}} on the same path: the file can change in between (CodeQL js/file-system-race). Read directly and handle ENOENT; write a new file with the flag wx and handle EEXIST; or keep one file open: openSync, fstatSync, readFileSync(fd). If the check refused a symlink, open with O_NOFOLLOW.` The last two parts keep what the check protected: a plain write overwrites an existing file, and a plain open follows a link. `{{check}}` is the last check before the use that counts; both are the names in `fs`, not the alias.

**Known limits.** Reported though harmless: a check and a use in branches that exclude each other, a variable that gets another value in between, and a write or open with the flag `wx`, which fails by itself when the file exists (the CodeQL query does not read the flag either). Not seen: a computed path (`path.join(…)` in the call), a property (`options.file`), a name against a string, `fs['readFileSync']`, flow across functions, CommonJS (also `import fs = require(…)`), `import { default as fs }`, a named import in quotes, a path with `!` or `as`, a check inside the arguments of the use (`writeFileSync(p, x, { mode: statSync(p).mode })`), the callback and promise forms, and `accessSync` or `openSync` as the check. CodeQL stays the backstop.

## Roles and who sees what

n/a — no user role. Everyone who runs `pnpm lint`, the git hooks or CI sees the report. In an app the guard asks before a commit or push when the module differs (below).

## Routes and error codes

n/a — no route.

## Copy the shape of

- `rails/eslint/classes-kit.mjs` — a rule as a module of its own, with its block in `eslint.config.js` and its name in `rails.rules`
- `test/rails/eslint-classes-kit.test.ts` — `lintText` with the project config; filter on rule id, and here also assert the line and no fatal message

## Acceptance criteria

"Reported" means: exactly one message of `rails/file-system-race`, on the line of the use. Each "not reported" has a positive control in the same source, and only the control is reported.

- **file-system-race/AC-1** — Given `if (lstatSync(p).isFile()) readFileSync(p)`, then the read is reported, with the message above verbatim. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-2** — Given `import * as fs` and a check and `fs.writeFileSync` on the same literal, then the write is reported; the same with a default import, and with template text without expressions against a literal of the same value. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-3** — Given named imports with an alias, from `fs` and from `node:fs`, then the use is reported and the message holds the names in `fs`, not the aliases. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-4** — Not reported: a use of another variable or another string, among them template text with an expression; and, in a test of its own, a use of a variable with the same name in an inner scope. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-5** — Not reported: a read that stands before the check. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-6** — Not reported: a check and a use in separate functions, and a use in a callback inside the function of the check. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-7** — Not reported: methods with these names on an object that is not `fs`, a local function or parameter with such a name, and the functions of `fs` outside the two lists. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-8** — Each of the three checks with each of the four uses, except `existsSync` with `readFileSync`, is reported, at module level and in a nested block of one function; two uses after one check give two reports. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-9** — Not reported: the way out in the message, without a check of the path before it: `openSync(p, …)` with `O_NOFOLLOW`, `fstatSync(fd)`, `readFileSync(fd)`; a write with the flag `wx`; and a direct read in `try`. With `existsSync(p)` still before it, the `wx` write is reported. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-12** — Not reported: `if (existsSync(p)) readFileSync(p)`. With `statSync(p)` before the `existsSync(p)`, the read is reported and the message names `statSync`; with `statSync(p)` and then `lstatSync(p)` before it, there is one report and it names `lstatSync`. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-10** — The rule is on, as `error`, for a `.js`, `.mjs`, `.ts` and `.tsx` file, among them one in `scripts/`, `test/` and `src/`. Test: `test/rails/file-system-race.test.ts`
- **file-system-race/AC-11** — For each file under `starter/` that replaces a file of the template, both paths have the same count of this rule in `eslint-suppressions.json` (or both none); a file that lands on a path the template does not have, such as `starter/hooks/guard.mjs`, has none. The same check on made-up input refuses a pair with unequal counts and an entry on such a new path. Without this `pnpm lint` is red in a new app. Test: `test/scripts/starter-assemble.test.ts`

## Reuse and UX

n/a — no UI. The build touches:

| File | Change |
|---|---|
| `rails/eslint/file-system-race.mjs`, `eslint.config.js` | the rule, its import, its name in `rails.rules`, its block |
| `eslint-suppressions.json` | the existing findings, written by ESLint: `pnpm exec eslint . --suppress-rule rails/file-system-race` |
| `.kit/starter.json` | the module and its test under `files`; the classes `rails/**` and `test/rails/**` already cover both |
| `starter/eslint.config.js.overlay` | generated by `scripts/kit/starter-overlays.mjs` |
| `starter/hooks/guard.mjs` | one entry in `HOOK_PLACES`: the module, because `pnpm lint` in the git hooks loads it |
| `test/rails/file-system-race.test.ts`, `test/scripts/starter-assemble.test.ts` | AC-1 to AC-12 |
| `test/starter/guard-hook-files.test.ts` | [starter-guard-commands](starter-guard-commands.md) AC-18: four files become five. The owner approved this change of an existing test on 2026-12-28. The module also joins the table `FIXED` (AC-3 there), which only adds a case |
| `docs/template-changelog.d/` | one fragment, `toegevoegd` |

**Existing findings** are not repaired here. They stand in the ratchet with target zero under #1884. R-CI-02 needs no new text: it points to that issue for the target per rule, so the main session adds the rule there. For this PR the new entries are a notice, after it a rise is red. The ratchet counts per file: a finding that replaces another in the same file is not seen. On 33ec396c3 there is one: `scripts/kit/check-migrations.mjs:448`, a `kit` file.

**The fragment** says under "Bij een update": the update brings a lint rule that can report the app's own code; run `pnpm lint` and repair each report as the message says, in the update PR. It also says that recording is no way out: `eslint-suppressions.json` is a kit file, `check:kit` is red when an app changes it (check-kit/AC-2), and the next update replaces it.

## Data changes (with grants)

n/a — no database.

## Open questions

- **OV-2** — Report `readFileSync` after `existsSync` too? CodeQL allows it, so no CI run turns red on it; reporting it costs 122 entries here, and a rewrite in every app. Recommendation: allow it. Put to the owner on 2026-12-28.
- **OV-1** — An app cannot record a report on its own code (see the fragment), also not a false one. Repair only, or first a suppression list of the app's own? Recommendation: repair only. Rewriting to a direct read is small and also removes a false report; a list of the app's own is a new mechanism and gets its own issue when an app runs into this.
