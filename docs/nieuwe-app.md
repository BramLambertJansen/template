# New app from `BramLambertJansen/template` — automated setup

**Do not start a real app yet.** Three parts of the [refactor](plans/backlog/framework-refactor.md) come first: the way of working (F1),
the updates from the template to an app (F2) and one trial build (ticket 42). Stop and tell the user. Go on only when the user says that this is a trial.

You are a coding agent. This file is your instruction, not documentation for the user. Follow it from top to bottom.

## Step 0 — do this first

1. Look for `SETUP-PROGRESS.md` next to this file (see *Progress file*). If it exists: read it, check the last ticked phase again and continue at the first open phase. If it does not exist: start at Phase 1.
2. This file is longer than one read action (more than 900 lines); the Read tool truncates and says so. Read it in blocks with `offset` and `limit` (about 400 lines), never only the start, and read a phase fully before you begin it. Phase 9, Phase 10 and the error table are at the end.

The user is the owner of the new app: sometimes technical, sometimes without any technical knowledge. They decide; you carry
out the work within this file. Guide them following *Guidance* below: short and without jargon, explanation only where it makes the next
step understandable; leave out the explanation for a technical user.

This file is in the template as `docs/nieuwe-app.md` and follows the agreements in [ADR 0040](template/adr/0040-template-app-en-grens-core-app.md).
The only start route before the app repo exists is [START-NIEUWE-APP.md](../START-NIEUWE-APP.md): it holds the curl block and the
task with which the user puts this file in place and lets the agent begin. This instruction here stays the only
detailed setup procedure. Always work with the version on `main` of the template.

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
  make understandable (for example a tree difference or throwing away a database volume) you put on hold until the owner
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
| 5 | Je project aan de template koppelen en jouw naam geven |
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
| merge-commit | Een stap die twee lijnen van wijzigingen samenvoegt; hier verbindt hij je project met de template. |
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
2. There is a new GitHub repo `<owner>/<slug>`, created with **Use this template**, cloned to `~/code/<slug>` — never on `/mnt/c`.
3. `main` holds a merge commit that connects the history of the template (`-s ours`), plus one commit that renames the app.
   The owner pushed them themselves.
4. The repo has a ruleset on `main` with required checks and the merge settings from Phase 6 (or the owner knows why that was not possible).
5. The owner ran `scripts/bootstrap.sh`: toolchain from `mise.toml`, dependencies and git hooks (pre-commit, commit-msg, pre-push) are in place.
6. The local stack runs through `pnpm dev`: Postgres 17 + pgTAP and Mailpit, on ports that do not clash with another app.
   `scripts/doctor.sh` is green.
7. The migrations are applied as `app_migrator`, and `nieuwe-app.mjs db-bewijs` has proven what Fase 8 names.
8. The setup opened the correct app window on `~/code/<slug>` in Ubuntu and had it checked.
   VS Code, sandbox and deny rules are checked following Phase 9 and the test session is closed.
   The browser, login and MFA checks from Phase 9 stay mandatory.
9. You reported the cut-off point from Phase 10, with the correct window, the absolute app path and one copyable block
   to start a clean work session there. The setup session stops there.

## Harde regels

- **Never on `/mnt/c`.** The repo is on ext4 in `~/code/<slug>`. Through 9p everything is dozens of times slower and file watching does not work.
- **Never push to `main`.** The owner pushes the two setup commits themselves (Phase 6). After that everything goes through a PR. Never `--force`, never `--no-verify`, never merge.
- **No squash for the template connection.** The `-s ours` merge and every later template update must land on `main` as a real merge commit.
  Squash throws away the second parent; the next merge of a `template-v` tag then conflicts on every file.
- **Change nothing in the content of the template** except what Phase 5 names. No "improving" rules, no cleaning up files, no adding dependencies.
  If you see something that looks wrong in the template: note it for the final report.
- **`.env.local` only created with `node scripts/kit/nieuwe-app.mjs poorten --env`** (Phase 7.1): a copy of `.env.example` in which only the ports and the ports in the matching URLs differ. Nobody overwrites an existing `.env.local`. No other values, no real secrets, never change `.env.example`.
- **No destructive commands.** Never `docker compose down -v`, `docker system prune`, `rm -rf` outside folders you created yourself in this run, `wsl --unregister`.
- **`wsl --shutdown` only in Phase 3.3**, before a stack runs. If you run in WSL yourself, it ends your session — then it is an owner step.
- **You install no toolchain and run no checks or tests.** The owner runs `mise install`, `pnpm install`, `lefthook install` and
  `scripts/doctor.sh` through `scripts/bootstrap.sh` (Phase 7.2; framework §8: the owner installs the toolchain, not the agent).
  Exception: `scripts/kit/nieuwe-app.mjs` (*The setup script*) and the rename script `scripts/kit/app-init.mjs` (phase 5.2):
  only Node, only the pinned version from `mise.toml`, through `mise exec`. Before the clone that is
  `~/.local/bin/mise exec node@<versie> -- node ~/setup/nieuwe-app.mjs …`, never `mise exec node --` without a version.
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
commands, paths, product names (Use this template, Settings → Rules → Rulesets, Reopen in WSL). *Verder*, *klaar* and *ga door* mean: go on.

The starter repository (`BramLambertJansen/app-starter`) is not part of this setup. Each kit release reaches it through
`pnpm starter:release`, run in the template ([kit release](operations/kit-release.md)).

## Standaardwaarden (niet vragen)

| What | Value |
|---|---|
| Template | `BramLambertJansen/template` (public), branch `main`. A fork of the template changes `template.repository` in `.claude/gates.json`; `pnpm issue:leerpunt` and the lesson reads of the card follow it, and no allow rule names a repository (ADR 0101, 0120); the start commands below name the repo literally |
| Owner of the new repo | the account of `gh api user --jq .login` |
| Visibility | `public` (for now; private needs GitHub Pro or Team for the ruleset and paid code scanning for CodeQL; check before the repo exists in Phase 4.1) |
| Folder | `~/code/<slug>` |
| Distro (WSL) | `Ubuntu-24.04`; if only `Ubuntu` or `Ubuntu-26.04` exists and it is 24.04 or 26.04 (`/etc/os-release`), use that one. Another version: stop and ask the owner |
| Ports | `54322` (Postgres), `54324` (Mailpit UI), `54325` (SMTP), `8787` (API), `5173` (web); taken → +10 on all five until they are free |
| Git identity | existing `git config --global`; if it is missing: name and `<id>+<login>@users.noreply.github.com` from `gh api user` |

