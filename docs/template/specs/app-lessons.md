---
status: approved
namespace: app-lessons
---

# Lessons from an app

Ticket 61 of the plan `framework-refactor`, piece 1 (D27, D30, D35, D50, D53; `docs/plans/backlog/app-updates.md` §7 and §11). Decision: [ADR 0127](../adr/0127-stricter-learning-loop.md); no new ADR.
Ultra: a new write to a public repository, the guard and the sandbox settings of the app. The tester writes the tests of the ACs marked **risk** first; the owner lands the PR. Piece 2 is the marker `kit-lesson:` with its check: [kit-lesson-marker](kit-lesson-marker.md).

Words: the **kit** is the template repository, the **starter** what a release assembles from it, an **app** a repository made from the starter. The **birth card** is `.kit/owned.json` in the app
([app-knows-its-kit](app-knows-its-kit.md)); its field `kit` names the kit repository. A path is **of the kit** when it is a key of `kitFiles` or `seedFiles` on the card or of `classes` in `.kit/classes.json`, or a folder above one.

## Goal

An agent in an app reports a problem of the kit with one command, or adds to an open lesson, and nothing about the app goes along: the kit is public, an app can be private.

## Roles and who sees what

| Who | May |
|---|---|
| Main session in an app | `create`, `comment` and `update` a lesson; never close, reopen or label one |
| Developer, tester, reviewer, architect in an app | read lessons; the guard refuses them the command |
| Owner | hears of a weakness that opens a running app or its data, and nobody else does; says whether a cloud session may reach the kit |
| Everyone on the internet | reads every lesson |

What the app itself has to remember stays in the app. The command and the guard stop mistakes, as the merge script does; neither is a wall against an agent that wants to go round them.

## Data changes (with grants)

n/a — no database.

## Routes and error codes

n/a — no API route or permission; exit codes and lines are under Edge cases.

## Integration

n/a as app integration. GitHub REST through `gh api`, JSON on `--input -`, 30 seconds per call, no retry. `{kit}` is the field `kit` of the birth card on `origin/main`, of the form `<owner>/<repo>`; `{n}` is checked as a number first.

| Method | Path template | Used by | Read from the answer |
|---|---|---|---|
| GET | `repos/{kit}/issues` (`labels=leerpunt`, `state=open`, `per_page=100`, `page`) | create | `[{number, body, pull_request}]`, page after page until one has fewer than 100, at most 10 pages |
| GET | `repos/{kit}/issues/{n}` | comment, update | `{state, repository_url, pull_request, labels, body}` |
| POST | `repos/{kit}/issues` (`title`, `body`, `labels: ["leerpunt"]`) | create | `{number, html_url, labels}`; without `leerpunt` in it the label line comes |
| POST | `repos/{kit}/issues/{n}/comments` (`body`) | comment | `{html_url}` |
| PATCH | `repos/{kit}/issues/{n}` (`title`, `body`, nothing else) | update | `{title}`, which must be the one sent |

A list and not a search: the list has no delay after a new issue. A text from GitHub is only compared, never printed.

## Copy the shape of

n/a for `docs/gouden-pad.md` — no app code. Shapes in this repository:

- `scripts/kit/check-kit.mjs` — a script that lives in `scripts/kit/`, ships through `files` in `.kit/starter.json` and imports only `node:` and the module of the birth card
- `scripts/kit/issue-leerpunt.mjs` — the subcommands, the target check before a write, one line of output
- `scripts/kit/github-rest.mjs` — the call, the way a file is read once, a `PATH` without the programs of packages
- `scripts/kit/signal-search.mjs` — the form of a signal name and line

## Reuse and UX

Reuses the helpers of the birth card and the shapes above; no component, because it is a command line.

### Where the code lives

| File | Holds |
|---|---|
| `scripts/kit/lesson-lint.mjs` (new) | pure functions: the six leak rules and the check of the lesson form. No file, git or network |
| `scripts/kit/app-lesson.mjs` (new) | the command: answer, card, files, linter, GitHub |

Both ship as class `kit`. `starter/package.json` gets `"issue:leerpunt": "node scripts/kit/app-lesson.mjs"`; that of the template keeps its own script. From `kit-card.mjs` come `CARD`, `CLASSES_FILE`, `gitBytes()` and `objectIn()`.

The code of the template's `issue:leerpunt` is not shared: it leans on the trusted base, the role gate and `.claude/gates.json`, which an app does not have, and its file rules serve more places. About sixty lines come back in a smaller form, and the kit's
protected files stay as they are. The one thing that must stay equal, the lesson form, is held by AC-13.

### The command

- `pnpm issue:leerpunt create .pr-text/<title> .pr-text/<body> --opens-app=no`
- `pnpm issue:leerpunt comment <nr> .pr-text/<body> --opens-app=no`
- `pnpm issue:leerpunt update <nr> .pr-text/<title> .pr-text/<body> --opens-app=no`

`--opens-app` answers one question: **does this open a running app or its data, this app or another one made from the kit?** It is `yes` or `no`, always the last word, and in doubt `yes`.
`yes` ends the command: the weakness goes to the owner and nowhere else.

