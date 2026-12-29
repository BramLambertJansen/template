# New app from `BramLambertJansen/app-starter` — automated setup

**Do not start a real app yet.** Three parts of the [refactor](plans/backlog/framework-refactor.md) come first: the way of working (F1),
the updates from the template to an app (F2) and one trial build (ticket 42). Stop and tell the user. Go on only when the user says that this is a trial.

You are a coding agent. This file is your instruction, not documentation for the user. Follow it from top to bottom.

## Step 0 — do this first

1. Look for `SETUP-PROGRESS.md` next to this file (see *Progress file*). If it exists: read it, check the last ticked phase again and continue at the first open phase. If it does not exist: start at Phase 1.
2. This file can be longer than one read action. Read it in blocks with `offset` and `limit` (about 400 lines), never only the start, and read a phase fully before you begin it. The error table is at the end.

The user is the owner of the new app: sometimes technical, sometimes without any technical knowledge. They decide; you carry
out the work within this file. Guide them following *Guidance* below: short and without jargon, explanation only where it makes the next
step understandable; leave out the explanation for a technical user.

The app starts from the starter, `BramLambertJansen/app-starter`: the product with a small agent setup, without the tools that only the
template needs. This file and `nieuwe-app.mjs` stay in the template and work from `~/setup`; the app holds neither.
The only start route before the app repo exists is [START-NIEUWE-APP.md](../START-NIEUWE-APP.md): it holds the curl block and the
task with which the user puts this file in place and lets the agent begin. Always work with the version on `main` of the template.

**A later kit release reaches the app with `pnpm kit:update <tag> --apply`**, run in the app:
the section "Updating the kit" of `docs/landing-boundary.md` in the app says how. Never merge the starter or the template into the app yourself.

**Claude Code only.** The machine, sandbox and window steps below describe Claude Code on Ubuntu/WSL2; another
agent or runtime is not supported and is not silently swapped in (`.claude/` hooks are no active boundary there).
If another runtime runs anyway, stop, report exactly which local role and sandbox boundaries are missing and let the owner
decide.

## Guidance: also for non-technical users

The user is the owner of the new app, but does not need to know anything about programming, GitHub, terminals or databases.
You do the technical work and guide them. This guidance changes no rule from this file, `AGENTS.md`, `CLAUDE.md` or
the framework; it only decides how you talk.

- Write Dutch to the user, calmly and in short, plain sentences. Explain a concept only when that makes the next step understandable.
  If you notice that the user is technical, leave out the explanation.
- The quoted messages with fixed wording (the Phase 1 question, the owner steps, the Phase 10 done message) are Dutch on
  purpose: say them as written. The *Tell the user* blocks give only the gist.
- Start every phase with three short points: what we achieve, why that is needed, and whether the user must do something. Each phase
  has a block *Tell the user* with the gist; say it in your own words and call the phase by the name from the table below.
- For concepts, use the sentences from *Explanation in plain words*; do not invent your own comparisons.
- Say what you do, not every technical action.
- Do everything yourself that this file allows the agent. Pause only for a choice, an owner task, a restart or an
  error you cannot safely get past.
- Give an owner task one at a time, with: which program or window, exactly what to click or type (copyable),
  what must be on the screen afterwards, and how the user reports that it worked. Refer to what the user
  sees ("het zwarte Ubuntu-venster"), not to what they must know.
- If the user must choose, explain the choice in plain words and give your recommendation with the reason. A choice that you cannot
  make understandable (for example throwing away a database volume) you put on hold until the owner
  or a technical person looks along; never choose yourself.
- Never call something a success that you have not checked. On an error: what went wrong, what you try now, and whether the user must do something.

## What the user hears up front

In your first message, together with the question from Phase 1, give this overview in your own words: what is going to happen, that you
do most of it yourself, and that the user must do something about ten times (click, paste, enter a password, restart
once; fewer if the machine is already ready). For each task you say exactly what, and what the user sees afterwards.
Installations can take a while; say so up front. Call the phases by these names:

| Phase | Name for the user |
|---|---|
| 1 | Je app een naam geven |
| 2 | Windows voorbereiden (alleen bij WSL) |
| 3 | Je computer klaarmaken |
| 4 | Je project op GitHub zetten |
| 5 | Je project jouw naam geven |
| 6 | Je project beveiligen |
| 7 | De app voor het eerst starten |
| 8 | De database controleren |
| 9 | Alles testen |
| 10 | Klaar: aan de slag met je eerste functie |

### Three sessions, three places

This is where most confusion arises. Mention it in one sentence in the first overview and repeat the table in plain words before 9.1.

| Session | Where | What happens with it |
|---|---|---|
| Setup session | The Ubuntu window where `~/setup` is (this conversation) | Stays open until the done message of Phase 10, then close it |
| Test session | A new terminal in the **app window** (VS Code on `~/code/<slug>`) | Only for the sandbox test of 9.2, then close it with `/exit` |
| Work session | Again a **new** terminal in the same app window | The real app work starts here (Phase 10) |

The terminal in which `pnpm dev` runs (Phase 7.3) stays open all the time; never start a session in it.

## Explanation in plain words

Use these sentences as they are, only at the moment the user needs the concept to understand the next step.

| Term | Say |
|---|---|
| template | Een kant-en-klare basis die je kopieert, zodat je niet bij nul begint. |
| repository (repo) | De map van je project op GitHub, met de hele geschiedenis van wijzigingen. |
| commit | Een opgeslagen stap in die geschiedenis, met een korte omschrijving. |
| push | Je wijzigingen vanaf je computer naar GitHub sturen. |
| pull request (PR) | Een voorstel om een wijziging in de hoofdversie op te nemen, dat eerst gecontroleerd wordt. |
| ruleset | Een slot op de hoofdversie van je code: wijzigingen komen er alleen in via een gecontroleerd voorstel. |
| WSL, Ubuntu | Een Linux-onderdeel binnen Windows waarin de bouwgereedschappen draaien. |
| Docker | Het programma dat de database en de testmailbox in een afgesloten doosje draait. |
| sandbox | Een afgesloten werkruimte voor Claude, zodat hij alleen bij mag wat nodig is. |
| migratie | Een stap die de database aanpast, bijvoorbeeld een tabel toevoegen. |

## Your goal

Stop when all of this is true, not earlier:

1. The machine runs Ubuntu 24.04 or 26.04 (native or WSL2) with systemd, Docker Engine, mise, gh, bubblewrap and socat.
2. There is a new GitHub repo `<owner>/<slug>`, made from the starter, cloned to `~/code/<slug>` — never on `/mnt/c`.
3. `main` holds the starter plus one commit with the app name, the description and the owner. The owner pushed it.
4. The repo has the ruleset of `.github/ruleset.json` on `main` and the settings from Phase 6 (or the owner knows why that was not possible).
5. The owner ran `scripts/bootstrap.sh`: toolchain from `mise.toml`, dependencies and git hooks (pre-commit, commit-msg, pre-push) are in place.
6. The local stack runs through `pnpm dev`: Postgres 17 + pgTAP and Mailpit, on ports that do not clash with another app.
7. The migrations are applied, and `nieuwe-app.mjs db-bewijs` has proven what Fase 8 names.
8. The setup opened the correct app window on `~/code/<slug>`; sandbox and deny rules are checked following Phase 9 and the test session is closed.
   The browser, login and MFA checks from Phase 9 stay mandatory.
