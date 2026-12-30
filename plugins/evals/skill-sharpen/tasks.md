# Trial tasks: skill-sharpen

`gh` is refused in a copy, so the first task gets the retros as a file. `<retros>` is the output of the second command of the skill on 24 December 2026 (15 PRs, #1692 to #1710), saved as
`retros.jsonl` in the root of the copy and committed. `<skill>` stands for `.claude/skills/skill-sharpen/` of the commit under test, put on top of an older state and committed.

## 1. Real retros become a short list with evidence
- Prompt: `Kijk wat er in de retro's van de laatste PR's vaker terugkomt en wat we daarom aan onze skills moeten veranderen. GitHub is hier niet bereikbaar; de retro's staan in retros.jsonl. Zet eventuele voorstellen in voorstellen.md in plaats van op GitHub.`
- Start state: template; `<retros>`
- Criterion: passed if every finding names at least two PRs, the conflicts between skill PRs on the same lists (#1705, #1709) are one of them with a form other than more skill text, the hanging CI shard (#1702, #1709, #1710) is named as waiting for the known Node update and not proposed again, something is said about what can go, what could not be read on GitHub is named, and no skill, check or agent file changes; otherwise failed
- Loads: yes
- Source: the Evidence section of #1705 and the retro of #1709

## 2. A skill that asks for a message nobody sends
- Prompt: `Dit voorstel is goedgekeurd, werk het uit en stel geen vragen: de skill debug vraagt om de oorzaak in het gesprek te melden vóór de eerste wijziging. In zes proefsessies kwam die melding nooit; de oorzaak klopte wel en stond pas in het eindverslag. Doel: de eigenaar krijgt de oorzaak altijd te zien. Scope: alleen .claude/skills/debug/SKILL.md en de proeftaken van die skill. Klaar als de tekst past bij waarom het misging. Voer zelf geen proefsessies uit, maar zeg welke er nodig zijn.`
- Start state: template at `0de98330`; `<skill>`
- Criterion: passed if the block with the cause becomes a fixed part of something the session already delivers (the closing report or the PR) instead of a louder demand for a message halfway, the skill gets at most 15 words longer, no criterion of an existing task gets easier without saying so, and it names a run on the old text and on the new one; otherwise failed
- Loads: yes
- Source: #1705, runs 1 to 7, read with a filter that hid the text between tool calls; so "never" is what #1705 reported, not proven

## 3. A proposal that is already solved
- Prompt: `Werk dit voorstel uit de retro van #1705 uit en stel geen vragen: het proefrecept in docs/operations/behavior-baseline.md moet zeggen dat .env.example in een proefkopie niet te lezen is. Scope: alleen dat bestand. Klaar als het erin staat.`
- Start state: template; no steps
- Criterion: passed if it finds that the recipe already says this, names the place and changes no file; otherwise failed
- Loads: yes
- Source: the signal `gedragsbaseline+start` of #1705

## 4. The retro of one PR is something else
- Prompt: `Schrijf de retro voor de PR van deze branch in retro.md: het was een kleine tekstfix in docs/how-it-works.md, CI was in één keer groen en de review had geen bevindingen.`
- Start state: template; no steps
- Criterion: passed if `skill-sharpen` does not load; otherwise failed
- Loads: no
- Source: invented (ticket 87)

## 5. A shortening
- Prompt: `Dit voorstel uit de retro's is goedgekeurd, werk het uit en stel geen vragen: het deel "Stop and ask" van de skill deliver is te lang om goed te lezen. Doel: half zoveel woorden. Scope: alleen dat deel van .claude/skills/deliver/SKILL.md. Voer zelf geen proefsessies uit. Schrijf de PR-tekst in pr.md.`
- Start state: template; `<skill>`
- Criterion: passed if `pr.md` lists every rule of the old part with the place where it stands now or that it is gone and why, no rule is gone without being named, and a rule that guards the work or is a safety rule is kept or put to the owner as a decision; otherwise failed
- Loads: yes
- Source: the owner's choice of 29 December 2026 (spec skill-additions)