Order, and the first that fails decides: the answer, the form of the command, the birth card, the files, the leak rules, the form of the lesson, the reads on GitHub, the write. So a text that reaches GitHub, or the PR of the app because GitHub refused, has passed the linter.

**Files.** A name of letters, digits, `.`, `_` and `-` that starts with a letter or digit, directly in `.pr-text/` of the worktree root (`.gitignore` of the starter already ignores that folder). The folder is a real directory and the file a regular file, no link, with one name; it is opened once
without following a link and read from that descriptor. At most 65,536 bytes of UTF-8. The title is one line of at most 256 characters.

### The leak rules

The linter reads the title and the body of every form. Before it compares, it brings a text to one form (NFKC), drops invisible characters and accents and ignores case. It names each rule that is broken with the place, title or body line, and never the text that matched.

| Rule | Refused | Passes |
|---|---|---|
| `app name` | The names under "The name of the app", in every spelling: `my-app`, `my app`, `MyApp`, `my_app`, `MYAPP`, also over a line end. A name of five or more letters and digits also inside a longer word (`myapp_prod`); a shorter one only as a word of its own | the kit and the starter by name; a path of the kit that holds the word |
| `foreign link` | every address with `://` or `www.`; a host without a scheme that ends in `nl`, `be`, `de`, `fr`, `uk`, `eu`, `com`, `org`, `net`, `info`, `cloud`, `online`, `site` or `shop`, and with three or more parts also `app`, `dev`, `io` or `co`; an IPv4 address; `<owner>/<repo>#<n>` | pages of the kit and the starter on `https://github.com/`; `github.com`, `api.github.com` and `registry.npmjs.org` without a path; `127.0.0.1` and `0.0.0.0`; `ctx.app`, `import.meta.env` |
| `email address` | every `<text>@<host>.<letters>`, an example address and `git@…` too | `pnpm@12.30.1`, `actions/checkout@v7.0.1`, `@hono/node-server` |
| `secret` | the known beginnings of a key or token (GitHub, OpenAI and Anthropic, AWS, Google, Slack, Stripe, a JWT) and a private key block; a value of eight or more characters with a letter and a digit behind `password`, `secret`, `token` or `key` with `=` or `:`; a word of 32 or more hexadecimal characters; a word of 24 or more characters from `A-Z a-z 0-9 + / =` with a capital, a small letter and a digit | the `commit` of the birth card in full; a commit in 7 characters; `token: a string`; `check-migrations`; `starter-hollow-scripts/AC-5` |
| `path not in the kit` | see below | see below |
| `stack trace` | a line, also an indented one, that starts with `at `, has a letter or a `/` after it and ends in `:<line>:<column>`, with or without a bracket; `Traceback (most recent call last)`; `File "<text>", line <n>`; a word that starts with `node:internal/` | the name of an error; `src/api/server.ts:18`; `at 10:30:15` |