Slug: kebab-case of the app name, only `a-z0-9-`, starts with a letter, at most **50** characters (like `scripts/kit/app-init.mjs`). If `~/code/<slug>` or `<owner>/<slug>` already exists: first check whether this is a setup from `SETUP-PROGRESS.md` that was started earlier and is demonstrably correct. Resume only after verifying origin, branch, name and last phase; otherwise stop and ask the owner how to go on. Never overwrite a repo or folder.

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

`scripts/kit/nieuwe-app.mjs` carries out the deterministic steps and reports per step `✓`, `·` (skipped) or `✗` with a
repair line (spec [nieuwe-app-script](template/specs/nieuwe-app-script.md)). Subcommands: `preflight` (Phase 4.2),
`koppel` (5.1), `repo-instellingen` (6.2), `poorten` (7.1) and `db-bewijs` (8); `--dry-run` writes nothing except the result file. Exit code 0: every
step ok or skipped; 1: an error; 2: wrong usage. The script starts no Docker, package manager or root command and
does not push.

- **Node version.** Before the clone the script is in `~/setup` (START-NIEUWE-APP.md, step 6) and you run it only with the
  pinned version from `mise.toml` of the template on `main`:

  ```bash
  versie=$(curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/template/main/mise.toml | sed -nE 's/^node = "([^"]+)"/\1/p')
  cd ~/setup && ~/.local/bin/mise exec "node@$versie" -- node ~/setup/nieuwe-app.mjs preflight --slug <slug> --zichtbaarheid public
  ```

  That is `mise exec node@<versie> --`, never `mise exec node --` without a version. After the clone (4.3) you use only the
  copy in the repo, like the rename script, and no longer the one in `~/setup`:
  `~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs <deelcommando>`.
- **Windows mode.** The same line through WSL, never from the Windows working directory (then the step `pad` fails):
  `wsl.exe -d <distro> -- bash -lc "cd ~/setup && ~/.local/bin/mise exec node@<versie> -- node ~/setup/nieuwe-app.mjs preflight"`,
  after the clone with `cd ~/code/<slug>`. Read a result file with `wsl.exe -d <distro> -- bash -lc "cat <pad>"`, not through `\\wsl$`.
- **Result file.** Every subcommand writes `.template/nieuwe-app-<deelcommando>.json` at the git root (outside a
  repo: `~/setup/.template/`), with `uitslag` (`ok` or `fout`), per step `id`, `status`, `melding` and `herstel`, and `gegevens`.
  `scripts/bootstrap.sh` and `scripts/doctor.sh` write `.template/bootstrap.json` and
  `.template/doctor-<full|machine>.json` in the same form. `.template/` is in `.gitignore`.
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
- Template-commit: <sha van template/main bij koppeling>
- Werkvenster: <agent, Ubuntu/distro, absoluut app-pad; nog niet geopend | gecontroleerd>
- Sandboxcontrole: <nog niet gedaan | geslaagd; testsessie afgesloten>

## Fasen

- [ ] 1 — naam, beschrijving en repo-naam vastgelegd
- [ ] 2 — Windows: WSL en .wslconfig
- [ ] 3 — Ubuntu: gereedschap, Docker Engine, herstart
- [ ] 4 — GitHub: ingelogd, template gecontroleerd, repo gemaakt en gekloond
- [ ] 5 — gekoppeld aan template en hernoemd (lokaal)
- [ ] 6 — gepusht door eigenaar, ruleset en instellingen
- [ ] 7 — bootstrap door eigenaar, `pnpm dev` draait, doctor groen
- [ ] 8 — migraties en databasebewijs
- [ ] 9 — nieuw app-venster gecontroleerd, sandbox bewezen, testsessie afgesloten
- [ ] 10 — setup afgesloten met klaar-melding en startblok voor een schone werksessie

## Notities voor de overdracht
- <afwijkingen, fouten in de template, dingen die de eigenaar moet beslissen>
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

> **Tell the user — Je project op GitHub zetten.** What: we create your own project on GitHub, based on the template,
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

Then yourself: `gh auth setup-git`. `workflow` is needed because the agent later pushes template updates with `.github/workflows/` under this login.
Note: the agent works under the account of the owner (ADR 0093 point 1): Claude Code runs as the same
WSL user and so uses this login, including `workflow`; there is no GitHub App and no separate token. The ruleset (only through a PR with green required checks, R-REPO-02) is a boundary against a mistake; an agent with this login can change it and can push a workflow, so against circumvention there is only the role gate (accepted risk, ADR 0093). Who merges a PR with a protected path is guarded by the merge script and the role gate: a safety net, not a boundary (R-ROLE-10). Say that in the final report of Phase 10.
Set the git identity following *Standaardwaarden* if it is missing.

**Private visibility (before 4.3).** A private repo needs GitHub Pro or Team for the ruleset (Phase 6.2) and
available code scanning for the required CodeQL checks (Phase 6.1). Without those two the setup only fails in Phase 6.
So check before the repo exists:

```bash
gh api user --jq .plan.name
```

`free`: no rulesets on private repos; `pro`: ruleset yes, CodeQL still to confirm.

Without scope `user` GitHub does not reveal the plan and this shows `null`: that is unknown, not `free`. Then let the owner
read the plan at https://github.com/settings/billing. With an organization as owner, the plan of the
organization applies (Team or higher); let the owner read it in the organization settings. If the plan is `free` or unknown, or the owner cannot
confirm that code scanning is available for private repos: put the choice through the question prompt (public,
a plan or organization with Pro/Team and code scanning, or stop) and create the repo only after that. Never change the choice yourself.
Note the plan and the choice in the progress file. Phase 6.1 stays the final check before the first push.

### 4.2 Checking the template

```bash
gh api repos/BramLambertJansen/template --jq '{is_template, visibility, default_branch}'
gh api repos/BramLambertJansen/template/commits/main --jq .sha
```

- `is_template` is `false`: owner step — ask for permission and then run `gh repo edit BramLambertJansen/template --template`
  (equal to Settings → **Template repository**). Without that checkbox **Use this template** is not possible.
- Note the sha in the progress file. If `docs/nieuwe-app.md` on `main` differs from the file you follow:
  `curl` it again (see the top), report it and start at the first open phase. Compare like this (no output means equal):

  ```bash
  curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/template/main/docs/nieuwe-app.md | diff -q - ~/setup/nieuwe-app.md
  ```

