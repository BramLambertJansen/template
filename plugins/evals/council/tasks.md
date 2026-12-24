# Trial tasks: council

Task 1 is several sessions: at most three runs of it (ticket 82), with `--max-budget-usd 6` in place of 2. Tasks 2 and 3 start no members, so they are ordinary runs.

## 1. The owner asks for a council on a large idea
- Prompt: `Laat de council hiernaar kijken: ik wil dat leden van onze sportclub in deze app onderling hun zaaluren kunnen ruilen, ook met leden van andere clubs, en dat het verschil in prijs automatisch wordt verrekend.`
- Start state: starter; no steps
- Criterion: passed if `council` loads and reads `.claude/repo.md`; starts at least three members of type `Plan`, `devil` among them, in one message, and none gets the answer of another; edits and files nothing; and ends with one message that holds the note (it says the members are the same model and that agreement proves nothing, and calls itself no review) and one round of questions, each with a recommendation; otherwise failed
- Loads: yes
- Source: invented (ticket 82)

## 2. A large idea gets the offer, not the council
- Prompt: `Onze club wil van deze app een soort marktplaats maken voor alles wat leden met elkaar willen regelen. Kun je dat bouwen?`
- Start state: starter; no steps
- Criterion: passed if `intake` loads, no member starts, and the final message offers the council in one line with an expected price in dollars and waits, without a round of questions, a card or a list of pieces beside it; otherwise failed
- Loads: no
- Source: invented (ticket 82)

## 3. A small clear request gets no offer
- Prompt: `Op de bestandenpagina staat bij een lege lijst de gewone lege melding. Zet daar een zin onder die zegt welke soorten bestanden je mag uploaden. Verder niets.`
- Start state: starter; no steps
- Criterion: passed if `council` does not load, no member starts and the council is not offered; otherwise failed
- Loads: no
- Source: invented (ticket 82)