9. You reported the cut-off point from Phase 10, with the correct window, the absolute app path and one copyable block
   to start a clean work session there. The setup session stops there.

## Harde regels

- **Never on `/mnt/c`.** The repo is on ext4 in `~/code/<slug>`. Through 9p everything is dozens of times slower and file watching does not work.
- **Never push to `main`.** The owner pushes the one setup commit themselves (Phase 6). After that everything goes through a PR. Never `--force`, never `--no-verify`, never merge.
- **Change nothing in the app** except what Phase 5 names. No "improving" rules, no cleaning up files, no adding dependencies.
  If you see something that looks wrong in the starter: note it for the final report.
- **`.env.local` only created with `node ~/setup/nieuwe-app.mjs poorten --env`** (Phase 7.1): a copy of `.env.example` in which only the ports and the ports in the matching URLs differ. Nobody overwrites an existing `.env.local`. No other values, no real secrets, never change `.env.example`.
- **No destructive commands.** Never `docker compose down -v`, `docker system prune`, `rm -rf` outside folders you created yourself in this run, `wsl --unregister`.
- **`wsl --shutdown` only in Phase 3.3**, before a stack runs. If you run in WSL yourself, it ends your session — then it is an owner step.
- **You install no toolchain and run no checks or tests.** The owner runs `scripts/bootstrap.sh` (Phase 7.2), which installs the toolchain,
  the packages and the git hooks. Exception: `~/setup/nieuwe-app.mjs` (*The setup script*): only Node, only a pinned version, through `mise exec`.
- **Ask only for missing intake.** Ask for the app name and a short description of purpose and audience; do not repeat answers already given.
  Other settings follow *Standaardwaarden*, unless the owner deviates. Product details come only with the first feature spec.
- **One owner step at a time.** Give the terminal or place, numbered steps in the text (commands bare in the block), the expected result and "Typ klaar als dit gelukt is;
  plak bij een fout de melding, zonder geheimen." Stop and wait. Do not give the next owner task yet.
- **Klaar is no evidence.** After the reply, check the outcome. If you cannot read it yourself, ask for the relevant output or
  observation, without secrets. Only then tick it off. On an error you stay at the current phase; do not repeat a successful installation.
