# Start a new app — instructions for the coding agent

**Do not start a real app yet.** Three parts of the [refactor](docs/plans/backlog/framework-refactor.md) come first: the way of working (F1),
the updates from the template to an app (F2) and one trial build (ticket 42). Stop and tell the user. Go on only when the user says that this is a trial.

You start a new application from [BramLambertJansen/template](https://github.com/BramLambertJansen/template).
Do not work in the template and do not make a fork: create a new GitHub repository from the template, clone it to the
development machine, connect the template history and deliver the checked app repo for feature development.

This is the short entry point before the app repo exists. The [setup playbook](docs/nieuwe-app.md) is the only detailed
source for the execution; only the one-time installation before the first agent session is below. Use the current version on `template/main`; report contradictions and do not invent a second setup path.

## Supported operating systems

This setup supports **Ubuntu 24.04** and **Ubuntu 26.04**, directly on the computer or on Windows through **WSL2**.
macOS is outside the current support.

## Guidance: also for non-technical users

The user is the owner of the new app, but does not need to know anything about programming, GitHub, terminals or
databases. You do the technical work and guide them. The full guidance rules (tone, owner tasks, choices, explanation in
plain words) are in the playbook, section *Guidance: also for non-technical users* in `nieuwe-app.md`. Use that section as
the sole source and read it before you ask the first question.

## Intake: ask only what is missing

First read the task and any progress. Take over a name, description or repo name that was already given. If something is missing,
ask for it in one message and wait:

> Welcome! I will set up your new app and handle as much as I can myself. Sometimes I will ask you to click something or
> to type something over; then I will say exactly what, and what you will see afterwards. At the end you will have your own project on GitHub, a
> folder on your computer and an app that you open in your browser.
>
> What should the app be called? Also give a short description: what does the app do and for whom?
> I derive the project name on GitHub from the app name. By default the project is public: anyone can
> read the code, not your data. If you want a different project name, owner or visibility, say so.

Confirm the name, repo name, description and target folder briefly. Ask for clarification only when a choice is invalid,
unclear or taken. If the owner chooses private, check before the repo exists whether the GitHub plan supports that (playbook
Phase 4.1, *Private visibility*); otherwise it only shows at the first push. Save the intake and the current phase in
`SETUP-PROGRESS.md` in the setup folder. The description and origin go
into the README of the app later; the description also goes to the GitHub repo. `app:init` only handles the existing
rename step, not the description. Do not ask yet for a full backlog, hosting provider or production secrets. Propose a
repo name from the answers; you never invent an app name.

This template contains no chosen trial app or app data. Only when the owner orders ST-09 do you also follow the
[generic practice protocol](docs/operations/st-09-praktijkproef.md). Do not choose an app or data model on behalf of the owner.

## Order and owner steps

| Step | Execution | When to go on? |
| --- | --- | --- |
| Intake and preflight | Agent checks answers, environment, existing tools, GitHub login and plan when private, template setting, leftovers of an earlier round with the same name and all five local ports | Missing choices are answered; an existing installation is not redone |
| Machine and access | Following the playbook; the owner does the necessary installation, login and approval | Result checked per owner task |
| App repo | GitHub first through the template feature, then clone to `~/code/<slug>` | Correct new repo, origin and source version established |
| History and name | Compare the source tree, connect once, `app:init`, add the description | Tree equal, merge with two parents, own app name and description |
| Push and protection | First establish CodeQL availability; the owner does the first main push and the designated security steps; for that the agent gives the numbered block of playbook Phase 6.1 and does not leave the owner to work out what to type | Stop when CodeQL is missing or unknown; actual push and settings checked |
| Bootstrap and stack | The owner first installs with the machine check and then starts the app | Machine check green; then full doctor, migrations and database evidence green |
| Agent and browser | Check the runtime boundaries; browser, login and MFA check following the playbook | Executor and result recorded; checks not done stay open |
| Wrap-up | Location, URLs, evidence, limitations and the opening task for the new session in the app folder | Stop; feature work starts in that new session |

**One owner task at a time:** name the terminal or place, give numbered steps in the text (commands bare in one block, no numbers) and the expected result. End with
"Typ klaar als dit gelukt is; plak bij een fout de melding, zonder geheimen." Stop and wait. After the reply, verify the
outcome, or ask for the missing output. "Klaar" is a signal to resume, not evidence and not a task for new features.

On errors you stay at the current step and follow the repair rules of the playbook. After a restart, first read the
progress and check the last completed step. You never overwrite an existing repo or folder; verify origin
and state before you resume. Do not reinstall parts that work.

## Boundaries

- Check the environment first, not clone and rebuild the template first. The new app comes into being through GitHub with the template feature.
- Before the one-time `-s ours` merge, compare the tree of the new repo with `template/main`, as the playbook prescribes.
  On a difference, stop and present a repair choice: that merge does not take content differences along.
- The owner does the first setup push to main and later merges. No force push, no bypassing checks and no silently making it public.
- GitHub settings are not copied along. Report only protection that was actually checked.
- No app functionality, chosen trial app, app seeds or app data in the template. App specifications and app results belong in the new app repo.
- Distinguish work instruction from enforcement: `.claude/` hooks prove nothing about the sandbox of another agent.

## First agent session

A working coding agent must first be available in an Ubuntu/WSL2 environment. An agent cannot install itself
before it has started. The owner takes care of that minimal bootstrap. Below are the steps for Claude Code.
For another runtime the owner confirms the start and safety steps, without switching silently.

Needed up front: a GitHub account, a Claude subscription with Claude Code, and on Windows
[Visual Studio Code](https://code.visualstudio.com/). Then, once:

If you run Ubuntu directly on your computer, open a terminal and start at step 3. If Ubuntu or Claude Code is already there,
skip the matching installation step.

1. **In Windows: install Ubuntu.** Right-click **Start** → **Terminal (Admin)** (Windows 10:
   **Windows PowerShell (Admin)**), paste this and press Enter. Expected: Ubuntu is installed; restart the computer
   if asked to. If you already have Ubuntu 26.04, that is fine too and you skip this step.

   ```powershell
   wsl --install -d Ubuntu-24.04
   ```

2. **Open Ubuntu.** Open **Ubuntu 24.04** (or your existing Ubuntu 26.04) from the Start menu. Choose a user name and
   password (you will need that password later).
3. **Install Claude Code.** In that Ubuntu window, paste this and press Enter. Expected: no error message. Then close the
   window and open Ubuntu again.

   ```bash
   curl -fsSL https://claude.ai/install.sh | bash
   ```

4. **Log in.** In the new Ubuntu window, paste this and press Enter. Expected: Claude Code opens and asks you to
   log in; do that as the screen shows.

   ```bash
   claude
   ```

5. **Close Claude.** In Claude, type this and press Enter. Expected: you see the Ubuntu prompt again.

   ```text
   /exit
   ```

6. **Put the instructions in place and start the agent.** In the same Ubuntu window, paste this whole block and press Enter.
   Expected: Claude Code opens in `~/setup` as soon as both instruction files and the setup script have been fetched. On an
   error the block stops and you stay in Ubuntu.

   ```bash
   mkdir -p ~/setup &&
   curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/template/main/START-NIEUWE-APP.md -o ~/setup/START-NIEUWE-APP.md &&
   curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/template/main/docs/nieuwe-app.md -o ~/setup/nieuwe-app.md &&
   curl -fsSL https://raw.githubusercontent.com/BramLambertJansen/template/main/scripts/kit/nieuwe-app.mjs -o ~/setup/nieuwe-app.mjs &&
   cd ~/setup && claude
   ```

7. **Give the task.** In the Claude session that opened, paste this task and press Enter:

   ```text
   Start een nieuwe app vanuit BramLambertJansen/template. Volg START-NIEUWE-APP.md en daarna nieuwe-app.md.
   Vraag alleen de ontbrekende appnaam en korte beschrijving. Voer de setup stap voor stap uit, wacht bij eigenaarstaken
   op mijn reactie en controleer het resultaat voordat je doorgaat. Begin nog niet aan features.
   ```

Feel free to fill in the name and description in the task already; the agent then does not ask for them again. Do not start developing in the
setup folder. After the checked setup the agent gives you an opening task for a new session in the app folder
(playbook Phase 10); that is where discussing the first functionality starts.
