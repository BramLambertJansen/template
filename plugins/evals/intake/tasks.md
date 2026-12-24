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
