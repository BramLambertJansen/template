# Reference for an app on the template

Reference for the template itself and for an app made from it by the [old route](operations/template-app.md). An app from the starter has its own docs;
only [Local accounts](#local-accounts) holds there too, and the setup playbook [nieuwe-app.md](nieuwe-app.md) points to it.

## Reference: daily work

Run only the step you need, in an Ubuntu terminal; these are not follow-up steps of the setup.

1. Start the stack, migrations, API and web if they are not running yet. Keep this terminal open until you want to stop:

   ```bash
   cd ~/code/<slug> && pnpm dev
   ```

   `pnpm dev` stops with `✗ port <poort> (API_PORT|WEB_PORT) is in use` if another `pnpm dev` holds that port
   (`scripts/dev.mjs`): stop that one, or choose ports with `node scripts/kit/nieuwe-app.mjs poorten`.
   With `--env` it picks a free set and writes a missing `.env.local` with the matching ports in the database URLs,
   `SMTP_URL` and the origin. An existing `.env.local` keeps its ports: change them there, also in the URLs.

2. When in doubt, check from a second terminal. Expect: everything ✓. The result is also in
   `.template/doctor-full.json` (`scripts/doctor.sh`). The script checks the toolchain, sandbox packages, Docker, git hooks,
   the ports in `.env.local` and whether the local stack can be reached, with a repair step per problem.

   ```bash
   cd ~/code/<slug> && scripts/doctor.sh
   ```

3. Stop the containers when you are done:

   ```bash
   cd ~/code/<slug> && docker compose stop
   ```

Do not remove volumes unless you want to lose the database.

## Local accounts

`pnpm dev` creates the demo accounts below. The password is `lokaal-demo-wachtwoord`.

| Account | Role |
|---|---|
| `admin@template.test` | Admin, with TOTP |
| `gebruiker@template.test` | User |

Add the local admin to your authenticator app with this URI:

```text
otpauth://totp/localhost:admin%40template.test?secret=NRXWWYLBNQWWIZLNN4WXI33UOAWXG3DFOV2GK3BNGAYDAMBQGAYA&issuer=localhost&digits=6&period=30
```

These accounts and values are for local use only. For a first admin or account recovery in another environment, follow the [admin runbook](operations/eerste-admin.md).

## Ruleset and repo settings

For the template itself and a fork of it. An app from the starter has `.github/ruleset.json` and its own docs.

**Ruleset on `main` (owner step).** `scripts/github-ruleset.sh` sets the ruleset `main` following framework §10: no delete or force push,
a mandatory PR without review by a code owner and with 0 required approvals, no bypass, merge and squash,
and as required checks exactly `requiredChecks` from `.claude/decisions.json` (`gate:fast`, `gate:slow`,
`secrets`, `image`, `check:new-resource`, `check-core`, `codeql (actions)`, `codeql (javascript-typescript)`, `osv-scanner`, all from GitHub Actions). Resolved review conversations are not required: `pnpm pr:merge` checks the review threads (ADR 0120).
`test/scripts/github-ruleset.test.ts` keeps the ruleset equal to the CI workflows and this list equal to the ruleset payload.
Running it again updates the existing ruleset. The script writes to GitHub with the login of the owner:

<!-- terminal: eigenaar -->

```bash
scripts/github-ruleset.sh BramLambertJansen/template
```

**The check** only reads. It needs `gh` with admin access to the repo: GitHub hides the settings of Actions from others. It takes the repo from `origin` and compares the live ruleset with
the payload of the script and the settings below (`scripts/kit/ruleset-controle.mjs`):

```bash
node scripts/kit/ruleset-controle.mjs
```

Green is exit 0 with one line for the ruleset and one for the settings. Every finding is a `✗` line with its repair below it, exit 1.
`pnpm pr:merge` does not read the ruleset (ADR 0093 point 5): run the check again if you doubt whether it is still in place.

The settings it compares; the owner sets them on GitHub:

- merge commit and squash on, rebase merge and auto-merge off, the branch is deleted after the merge;
- workflow permissions read-only, and workflows may not approve pull requests;
- Actions enabled, all actions allowed, and actions pinned to a full-length commit SHA.

**When `requiredChecks` changes**, the owner runs the script again: for an added check after the PR has landed, for a removed check
before it lands, from a checkout of that branch (its job no longer reports, so the PR would wait forever). All other required checks
are green first (ADR 0073).

**A fork.** A fork of the template changes `template.repository` in `.claude/gates.json`; `pnpm issue:leerpunt` and the lesson reads of the card follow it.
No allow rule names a repository (ADR 0101, 0120). It also sets the GitHub id and the login of its own owner in `leerpunt.accounts` of that file:
only these accounts can ask an agent for something in an issue, PR or comment (the scripts read the id, the agent the login).
The owner of a fork gives its own `<owner>/<repo>` to the script above.

## The app's own agent instructions

`AGENTS.md`, `CLAUDE.md` and `.claude/` belong to the template; what every session must know about this app is in `docs/app.md`
(spec [app-agentregels](template/specs/app-agentregels.md), R-DOC-11). `CLAUDE.md` imports the file, so Claude Code
loads it at every session start; a runtime that does not follow imports reads it itself.

- What belongs in it: facts of the app under the five headings of the skeleton: what the app is, provider and host, roles, terms,
  own commands and pitfalls (what fails, and why).
- What does not belong in it: a rule or a copy of the rulebook. A norm of the app is in an app ADR in `docs/adr/`;
  `docs/app.md` refers to it by number.
- Keeping it up to date: in the PR that changes one of those facts. `node scripts/kit/feiten.mjs pad docs/app.md` shows schrijven vrij and
  besluit agent: the main session and the developer write it, and a PR that only touches such paths is merged by the main session via `pnpm pr:merge`.
- Size: `pnpm leespad` measures the file as kind `app` against a target in lines (`scripts/kit/leespad.mjs`,
  `SOORTEN`) and reports "let op" when it goes over; a measurement, not a red check.
- An app from before this file has the template's stub after the template update ("Dit is de template zelf"). `app:init`
  no longer runs there: the main session writes the skeleton from `appAgentregels()` in `scripts/kit/app-init.mjs` and fills it in.
- `check-docs` reports `docs:app-md:<…>` if `CLAUDE.md` imports the file and it is missing
  (`scripts/kit/check-docs.mjs`, `appMdViolations`).

## Automatic sign-out

Whoever gives no input for the idle time of the app is signed out, in every role (spec
[idle-sign-out](template/specs/idle-sign-out.md)), except on a device where they chose "Ingelogd blijven op dit apparaat"
at sign-in: that session ends after 7 days. An admin role never gets it (spec
[stay-signed-in](template/specs/stay-signed-in.md)).

- The switch is `STAY_SIGNED_IN` in `src/shared/account.ts`, on by default. Turning it off removes the box and signs out
  everyone who chose to stay signed in, at their next request or within a minute by the cleanup job.

- Pick the time in `src/shared/limits.ts` (`IDLE_SIGN_OUT_SECONDS`), from 5 minutes to 12 hours; 12 hours is the default. The
  server and the browser both read it, and the server does not start on another value
  (`src/core/api/server/compose.ts`).
- The user sees a warning 2 minutes before, with "Ingelogd blijven" and "Uitloggen". Without an answer the sign-in screen
  says the session has expired, and unsaved text is gone.
- Typing, clicking, tapping and scrolling count, in any tab of the browser; moving the mouse, a running upload and
  background requests do not (`src/core/web/account/idle-sign-out.tsx`).
- Lowering the time also shortens the sessions that already exist, within the next rounds of the cleanup job
  (`src/core/api/auth/purge.ts`). A tab that is open keeps the old time until it reloads.
- An app with an own way of signing in removes the key `app-last-input` after it succeeds (`clearIdleKey` in
  `src/core/web/lib/idle-clock.ts`), or the browser can keep refusing until twice the idle time has passed. An own way of
  signing out does the same: the removed key is how the other windows notice, at once, that they have to ask who is
  signed in (`src/core/web/account/other-window.ts`).

## A protected path of your own

An app protects its own paths (for example a payment module) in `.claude/gates.app.json`, not in `.claude/gates.json`: that
file belongs to the template, and a row of your own in it causes a conflict at every template update (spec
[app-padtabel](template/specs/app-padtabel.md)). The app file extends the path table and can only add or tighten:

```json
{
  "$comment": "Eigen beschermde paden van de app (docs/app-naslag.md).",
  "paden": { "payments/**": { "schrijven": "voorReview", "besluit": "besluit-pr" } }
}
```

- The highest level is `voorReview` with `besluit-pr`: the developer and the other roles do not write there, the main session
  asks first, and the path is a path of R-WORK-05 (the owner merges the PR). For merging, in an app a row with
  `besluit-pr` or with write `voorReview` protects: `pnpm pr:merge` then stops and the owner merges; a row with
  only `eigenaar` or `gate` does not (ADR 0093 point 4, spec agent-samenvoegen AC-2). `altijdVragen` and decision `agent` are only possible
  in the template; a glob that is already in `.claude/gates.json` you do not repeat, tighten it with a more specific glob of your own.
  `check-docs` reports every deviation as `docs:gates-app:<…>` (`scripts/kit/check-docs.mjs`, `appViolations`).
- The file itself is altijdVragen and besluit-pr (the floor): the main session writes it after the owner's approval, in a
  PR of its own. The role gate only reads it once it is on `main` (`rails/hooks/lib/rolhek-context.mjs`, `configuratie`).
- Then regenerate `.github/CODEOWNERS` and commit it along (a readable list, not a boundary; `check-docs` requires it to match); `node scripts/kit/feiten.mjs pad <pad>` shows the level,
  with an app source as `<glob> (app)`.

```bash
cd ~/code/<slug>
node scripts/kit/codeowners.mjs --schrijf
node scripts/kit/feiten.mjs pad payments/x.ts
```
