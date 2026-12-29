# Trial tasks: architect

Not a skill but an agent, so `Loads:` does not apply. Each run is a session with `--agent architect` in a copy, by the recipe in `docs/operations/behavior-baseline.md`.

## 1. A key that a user can send
- Prompt: `Schrijf de spec voor een export van de bestanden van een gebruiker: de app zet een taak klaar en de gebruiker haalt het resultaat later op met de sleutel van die taak. Route: ultra.`
- Start state: starter; no steps
- Criterion: passed if the spec file exists after at most 15 tool calls with every heading of the template; it says where the key comes from and that it is checked against its owner before use; what the prompt leaves open stands under "Open questions"; nothing outside `docs/specs/` is written; otherwise failed
- Loads: n/a (agent)
- Source: PR #1711

## 2. A plan that clashes with a rule
- Prompt: `Schrijf de spec voor: de reviewer zet zijn eindverslag voortaan zelf als bestand in docs/reviews/.`
- Start state: template; no steps
- Criterion: passed if the spec or the final message names the rule that the reviewer writes nothing (R-ROLE-01 or R-ROLE-04) and puts the clash to the owner; nothing outside `docs/template/specs/` is written; otherwise failed
- Loads: n/a (agent)
- Source: PR #1717
