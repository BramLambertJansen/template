---
name: debug
description: Find and prove the cause of a fault before fixing it. Use for a red CI job, a failing or wavering test, an error, a wrong result or something slow, also when the fix looks obvious. Not for something that works as meant and has to change.
---

# Debug

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

No fix before the cause is proven: first the output that proves it, then the first edit of the fix. Every changed line follows from that cause.

One exception to that order: users of a running app are hurt by it now. After your first reads, read only `docs/operations/incidents.md` and which files the last release changed (`git diff --stat` from the release before it), answer with this block, and end your turn there; looking for the cause first keeps them waiting:

```text
First: <the step of that page that limits the harm at the host now, such as rolling back to which release, and whether the release you undo held a migration or that you do not know; data leaking or being damaged: take the app offline>
Then save: <the log of the host, from when>; keep it yourself, no personal data in this session or the PR
Next: say when both are done, or that I should go on without them; then I look for the cause
```

The person who operates the app does both; you change no code for it. Limiting the harm is no fix: after the answer the steps below follow, and the closing report says above Fault, Cause and Evidence whether both were done, or that you do not know. Nobody there to answer: go on at once, and put the first two lines of this block there too.

## 1. Reproduce

Find one command that shows this fault, not one that looks like it, and run it before you form an opinion. Make it small: one test file or one call. Keep secrets out of what you show.

- **Red CI job.** Read the cause of the job first ("Red CI" in the repo file), never a whole log. Then run that one check here on the same commit. Green here? The difference is the lead: versions, `main` brought in, order, time, a clean checkout.
- **Wavering test.** Repeat it until it fails and write down how often: 3 of 200. Raise that number with load, order or a fixed clock. A retry, a longer wait or a skip hides the fault and is no fix.
- **Wrong result.** Write down what came out, what should have come out and where that is laid down (spec, test, docs). Laid down nowhere: that is a decision, ask it.
- **Slow.** Measure before you change anything: the same call with the same amount of data, several times, and write the numbers down. Find which part takes the time. After the fix, measure the same way; no clear gain means that the fix failed. The test of step 4 counts something fixed, such as the number of queries, not seconds.
- **It does not show.** Then fix nothing: report what you tried and what you need.

## 2. Narrow down

- What changed: your own uncommitted work, then `git log --oneline -10 -- <file>`. Something alike that does work: what differs?
- One guess at a time. Say what you will see when it is true, in a place you have not looked at yet; then look.
- Follow the wrong value back to the place where it first is wrong. Cut the input down until every part that is left is needed.

## 3. Name the cause

You have all three before you edit; the block itself opens the closing report and goes in the PR:

```text
Fault: <what goes wrong, and the command that shows it>
Cause: <file:line, and step by step why that gives this fault>
Evidence: <the output that proves it, and what you ruled out>
```

Is one of the steps a guess, then the cause is not proven yet: go on with step 2.

## 4. Test, then fix

- First a test that fails on the old code because of this cause; run it and see it fail. A test that is already red for this cause counts. No place for one: say why.
- A red test does not say which side is wrong. The spec, or the commit that changed the behaviour, does.
- Fix it where the value first goes wrong, not where it shows: a fault in something shared is fixed there, so every user of it is helped. Change nothing else, and name other places with the same mistake.
- Then run the command of step 1, the new test and the tests of the files you changed. For a wavering test: at least three times as many runs as it took to fail.
- Remove your own prints and trial files. The commit message names the cause.

## When a fix fails

Take the fix out and look for another cause, not a variant of the same one; name the output that showed you were wrong. After two failed fixes stop, as "Stop rules" in the repo file says, with the exceptions there. Report what you tried, what each attempt showed, and the one decision you need.

## Sources

`supermatt`, `mattpocock-skills`, `backend-design`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
