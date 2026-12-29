# App starter

A starting point for a web app that you build with code agents: React, a Hono API and Postgres. Login with two-factor authentication, account management, roles, a UI kit and the checks for code and data access are already in it.

The starter is made from [template](https://github.com/BramLambertJansen/template) and is still in development: do not build a real app on it yet. Report a bug or an idea [there](https://github.com/BramLambertJansen/template/issues): a change made by hand in the starter is overwritten by its next release.

**Is this your own app?** Then this file is yours. Replace this text with what your app does.

## Start an app

1. On GitHub, choose **Use this template** and create your own repository.
2. You need Ubuntu 24.04 or 26.04 (native or in WSL2), Docker, GitHub CLI (`gh`) and [mise](https://mise.jdx.dev), activated in your shell. If you use Claude Code, it must be recent enough: the script below checks this. Clone your repository and run in it, once:

   ```sh
   scripts/bootstrap.sh
   ```

3. Start the database, a local mail server, the API and the web app:

   ```sh
   pnpm dev
   ```

   The web app is at `http://localhost:5173`. If a port is taken, the command stops and says what to change. To log in, use the small role switcher on the screen: it logs you in as a local user or admin and exists only on your own machine.

4. Make it yours: describe your app in [docs/app.md](docs/app.md) and put your GitHub name in place of `@OWNER` in `.github/CODEOWNERS`. Put this on `main` before the next step.
5. Protect `main` on GitHub, with your own `gh` login. For a private repository this needs a paid GitHub plan:

   ```sh
   pnpm github:ruleset <owner>/<repository>
   ```

   The rest of the setup on GitHub is in [docs/landing-boundary.md](docs/landing-boundary.md).

## Work in a cloud session

You can also build your app in a cloud session of Claude Code (claude.ai/code), without Docker or mise on your own computer. Set up the environment once:

1. Set its network access to **Trusted**.
2. Put in its field **Setup script** the whole text of [cloud-environment.sh](https://github.com/BramLambertJansen/template/blob/main/scripts/cloud-environment.sh) from the template. It runs `scripts/cloud-setup.sh` of your clone.

Choose one repository per session, so that the hooks and permission rules of your app apply. `pnpm dev` does not run there: there is no database. CI runs the database and browser tests.

Claude Code runs the setup script once and keeps the result. After an update that brings another version of Node or pnpm, change the text in the field (a comment line is enough) and start a new session: then the environment is built again.

## Where to look

| File | What it tells you |
|---|---|
| [AGENTS.md](AGENTS.md) | The rules a code agent follows; Claude Code starts at [CLAUDE.md](CLAUDE.md) |
| [docs/golden-path.md](docs/golden-path.md) | How a feature is built, from database to screen |
| [docs/landing-boundary.md](docs/landing-boundary.md) | Which changes you merge yourself and which the agent may |
| `docs/operations/` | What to do for the first admin, a secret, mail or an incident |

## Licence

The code of the starter has the [MIT licence](https://github.com/BramLambertJansen/template/blob/main/LICENSE). The licence asks you to keep its text with the code, and the starter holds no copy: put it in your app, for example as `LICENSE-starter`. Some skills for agents build on work of others: their licences are in `plugins/THIRD-PARTY-NOTICES.md`, which stays too. For your own code you choose a licence yourself, or none.