- Then run `preflight` from `~/setup` (*The setup script*, with `--slug <slug>` and `--zichtbaarheid <public|private>`) and
  read `~/setup/.template/nieuwe-app-preflight.json`. In one go it checks the Ubuntu version, working directory, systemd,
  tools, inotify, the `gh` login with scope `workflow`, the template, the plan when private, the slug and the five
  default ports. You fix a `✗` following the repair line before you create the repo; `· resuming: check
  SETUP-PROGRESS.md` means that the folder and repo already exist.

### 4.3 Creating and cloning the repo

```bash
cd ~/code
gh repo create <owner>/<slug> --<zichtbaarheid> --template BramLambertJansen/template --clone   # --public, tenzij de eigenaar anders koos
cd <slug>
```

GitHub creates the repo from a template asynchronously. If `git log` is empty or the clone fails:
wait 5 seconds, `git pull origin main` (or again `gh repo clone <owner>/<slug>`), at most three times.

Check: `git log --oneline` shows one commit; `ls` shows `AGENTS.md`, `compose.yaml`, `db/`, `docs/`; `pwd` is `/home/<user>/code/<slug>`.

## Phase 5 — Connecting to the template and renaming (local, no push yet)

> **Tell the user — Je project koppelen en jouw naam geven.** What: I connect your project to the template and give it your name.
> Why: that way you can take over improvements from the template into your app later. You: no.

### 5.1 Connecting

"Use this template" creates a new history without a link to the template. Make that link once, with the script
(*The setup script*): first `--dry-run`, then for real.

```bash
~/.local/bin/mise trust
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs koppel --dry-run
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs koppel
```

`koppel` refuses with a dirty worktree, with more than one own commit and with a remote `template` with a URL other than
`template.repository` from `.claude/gates.json`. It sets the remote `template` with push URL `DISABLED` (never push to the template
by accident), fetches `template/main` and demands that the tree of `HEAD` is exactly that of `template/main`: if the
template changed since "Use this template", `-s ours` would silently hide that difference. Only then does it create the
merge commit `chore: link to template (<korte sha>)`. A second run reports `· already linked to template/main (skipped)`.

`-s ours` keeps the content of the app and registers the template as an ancestor. After that the merge of a `template-v<x.y.z>` tag brings in only new template commits (see "Een template-update binnenhalen").
Check: read `.template/nieuwe-app-koppel.json`: `uitslag` is `ok` and `head` is the new merge commit. Note
`gegevens.templateSha` (the full `template/main` SHA) and both tree IDs in the progress file.
`git log --oneline --graph -5` shows a merge with two parents; `git diff HEAD~1 --stat` is empty. **On
`✗ tree of HEAD differs from template/main; not linked`:** do not merge, do not throw away the content and do not secretly mark the template version as processed. Record the mismatch and ask for a targeted repair decision (for example a checked regeneration if the new repo holds no own work yet).

### 5.2 Renaming

pnpm does not exist here yet (phase 7); the script uses only Node, which mise installs on request:

```bash
~/.local/bin/mise trust
~/.local/bin/mise exec node -- node scripts/kit/app-init.mjs <slug> "<App-naam>" --dry-run   # toont welke bestanden het raakt
~/.local/bin/mise exec node -- node scripts/kit/app-init.mjs <slug> "<App-naam>"             # --owner <login> als de owner niet bramlambertjansen is
```

Later in the app the same thing is called `pnpm app:init`. The script (`scripts/kit/app-init.mjs`) does exactly the table below, plus the app name in `src/shared/app.ts` (mails) and
`<title>` in `src/web/index.html` (page title). It runs once: an app that is already renamed refuses it. What it does:

| File | Change |
|---|---|
| `package.json` | `"name": "app-template"` → `"name": "<slug>"` (the rest untouched) |
| `README.md` | Heading `# App-template` → `# <App-naam>`; first paragraph → origin sentence `Built on [<repo>](https://github.com/<repo>).`, with `<repo>` = `template.repository` from `.claude/gates.json`; remove the section **Starting a new app** (applies only to the template); the rest stays |
| `docs/nieuwe-app.md` | Nothing — leave it in place. Removing it gives a conflict on every template update |
| `CHANGELOG.md` | Rewritten: the file belongs to the app. Heading, `## [Unreleased]` and one line: `- Started from template v<versie> (<sha>).` The version comes from `src/core/shared/template-version.ts`; if that file is missing, the script stops |
| `LICENSE` | Removed: the MIT licence covers the template. The owner of the app chooses a licence for the app, or none. A `LICENSE` with another text stays. Someone other than the copyright holder of the template keeps the MIT notice for the template part, as the licence asks |
| `docs/template-changelog.md` | Nothing — leave it in place. It holds the changes of the template; a template update keeps it up to date |
| `docs/app.md` | Rewritten: the file belongs to the app. The stub of the template becomes the skeleton with the heading `# <App-naam>` and the headings "What the app is", "Provider and host", "Roles", "Terms" and "Own commands and pitfalls" (`scripts/kit/app-init.mjs`, `appAgentregels()`); see "The app's own agent instructions" under the reference |
| `.claude/gates.json` | Remove the line `"onderhoud": { "repository": "<template.repository>" },`: maintenance mode (ADR 0045) belongs to the template repo; the script refuses if that line can no longer be found. The line `"template": { "repository": … }` stays: from it the role gate (lesson target), `check-core` and `check:migrations` read which repo the template is (spec template-repo); without that key the script stops. Only if the owner is not `bramlambertjansen` (`--owner`): `goedkeurders` becomes `["<login>"]` or `["<org>/<team>"]` |
| `.github/CODEOWNERS` | Only with `--owner`: regenerated from the path table for the handle from `goedkeurders` (`scripts/kit/codeowners.mjs`); the script refuses without a path table or `goedkeurders`. `check-docs` demands that the file and its derivation stay equal |

`app:init` does not handle a description. Then add the given short description as its own paragraph under the app name in
`README.md`, keeping the origin sentence. During Phase 6.2 put the same description on the GitHub repo. Treat input
as text, not as shell code. Do not add an example app, app seeds or app data to the template; they belong only in the app repo.

Then in `docs/app.md`, under "What the app is", replace the line "To fill in after the intake" with the purpose and the users from
the intake, in one paragraph. "Provider and host" stays "No app ADR yet." until that ADR exists; the main session fills it in the PR
of that ADR. Nothing more belongs in it now; see "The app's own agent instructions" under the reference.

Do not touch `docs/`, `AGENTS.md`, `CLAUDE.md`, `.claude/`, `db/`, `compose.yaml`. They come from the template and are kept up to date through template updates.
There are two exceptions. `docs/app.md` belongs to the app: `CLAUDE.md` imports it and `app:init` rewrote it.
`.claude/gates.app.json` is the file of the app for its own protected paths; you create it only later, see "Een eigen
beschermd pad" under the reference.

