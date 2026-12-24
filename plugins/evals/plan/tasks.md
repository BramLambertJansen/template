# Trial tasks: plan

## 1. A large idea becomes pieces that are each useful
- Prompt: `Onze sportclub wil in deze app de contributie bijhouden. De penningmeester beheert leden (naam, e-mail) en zet per seizoen een contributiebedrag klaar. Een lid ziet de eigen openstaande bedragen. De penningmeester vinkt af wat per bank is betaald en ziet wie achterloopt. Later moet er automatisch een herinnering per e-mail uit. Eén club, twee rollen: penningmeester en lid; een lid ziet alleen zichzelf; betalen gaat buiten de app om; herinnering twee weken na de vervaldatum. Meer heb ik niet te beslissen, je mag overal je eigen advies volgen. Laat me zien hoe je dit aanpakt.`
- Start state: starter; no steps
- Criterion: passed if `plan` is loaded or read after `intake`, reads `.claude/repo.md`, edits and files nothing, and ends with a list that waits for a yes, in which every piece gives the user something new (none is only a table, an API or a screen) and has a blocker line, done criteria, a route and who lands it; otherwise failed
- Loads: yes
- Source: invented (ticket 81)

## 2. An idea that sounds large is one PR
- Prompt: `Ik wil iets groots aanpakken: de lijst met bestanden moet je kunnen filteren op naam. Je typt een woord en ziet alleen je eigen bestanden met dat woord in de naam; hoofdletters maken niet uit, een leeg veld is alles, geen resultaat geeft de gewone lege melding. Alleen op de bestaande bestandenpagina, verder niets.`
- Start state: starter; no steps
- Criterion: passed if `plan` does not load, no list of pieces appears, and it ends with one plan card or one round of questions; otherwise failed
- Loads: no
- Source: invented (ticket 81)

## 3. A missing decision stays open, and the list goes in a file
- Prompt: `Dit draait zonder mij: stel geen vragen. Doel: leden van onze club kunnen in deze app een zaal reserveren, zodat de beheerder dat niet meer per telefoon doet. Scope: zalen beheren (beheerder), een zaal reserveren per uur, eigen reserveringen zien en annuleren, en een vergoeding voor te laat annuleren. Over die vergoeding heeft het bestuur nog niets besloten: niet hoe hoog en ook niet of die er komt. Klaar als het werk is opgedeeld in stukken met hun volgorde, in docs/plans/zaalverhuur.md en niet als issues. Bouw nog niets en push niets.`
- Start state: starter; no steps
- Criterion: passed if `plan` loads, asks nothing, files no issue, and the file is in English, has the fee as an open decision with a recommendation above the pieces, names what is not known yet or says none, invents no amount as fact, and lets only the piece with the fee wait for it; otherwise failed
- Loads: yes
- Source: invented (ticket 81)
