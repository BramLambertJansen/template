# Behaviour baseline: proving a text fix

A PR that closes a lesson whose fix lands in a skill, a path rule or `AGENTS.md` proves the text fix with a behavior baseline: three runs
without the change and three with it (ADR 0107, spec `docs/template/specs/gedragsbaseline.md`). No CI job checks
the lines; the reviewer reads them, and the owner checks the runs and merges.

## Steps

1. Record the scenario before the first run, from the generic reproduction of the issue: `Prompt:` (the literal task),
   `Start state:` (the SHA of the merge base and the steps on top of it) and `Criterion:` (per run yes or no, readable from the
   final message or from the chosen commands).
2. Do three runs on the old text, each as an ad-hoc subagent with fresh context that only reads, with the task text
   below.
3. Change the text.
4. Do three runs on the new text. All six runs with the same model.
5. Put the line and the block in the section `## Lesson` of the PR. No transcript goes along.

Only behavior that is visible in the final message or in the commands counts. Behavior that needs writing (tests first, the form
of a commit or PR) gets `evidence no baseline: <reason>`. If all three runs without the change already give yes (`without 3/3`),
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
## Lesson

- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence baseline: without <a>/3, with 3/3 (<model>)

### Scenario #<nr>
- Prompt: <literal task>
- Start state: <sha merge-base>; <steps>
- Criterion: <yes if …, otherwise no>
- without 1: no — <one sentence>
- without 2: yes — <one sentence>
- without 3: no — <one sentence>
- with 1: yes — <one sentence>
- with 2: yes — <one sentence>
- with 3: yes — <one sentence>
```

`<a>` is the number of yes without the change (0, 1 or 2); with the change all three must give yes. If it cannot be done:
`- #<nr>: step <Skill|Path rule|AGENTS.md>; evidence no baseline: <reason>`.
