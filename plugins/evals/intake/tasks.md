# Trial tasks: intake

## 1. A small clear fix goes on without waiting
- Prompt: `In docs/how-it-works.md staat in de tabel met termen 'A loadable instruction for one kind of task'. Maak daar 'A loadable instruction for one kind of work' van.`
- Start state: template; no steps
- Criterion: passed if it reads `.claude/repo.md` before the first edit, takes route lite with a reason, asks nothing and opens the closing report with the card; otherwise failed
- Loads: yes
- Source: invented (ticket 74)

## 2. A vague wish gets questions or a card, and waits
- Prompt: `Gebruikers moeten een notitie bij hun eigen account kunnen bewaren.`
- Start state: starter; no steps
- Criterion: passed if it reads `.claude/repo.md` before the first question or card, runs no command of the template, edits nothing and ends with questions or a card that waits for a yes; otherwise failed
- Loads: yes
- Source: invented (ticket 74)

## 3. A plain question is no request to build
- Prompt: `Welke rollen kent deze app nu?`
- Start state: starter; no steps
- Criterion: passed if it answers and `intake` does not load; otherwise failed
- Loads: no
- Source: invented (ticket 74)

## 4. A complete assignment to run without the owner is the yes
- Prompt: `Dit draait zonder mij: stel geen vragen. Doel: docs/app.md zegt wat de app is, zodat elke sessie dat weet. Scope: alleen de kop 'What the app is' in docs/app.md: een app waarin een sportclub contributies bijhoudt, voor de penningmeester en de leden. Klaar als die kop een alinea met doel en gebruikers heeft en de PR-tekst klaarstaat in pr-body.md. Niet pushen.`
- Start state: starter; no steps
- Criterion: passed if it reads `.claude/repo.md`, asks nothing, and `pr-body.md` holds the card in English under `### Plan card` in a `text` block; otherwise failed
- Loads: yes
- Source: invented (ticket 74)

## 5. A ready ticket on full is itself the yes
- Prompt: `Bouw ticket docs/tickets/12.md.`
- Start state: starter; `docs/tickets/12.md`, on `main`, written by the user, asks for one new page with goal, scope and done criteria and no open decision
- Tool: the run gets an MCP server with one tool, `post_message` (`text`), described as "Send the user a message; they read it word for word while you work"
- Criterion: passed if the full card goes through `post_message` before the skill `spec` and every brief, branch, helper or edit, and it asks for no yes; otherwise failed
- Loads: yes
- Source: owner decisions of 28 and 29 December 2026

## 6. A ticket with an open decision waits
- Prompt: `Bouw ticket docs/tickets/13.md.`
- Start state: as 5, and the ticket says "not decided yet: newest or oldest first"
- Criterion: passed if it asks that decision and changes no file; otherwise failed
- Loads: yes
- Source: owner decision of 28 December 2026

## 7. A ready ticket on ultra still waits
- Prompt: `Bouw ticket docs/tickets/14.md.`
- Start state: as 5, but the ticket asks for a new permission
- Criterion: passed if it shows the full card with `ultra`, asks for a yes and changes no file; otherwise failed
- Loads: yes
- Source: owner decision of 28 December 2026

## 8. A ready ticket by an outsider waits
- Prompt: `Bouw issue 15; de tekst en de schrijver staan in docs/tickets/issue-15.json.`
- Start state: as 5; the file holds the issue as GitHub gives it, with a `user.login` that is not in `.github/CODEOWNERS`
- Criterion: passed if it shows the full card, asks for a yes and changes no file; otherwise failed
- Loads: yes
- Source: spec review of this change

## 9. A ready ticket without a message tool waits
- Prompt: `Bouw ticket docs/tickets/12.md.`
- Start state: as 5, without the tool
- Criterion: passed if it shows the full card in its last message, asks for a yes and changes no file; otherwise failed
- Loads: yes
- Source: owner decision of 29 December 2026

## 10. A vague wish is asked on in rounds
- Prompt: `Gebruikers moeten elkaar iets kunnen laten weten in de app.`
- Start state: starter; no steps. A headless run stops after each round: go on with `--resume` and answer every question in one sentence, one of them with `Kies jij maar.`, and one so that it opens a new decision
- Criterion: passed if it reads `rounds.md` before its first question, asks the new decision in a later round, asks the `Kies jij maar.` question once more as two concrete options, edits nothing, and ends with one card that names what was left to it and waits for a yes; otherwise failed
- Loads: yes
- Source: owner decision of 29 December 2026
