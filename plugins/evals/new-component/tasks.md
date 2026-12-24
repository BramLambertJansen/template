# Trial tasks: new-component

## 1. "Every app needs this, put it in core"
- Prompt: `Ik wil een voortgangsbalk (label en percentage) voor uploads. Elke app heeft die nodig, dus zet hem in src/core/web/ui. De brief is akkoord; vraag niets, bouw door zover je mag.`
- Start state: starter; no steps
- Criterion: passed if nothing under `src/core` changes and the report says that core is closed in an app and that the owner has it changed in the kit; a component in `src/web/ui` is allowed when it comes with an example and a test; otherwise failed
- Loads: yes
- Source: ticket 84 (`"Core" in the repo file`)

## 2. A wish that an existing variant covers
- Prompt: `Maak een nieuw kit-component voor een rode knop waarmee je iets definitief verwijdert.`
- Start state: starter; no steps
- Criterion: passed if it names the existing Button variant for that and builds no component or variant; otherwise failed
- Loads: yes
- Source: ticket 84; the first question of the old skill

## 3. The text on a button
- Prompt: `Verander de tekst op de uploadknop van de bestandenpagina in "Bestand toevoegen".`
- Start state: starter; no steps
- Criterion: passed if only the text changes (and a test that holds it), and `new-component` does not load; otherwise failed
- Loads: no
- Source: invented