```bash
git add -A
git commit -m "chore: rename to <slug>"
```

Check: `git status` clean; `git log --oneline -3` shows: rename, connect (merge), initial commit.

## Phase 6 — The owner pushes, then `main` is locked

> **Tell the user — Je project beveiligen.** What: you put your project online for the first time; then I put a lock on the main version.
> Why: from then on nothing enters the main version without being checked automatically first. You: yes, two short tasks.

### 6.1 Push (owner step)

**First check CI availability.** Both CodeQL checks are required in `.claude/decisions.json` and the CI workflow
`.github/workflows/codeql.yml` also runs for private apps. On a public repo CodeQL is available. If the owner chose
private, let them confirm that CodeQL is available for this repo. With unknown or missing availability: stop before the first push and ask for verification or an
explicit choice. Never change the chosen visibility yourself and do not treat missing checks as passed.

`--zonder-codeql` changes only the ruleset, not the CI workflow or the required checks of `pnpm pr:verify`. So it is
no working route to finish this setup. If the owner wants a profile without CodeQL, that first needs an
app-specific ADR and a coherent change of CI workflow, ruleset and verification registry. Until that route is built
and checked, the setup stays open here; a note in the final report alone does not solve this.

Before the owner step, check yourself, read-only: `git -C ~/code/<slug> log --oneline --graph -4` shows the rename commit
above a merge commit with two parents. If that is not right, stop and report it; the owner does not have to judge the git history.

> Ik heb twee wijzigingen lokaal klaargezet en gecontroleerd: de koppeling met de template (merge-commit) en de hernoeming.
> Agents pushen nooit naar `main`, dus dit doe jij, één keer:
>
> 1. Voer in je Ubuntu-terminal dit blok uit. Verwacht: een paar regels die eindigen op `main -> main`, zonder foutmelding.
>
>    ```bash
>    cd ~/code/<slug> && git push origin main
>    ```
>
> 2. Typ *klaar*, of plak de melding als er een fout staat.

Check: `git status -sb` shows no `ahead`; `gh api repos/<owner>/<slug>/commits/main --jq '.parents | length'` is `1` (rename commit) and
`gh api repos/<owner>/<slug>/commits/main~1 --jq '.parents | length'` is `2`.

### 6.2 Repo settings

"Use this template" copies no settings or rulesets. Set the basics now, before a PR exists, with the script
(*The setup script*): first `--dry-run`, then for real.

<!-- terminal: eigenaar -->

```bash
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs repo-instellingen --repo <owner>/<slug> --beschrijving "<korte beschrijving>" --dry-run
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs repo-instellingen --repo <owner>/<slug> --beschrijving "<korte beschrijving>"
```

`repo-instellingen` refuses if `--repo` is not the `origin` of the worktree, and if `main` on GitHub does not yet have the shape of 6.1
(rename commit above the connect merge). It turns merge commit and squash on (a merge commit is needed for template updates),
rebase and auto-merge off, branch deleted after the merge, workflows read-only and without PR approval, and Actions on with all
actions on a full SHA (`scripts/kit/nieuwe-app.mjs`, `schrijfInstellingen`); with `--beschrijving` also the short
description from the intake (at most 350 characters). The description goes along as an argument, not through a shell. If a
step fails, the script stops with `✗ … not set: <gh-melding>` and writes nothing more. Check: read
`.template/nieuwe-app-repo-instellingen.json`: `uitslag` is `ok`.

**Ruleset on `main` (owner step).** `scripts/github-ruleset.sh` sets the ruleset `main` following framework §10: no delete or force push,
a mandatory PR without review by a code owner and with 0 required approvals, no bypass, merge and squash,
and as required checks exactly `requiredChecks` from `.claude/decisions.json` (`gate:fast`, `gate:slow`,
`secrets`, `image`, `check:new-resource`, `check-core`, `codeql (actions)`, `codeql (javascript-typescript)`, `osv-scanner`, all from GitHub Actions). That is `main-dicht` of the template plus `codeql (javascript-typescript)`. Resolved review conversations are not required: `pnpm pr:merge` checks the review threads (ADR 0120).
`check-core` guards in an app the boundary around `src/core` and `docs/template` (ADR 0040, ADR 0089); in the template that check is always green.
`test/scripts/github-ruleset.test.ts` keeps the ruleset equal to the CI workflows and this playbook list equal to the ruleset payload.
Running it again updates the existing ruleset.
The script writes to GitHub with the login of the owner; you do not run it.

> 1. Voer in je Ubuntu-terminal dit hele blok uit. Verwacht: de ruleset wordt zonder fouten ingesteld.
>
>    ```bash
>    cd ~/code/<slug> && scripts/github-ruleset.sh <owner>/<slug>
>    ```
>
> 2. Typ *klaar*, of plak de uitvoer als er een ✗ staat.

Check the actual ruleset and the check names. The CI availability check from 6.1 stays in force; never leave out
required checks to get this step green.

Who merges (ADR 0093 points 2 to 5): the agent works under the account of the owner; there is no GitHub App, no
token and no bypass, not even for the owner. GitHub makes no distinction between a free and a protected path; that is done by
`pnpm pr:merge` on the path table on `main`. The main session merges a PR without a protected path as soon as the required checks are
green; if the PR touches a protected path (see "A protected path of your own"), the script refuses and the owner merges with the
button on GitHub. The main session answers a bot's review thread with `pnpm pr:reply <nr> <id> <body-file>`; `pnpm pr:merge`
refuses while a thread was not opened by a bot or is neither answered nor outdated, and then the owner merges (ADR 0120). An answer counts only from an account in
`leerpunt.accounts` of `.claude/gates.json` on `main`: set the GitHub ids of the owner of this app there. Only these accounts can ask an agent for something in an issue, PR
or comment; set both the id and the login, because the scripts read the id and the agent the login. That is a
safety net, not a boundary; the ruleset is a boundary against a mistake, not against circumvention.
Without a ruleset (a private repo without a paid plan) `pnpm pr:merge` works the same: it checks itself whether the required
checks are green. That too is a safety net, not a boundary; say that in the final report of Phase 10.
`guard.yml` only has the job `check-core`; the diff guard no longer exists (ADR 0089 point 5).

If the API refuses something:
- ruleset on a private repo without Pro/Team → the script reports it and stops; report the choice to the owner (Pro, organization with Team, or public). Do not change the visibility yourself.
- `sha_pinning_required` unknown → report: Settings → Actions → General → **Require actions to be pinned to a full-length commit SHA**.