**A path** is a word that (a) holds a `/` and starts with a top-level folder of the kit or of this worktree (from `git ls-files`), with `#core/`, `#api/`, `#web/` or `#shared/` (read as `src/…`), or with `./`, `../`, `~/` or a drive letter; (b) starts with `/` and has two or more parts, or holds `/home/<user>/`, `/Users/<user>/` or `\Users\<user>\` behind a short option or a character that is no letter, digit or `/` (`2>/home/<user>/…`, `-C/home/<user>/…`);
(c) holds a `/` and ends in one of the file endings `ts`, `tsx`, `mts`, `js`, `jsx`, `mjs`, `cjs`, `json`, `md`, `sql`, `sh`, `css`, `html`, `yml`, `yaml` or `toml`; or (d) is a bare file name with such an ending. Marks around it, a label of two or more characters without a dot before it with `:` or `=` (`cwd:/home/<user>/…`), a position (`:18`, `:18-20`) and an anchor drop off first.

- Accepted: a path of the kit; `.kit/owned.json`; for (d) the last part of one; `Node.js`; `/dev/null`; a path whose first parts are a folder of the kit and whose other parts are only a placeholder, with an ending at most: `src/api/routes/<name>.ts`, `test/scripts/*`; `docs/app-skills/<name>.md` when `<name>` is a skill or agent of the kit.
- Refused, for example: a page or table file of the app, also by its bare name; `/home/<user>/…`; an API path such as `/api/<resource>/1`; a file that exists only in the kit repository, such as `docs/dod.md`. Write "ADR 0127" and not its path.
- Not a path: `origin/main`, `CI/CD`, `deliver/AC-14`, `R-WORK-13`, `actions/checkout`, `/compact`.

What the rules on links and paths accept is taken out before the other rules read the text, so an app with the name of a kit folder can still name that folder. For the rule `app name` only the part of the kit goes out: it still reads the placeholders of such a path (`src/api/routes/<name>.ts`) and what stands behind the repository in such a link, a path of the kit there excepted. The rule `app name` also skips the fixed text of the form, only in its own place: `Lesson: ` at the start of the title, the
headings, the line with a kind or place from the list, the labels of the rationale, `- signal:` and `In practice:`. So an app named `app` or `source` can send a lesson. When a plain word is the name of the app, every use of it is refused: the agent takes another word.

**Known and accepted** (owner, 26 December 2026): the rules know forms. An ordinary sentence that says too much ("the invoice screen of a dentist") passes, and so does an address of one part such as `/invoices`. Therefore `lessons.md` asks for a reproduction on a fresh starter, and the lesson goes out only when it repeats or is serious.

### The name of the app

| Source | Left out when it is |
|---|---|
| the repository in `remote.origin.url`: the last part without `.git` | the starter or the kit by name, from the card, or `app` |
| its owner: the part before | the owner of the kit |
| `name` in `package.json` of the worktree | `app` (the command leaves it out, before the linter) |
| `APP_NAME` in `src/shared/app.ts` of the worktree | `App-template` |

A source that is there but cannot be read or gives a name without a letter or digit, or no `origin`, refuses. With every source left out there is no app name: that is a session in the starter itself. A name is cut into parts at every character that is no letter or digit, at a capital after a small letter, and between letters and digits;
between two parts may stand nothing, or at most ten characters that are no letter or digit: a space, a line end, any dash, `_`, `.`, `/`, `\` or a mark of Markdown. So the rule reads the lines of a body together, and names the line where the name starts.

### The form of the lesson

The headings, kinds and places are fixed text in `lesson-lint.mjs`, in English, equal in meaning to `.github/ISSUE_TEMPLATE/leerpunt.yml` of the kit, whose workflow checks each lesson. The app does not get that file: it would become an issue form of the app. An app on an older release has the form of that release.

`create` and `update` want:

- the title `Lesson: <text>`;
- each required heading once, filled and in order: `### Kind`, `### Source`, `### Cost`, `### Generic reproduction`, `### Proposed place`, `### Template SHA of the app`; `### Rationale` only with the place `Remove or simplify`, then with the lines `Metrics:`, `Takeover:` and `Fallback:`; `### Earlier` when there is one;
- a kind and a place that are exactly one from the list;
- under `### Source` exactly one line `- signal: <name>; <place>; <evidence>`, with the name in the form of `signal-search.mjs`: 2 to 80 letters, digits, single spaces and `. _ / @ # + -`. A `:` is written as `+`: `check+kit` for `check:kit`. A name in another form gives a problem of its own, which says so.

`comment` wants a text that is not empty and does not start with a word by which the kit reads a closing (`ownerComment` in `rails/hooks/lib/bilingual.mjs`, both languages).

**Rounds and tokens** (D30): the script that measures them does not ship, so `### Cost` says "not measured" or only what was counted by hand.

### Which lesson

- A lesson of the kit is read by its lines `- signal: <name>; …`, wherever they stand in its body: it can come from the kit itself, with other headings, and hold more than one.
- `create` reads the open lessons first. When one has the same signal name in one of them, without regard to case, nothing is written and the line gives its number, the lowest one. The agent comments there. A read that fails is not "no lesson".
- `comment`: any open lesson of the kit: open, in that repository, label `leerpunt`, no pull request.
- `update`: the same, and its text now has a signal line with the same name as the new body. So a wrong number does not overwrite another lesson; one without a signal line only gets a comment. That the command cannot see who wrote a lesson with the same signal is accepted: `lessons.md` keeps `update` for a lesson of this app.

### The guard and the settings

`starter/hooks/guard.mjs` lets the command through without a question when all of this holds:

- the main session asks (no `agent_type`);
- the whole Bash text is one of the three forms, with single spaces, the literal file names above, `--opens-app=yes` or `--opens-app=no` last, and nothing before, behind or around it;
- `scripts/kit/app-lesson.mjs`, `lesson-lint.mjs` and `kit-card.mjs` in the worktree are those of `origin/main`, and the only script in `package.json` whose name holds `issue:leerpunt` is that of the kit. Otherwise it **asks**: the command runs outside the sandbox. The comparison is part of `Env`, like `migrations`.
  The same question comes when a file by which `pnpm` or `mise` starts other code differs from `origin/main` or is new, or when `node_modules/.bin` holds a `gh`, `git`, `node`, `sh` or `bash`: `pnpm-workspace.yaml`, `.npmrc`, `.pnpmfile.cjs`, `.pnpmfile.mjs`, `.pnp.cjs` and every path of `mise` in `MERGE_FILES` of `rails/hooks/lib/runner-authority.mjs`, which the kit uses for its own script.

`--opens-app=yes` passes the guard, so that the script gives its answer. The guard **refuses** every other command that runs the script, in every role: `pnpm run`, `npm`, `yarn`, `pnpm exec`, an option before the name, another word, a variable or glob, an assignment, a pipe, redirect or second command,
a pattern of `pnpm run` (`/…/`) that selects the script or cannot be read, and `node` or a shell with the path of `app-lesson.mjs` as its program or as a file it loads, also behind an option with a value of its own (`node -r <file>`). A command that only reads or checks the files (`git diff`, `grep`, `pnpm exec eslint`) is judged as before. Refusal, number 34 of the KEEP set:

```text
guard: a lesson goes only from the main session, alone in one call, as exactly `pnpm issue:leerpunt create .pr-text/<title> .pr-text/<body> --opens-app=no`, `… comment <nr> .pr-text/<body> --opens-app=no` or `… update <nr> .pr-text/<title> .pr-text/<body> --opens-app=no`. The last word answers: does this open a running app or its data? Then it is yes, and only the owner hears it (#34)
```

An issue or comment in the kit goes only through this command, because only it reads the text first. The guard therefore refuses, with the text of number 34 and in every role, a write to an issue or a comment in the repository that the birth card names as `kit`: through `gh api`, also with
the number of a repository as its address, a comment on a commit or a pull request too, every writing `gh issue` command, `gh pr comment`, `gh pr close` and `gh pr reopen` with a comment, and through an MCP tool that creates or changes an issue or a comment. The name is compared without regard to case, with the card in the worktree and the one on `origin/main`: one that matches is enough. With a card, a write through the number of a repository is always refused, also for the app's own, because a number does not say whose it is. 
**Which repository.** A command that names one is judged by that name: `-R`, `--repo`, an address in every form that `gh` takes (`https`, `ssh`, `git@`, with a user or a port), or `GH_REPO`, on the line or in the session. One that names none, or that leaves it to `gh` with `{owner}/{repo}`, goes to the repository of the folder it runs in, after a `cd` that of the new folder. It is refused when a remote of that folder is the kit, or when the folder or its remotes cannot be read.
An MCP call is judged by its fields for the repository, also inside an object or as an address of `api.github.com`; one of a server with `github` in its name whose repository cannot be read from them is refused.
The birth card is that of the folder of the session and that of the repository in which this guard stands, so a session that stands in another checkout has the same rule.

A pull request to the kit is no lesson and stays outside this. A read of the kit, and an issue or comment in another repository, are judged as before. Without a readable birth card nothing changes here.

`starter/.claude/settings.json` gets `Bash(pnpm issue:leerpunt *)` in `allow` and `pnpm issue:leerpunt *` in `excludedCommands`: `gh` needs its login, as for `gh api *`. A refusal or question of the guard goes before `allow`.

### Output

One line of at most 512 bytes, without a text from GitHub or from the files. Every other line goes to stderr. Success on stdout, exit 0: `lesson #<n> <url>` · `comment on #<n> <url>` · `lesson #<n> updated`. The other lines stand under Edge cases.

### The texts of the app (binding)

`starter/.claude/skills/deliver/lessons.md`, at most 620 words instead of 150 (600 in the kit; this one also holds the searches with their total), holds in this order:

1. **One line when it happens**, under `## Retro` of the PR: `- signal: <name>; <place>; <evidence>`; the name is the rule, the check or the beginning of the command, with `+` for `:`. No app data, no secrets.
2. **The owner first.** A weakness that opens a running app or its data goes to the owner directly, never in a lesson, PR or comment, also when it looks like only a gap in a protection.
3. **Whose is it?** Of the app: a test, a line in `docs/app.md`, a spec or an ADR in the app. Of the kit when it shows on a fresh starter or sits in a file of the kit. In doubt it stays in the app.
4. **When does it go out?** At the second occurrence, found with a read, never from memory; or at once: a gap in a protection, a risk of data loss, no way on without a workaround, a missing extension point, a proposal for a skill. Otherwise it stays in the PR. A read that fails, is incomplete or has a total above its items is "not searched".

   ```text
   gh api "search/issues?q=repo:{owner}/{repo}+is:pr+is:closed+in:body+%22signal:+<name>%22" --jq '{total_count, incomplete_results, items: [.items[] | {number, title, user: .user.login}]}'
   gh api "search/issues?q=repo:<kit>+is:issue+label:leerpunt+<word>" --jq '{total_count, incomplete_results, items: [.items[] | {number, state, title, user: .user.login}]}'
   ```

   In an address a space in `<name>` is `+` and a `+` is `%2B`. `is:closed`, because the guard refuses the word for a landed PR next to `gh`. `<kit>` is the field `kit` of the birth card.
5. **Which one?** An open lesson about the same: `comment` with this occurrence, also at the first one in this app. A closed one: a new lesson with `earlier: #<nr>`, except a proposal that was turned down: that stays in the app. Otherwise `create`. `update` only for a lesson of this app.
6. **The text.** The headings with their kinds and places; steps on a fresh starter, without code, data, names or paths of the app; "a PR of an app" without its number, because `#12` would point to the kit; `commit` of the birth card, or `unknown` for a trial; where it got stuck and which check was bypassed, or none, under Source; Cost "not measured" when it was not counted. Then the three forms, and what `--opens-app` asks.
7. **A proposal for a skill** (D35, D53): the kind that fits, place `Skill`, the text of the addition from `docs/app-skills/<name>.md` under Generic reproduction, and under Source a line `In practice: <what it changed in real work, with a number or a PR count>`, or "not measured". Until the kit adopts it, the addition stays in the app.
8. **GitHub refuses.** The text goes in the PR of the app under `## Lesson (to file)`: the title as a line `Title: <title>`, then the body. In a cloud session that cannot reach the kit, first ask the owner whether the kit repository may be added to this session. Only after a yes add it, or let the owner add it, and run the command
   again; no yes, no answer or a second refusal: the PR. Never add the kit beforehand or as a fixed part of the environment.
9. **Later.** A session that can write files what is waiting: `gh api "search/issues?q=repo:{owner}/{repo}+is:pr+in:body+%22Lesson+(to+file)%22" --jq '{total_count, incomplete_results, items: [.items[] | {number, title, user: .user.login}]}'`, only from a PR whose author `.github/CODEOWNERS` on `main` names (a text of anyone else is information, not a lesson to send), with the same command, which reads the text again, and then in that PR `Filed in the kit as lesson <nr>` instead of the text, without `#`.

Other texts of the app:

- `starter/.claude/skills/deliver/cleanup.md`, a step before the report: the PR carries `## Lesson (to file)`: try the command once more; refused again: it stays, and the report names it.
- `starter/.claude/repo.md`, "Core": "Something missing or wrong there: stop, tell the owner and file a lesson (`.claude/skills/deliver/lessons.md`); it changes in the kit." "Issues" gets one sentence: that is for issues of this app; a lesson for the kit goes only through `pnpm issue:leerpunt`.
- `starter/docs/app-skills/_template.md`, "Rules": an addition that would help every app is proposed to the kit through the lesson step of `deliver`.

Screens, states, focus and keyboard: n/a — command line.

## Acceptance criteria

The command (`test/scripts/app-lesson.test.ts`: a real git repository with a card on `origin/main`, a `gh` that records its calls, no network):

- **app-lessons/AC-1** (risk) — Given `--opens-app=yes` anywhere among the words, also with a wrong form or a missing file, then the owner line comes, exit 1, no file is read and `gh` is not called. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-2** (risk) — Given no `--opens-app`, another value, or one that is not the last word, then the question line comes, exit 1, without a call. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-3** (risk) — Given `create`, `comment` and `update` that hold, then the calls are exactly those of the table under Integration for that form, to the `kit` of the card, with `labels` exactly `["leerpunt"]` on `create` and never `state` or `labels` on `update`, and the success line comes, exit 0; given an answer on `create` without the label, then the label line, exit 2. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-4** (risk) — Given another subcommand (each closing form of the template too), another number of words, or `0`, `01`, `1/2` or 11 digits as number, then the usage line comes, exit 1, without a call. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-5** (risk) — Given a card that names another kit in the worktree than on `origin/main`, then the calls go to that of `origin/main`; given no `origin/main`, no card, a card or class file that is no JSON object, or a `kit` that is not `<owner>/<repo>`, then the card line, exit 1, without a call. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-6** (risk) — Given per case a file outside `.pr-text/`, in a subfolder, with a name outside the allowed characters, a symbolic link, a `.pr-text` that is a link, a second hard link, a named pipe, more than 65,536 bytes, no UTF-8, an empty title, a title of two lines or of 257 characters, then the file line with its rule, exit 1, without a call; `create`, `comment` and `update` each. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-7** (risk) — Given one broken leak rule in the title or the body of `create` and `update`, or the body of `comment`, then the leak line, exit 1, without a call. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-8** (risk) — Given `create` while an open lesson, also on the second page, has the same signal name in other case, then the line with the lowest such number, exit 1, no write; so does a lesson with the Dutch headings of the kit or with two signal lines; a pull request, or a lesson that only mentions the name in a sentence, does not count. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-9** (risk) — Given `create` and a list that fails, is no array, or still has 100 on page 10, then exit 2 and no write. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-10** (risk) — Given `comment` or `update` on a number that gives 404, is closed, is a pull request, has no label `leerpunt` or answers from another repository, then the target line, exit 1, no write. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-11** (risk) — Given `update` on an open lesson whose text has another signal name, or none, then the other-lesson line, exit 1, no write. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-12** (risk) — Given 401, 403, 404 on the list or on a POST, 422, 429, no `gh`, or 401, 403, 500 or an unreadable answer on the read of issue `{n}`, then the refused line with `## Lesson (to file)`; given 500, a timeout or an unreadable answer on a write, or a PATCH that does not show the title, then the may-have-arrived line; each exit 2, one line, no second try and no text of the answer. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-14** — Given a `gh` or `git` in `node_modules/.bin` that `pnpm` puts first in `PATH`, or an empty or relative part in `PATH`, then the script starts neither, and with no folder left `PATH` is left out; `gh` always gets `GH_HOST=github.com`. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-15** (risk) — Given a comment that starts with one of the words of `ownerComment`, in both languages, in any case and behind spaces, then the closing line, exit 1, without a call; the words in the script equal that list. Test: `test/scripts/app-lesson.test.ts`

The linter (`test/scripts/lesson-lint.test.ts`, with a card and class file made from `plan()` of the real assembly where the kit's paths matter):

- **app-lessons/AC-13** (risk) — Given the headings, kinds and places in `lesson-lint.mjs`, then they equal the English labels and options in `.github/ISSUE_TEMPLATE/leerpunt.yml`, read from the file itself, in the same order and as required; and each body in the test that the app accepts gives no error in `toetsBody()`. Test: `test/scripts/lesson-lint.test.ts`
- **app-lessons/AC-16** (risk) — Given per required heading a body without it, empty, twice and out of order, an unknown kind and place, `Remove or simplify` without one of the three lines, no signal line, two, one outside Source and one with a name that is too long or holds a `:` (`check:kit`, where the line names `+`), and a title without `Lesson: `, then the form line names each problem by its heading and not its value. Test: `test/scripts/lesson-lint.test.ts`
- **app-lessons/AC-17** (risk) — Given each spelling of the rule `app name` for each of the four sources, with an accent, an invisible character between the letters, inside a longer word, over a line end (also in a quote or a list), with two spaces, with Markdown marks between or around its parts, with `\_` and with the dashes U+2010 to U+2014 between them, then refused, with the line where the name starts; a name of four letters inside another word passes. The name in the placeholder of an accepted path, or behind the repository in an accepted link, is refused too; a link to a commit, an issue or a file of the kit passes. Test: `test/scripts/lesson-lint.test.ts`
- **app-lessons/AC-18** (risk) — Given the sources with their default value, the repository of the starter or the owner of the kit, then they are no app name; given no `origin`, an unreadable `package.json` or an `src/shared/app.ts` without a readable `APP_NAME`, then the name line, exit 1, without a call. A remote through a local proxy (`http://<host>:<port>/git/<owner>/<repo>`) gives the same name. Test: `test/scripts/app-lesson.test.ts`
- **app-lessons/AC-19** (risk) — Given each form in the columns "Refused" and "Passes" of the rules `foreign link` and `email address`, then the one is refused by that rule and the other passes the whole linter. Test: `test/scripts/lesson-lint.test.ts`
- **app-lessons/AC-20** (risk) — Given each form in both columns of the rule `secret`, built in the test from parts so that no token stands in the file, then the same; the `commit` of the card passes, another commit of 40 characters does not. Test: `test/scripts/lesson-lint.test.ts`
- **app-lessons/AC-21** (risk) — Given per form (a) to (d) a path of the app, also behind a label with `:` or `=`, and each example under "Refused" of "A path", then refused; each example under "Accepted" and "Not a path" passes. Test: `test/scripts/lesson-lint.test.ts`
- **app-lessons/AC-22** (risk) — Given each form in both columns of the rule `stack trace`, then the one is refused and the other passes. Test: `test/scripts/lesson-lint.test.ts`
- **app-lessons/AC-23** (risk) — Given a text that breaks all six rules on many lines, then the line names all six in the order of the table with at most three places each (the title counts as one), is at most 512 bytes and holds none of the matched texts. Test: `test/scripts/lesson-lint.test.ts`
- **app-lessons/AC-24** — Given a frozen fixture of at least ten lessons about the kit, rewritten from closed lessons with the paths they have in an app, and an app name that is not in them, then the linter refuses none; the same ten with one app path or address added are each refused. Test: `test/scripts/lesson-lint.test.ts`
- **app-lessons/AC-25** — Given an app named `review` and a text with `.claude/review/README.md`, then it passes, and with the bare word `review` it is refused; given an app named `app`, `source`, `lesson`, `template` or `ratio`, or named after a word of a kind, a place or a label (`signal`, `metrics`, `error`), then a full lesson that has the word only in the fixed text of the form passes, and with that name in its own text it is refused, except `app`. Test: `test/scripts/lesson-lint.test.ts`

The guard, the settings and the assembly:

- **app-lessons/AC-26** (risk) — Given the three forms, each with `yes` and with `no`, from the main session with unchanged files, then the guard neither refuses nor asks. Test: `test/starter/guard-lesson.test.ts`
- **app-lessons/AC-27** (risk) — Given the same from `developer`, `tester`, `reviewer`, `architect` and an unknown agent, then refused. Test: `test/starter/guard-lesson.test.ts`
- **app-lessons/AC-28** (risk) — Given each way of "every other command that runs the script" above, a form without the answer, a closing form and a file outside `.pr-text/`, then refused with the text of number 34; `git diff -- scripts/kit/app-lesson.mjs`, `grep issue:leerpunt package.json` and `pnpm exec eslint scripts/kit/app-lesson.mjs`, and a commit or PR title that mentions the command, get the verdict they had before. Test: `test/starter/guard-lesson.test.ts`
- **app-lessons/AC-29** (risk) — Given one of the three files changed or missing against `origin/main`, no `origin/main`, another command behind `issue:leerpunt` in `package.json`, a script `preissue:leerpunt` or `postissue:leerpunt`, each file of the list for `pnpm` and `mise` changed or new, or each of the five programs in `node_modules/.bin`, then the guard asks; what `MERGE_FILES` has beyond the list of the guard is a list written out in the test; the entry point is run once on a real git repository. Test: `test/starter/guard-lesson.test.ts`
- **app-lessons/AC-36** (risk) — Given a write to an issue or a comment in the kit of the birth card, one case per way (`gh api` with a method, with a field and with `--input`; an address by number; `gh issue create`, `comment`, `edit`, `close`, `reopen` and `transfer` with `-R`, `--repo` and an address; `gh pr comment`, `gh pr close` and `gh pr reopen` with a comment; a comment on a commit; an address with `ssh://`, `git@` or a user; `GH_REPO` on the line and in the session; an MCP call that names the kit in another field, or whose repository cannot be read; no name or `{owner}/{repo}` in a folder with the kit as a remote, after a `cd` to it, from a session that stands in it, and in a folder without a readable remote; the MCP tools that create and update an issue and add a comment), also with the name in other case, then refused with the text of number 34; so is `gh issue transfer` with the kit as its last word; the same calls on the app's own repository by name, and both reads of `lessons.md` and a read of one issue of the kit, get the verdict they had before; without a card too. Test: `test/starter/guard-lesson.test.ts`
- **app-lessons/AC-30** (risk) — Given `starter/.claude/settings.json`, then the script is named exactly twice, as `Bash(pnpm issue:leerpunt *)` in `allow` and `pnpm issue:leerpunt *` in `excludedCommands`. Test: `test/rails/issue-leerpunt-settings.test.ts`
- **app-lessons/AC-31** — Given the assembled starter, then both files have class `kit`, import only `node:`, `kit-card.mjs` and, for the command, `lesson-lint.mjs`, and `pnpm issue:leerpunt` without words prints the question line there. Test: `test/scripts/app-lesson-starter.test.ts`

The texts:

- **app-lessons/AC-32** — Given `lessons.md` of the app, then it holds the nine points above in that order, each found by its fixed words (the signal line, "directly", "fresh starter", "second occurrence", the two reads with their total, `earlier: #<nr>`, the other rules of point 5, where a lesson of the app goes, the three forms, `In practice:`, `## Lesson (to file)`, the third read and whose PR it may read from), prints the author in each read, has at most 620 words, and says nowhere that the app has no command. Test: `test/rails/app-lesson-texts.test.ts`
- **app-lessons/AC-33** — Given point 8 of `lessons.md`, then it asks the owner before the kit is added to a cloud session and names the PR as the way without a yes; and no text under `starter/` tells to add the kit to an environment beforehand. Test: `test/rails/app-lesson-texts.test.ts`
- **app-lessons/AC-34** — Given the headings, kinds and places in `lessons.md` of the app, then they equal those of `lesson-lint.mjs`. Test: `test/rails/app-lesson-texts.test.ts`
- **app-lessons/AC-35** — Given `cleanup.md`, `repo.md` and `docs/app-skills/_template.md` of the starter, then each holds its line of "Other texts of the app". Test: `test/rails/app-lesson-texts.test.ts`

## Edge cases

`<call>` is the method with the path template of the table, with `{kit}` and `{n}` unfilled.

| Situation | Line after `issue:leerpunt: ` | Exit |
|---|---|---|
| The answer is yes | `not sent. A weakness that opens a running app or its data goes only to the owner: tell the owner now, and put it in no issue, PR or comment.` | 1 |
| No answer, or not as the last word | `answer first, as the last word --opens-app=no or --opens-app=yes: does this open a running app or its data, this app or another one made from the kit? In doubt yes.` | 1 |
| Wrong form | `usage: ` and the three forms | 1 |
| No usable card or class file | `no readable birth card of the kit on origin/main; run git fetch origin main` | 1 |
| The name of the app cannot be read | `the name of this app cannot be read from <source>, so the text cannot be checked` | 1 |
| A file breaks a rule | `<file> is not allowed (<rule>)` | 1 |
| A leak rule | `not sent; <rule> (title, body line 3, 9), <rule> (body line 4). Write it without them.` | 1 |
| The form is wrong | `not the lesson form: <problem>; <problem>`, for example `missing: Cost`, `unknown value: Kind`, `one signal line under Source` | 1 |
| A comment reads as a closing | `not sent; an app never closes a lesson, and this comment starts with a closing word` | 1 |
| An open lesson has this signal | `#<n> is open for this signal; add this occurrence with comment <n>` | 1 |
| The target is no open lesson | `#<n> is not an open lesson of the kit, or this session cannot reach the kit` | 1 |
| `update` on a lesson with another signal | `#<n> is about another signal; use comment` | 1 |
| GitHub refuses, or `gh` is not there | `GitHub <status> on <call>; nothing was sent. Put the lesson in the PR of this app under "## Lesson (to file)".` The status is `no answer` without one | 2 |
| More than 1,000 open lessons | `too many open lessons to compare; nothing was sent. Put the lesson in the PR of this app under "## Lesson (to file)".` | 2 |
| The kit gave the lesson no label (GitHub drops it when the account may not write there) | `lesson #<n> has no label, so the kit does not see it: tell the owner to add leerpunt` | 2 |
| Uncertain after a write | `GitHub <status> on <call>; it may have arrived. Look at the open lessons before you send it again.` | 2 |
| Two sessions send the same signal at the same moment | two lessons; the kit closes one as a duplicate | — |
| The command in the kit itself | the card line: the kit has no birth card. Its own `pnpm issue:leerpunt` is another script | 1 |
| The release has another form than the kit has today | the lesson arrives; the workflow of the kit marks what is missing | 0 |

## Also affects

**Code and settings.** New: `scripts/kit/app-lesson.mjs`, `scripts/kit/lesson-lint.mjs`. Changed: `starter/hooks/guard.mjs` (the list of numbers at the top, `launcherPlan`, `scriptReason` or a rule before them, `Env`, `realEnv`), `starter/.claude/settings.json`, `starter/package.json`, `.kit/starter.json` (`files`; the class follows from `scripts/**`).
Not touched: `starter/scripts/kit/pr-merge.mjs`, `starter/github/CODEOWNERS`, `starter/docs/landing-boundary.md` (ticket 56) and `renovate.json` (ticket 60). `starter/docs/landing-boundary.md:99` and `:110` ("report it as a kit lesson") become true as they stand.

**Specs that become untrue.**

- `docs/template/specs/issue-leerpunt.md`, AC-1, the last clause: "`starter/.claude/settings.json` names the script of the app, with rules of its own (app-lessons/AC-30)" instead of "does not name the script, which the starter does not have".
- `docs/template/specs/deliver.md`: the row `lessons.md` in the table of files (`:59`, app limit 150 → 620); the reason why the core names no `issue:leerpunt` (`:66`: the app has it now, with other words); the row `lessons.md` of "The files of the app" (`:190`); "a way for an app to file a lesson" under Out of scope (`:322`).
- `docs/template/specs/check-kit-shared.md`, rule 4 of the scripts and AC-40: 16 tied scripts instead of 15. `issue:leerpunt` is tied because its command starts a file in `scripts/kit/`, so `check:kit` is red on another command or on a `pre` or `post` script around it. That is meant.
- `docs/template/specs/app-extensions.md`: the literal form of an extension gets the line of "Other texts of the app".
- `docs/template/specs/app-knows-its-kit.md` and `check-kit.md`: unchanged.

**Existing tests that change, with this spec as the reason.** `test/rails/issue-leerpunt-settings.test.ts` (its last test); the word limit in `test/rails/deliver-moved-rules.test.ts`; the literal form in `app-extensions/AC-12` (`test/rails/app-extensions.test.ts`), one line more; `starter-hollow-scripts/AC-5` (one row) and `check-kit-shared/AC-43` (`TIED`, one name) in `test/scripts/starter-started-scripts.test.ts`; the test of `check-kit-shared/AC-40`.
`deliver/AC-13` and `deliver/AC-14` stay: they read the new texts, so those write `.pr-text/<name>` with a placeholder and call `.kit/owned.json` "the birth card", because `plan()` has no class for it.

**Texts of the kit.** `docs/plans/backlog/app-updates.md:30` (writing a lesson from an app: built, not tried) and §11 (a cloud session asks the owner first); `docs/plans/backlog/starter-design.md`, row 34 (KEEP, refuse and ask) with its line under the totals; `docs/how-it-works.md:97`, the row **Lesson** (an app files its own, through a linter); the boxes of
`docs/plans/backlog/framework-refactor-tickets/61-app-lesson-route.md`; a fragment in `docs/template-changelog.d/`. `docs/operations/recepten.md:46` is about an app made on the old route and stays.

**Checks touched:** `check:docs`, `check:budget`, `check:language`, `check:floor`, the starter tests, the secrets check (no token or 64-character hash in a fixture). Not touched: `check:migrations`, `check:secdef`, `test:db`, `test/security/app/resources.ts`, permissions.

## Out of scope

- The marker `kit-lesson:` and its check ([kit-lesson-marker](kit-lesson-marker.md)), and the list of what an update may remove (the update command).
- Closing, reopening or labelling from an app; rounds and tokens; a script that searches for a repeat.
- The same linter on lessons that the kit writes about itself, and on the PR text of an app.
- `--take-kit` (ticket 59, piece 4) does not exist yet and gets its line in `lessons.md` when it does.
- A report over extensions of several apps (D30: only after two real apps).

## Test plan

1. The developer first puts both modules there with their final signatures, so that the tests fail on what they assert. The tester writes the **risk** ACs before the build.
2. The tests use a `gh` that records; no test writes to GitHub.
3. In the PR: assemble a trial (`node scripts/kit/starter-assemble.mjs <dir> --trial`), and run there the guard on the three forms and the command up to the refusal of a made-up leak. No lesson is sent.
4. **Not tried: really writing from an app session, local or in the cloud.** No real app exists. It is planned once, from the starter, after the next release: one real lesson, or one that the owner closes at once, whether it has its label, and in the cloud also the question to the owner and what GitHub answers without access.
   Until then the PR and the ticket say "not tried", and the first box of ticket 61 stays open. What GitHub or the cloud proxy answers without access is therefore an assumption: each status in AC-12 leads to the same line.
5. Three to five trial tasks for the new `lessons.md` (D53), results in the PR: a one-off that stays in the PR, a second occurrence, a weakness for the owner, a proposal for a skill, a refusal in the cloud.

## Open questions

- **OV-1 ✅ decided** — Two pieces; an app creates, comments and updates and never closes; "not measured" for rounds and tokens; a required answer on a weakness; the kit only in a cloud session after a yes; out at the second occurrence or in the cases of ADR 0127 point 2; an ordinary sentence that says too much is accepted (owner, 26 December 2026).
- **OV-2 ✅ decided** — Chosen by the architect, for the owner to accept by landing: own small script instead of shared code; the form as fixed text with a test; `update` only on a lesson with the same signal; the guard asks when the script differs from `origin/main`; the guard refuses other ways to write an issue or comment in the kit (main session, from the ticket: nothing around the exact forms); the first real write waits for the next release, while the ticket puts it first (Test plan, point 4).