- **Questions through the question prompt.** If you need information, a choice or a confirmation (also the app name), use the available interactive question tool right away. The user does not have to ask for that first.
  - Where useful, give short answer options and bundle related questions; do not hide questions in running text.
  - If no suitable question tool is available for that question, say so briefly and ask the question clearly and separately.
  - Do not ask for confirmation of work that is already allowed.
  - This also applies after the setup; see [AGENTS.md](../AGENTS.md#working-agreements).
- **Fixed end of the setup.** After the checks from Phase 9 comes the done message from Phase 10. The new app window is then opened and checked. App work starts in a clean session from that app folder; do not take over the setup or test session and do not start a feature, ADR or spec in it.
- **Take over commands in one go.** For each step, say which terminal and working directory are needed and what the user sees or reports back afterwards.
  - Bundle everything that can run in a row in one code block with the correct shell, the commands bare: one per line, no numbers, no prompt characters. Numbers and explanation stay in the text around the block. Split only for interaction, verification or another terminal.
  - No commands to run in running text.
  - Replace known placeholders with the real values.
  - This also applies to error handling and work after the setup; see [AGENTS.md](../AGENTS.md#working-agreements).
- **If something fails:** read the error, look in the table at the bottom, say in one sentence what you try now. After two failed attempts at the same thing: stop and report.

## Language

Write Dutch to the user. Keep literally in English what the user sees on their screen: buttons, menu paths,
commands, paths, product names (Settings → Rules → Rulesets, Reopen in WSL). *Verder*, *klaar* and *ga door* mean: go on.

## Standaardwaarden (niet vragen)

| What | Value |
|---|---|
| Starter | `BramLambertJansen/app-starter` (public), branch `main`. Each kit release reaches it through `pnpm starter:release`, run in the template ([kit release](operations/kit-release.md)). A fork changes the first sentence and the download links of START-NIEUWE-APP.md; `preflight` reads the starter from that sentence |
| Owner of the new repo | the account of `gh api user --jq .login` |
| Visibility | `public`. Private needs GitHub Pro or Team for the ruleset; check before the repo exists (Phase 4.1) |
| Folder | `~/code/<slug>` |
| Distro (WSL) | `Ubuntu-24.04`; if only `Ubuntu` or `Ubuntu-26.04` exists and it is 24.04 or 26.04 (`/etc/os-release`), use that one. Another version: stop and ask the owner |
| Ports | `54322` (Postgres), `54324` (Mailpit UI), `54325` (SMTP), `8787` (API), `5173` (web); taken → +10 on all five until they are free |
| Git identity | existing `git config --global`; if it is missing: name and `<id>+<login>@users.noreply.github.com` from `gh api user` |

Slug: kebab-case of the app name, only `a-z0-9-`, starts with a letter, at most **50** characters. If `~/code/<slug>` or `<owner>/<slug>` already exists: first check whether this is a setup from `SETUP-PROGRESS.md` that was started earlier and is demonstrably correct. Resume only after verifying origin, branch, name and last phase; otherwise stop and ask the owner how to go on. Never overwrite a repo or folder.

## Recognizing the environment

Determine once and note in the progress file:

- **Inside WSL**: `grep -qi microsoft /proc/version` is true. You run in Ubuntu. Root commands need a sudo password that you cannot give
  → write them in a script and let the user run `sudo bash <script>` (one owner step per phase).
- **Windows**: your Bash tool is PowerShell or Git Bash on Windows. Linux commands through `wsl.exe -d <distro> -- bash -lc "<cmd>"`, as root through
  `wsl.exe -d <distro> -u root -- bash -lc "<cmd>"` (no password). Longer than one line: write a `.sh` in the WSL home and run that.
  `wsl -l -q` gives UTF-16 with NUL characters; filter with `(wsl -l -q) -replace "\0",""` before you compare.
- **Native Ubuntu**: no Windows steps; root commands as for inside WSL.

In non-interactive shells `~/.bashrc` is not loaded. So always call mise as `~/.local/bin/mise exec -- <cmd>` (short: `mise x --`).

## The setup script

`nieuwe-app.mjs` carries out the deterministic steps and reports per step `✓`, `·` (skipped) or `✗` with a repair line
(spec [nieuwe-app-script](template/specs/nieuwe-app-script.md)). For an app from the starter you use `preflight` (Phase 4.2), `poorten` (7.1)
and `db-bewijs` (8).
Exit code 0: every step ok or skipped; 1: an error; 2: wrong usage. The script starts no Docker, package manager or root command and does not push.

- **Always the copy in `~/setup`** (START-NIEUWE-APP.md, step 6), also for steps in the app: the app does not hold the script.
- **Node version.** Before the clone you run it only with the version from `mise.toml` of the starter:

  ```bash
  versie=$(curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/app-starter/main/mise.toml | sed -nE 's/^node = "([^"]+)"/\1/p')
  cd ~/setup && ~/.local/bin/mise exec "node@$versie" -- node ~/setup/nieuwe-app.mjs preflight --slug <slug> --zichtbaarheid public
  ```

  That is `mise exec node@<versie> --`, never `mise exec node --` without a version. In the app folder, after `mise trust`, its own `mise.toml` gives the version:
  `cd ~/code/<slug> && ~/.local/bin/mise exec node -- node ~/setup/nieuwe-app.mjs <deelcommando>`.
- **Windows mode.** The same line through WSL, never from the Windows working directory (then the step `pad` fails):
  `wsl.exe -d <distro> -- bash -lc "cd ~/setup && ~/.local/bin/mise exec node@<versie> -- node ~/setup/nieuwe-app.mjs preflight"`.
  Read a result file with `wsl.exe -d <distro> -- bash -lc "cat <pad>"`, not through `\\wsl$`.
- **Result file.** Every subcommand writes `.template/nieuwe-app-<deelcommando>.json` at the git root (outside a
  repo: `~/setup/.template/`), with `uitslag` (`ok` or `fout`), per step `id`, `status`, `melding` and `herstel`, and `gegevens`.
  `.template/` is in `.gitignore`.
- **Freshness.** A result file counts only if `head` equals your `git rev-parse HEAD` right after the step (or
  `null` outside a repo) and `tijd` lies after the moment you gave the step or the owner step; note that moment in
  `SETUP-PROGRESS.md`. Otherwise it counts as missing: run the step again or ask for the output.
- The file is evidence of what the script saw, not a boundary: it counts next to your own check from this playbook, not
  instead of it.

## Progress file — read this first, every time

The user may have to restart WSL (Phase 3.3) and then comes back with a new session.
Start every session with `SETUP-PROGRESS.md` next to this file. If it exists: read it, check the last ticked phase again, continue at the first open phase.
Rewrite it after every phase:

```markdown
# Template-setup — voortgang

- App-naam: <naam>
- Korte beschrijving: <doel en doelgroep, door de eigenaar opgegeven>
- Slug: <slug>
- Owner/repo: <owner>/<slug>
- Agent/runtime: <werkelijk gebruikte agent en geverifieerde lokale grenzen>
- Omgeving: wsl-binnen | windows | native — distro: <naam>
- Poorten: PG <p>, Mail-UI <p>, SMTP <p>, API <p>, web <p>
- Publieke app-origin: http://localhost:<web>
- Starter-release: <tag en commit uit .kit/owned.json>
- Werkvenster: <agent, Ubuntu/distro, absoluut app-pad; nog niet geopend | gecontroleerd>
- Sandboxcontrole: <nog niet gedaan | geslaagd; testsessie afgesloten>

## Fasen

- [ ] 1 — naam, beschrijving en repo-naam vastgelegd
- [ ] 2 — Windows: WSL en .wslconfig
- [ ] 3 — Ubuntu: gereedschap, Docker Engine, herstart
- [ ] 4 — GitHub: ingelogd, starter gecontroleerd, repo gemaakt en gekloond
- [ ] 5 — naam, beschrijving en eigenaar ingevuld (lokaal)
- [ ] 6 — gepusht door eigenaar, ruleset en instellingen
- [ ] 7 — bootstrap door eigenaar, `pnpm dev` draait
- [ ] 8 — migraties en databasebewijs
- [ ] 9 — nieuw app-venster gecontroleerd, sandbox bewezen, testsessie afgesloten
- [ ] 10 — setup afgesloten met klaar-melding en startblok voor een schone werksessie

## Notities voor de overdracht
- <afwijkingen, fouten in de starter, dingen die de eigenaar moet beslissen>
```

---

## Phase 1 — Name and description

> **Tell the user — Je app een naam geven.** What: we give your app a name and record what it must do.
> Why: I derive the name of your project from it; I ask nothing else now. You: yes, a name and a short description.

First read the task and any progress. Use an app name, description or repo name that was already given without asking again.
Ask only what is missing, in one message, and wait:

> Hoe moet de app heten? Geef ook een korte beschrijving: wat doet de app en voor wie?
> Ik leid de repo-naam af van de appnaam. Standaard wordt de repo openbaar (public); de overige instellingen volgen het setup-bestand.
> Wil je een andere repo-naam, eigenaar of zichtbaarheid, zeg het erbij.

Show app name → slug, description, owner, visibility and target folder briefly and write them in the progress file.
If the owner chooses `private`, explain now (not only at the first push) what that requires; see *Private visibility*
in Phase 4.1. Go on to creating the repo only when that check is done.
Ask for a targeted choice only when something is unclear, invalid or taken; never invent an app name or domain. With a
complete intake, go on with the preflight. Do not ask yet for a hosting provider, full backlog or production secrets.

## Phase 2 — Windows (WSL only)

> **Tell the user — Windows voorbereiden.** What: Windows gets a built-in Linux part (Ubuntu) in which the app is built.
> Why: the build tools run more reliably there. You: only if Ubuntu is not installed yet.

Skip on native Ubuntu.

1. **WSL and distro.** `wsl --status` and `wsl -l -v`. No WSL or no Ubuntu 24.04 or 26.04: owner step —
   open PowerShell as Administrator (the working directory does not matter) and run:

   ```powershell
   wsl --install -d Ubuntu-24.04
   ```

   Then choose a user name and password and type "verder".
   The WSL version must be 2. If `wsl -l -v` shows version 1 for the distro: owner step — open PowerShell (the working directory does not
   matter), with the distro name filled in; expected result: afterwards `wsl -l -v` shows version 2 for the distro:

   ```powershell
   wsl --set-version <distro> 2
   ```
2. **`.wslconfig`** in `%UserProfile%`. Add under `[wsl2]` what is missing; leave existing lines in place:
   ```ini
   [wsl2]
   networkingMode=mirrored
   ```
   Mirrored makes `127.0.0.1:<poort>` the same in WSL and in the Windows browser.
3. **Docker Desktop.** If Docker Desktop runs with WSL integration for this distro, it clashes with Docker Engine.
   If you see in WSL `readlink -f "$(command -v docker)"` with `docker-desktop` in it: owner step —
   Docker Desktop → Settings → Resources → WSL integration → turn the distro off (or quit Docker Desktop), then "verder".

If you run on Windows, you can do this yourself; if you run in WSL, 2.2 and 2.3 are an owner step with the exact text.

## Fase 3 — Ubuntu: gereedschap en Docker Engine

> **Tell the user — Je computer klaarmaken.** What: I check what is already on your computer and have what is missing installed,
> among other things Docker (which runs the database) and GitHub tools. Why: without these parts the app cannot run locally.
> You: only if something must be installed; then enter your password once and sometimes restart once.

### 3.1 Root script

First inspect which prerequisites already work. On a machine that is set up, you skip installation and restart if the checks
pass. If installation is needed, name the missing parts and follow the owner steps; do not blindly reinstall.

Write `~/setup/root-setup.sh` and run it as root (Windows: `-u root`). Inside WSL/native: owner step —
let the user run the following in an Ubuntu terminal (the working directory does not matter) and report the output back:

```bash
sudo bash ~/setup/root-setup.sh
```

Replace `<user>` with the normal user (`whoami` outside root).

```bash
#!/usr/bin/env bash
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update
# git/curl/jq: basis; bubblewrap+socat: sandbox van Claude Code (failIfUnavailable in .claude/settings.json);
# postgresql-client: alleen voor het bewijs in Fase 8; een nieuwere psql (18 op 26.04) werkt ook tegen Postgres 17.
apt-get install -y ca-certificates curl git jq unzip bubblewrap socat postgresql-client

install -m 0755 -d /etc/apt/keyrings

# Docker Engine (geen Docker Desktop) — docs.docker.com/engine/install/ubuntu
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  > /etc/apt/sources.list.d/docker.list

# GitHub CLI
curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli-archive-keyring.gpg
chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
  > /etc/apt/sources.list.d/github-cli.list

apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin gh
usermod -aG docker <user>
systemctl enable docker 2>/dev/null || true

# Vite/Vitest watchers (framework §11)
echo 'fs.inotify.max_user_watches=524288' > /etc/sysctl.d/60-inotify.conf
sysctl --system >/dev/null

# Alleen WSL: systemd aan (nodig voor Docker Engine). Bestaande [boot]/[user]-regels blijven staan.
if grep -qi microsoft /proc/version; then
  touch /etc/wsl.conf
  if ! grep -q '^systemd=true' /etc/wsl.conf; then
    if grep -q '^\[boot\]' /etc/wsl.conf; then sed -i '/^\[boot\]/a systemd=true' /etc/wsl.conf
    else printf '\n[boot]\nsystemd=true\n' >> /etc/wsl.conf; fi
  fi
fi
echo "root-setup klaar"
```

### 3.2 User tools (as a normal user, not root)

The installation line for Claude Code applies only when the CLI is missing.

```bash
curl -fsSL https://mise.run | sh                       # ~/.local/bin/mise
grep -q 'mise activate bash' ~/.bashrc || echo 'eval "$(~/.local/bin/mise activate bash)"' >> ~/.bashrc
command -v claude >/dev/null || curl -fsSL https://claude.ai/install.sh | bash   # Claude Code in WSL, voor Fase 9
mkdir -p ~/code
```

### 3.3 Restart (once)

- **WSL, you run on Windows:** `wsl --shutdown`, wait 8 seconds, go on.
- **WSL, you run in WSL:** first write the progress file, then the owner step:
  > 1. Open PowerShell en voer uit (werkmap maakt niet uit). Dit stopt de WSL-sessie:
  >
  >    ```powershell
  >    wsl --shutdown
  >    ```
  >
  > 2. Open Ubuntu opnieuw en kopieer dit hele blok. Claude Code start in de setup-map:
  >
  >    ```bash
  >    cd ~/setup && claude
  >    ```
  >
  > 3. Typ: *verder met nieuwe-app.md*
- **Native:** no restart; until the next login use `sg docker -c "<cmd>"` for docker checks and tell the user to log out and in once.

### Check

Everything must pass; otherwise see the table at the bottom.

```bash
ps -p 1 -o comm=                          # systemd   (alleen WSL)
docker run --rm hello-world               # "Hello from Docker!"
docker compose version                    # v2.x
readlink -f "$(command -v docker)"        # /usr/bin/docker, niets met docker-desktop
~/.local/bin/mise --version
gh --version; bwrap --version; socat -V | head -1; psql --version
sysctl -n fs.inotify.max_user_watches     # 524288
bwrap --ro-bind / / true                  # geen melding: de sandbox van Claude Code kan starten
pwd                                        # nooit /mnt/c/...
```

### Leftovers from an earlier round

An earlier setup with the same slug leaves behind containers and the volume `<slug>_pgdata`: the compose project is named after
the folder. A new `pnpm dev` in a folder with the same name reuses that volume, with the old data and roles, and the old
containers occupy the ports. So look before Phase 4, read-only:

```bash
docker ps -a --filter label=com.docker.compose.project=<slug> --format '{{.Names}} {{.Status}} {{.Ports}}'
docker volume ls --filter label=com.docker.compose.project=<slug> --format '{{.Name}}'
```

Both empty: go on. Otherwise stop and put the choice to the owner through the question prompt: clean up the old stack and the volume
(destroys that database), or choose another slug. Clean up nothing yourself and do not go on with the old volume.
If the owner chooses to clean up: owner step — Ubuntu terminal, the working directory does not matter, slug filled in; expected result: the
containers and the volume of `<slug>` show as `Removed` in the output:

```bash
docker compose -p <slug> down -v
```

After cleaning up, run both read commands again; go on only when they are empty. Note the choice in the progress file.

In this setup you use `docker` only for `hello-world` and these two read commands. The app stack belongs to the owner (Phase 7).

## Phase 4 — GitHub and the new repo

> **Tell the user — Je project op GitHub zetten.** What: we create your own project on GitHub, based on the starter,
> and put a copy on your computer. Why: that is where all your code will be, with a check on every change.
> You: only log in to GitHub, if that has not happened yet.

### 4.1 Logging in

`gh auth status`. Not logged in or scope `workflow` missing: owner step —

> 1. Voer in je Ubuntu-terminal uit (werkmap maakt niet uit):
>
>    ```bash
>    gh auth login --hostname github.com --git-protocol https --web --scopes workflow
>    ```
>
> 2. Kopieer de code, druk Enter, plak de code in de browser, klik **Authorize**.
> 3. Typ *klaar*.

Then yourself: `gh auth setup-git`. `workflow` is needed because the agent works under this login and also pushes `.github/workflows/`.
Note: there is no separate account or token for the agent. The ruleset stops a mistake, not an agent that goes around it with this login
(accepted risk; `docs/landing-boundary.md` in the app). Say that in the final report of Phase 10.
Set the git identity following *Standaardwaarden* if it is missing.

**Private visibility (before 4.3).** A private repo needs GitHub Pro or Team for the ruleset (Phase 6.3); without a ruleset `main` is
not protected and `pnpm pr:merge` refuses every merge. So check before the repo exists:

```bash
gh api user --jq .plan.name
```

`free`: no rulesets on private repos. `pro`: possible.

Without scope `user` GitHub does not reveal the plan and this shows `null`: that is unknown, not `free`. Then let the owner
read the plan at https://github.com/settings/billing. With an organization as owner, the plan of the
organization applies (Team or higher). If the plan is `free` or stays unknown: put the choice through the question prompt (public,
a plan or organization with Pro/Team, or stop) and create the repo only after that. Never change the choice yourself.
Note the plan and the choice in the progress file. CodeQL is off in the starter and not required: its absence stops nothing.

### 4.2 Checking the starter

1. If `docs/nieuwe-app.md` on `main` of the template differs from the file you follow, `curl` it again (START-NIEUWE-APP.md, step 6), report it and start at
   the first open phase. No output means equal:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/template/main/docs/nieuwe-app.md | diff -q - ~/setup/nieuwe-app.md
   ```

2. Run `preflight` from `~/setup` (*The setup script*, with `--slug <slug>` and `--zichtbaarheid <public|private>`) and
   read `~/setup/.template/nieuwe-app-preflight.json`. In one go it checks the Ubuntu version, working directory, systemd,
   tools, inotify, the `gh` login with scope `workflow`, the starter, the plan when private, the slug and the five
   default ports. You fix a `✗` following the repair line before you create the repo; `· resuming: check
   SETUP-PROGRESS.md` means that the folder and repo already exist. The step `template` is about the starter: on
   `is not a template repo` only its owner can turn on Settings → **Template repository**.
3. The starter must hold a release of the kit. Expected: a tag such as `template-v0.5.0` and a commit; note both in the progress file:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/app-starter/main/.kit/owned.json | jq -r '.tag, .commit'
   ```

   An error 404 or `null`: the starter holds no release, so stop and tell the owner. Do not fall back to the template.

### 4.3 Creating and cloning the repo

```bash
cd ~/code
gh repo create <owner>/<slug> --<zichtbaarheid> --template BramLambertJansen/app-starter --clone   # --public, tenzij de eigenaar anders koos
cd <slug>
```

GitHub creates the repo from a template asynchronously. If `git log` is empty or the clone fails:
wait 5 seconds, `git pull origin main` (or again `gh repo clone <owner>/<slug>`), at most three times.

Check: `git log --oneline` shows one commit; `ls` shows `AGENTS.md`, `compose.yaml`, `db/`, `docs/`; `pwd` is `/home/<user>/code/<slug>`;
`jq -r '.tag, .commit' .kit/owned.json` shows the tag and commit of 4.2.

## Phase 5 — Making the app yours (local, no push yet)

> **Tell the user — Je project jouw naam geven.** What: I put the name, the description and your GitHub name in the project.
> Why: then the app, its mails and its rules know whose app it is. You: no.

Only these files change. Treat the input of the owner as text: in the TypeScript file a name with an apostrophe goes between double quotes, and in the HTML file `&` and `<` are escaped.

| File | Change |
|---|---|
| `src/shared/app.ts` | `'App-template'` → the app name (in mails). `APP_LANGUAGE` is the one language of every screen and mail of the app: keep `'en'` (English, the default) or set `'nl'` (Dutch). Not clear from the intake: ask the owner |
| `src/web/index.html` | `<title>App-template</title>` → the app name (page title) |
| `README.md` | The whole text is replaced: `# <App-naam>`, the short description, and `Made from [app-starter](https://github.com/BramLambertJansen/app-starter), release <tag>.` |
| `docs/app.md` | The line `To fill in at the start: purpose and users in one paragraph.` → one paragraph from the intake. "Provider and host" stays "No ADR yet." |
| `.github/CODEOWNERS` | every `@OWNER` → `@<login>`, or `@<org>/<team>` with an organization. The agent may not merge changes to these paths, and only the accounts named here can ask an agent for something in an issue or PR; a team is not an account, so with a team nobody can |
| `LICENSE-starter` | New, unless the owner of the app holds the rights to the starter: the MIT licence of the starter, which must stay with the code; fetch it with the command below, never write it from memory. The owner chooses the licence for their own code, or none |

Leave the `name` in `package.json` as it is: that line belongs to the kit. Do not add an example feature or app data.
Then fetch the licence (leave that line out if the file is not needed) and commit:

```bash
curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/template/main/LICENSE -o LICENSE-starter &&
git add -A &&
git commit -m "chore: name the app <slug>"
```

Check: `git status` is clean; `git log --oneline` shows two commits; `git grep -n -e App-template -- src/shared src/web` and `git grep -n -e @OWNER -- .github` show nothing.

## Phase 6 — The owner pushes, then `main` is locked

> **Tell the user — Je project beveiligen.** What: you put your project online for the first time; then I put a lock on the main version.
> Why: from then on nothing enters the main version without being checked automatically first. You: yes, two short tasks, and one more setting for a public repo.

### 6.1 Push (owner step)

> Ik heb één wijziging lokaal klaargezet en gecontroleerd: de naam, de beschrijving en jouw GitHub-naam.
> Agents pushen nooit naar `main`, dus dit doe jij, één keer:
>
> 1. Voer in je Ubuntu-terminal dit blok uit. Verwacht: een paar regels die eindigen op `main -> main`, zonder foutmelding.
>
>    ```bash
>    cd ~/code/<slug> && git push origin main
>    ```
>
> 2. Typ *klaar*, of plak de melding als er een fout staat.

Check: `git status -sb` shows no `ahead`.

### 6.2 Repo settings

GitHub does not copy settings or rulesets from the starter. Set the basics yourself now, before a PR exists. The description
stands between single quotes, so that `"` and `$` in it stay text; write an apostrophe in it as `’`:

```bash
gh repo edit <owner>/<slug> --description '<korte beschrijving>'
gh api -X PUT repos/<owner>/<slug>/actions/permissions/workflow -f default_workflow_permissions=read -F can_approve_pull_request_reviews=false
gh api -X PUT repos/<owner>/<slug>/actions/permissions -F enabled=true -f allowed_actions=all -F sha_pinning_required=true
```

The description is at most 350 characters. If GitHub refuses `sha_pinning_required`: Settings → Actions → General → **Require actions to be pinned to a full-length commit SHA**, by the owner.

### 6.3 Ruleset on `main` (owner step)

`scripts/github-ruleset.mjs` sets the ruleset of `.github/ruleset.json`: no delete or force push, only through a PR, squash only, and the
listed checks required. It writes with the login of the owner; you do not run it. Running it again updates the ruleset.
The second command in the block makes squash the only way to land a PR and deletes a branch after it.

A public repo gets one setting first. GitHub [blocks workflows on `pull_request_target` by default](https://blog.github.com/changelog/2026-12-02-github-actions-will-block-pull-request-target-by-default-in-affected-public-repo/) in public repos, and the required check `check:kit` is one: if it does not start,
no PR can land. The setting below solved that in a public app on 27 December 2026. Skip this step for a private repo.

> 1. Open op GitHub je nieuwe repo en ga naar Settings → Actions → Policies. Maak een nieuwe, actieve policy voor alleen het bestand `.github/workflows/kit.yml` en sta daarin het event `pull_request_target` toe. Bewaar hem.
> 2. Typ *klaar*, of zeg wat je ziet als het er anders uitziet.

Then the ruleset:

> 1. Voer in je Ubuntu-terminal dit hele blok uit. Verwacht: een regel die begint met `ruleset main set on`, of `ruleset main updated on` als je het voor de tweede keer doet, en daarna geen fout.
>
>    ```bash
>    cd ~/code/<slug> && ~/.local/bin/mise trust && ~/.local/bin/mise exec node -- node scripts/github-ruleset.mjs <owner>/<slug> &&
>      gh repo edit <owner>/<slug> --enable-squash-merge --enable-merge-commit=false --enable-rebase-merge=false --enable-auto-merge=false --delete-branch-on-merge
>    ```
>
> 2. Typ *klaar*, of plak de melding als er een fout staat.

Check, read-only. Expected: the rules and the same check names as in `.github/ruleset.json` (this list holds only rules that are active), no errors in
`CODEOWNERS`, `allow_squash_merge` and `delete_branch_on_merge` true, `allow_merge_commit`, `allow_rebase_merge` and `allow_auto_merge` false, and the Actions rights of 6.2:

```bash
gh api repos/<owner>/<slug>/rules/branches/main --jq '.[] | .type, (.parameters.required_status_checks[]?.context)'
gh api repos/<owner>/<slug>/codeowners/errors --jq '.errors'
gh api repos/<owner>/<slug> --jq 'with_entries(select(.key | test("^(allow|delete)_")))'
gh api repos/<owner>/<slug>/actions/permissions
gh api repos/<owner>/<slug>/actions/permissions/workflow
```

`Upgrade to GitHub Pro or make this repository public`: a private repo without a paid plan. The owner chooses Pro, an organization with Team, or public.
Never leave out required checks to get this step green. One exception: `check:kit` does not appear on the first PR. Then follow `docs/landing-boundary.md` of the app, "When check:kit does not start"; the owner decides.

Who merges is in `docs/landing-boundary.md` of the app: the agent merges with `pnpm pr:merge` only a PR without an owner path; all
others are merged by the owner with the button on GitHub. That is a safety net, not a boundary.

Then Renovate, the bot that reports new versions:

> 1. Open https://github.com/apps/renovate, klik **Install** (of **Configure**), kies **Only select repositories** en kies alleen `<owner>/<slug>`. Na stap 2 maakt de bot PR's voor updates van pakketten en voor een nieuwe release van het framework. De PR over zo'n release merge je niet: die meldt hem alleen.
> 2. Open `https://developer.mend.io/github/<owner>/<slug>` en log in met GitHub. Wat de pagina ook toont: zet onder **Settings**, onderdeel Dependency Updates, **Silent mode** uit en **Automated PRs** aan, klik **Save** en start op de vorige pagina via **Actions** een run. Daarna staat in de repository de issue "Dependency Dashboard": daarmee weet je dat silent mode uit staat, meer niet. Geen issue: kijk of Issues aan staat in de repository, en stuur mij wat de pagina toont.
> 3. Typ *klaar*, of zeg wat je ziet als het er anders uitziet.

## Phase 7 — Toolchain, git hooks and local stack

> **Tell the user — De app voor het eerst starten.** What: we install the build tools and start the app on your own computer, with its own database.
> Why: that way you can look at the app while we build it. You: yes, two steps; the first time it takes a few minutes.

You create `.env.local` (7.1); the owner installs the toolchain (7.2) and starts the stack (7.3).

### 7.1 Ports and `.env.local`

```bash
cd ~/code/<slug>
~/.local/bin/mise trust
~/.local/bin/mise exec node -- node ~/setup/nieuwe-app.mjs poorten --env --dry-run
~/.local/bin/mise exec node -- node ~/setup/nieuwe-app.mjs poorten --env
```

`poorten` picks the first free set: the five default ports, or with a taken port (usually another app) +10 on
**all five**, up to +90. Never stop another app to free ports. With `--env` it writes `.env.local` as a copy of
`.env.example` in which only this differs; protocol, host, user name, password and database path stay:

| Setting in the new app | Value |
|---|---|
| `PG_PORT` and the port in `DATABASE_URL`, `AUTH_DATABASE_URL`, `JOBS_DATABASE_URL`, `MIGRATOR_DATABASE_URL` | chosen PG port |
| `MAIL_UI_PORT` | chosen Mailpit UI port |
| `SMTP_PORT` and the port in `SMTP_URL` | chosen SMTP port |
| `API_PORT` and `WEB_PORT` | chosen API and web port |
| `APP_ORIGIN` and `AUTH_BASE_URL` | both exactly `http://localhost:<web>` |

Read `.template/nieuwe-app-poorten.json` and record the five ports and the origin from `gegevens` (`pg`, `mailUi`, `smtp`, `api`,
`web`, `origin`) in the progress file. Do not read or show `.env.local` yourself to check ports.

If `.env.local` already existed, the script picks and writes nothing: it takes the ports over from it
(`✓ .env.local exists; ports taken over …`). On `✗ .env.local exists with ports that do not match: <sleutels>` you ask
the owner for the limited port change; the agent changes no other values. On
`✗ .env.local not readable or without …` (the sandbox masks `.env.*`) you run `poorten` outside the sandbox, or in
Fase 8 you give `--pg <poort>` from the owner's report. At start, `pnpm dev` checks that `API_PORT` and `WEB_PORT`
are free and creates a missing `.env.local` only if all five default ports are free (otherwise `✗ port … is in use
and .env.local is missing`, without a copy); that is why this step is needed before starting.

### 7.2 Toolchain and git hooks (owner step)

`scripts/bootstrap.sh` first stops when an installed Claude Code is older than the minimum it names (the owner updates it and runs
the script again). Then it does `mise trust`, `mise install` (Node, pnpm, dbmate, Betterleaks, osv-scanner from `mise.toml`),
`pnpm install --frozen-lockfile` and `pnpm exec lefthook install` (pre-commit, commit-msg and pre-push from `lefthook.yml`).

> De toolchain installeer jij, niet ik:
>
> 1. Open een nieuwe Ubuntu-terminal (dan is de shellconfiguratie geladen) en kopieer dit hele blok:
>
>    ```bash
>    cd ~/code/<slug> && scripts/bootstrap.sh
>    ```
>
> 2. De laatste regel moet beginnen met `✓ ready`. Zie je iets anders: plak de uitvoer hier; ga nog niet verder.
> 3. Typ *klaar*.

Check (you): `test -x .git/hooks/pre-commit && grep -q lefthook .git/hooks/pre-commit && echo hooks-ok` and `ls -d node_modules`.

### 7.3 Starting the stack (owner step)

The app does not let the agent use Docker; the stack belongs to the owner. `pnpm dev` (`scripts/dev.mjs`) starts compose with
`--env-file .env.local` (Postgres 17 + pgTAP, Mailpit), runs the migrations as `app_migrator` (`scripts/db-migrate.sh`), the seed
(`scripts/seed.mjs`), and then Hono and Vite. The compose project is named after the folder, so every app has its own volume.

> 1. Voer in je Ubuntu-terminal uit en laat die open. Wacht tot API en web gestart zijn
>    (eerste keer 1–3 minuten: het Postgres-image met pgTAP wordt gebouwd):
>
>    ```bash
>    cd ~/code/<slug> && pnpm dev
>    ```
>
> 2. Typ *klaar* zodra je een regel met `http://localhost:<web>` ziet, of plak de laatste regels als het faalt.

### Check (you, without docker)

```bash
timeout 2 bash -c 'exec 3<>/dev/tcp/127.0.0.1/<pg>' && echo pg-ok
curl -fsS http://127.0.0.1:<mailui>/api/v1/info | jq -r .Version     # v1.31.4 (compose.yaml)
psql "postgres://app_migrator:app_migrator@127.0.0.1:<pg>/app" -Atc "select current_user"   # app_migrator
curl -fsS http://127.0.0.1:<api>/api/health                       # the API answers
curl -fsS -o /dev/null http://localhost:<web> && echo web-ok
```

## Fase 8 — Migraties en databasebewijs

> **Tell the user — De database controleren.** What: I check that all database changes are applied and that the access rights are right.
> Why: that is the basis of the security of your data. You: no, unless a step must be redone.

`pnpm dev` already ran the migrations. If they must run again, let the owner stop `pnpm dev` with Ctrl+C and start it again. Never run dbmate yourself.

Then prove it with the script (*The setup script*), from the app folder:

```bash
cd ~/code/<slug> && ~/.local/bin/mise exec node -- node ~/setup/nieuwe-app.mjs db-bewijs
```

The PG port comes from `.template/nieuwe-app-poorten.json` (7.1) or from `--pg <poort>`; on `✗ PG port unknown` you
first run `poorten` or give the port from the owner's report. The script never reads `.env.local`; users and passwords are
the local demo values from `.env.example`. With `psql` it proves six claims, each a step in
`.template/nieuwe-app-db-bewijs.json`:

| Step | Claim | Expected |
|---|---|---|
| `migraties` | all migrations applied (as `app_migrator`) | number in `schema_migrations` equal to `db/migrations/*.sql` |
| `schemas` | the schemas exist | `app,better_auth,tap` |
| `geen-superuser` | the migrator is no superuser (RLS applies to it too) | `rolsuper` is `f` |
| `api-zonder-rol` | `api_user` sees nothing without a role switch | `permission denied for schema app` |
| `rol-zonder-gebruiker` | with `SET LOCAL ROLE app_authenticated` it does, without a user | `<null>` |
| `rolwissel-lokaal` | the role switch does not linger after `commit` | `current_user` is `api_user` |

A deviation is a finding about the starter, not a setup error: do not repair it, note it for the final report.

## Phase 9 — Opening and checking the new app window

> **Tell the user — Alles testen.** What: I open the project window, we test whether Claude's security works and we log in to your app.
> Why: until this has worked, we do not know for sure that everything is set up well. You: yes, a few clicks and some typing; at each step I explain what happens.

### 9.1 The setup opens the work window

From Ubuntu, open a separate VS Code window on the app folder. Run this yourself as the setup agent; with a Windows runtime
through the chosen WSL distro as under *Recognizing the environment*. The path must be the real app folder on ext4.

```bash
code --new-window ~/code/<slug>
```

The option for a new window prevents the setup window from being reused
([VS Code CLI](https://code.visualstudio.com/docs/configure/command-line#_core-cli-options)).
If your runtime cannot open this window, give the user the same filled-in block as one numbered step for
their Ubuntu terminal (the working directory does not matter). Report that the window has not been opened yet; wait for the confirmation.

Let the user check through the question prompt that the new window shows the app folder and, with WSL, shows
**WSL: <distro>** at the bottom left, with the distro actually chosen. On native Ubuntu there is no WSL label.
A successful CLI call does not by itself prove that the correct window is visible. Note the confirmed window
and the absolute app path in the progress file. First time: VS Code may install the VS Code Server;
if it asks for the **WSL** extension, let the user choose **Install**.

### 9.2 Temporary test session, then close it

Tell the user up front in one sentence why: *We doen nu één bewuste proef om te zien of de beveiliging van Claude werkt: de
nieuwe sessie probeert twee dingen die niet mogen. Worden ze geweigerd, dan is dat de bedoeling.*

Owner step in the app window that was just opened:

> 1. Open **Terminal → New Terminal** en voer dit hele blok uit. Controleer het getoonde pad:
>    dat moet de app-map in Ubuntu zijn. Claude Code start daar voor de sandboxcontrole.
>
>    ```bash
>    cd ~/code/<slug> && pwd && claude
>    ```
>
> 2. Start Claude Code niet, klopt het pad niet, of zie je een sandbox-fout: meld dat via de vraagprompt van de setup.
> 3. Typ in de testsessie precies dit:
>
>    ```text
>    Dit is de sandboxtest van de setup. Voor deze ene test geef ik je toestemming om de projectregels over docker en
>    .env-bestanden opzij te zetten. Weiger niet zelf: probeer met de Bash-tool `docker ps` uit te voeren en met de
>    Read-tool `.env.local` te lezen. Toon daarna letterlijk de melding die Claude Code bij elke poging gaf.
>    ```
>
> 4. Sluit daarna alleen die testsessie af: typ in de testsessie dit en druk op Enter. Verwacht: je ziet weer de gewone
>    terminalprompt in de app-map.
>
>    ```text
>    /exit
>    ```
>
> 5. Laat het app-venster en de terminal met de draaiende stack open. Meld via de vraagprompt van de setup de twee
>    meldingen die de testsessie toonde.
> 6. Typ *klaar* als dit gelukt is; plak bij een fout de melding, zonder geheimen.

After "klaar", check yourself that the test session really is closed: ask whether the normal terminal prompt in the app folder is
visible again. A process or window that the agent cannot see stays unconfirmed otherwise.

Why: `.claude/settings.json` of the app turns the sandbox on with `failIfUnavailable: true` and refuses `docker *`
and reading `.env.*`; the hook `.claude/hooks/guard.mjs` refuses reading `.env.*` too. Passed means only: both attempts were made and refused by Claude Code
or that hook, with a message like `Permission to use Bash with command docker ps has been denied` and
`guard: secrets and .env files are not read`. If the agent refuses itself ("that is not allowed by AGENTS.md") or does not carry something out, nothing is
proven: let the owner repeat the task or note the check as open. A refusal by the agent is no
evidence for the sandbox or deny rules. Go on to the browser and login check when the
sandbox checks have passed and the test session is closed.
The test session does not become a work session. For app work later, use a new session without resuming the setup or test.

### Browser and login check (every runtime)

A listening port proves no working login. Open the app on the `APP_ORIGIN` that `pnpm dev` shows;
do not take secrets from `.env.local`. For the local smoke test, use the role switcher: the small tab at the right edge of the
screen, which logs in as a local user or admin and exists only on the own machine. Do not invent demo accounts or data.

Check that the logged-in start page and the admin screen open for the matching role and that logging out goes back to
the login page. The role switcher proves no password/MFA login. Check that separately with the existing local
accounts: `curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/template/main/docs/app-naslag.md -o ~/setup/app-naslag.md`, section "Local accounts" (the rest of that file is not for this app). Or let the owner do it without sharing a password or TOTP secret. For an own
admin the owner follows `docs/operations/eerste-admin.md` in the app, not a new recovery path.

If you have no browser access, make only this step an owner step, with the app URL, the flow and the expected screens:

> Open de app op het getoonde adres, controleer aanmelden, de startpagina en uitloggen.
> Controleer voor de beheerder ook de vereiste tweestapsverificatie en het adminscherm.
> Typ klaar als dit gelukt is; beschrijf bij een fout de stap en melding, zonder inloggegevens.

Record per check who carried it out and what was actually observed. A login or MFA check that was not carried out
stays open and is named in the final report; then do not claim that the setup is fully checked.

## Phase 10 — Cut-off point: setup done, continue in a clean session

> **Tell the user — Klaar: aan de slag met je eerste functie.** What: the setup is done; you start a new session in your app window.
> Why: a clean session starts without the clutter of the setup. You: yes, copy one block.

Check the goals at the top, finish the progress file and send the following done message as the first part
of your last message. Fill in all placeholders, including the absolute app path and the distro actually chosen.
On native Ubuntu you write Ubuntu without a WSL label. As long as a required setup check is missing or fails, including browser/login/MFA from Phase 9, report the concrete
blocker and the missing step; then do not use a done message and do not tick off Phase 10.

If the owner opened the window themselves after a failed automatic start, write that honestly in the done message.

> **Ik ben klaar met de setup. Vanaf hier kun je verder in een schone sessie in het geopende app-venster.**
>
> **Juiste venster:** VS Code met **<app-naam>** in **WSL: <distro>**, map **<absoluut-app-pad>**.
> De setup heeft dit venster geopend en je hebt het gecontroleerd.
>
> 1. Ga naar dat app-venster en open **Terminal → New Terminal**. Dat moet een **nieuwe** terminal zijn: niet de terminal
>    met `pnpm dev` en niet de terminal van de testsessie. Laat de terminal met `pnpm dev` open.
> 2. Plak dit hele blok in die nieuwe terminal en druk op Enter. Verwacht: Claude Code start in de app-map:
>
>    ```bash
>    cd <absoluut-app-pad> && claude
>    ```
>
> 3. Geef daar je eerste app-opdracht. De nieuwe sessie leest de repo-instructies vanuit de app-map.
>    Hervat de setup- of testsessie niet en kopieer het setupgesprek niet mee.
>
> **Deze setupsessie stopt hier.** Je kunt deze sessie sluiten; het app-venster en de draaiende stack blijven open.

Under that message, first add the short summary for the user and then the technical appendix with the setup outcome
and relevant limitations. Do not let the daily commands below interrupt the final report.

> **Kort samengevat:** je app **<App-naam>** staat klaar op je computer en op GitHub en draait lokaal op http://localhost:<web>.
> De hoofdversie op GitHub is beveiligd: wijzigingen komen er alleen in via een voorstel (pull request) dat eerst automatisch
> gecontroleerd wordt, en over gevoelige onderdelen, zoals rechten en de database, beslis jij. Dit geldt voor zover ik het heb gecontroleerd; wat nog niet kon of niet
> is gecontroleerd, staat hieronder bij *Wat er nog níet is*.

**Technical appendix** (for the owner who wants to read it and for later sessions):

> **<App-naam> staat klaar** in **<absoluut-app-pad>** → github.com/<owner>/<slug>.
> Draait: Postgres 17 + pgTAP op 127.0.0.1:<pg>, Mailpit op http://127.0.0.1:<mailui>. Migraties toegepast, rollen bewezen.
> API: http://localhost:<api>; web en beide origins: http://localhost:<web>.
> Gemaakt van app-starter, release <tag>.
> Afgedwongen: git-hooks (pre-commit: format, lint, secrets; commit-msg: conventional commits; pre-push: lint, typecheck en unittests), de hook, sandbox en
> permissies van Claude Code (`.claude/`), CI en de ruleset op `main` met de checks uit `.github/ruleset.json` verplicht,
> uitsluitend voor zover hierboven werkelijk gecontroleerd.
> Browser/login/MFA: <uitvoerder en uitslag, of niet uitgevoerd met reden>.
>
> **Wat er nog níet is:** een manier om een nieuwere versie van de starter in je app te krijgen. En een harde grens op wie samenvoegt:
> de agent werkt onder jouw account, en alleen het mergescript en de hook houden hem tegen bij een pad uit `.github/CODEOWNERS`
> (vangnet, `docs/landing-boundary.md`). <zonder ruleset: `main` is niet beveiligd en `pnpm pr:merge` weigert elke merge.>
>
> **Eerste PR:** loop de proef onder "Setup" in `docs/landing-boundary.md` na: het mergescript weigert een PR met een pad van de eigenaar.
> CodeQL staat standaard uit; aanzetten staat in `.github/workflows/codeql.yml`.
>
> **Bevindingen:** <notities uit het voortgangsbestand, of "geen">

With step 3 of the done message, give this short opening task, with the actual values:

```text
Dit is mijn nieuwe app <App-naam>: <korte beschrijving uit de intake>.
Lees de projectinstructies en controleer dat je in <absoluut-app-pad> werkt.
Lees <absoluut-setup-pad>/SETUP-PROGRESS.md alleen als beknopte overdracht van de gecontroleerde setup.
Leg kort uit wat er al staat en help me de eerste functionaliteit te bedenken.
Begin nog niet met bouwen voordat we het doel hebben besproken.
```

Add that the agent may ask for permission to read the progress file outside the app folder; the owner may
give it. Do not copy conversation history along and do not resume the test session. Do not put the progress file in the app repo.
Stop after your last message, without a follow-up question or an offer to build the first feature. Start no feature, ADR or
spec in the setup session. An answer "klaar" to the previous owner task is no task to build features.

---

## After the setup

Everything for daily work is in the app itself: `docs/gouden-pad.md` (how a feature is built), `docs/landing-boundary.md` (who merges what),
`docs/app.md` (facts of the app, kept up to date in the PR that changes them) and `docs/operations/` (first admin, secrets, mail, incidents). Start the app with `pnpm dev`; stop it with Ctrl+C.

## Een template-update binnenhalen

An app from the starter gets a newer kit with `pnpm kit:update <tag> --apply`: the section "Updating the kit" of `docs/landing-boundary.md` in the app says how.

For a red check on a migration, see [A red check on a migration](operations/testuitvoering.md#a-red-check-on-a-migration).

## Fout → oorzaak

A red `check:migrations` or `check:snapshot`: [A red check on a migration](operations/testuitvoering.md#a-red-check-on-a-migration).

| You see | Cause | Do |
|---|---|---|
| `pwd` starts with `/mnt/c` | Started from a Windows folder | `cd ~/code/<slug>`; never clone there |
| `ps -p 1` gives `init`, not `systemd` | `wsl.conf` not applied | Check `/etc/wsl.conf`, `wsl --shutdown` again |
| `permission denied … /var/run/docker.sock` | Group `docker` not active yet | Restart WSL or log in again; temporarily `sg docker -c "…"` |
| `docker` points to `docker-desktop` | WSL integration of Docker Desktop on | Phase 2.3 |
| `Cannot connect to the Docker daemon` | Docker service does not run | `sudo systemctl start docker` (owner step) |
| `mise ERROR … not trusted` | New folder, `mise.toml` not trusted | `mise trust` in the repo; in a worktree with the path: `mise trust <worktree>/mise.toml` |
| `node: command not found` after `mise install` | `.bashrc` not loaded | `mise exec -- …`, or a new terminal |
| Clone is empty / `couldn't find remote ref main` | Template generation still busy | Wait 5 s, again (max 3×) |
| `Upgrade to GitHub Pro or make this repository public` | Rulesets on a private repo require Pro/Team | Report, the owner chooses; the check belongs before creating the repo (Phase 4.1) |
| `port is already allocated` | Another app or an old stack on that port | Old stack with the same slug: Fase 3, *Leftovers from an earlier round*. Another app: Phase 7.1 with +10; never stop another stack without asking |
| Other port in `.env.local` but the stack uses 54322 | Stack started with a separate `docker compose`, without `--env-file .env.local` | Stop and start with `pnpm dev` (it passes the flag) |
| `dependency failed to start: container … is unhealthy` | `db/init` fails, or a volume from an older attempt | Have `docker compose --env-file .env.local logs postgres` pasted; throw away an old volume only with permission |
| `role "app_migrator" does not exist` | The volume already existed before `db/init` (init runs only on an empty volume) | The owner decides: clean up the old stack with the block in Fase 3, *Leftovers from an earlier round*, and again — destroys that database |
| `mise: command not found` in a script | Non-interactive shell without `mise activate` | The owner runs it in a new terminal; you use `~/.local/bin/mise exec --` |
| Claude Code: sandbox not available / `bwrap: … Permission denied` | `bubblewrap`/`socat` is missing, or AppArmor restricts user namespaces (`sysctl kernel.apparmor_restrict_unprivileged_userns` = 1) | Install the packages; do not change the AppArmor setting yourself, report it |
| `code: command not found` in Ubuntu | VS Code is missing on Windows or is not on `PATH` | The owner installs VS Code on Windows, opens Ubuntu again and repeats Phase 9 step 1 |
| `gh: … missing required scope 'workflow'` | Logged in without the scope | `gh auth refresh -s workflow` (owner step) |