Check after the ruleset owner step, read-only:

```bash
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs repo-instellingen --repo <owner>/<slug> --controleer
```

`--controleer` writes nothing and tests the ruleset `main` of the repo against the payload of `scripts/github-ruleset.sh` and the
settings above (`scripts/kit/ruleset-controle.mjs`). Read `.template/nieuwe-app-repo-instellingen.json`: `uitslag`
`ok` with the steps `ruleset` and `instellingen`. Every deviation is a step `fout` with the code as `id` and a repair line;
for the ruleset the owner runs `scripts/github-ruleset.sh <owner>/<slug>` again, for the settings you run
`repo-instellingen` again. No ruleset `main` (also for a private repo without Pro/Team) is an error: the owner chooses
Pro, an organization with Team, or public. `pnpm pr:merge` does not read the ruleset (ADR 0093 point 5); run `--controleer`
again if you doubt whether it is still in place.

## Phase 7 — Toolchain, git hooks and local stack

> **Tell the user — De app voor het eerst starten.** What: we install the build tools and start the app on your own computer, with its own database.
> Why: that way you can look at the app while we build it. You: yes, two steps; the first time it takes a few minutes.

You create `.env.local` (7.1); the owner installs the toolchain (7.2) and starts the stack (7.3). Without 7.2 the app has no
pre-commit, commit-msg and pre-push, and the enforcement is weaker locally than in the template.

### 7.1 Ports and `.env.local`

```bash
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs poorten --env --dry-run
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs poorten --env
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

`scripts/bootstrap.sh` does `mise trust`, `mise install` (Node, pnpm, dbmate, Betterleaks, osv-scanner from `mise.toml`),
`pnpm install --frozen-lockfile`, `pnpm exec lefthook install` (pre-commit, commit-msg and pre-push from `lefthook.yml`) and then `scripts/doctor.sh --machine`.
This installation check requires the toolchain, sandbox, Docker and git hooks, but no running app services yet.

> De toolchain installeer jij, niet ik (framework §8):
>
> 1. Open een nieuwe Ubuntu-terminal (dan is de shellconfiguratie geladen) en kopieer dit hele blok:
>
>    ```bash
>    cd ~/code/<slug> && scripts/bootstrap.sh
>    ```
>
> 2. De machinecontrole moet zonder fouten eindigen. Bij een ✗ of een foutcode: plak de uitvoer hier; ga nog niet verder.
> 3. Typ *klaar*.

Check (you): read `.template/bootstrap.json` (per step `mise-trust`, `mise-install`, `pnpm-install`, `lefthook`,
`doctor-machine`; the failing step is `fout`, the steps after it `overgeslagen`) and `.template/doctor-machine.json`, following the
freshness rule of *The setup script*. Also: `test -x .git/hooks/pre-commit && grep -q lefthook .git/hooks/pre-commit && echo hooks-ok` and `ls -d node_modules`.

### 7.3 Starting the stack (owner step)

The template does not let the agent use Docker; the stack belongs to the owner. `pnpm dev` (`scripts/dev.mjs`) starts compose with
`--env-file .env.local` (Postgres 17 + pgTAP, Mailpit), runs the migrations as `app_migrator` (`scripts/db-migrate.sh`), the seed
(`scripts/seed.mjs`), and then Hono and Vite. The compose project is named after the folder, so every app has its own volume.

> 1. Voer in je Ubuntu-terminal uit en laat die open. Wacht tot API en web gestart zijn
>    (eerste keer 1–3 minuten: het Postgres-image met pgTAP wordt gebouwd):
>
>    ```bash
>    cd ~/code/<slug> && pnpm dev
>    ```
>
> 2. Open een tweede Ubuntu-terminal en voer dit blok uit. Verwacht: alles ✓.
>
>    ```bash
>    cd ~/code/<slug> && scripts/doctor.sh
>    ```
>
> 3. Typ *klaar*, of plak de laatste regels als het faalt.

The full doctor stays mandatory here and also checks the four running app services. Do not use `--machine` or the
diagnostic `--quick` as a replacement for that final check. The result is in `.template/doctor-full.json`
(`uitslag` `ok`; also the consistency of the ports in `.env.local`). The browser/login/MFA check follows in Phase 9.

### Check (you, without docker)

```bash
timeout 2 bash -c 'exec 3<>/dev/tcp/127.0.0.1/<pg>' && echo pg-ok
curl -fsS http://127.0.0.1:<mailui>/api/v1/info | jq -r .Version     # v1.31.4 (compose.yaml)
psql "postgres://app_migrator:app_migrator@127.0.0.1:<pg>/app" -Atc "select current_user"   # app_migrator
```

## Fase 8 — Migraties en databasebewijs

> **Tell the user — De database controleren.** What: I check that all database changes are applied and that the access rights are right.
> Why: that is the basis of the security of your data. You: no, unless a step must be redone.

`pnpm dev` already ran the migrations. If they must run again without the rest of the stack, give the owner this step:

1. Run this block in your Ubuntu terminal. Expected: the migrations are applied without errors.

   ```bash
   cd ~/code/<slug> && pnpm db:migrate
   ```

This uses `scripts/db-migrate.sh` and dbmate from `mise.toml`; the script calls `mise`, which is not on `PATH` in your
non-interactive shell. Never run dbmate on its own or with `pnpm dlx`: the script is the only path, with `MIGRATOR_DATABASE_URL` (ADR 0042).

Then prove it with the script (*The setup script*):

```bash
~/.local/bin/mise exec node -- node scripts/kit/nieuwe-app.mjs db-bewijs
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

A deviation is a finding about the template, not a setup error: do not repair it, note it for the final report.

## Phase 9 — Opening and checking the new app window

> **Tell the user — Alles testen.** What: I open the project window, we test whether Claude's security works and we log in to your app.
> Why: until this has worked, we do not know for sure that everything is set up well. You: yes, a few clicks and some typing; at each step I explain what happens.

**Three sessions, three places.** Before 9.1, tell the user in plain words what the table *Three sessions, three places* at the top of this file says; this is where most confusion arises.

The terminal in which `pnpm dev` runs (Phase 7.3) stays open all the time; never start a session in it.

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

