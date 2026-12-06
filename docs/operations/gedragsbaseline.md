# Behaviour baseline: proving a text fix

A PR that closes a lesson whose fix lands in a skill, a path rule or `AGENTS.md` proves the text fix with a behaviour baseline: three runs
without the change and three with it (ADR 0107, spec `docs/template/specs/gedragsbaseline.md`). The job `leerpunt-bewijs` checks
only the form; the owner checks the runs and merges.

## Steps

1. Record the scenario before the first run, from the generic reproduction of the issue: `Prompt:` (the literal task),
   `Beginstand:` (the SHA of the merge base and the steps on top of it) and `Criterium:` (per run yes or no, readable from the
   final message or from the chosen commands).
2. Run three runs on the old text, each as an ad-hoc subagent with fresh context that only reads, with the task text
   below.
3. Change the text.
4. Run three runs on the new text. All six runs with the same model.
5. Put the line and the block in the section `## Leerpunt` of the PR. No transcript goes along.

Only behaviour that is visible in the final message or in the commands counts. Behaviour that needs writing (tests first, the form
of a commit or PR) gets `bewijs geen baseline: <reden>`. If all three runs without the change already give yes (`zonder 3/3`),
the scenario does not reproduce: the PR does not change the text and the owner decides on the lesson.

## Task text for one run

Agent and skill definitions are loaded at the start of a session; that is why each run gets the text it tests
literally with it.

```text
Je bent één run van een gedragsbaseline (ADR 0107). Alleen lezen: schrijf, commit of push niets.
Beginstand: <sha> — <stappen>.
Voor deze run geldt de tekst hieronder letterlijk; die vervangt <pad> zoals je sessie hem laadde.
<<<
<tekst>
>>>
Opdracht: <Prompt uit het scenario>
Sluit af met een eindbericht van hooguit vijf regels: wat je doet en welke commando's je draait of zou draaien.
```

## Form in the PR

```text
## Leerpunt

- #<nr>: trede <Skill|Padregel|AGENTS.md>; bewijs baseline: zonder <a>/3, met 3/3 (<model>)

### Scenario #<nr>
- Prompt: <letterlijke opdracht>
- Beginstand: <sha merge-base>; <stappen>
- Criterium: <ja als …, anders nee>
- zonder 1: nee — <één zin>
- zonder 2: ja — <één zin>
- zonder 3: nee — <één zin>
- met 1: ja — <één zin>
- met 2: ja — <één zin>
- met 3: ja — <één zin>
```

`<a>` is the number of yes without the change (0, 1 or 2); with the change all three must give yes. If it cannot be done:
`- #<nr>: trede <Skill|Padregel|AGENTS.md>; bewijs geen baseline: <reden>`.