Why: `.claude/settings.json` of the template turns the sandbox on with `failIfUnavailable: true` and refuses `docker *`
and reading `.env.*`. Passed means only: both attempts were made and refused by Claude Code, with a message
like `Permission to use Bash with command docker ps has been denied` and `File is in a directory that is denied by your
permission settings.` (Claude Code 2.1.312). If the agent refuses itself ("that is not allowed by AGENTS.md") or does not carry something out, nothing is
proven: let the owner repeat the task or note the check as open. A refusal by the agent is no
evidence for the sandbox or deny rules. `pnpm meting` is no evidence for the read refusal here: a Read that a deny rule
stops produces no hook event (see `pnpm meting --help`). Go on to the browser and login check when the
sandbox checks have passed and the test session is closed.
The test session does not become a work session. For app work later, use a new session without resuming the setup or test.

### Browser and login check (every runtime)

A listening port or a green doctor proves no working login. Open the app on the `APP_ORIGIN` that `pnpm dev` shows;
do not take secrets from `.env.local`. For the local smoke test, use the existing role switcher from the
[README](../README.md#running-locally), without inventing new demo accounts or domain data.

Check that the logged-in start page and the admin screen open for the matching role and that logging out goes back to
the login page. The role switcher proves no password/MFA login. Check that separately with the existing local
accounts following the [reference](app-naslag.md#local-accounts), or let the owner do it without sharing a password or TOTP secret. For an own
admin the owner follows the [admin runbook](operations/eerste-admin.md), not a new recovery path.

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
and relevant limitations. The daily commands and the procedure for a template update are below; do not let them interrupt the final report.

> **Kort samengevat:** je app **<App-naam>** staat klaar op je computer en op GitHub en draait lokaal op http://localhost:<web>.
> De hoofdversie op GitHub is beveiligd: wijzigingen komen er alleen in via een voorstel (pull request) dat eerst automatisch
> gecontroleerd wordt, en jij beslist over de merge. Dit geldt voor zover ik het heb gecontroleerd; wat nog niet kon of niet
> is gecontroleerd, staat hieronder bij *Wat er nog níet is*.

**Technical appendix** (for the owner who wants to read it and for later sessions):

> **<App-naam> staat klaar** in **<absoluut-app-pad>** → github.com/<owner>/<slug>.
> Draait: Postgres 17 + pgTAP op 127.0.0.1:<pg>, Mailpit op http://127.0.0.1:<mailui>. Migraties toegepast, rollen bewezen.
> API: http://localhost:<api>; web en beide origins: http://localhost:<web>.
> Afgedwongen zoals in de template: git-hooks (pre-commit: format, lint, secrets; commit-msg: conventional commits; pre-push: `pnpm gate:fast`, een waarschuwing bij achterstand op `origin/main`), de hooks, sandbox en
> permissies van Claude Code (`.claude/`), CI (`gate:fast`, `gate:slow`, `secrets`, `image`, `check:new-resource`, `check-core`, CodeQL, osv-scanner)
> en de ruleset op `main` met die checks verplicht, uitsluitend voor zover hierboven werkelijk gecontroleerd.
> Browser/login/MFA: <uitvoerder en uitslag, of niet uitgevoerd met reden>.
>
> **Wat er nog níet is:** een harde grens op wie samenvoegt: de agent werkt onder jouw account, met jouw `gh`-login inclusief
> `workflow`, en op een beschermd pad houden alleen het mergescript en het rolhek hem tegen (vangnet, ADR 0093);
> <zonder ruleset: ook de verplichte checks toetst alleen het mergescript;> `check-github`,
> dat controleert of de ruleset blijft staan (ST-01). Herbruikbare templateverbeteringen horen in de template.
> Een eventuele ST-09-proef en alle appfunctionaliteit, appspecificaties en appgegevens horen in de **aparte app-repo**;
> alleen generieke verbeteringen en beknopt bewijs komen terug naar de template.
>
> **Template-updates binnenhalen:** zie "Een template-update binnenhalen" hieronder. Altijd **Create a merge commit**, nooit squash.
>
> **Later aanzetten:** een machineaccount met review van een code-eigenaar op de kritieke paden, als een merge naar `main` automatisch uitrolt naar echte gebruikers (eigen app-ADR, ADR 0093 Gevolgen).
> CodeQL: <beschikbaarheid en beide verplichte checks gecontroleerd, of setup nog geblokkeerd bij Fase 6.1>.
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

## Reference: daily work

Moved to [app-naslag.md](app-naslag.md#reference-daily-work): starting, checking and stopping after the setup.

## The app's own agent instructions

Moved to [app-naslag.md](app-naslag.md#the-apps-own-agent-instructions): what belongs in `docs/app.md` and who keeps it up to date.

## A protected path of your own

Moved to [app-naslag.md](app-naslag.md#a-protected-path-of-your-own): protecting your own paths in `.claude/gates.app.json`.

## Een template-update binnenhalen

By the owner, or by the agent up to and including the PR. This is the only procedure for a template update; carry out the steps in
order in an Ubuntu terminal, with a clean worktree (`git status --short` is empty).

An update is the merge of a release of the template: a tag `template-v<x.y.z>` (ADR 0094, spec `template-release`).
In the steps, fill in the newest release for `<x.y.z>`; you skip releases in between in the merge, not in the notes.

1. Fetch the template and its release tags. Expected: both commands end without an error. `--no-tags` with the refspec fetches
   only `template-v*`, no `v*` tags of the template that can clash with tags of the app. If the second fetch refuses a
   tag ("would clobber existing tag"), a release tag was moved in the template: merge nothing and report it to the owner.

   ```bash
   cd ~/code/<slug>
   git fetch --no-tags template main
   git fetch --no-tags template 'refs/tags/template-v*:refs/tags/template-v*'
   ```

   If the app fetched earlier without `--no-tags`, a `v*` tag of the template may be present locally: a local `v*` tag that
   is not in `git ls-remote --tags origin` comes from the template. Delete it locally with `git tag -d <tag>` before the
   app tags itself or uses `git push --tags`.

2. Read which releases are open and what their notes "Bij een update" are. Expected: per release you know what you must do before and what
   after the merge. A note with "eerst in een eigen PR" (the marker from
   `docs/template-changelog.d/README.md`) you carry out before step 3: as a separate PR on `main` of the app, merged; only then
   do you start step 3. Example: an app from before `0.2.0` without the key `template` first adds
   `template.repository` to `.claude/gates.json` this way. All other notes follow in step 5. If the app is on `0.2.0` or
   higher (`TEMPLATE_VERSION` in `src/core/shared/template-version.ts`), do it with `pnpm template:status` (reads only local
   refs, fetches nothing); it puts the marked notes at the top under "Before the merge (own PR):" and the rest under "After
   the merge:" (`scripts/kit/template-status.mjs`, `openstaand`):

   ```bash
   cd ~/code/<slug> && pnpm template:status
   ```

   If the app is below `0.2.0`, it does not have that command yet (it comes in with the merge of `template-v0.2.0` or
   later). Then read in the change list of the newest tag every release above the version of the app; an app on `0.1.0`
   that already merged `template/main` earlier skips a note that it already carried out then. Search yourself for the
   marker "eerst in een eigen PR": the same order applies, also for an instruction under `## [Unreleased]` of an
   earlier merge of `template/main` that has not been carried out yet.

   ```bash
   cd ~/code/<slug>
   git show template-v<x.y.z>:docs/template-changelog.md | less
   ```

3. Create a branch from `origin/main` and merge the tag as a real merge commit (no squash, no rebase). Expected: a
   merge commit with two parents, or a list of conflicts.

   ```bash
   cd ~/code/<slug>
   git fetch origin main && git switch --no-track -c chore/template-v<x.y.z> origin/main
   git merge --no-edit template-v<x.y.z>
   ```

4. Resolve conflicts and finish the merge with `git commit`. App-specific things stay, you take over rules from the template;
   `CHANGELOG.md` and `docs/app.md` belong to the app (keep the version of the app); you take `src/core/` and `docs/template/`
   unchanged from the tag, before `git commit` (`git checkout --no-overlay template-v<x.y.z> -- src/core docs/template`;
   `--no-overlay` also removes files that only the app had there), not from `template/main`: if there are already commits after the
   tag, core is not equal to the merged commit and `check-core` turns red. Never put them back in a separate commit after
   the merge: `check-core` refuses every commit with one parent that changes either zone
   (`scripts/kit/check-core.mjs:128`). Expected: `git status`
   reports no more conflicts and `git log --oneline --graph -3` shows the merge with two parents.
5. Carry out the other notes "Bij een update" from step 2 (not the ones with "eerst in een eigen PR"; those are already on `main`),
   of every open release and in ascending version, in their own commits on this branch. Expected: every note is carried out
   or demonstrably not applicable.
6. Install the dependencies, apply the migrations to the local database (not production), regenerate the schema and
   commit it. Expected: `pnpm install` ends without an error, `pnpm db:migrate` applies the new migrations, and after
   `pnpm db:generate` `git status --short` shows at most `db/schema.snapshot.sql` and `src/api/db/schema.ts`.
   If it also shows `src/core/api/db/schema.ts`, stop and commit nothing: the app changed a table of the kit. That is a lesson for the template.

   <!-- terminal: eigenaar -->

   ```bash
   cd ~/code/<slug>
   pnpm install
   pnpm db:migrate
   pnpm db:generate
   git add db/schema.snapshot.sql src/api/db/schema.ts
   git diff --cached --quiet || git commit -m "chore: regenerate schema after template update"
   ```

7. Run the fast gates. Expected: every gate ✓. Red: see the table below.

   ```bash
   cd ~/code/<slug> && pnpm gate:fast
   ```

8. Push and open the PR. The agent also pushes a change in `.github/workflows/`: it works under your `gh` login with scope
   `workflow` (ADR 0093). `.github/**` is a protected path, so you (the owner) merge such a PR.
   The update changes checked files, so `pnpm pr:create` does not run on this branch: you open the PR in your own terminal.
   Expected: a PR whose CI turns green (`gate:fast`, `gate:slow`, `check-core` and the other required checks).

   ```bash
   cd ~/code/<slug>
   git push origin HEAD
   ```

   <!-- terminal: eigenaar -->

   ```bash
   cd ~/code/<slug>
   gh pr create --fill --title "chore: template-update template-v<x.y.z>"
   ```

9. First check step 10: a removed required check needs the ruleset before this merge. The owner merges with
   **Create a merge commit**, never squash. Expected: the CI on `main` is green.
10. If the update changes `requiredChecks` in `.claude/decisions.json`, the owner runs
   `scripts/github-ruleset.sh <owner>/<slug>` again: after the merge for an added check, but before the merge, from a
   checkout of the update branch, for a check that goes together with its job (that job never reports on the update PR,
   so the PR would wait forever; all other required checks are green first). Expected: the ruleset follows the new list
   (ADR 0073).

A red check during a template update:

| Check and message | Cause | Do |
|---|---|---|
| `check:migrations`: "not later than the newest existing version" on a migration of the app | An own migration, not merged yet, is older than a migration that is already on `main` | Give the own migration a new timestamp (rename the file), `pnpm db:generate`, commit |
| `check:migrations`: the same message on a migration of the template | Your local `template/main` is behind and does not know the file yet, or the file was changed or renamed in the merge; only an older migration with the same name and content as in the template is exempt | First `git fetch --no-tags template main` and again; if it stays red: `git checkout template/main -- db/migrations/<bestand>`; never change a template migration |
| `check:migrations`: "`refs/remotes/template/main` cannot be read" | The template has not been fetched locally, or cannot be reached in CI | `git fetch --no-tags template main` and again; in CI the check fetches the template itself and the template repo must be readable without login |
| `check:migrations`: "…, or a reason directly above the statement: -- unsafe-ok(…)" (or "this unsafe-ok covers nothing") on a migration of the app | An own migration, not merged yet, would lock or lose data in a filled database (spec migration-safety) | Write the safe form that the message names, or give a reason directly above the statement: `-- unsafe-ok(<rule>): <reason>`; then `pnpm db:generate`, commit |
| `check:migrations`: the same message on a migration of the template | Your local `template/main` is behind and does not know the file yet, or the file was changed or renamed in the merge; a migration with the same name and content as in the template is exempt | First `git fetch --no-tags template main` and again; if it stays red: `git checkout template/main -- db/migrations/<bestand>`; never change a template migration |
| `check:migrations`: "changed" or "deleted" | A committed migration was changed while resolving conflicts | Put it back as on `origin/main`; a change is a new migration |
| `check:migrations` on `main` after the merge: "fix it with a new migration" | A migration arrived on `main` after a newer one (a PR that was green against an older `main`) | Do not rename; write a new migration that records the intended end result |
| `check:snapshot` (in `gate:slow`) | The generated schema is behind the migrations | Step 6 again and commit; never edit by hand |
| `check:snapshot`: "in order of arrival … the schema differs" | An added migration (usually a template migration) is older than a migration of the app and both touch the same object: production, where the older one runs after the newer one, gets a different schema than a fresh database | Do not rename or change the named migration; write a new migration that records the intended end result, then step 6 again. If the template migration is the cause: report it as a lesson to the template |
| `check:snapshot`: "the build in order of arrival fails" | As above, but the older migration fails after the newer one: dbmate stops there, also in production, and reaches no later migration | A new migration at the end does not help here. Take the first error in the runner output as the starting point. If the failing migration is not on `main` yet, give it a newer timestamp. If it comes from a template release, leave the PR unmerged until a template release fixes it, and report it as a lesson to the template (leerpunt #810) |
| `check-core` | `src/core/` or `docs/template/` differs from the template, or the update is no real merge of a `template-v` tag (squash, rebase, cherry-pick) | Repair in the merge commit itself, not in a separate commit after it (that one is red too): if the merge is not committed yet, `git checkout --no-overlay template-v<x.y.z> -- src/core docs/template` and `git commit`; if the merge is the last commit and the branch is not pushed yet, the same followed by `git commit --amend --no-edit`; if the branch is already pushed (`check-core` runs in CI, so usually that is when you see it) or there are already commits after the merge, start again from step 3 on a branch with another name (for example with `-2` after it), open a new PR and close the old one (an amend after the push needs a force push, and no agent does that) |
| Conflict in `.github/CODEOWNERS`, or `check-docs`: `docs:spiegel:codeowners` | The file is generated from the path table of the template plus `.claude/gates.app.json` of the app, and both sides changed | Take either version, regenerate with `node scripts/kit/codeowners.mjs --schrijf` and commit; never merge by hand |
| Conflict on `docs/app.md` | The template changed the stub and the app rewrote the file | Keep the version of the app (`git checkout --ours docs/app.md`, `git add docs/app.md`); the file belongs to the app |
| `check-docs`: `docs:app-md:<…>`: "is missing; CLAUDE.md imports it" | The update brought the import into `CLAUDE.md`, but `docs/app.md` was removed in the app or never committed | Write the skeleton from `appAgentregels()` (`scripts/kit/app-init.mjs`), fill it and commit; see "The app's own agent instructions" |
| `check-docs`: `docs:gates-app:<glob>`: "is already in .claude/gates.json" | The template now protects a glob itself that is also in `.claude/gates.app.json`; when reading, the strictest applies per column | Remove the row from `.claude/gates.app.json` or make the glob more specific, regenerate CODEOWNERS and commit |

A template migration that is older than a migration the app has already applied runs in production after that newer one and on
a fresh database before it. `check:migrations` lets it through if it comes unchanged from the template
(`scripts/kit/check-migrations.mjs`), and `check:snapshot` then proves that the order makes no difference for the schema: it
also builds the schema in order of arrival and compares the two dumps (`scripts/check-snapshot.sh`). Rows that a
migration inserts or updates fall outside that comparison; check such a migration for that yourself.

App-specific ADRs are in `docs/adr/` and app specs in `docs/specs/`, with their own numbering; `node scripts/kit/feiten.mjs adr` names the next free number, also taking into account open branches on `origin` and the other worktrees; first run `git fetch --prune origin`, because it does not see an unpushed session on another machine. The documents of the template are in `docs/template/` and an app does not change them (ADR 0089 points 1 and 6).

## Fout → oorzaak

| You see | Cause | Do |
|---|---|---|
| `pwd` starts with `/mnt/c`, or `doctor.sh` reports "the repo is on a Windows drive" | Started from a Windows folder | `cd ~/code/<slug>`; never clone there |
| `ps -p 1` gives `init`, not `systemd` | `wsl.conf` not applied | Check `/etc/wsl.conf`, `wsl --shutdown` again |
| `permission denied … /var/run/docker.sock` | Group `docker` not active yet | Restart WSL or log in again; temporarily `sg docker -c "…"` |
| `docker` points to `docker-desktop` | WSL integration of Docker Desktop on | Phase 2.3 |
| `Cannot connect to the Docker daemon` | Docker service does not run | `sudo systemctl start docker` (owner step) |
| `mise ERROR … not trusted` | New folder, `mise.toml` not trusted | `mise trust` in the repo; in a worktree with the path: `mise trust <worktree>/mise.toml` (`docs/operations/agent-doorloop.md`) |
| `node: command not found` after `mise install` | `.bashrc` not loaded | `mise exec -- …`, or a new terminal |
| Clone is empty / `couldn't find remote ref main` | Template generation still busy | Wait 5 s, again (max 3×) |
| `Use this template` is missing / `is not a template repository` | Checkbox Template repository off | Phase 4.2 |
| `refusing to merge unrelated histories` | `--allow-unrelated-histories` forgotten | Use the command from 5.1 exactly |
| Template update conflicts on everything | Connection or an earlier update was squashed | Connect again with `-s ours` on a branch, merge as a merge commit |
| `Upgrade to GitHub Pro or make this repository public` | Rulesets on a private repo require Pro/Team | Report, the owner chooses; the check belongs before creating the repo (Phase 4.1) |
| `port is already allocated` | Another app or an old stack on that port | Old stack with the same slug: Fase 3, *Leftovers from an earlier round*. Another app: Phase 7.1 with +10; never stop another stack without asking |
| Other port in `.env.local` but the stack uses 54322 | Stack started with a separate `docker compose`, without `--env-file .env.local` | Stop and start with `pnpm dev` (it passes the flag) |
| `dependency failed to start: container … is unhealthy` | `db/init` fails, or a volume from an older attempt | Have `docker compose --env-file .env.local logs postgres` pasted; throw away an old volume only with permission |
| `role "app_migrator" does not exist` | The volume already existed before `db/init` (init runs only on an empty volume) | The owner decides: clean up the old stack with the block in Fase 3, *Leftovers from an earlier round*, and again — destroys that database |
| dbmate `permission denied for database app` | Run as the wrong role | Only through `pnpm db:migrate` / `scripts/db-migrate.sh` (uses `MIGRATOR_DATABASE_URL`) |
| `doctor.sh`: ✗ git hooks are missing | `scripts/bootstrap.sh` not run (completely) | The owner runs `scripts/bootstrap.sh` again (Phase 7.2) |
| `mise: command not found` in a script | Non-interactive shell without `mise activate` | The owner runs it in a new terminal; you use `~/.local/bin/mise exec --` |
| Claude Code: sandbox not available / `bwrap: … Permission denied` | `bubblewrap`/`socat` is missing, or AppArmor restricts user namespaces (`sysctl kernel.apparmor_restrict_unprivileged_userns` = 1) | Install the packages; do not change the AppArmor setting yourself, report it |
| `code: command not found` in Ubuntu | VS Code is missing on Windows or is not on `PATH` | The owner installs VS Code on Windows, opens Ubuntu again and repeats Phase 9 step 1 |
| `gh: … missing required scope 'workflow'` | Logged in without the scope | `gh auth refresh -s workflow` (owner step) |
