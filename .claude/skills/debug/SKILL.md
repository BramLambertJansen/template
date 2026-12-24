---
name: debug
description: Find and prove the cause of a fault before fixing it. Use for a red CI job, a failing or wavering test, an error or a wrong result, also when the fix looks obvious. Not for something that works as meant and has to change.
---

# Debug

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

No fix before the cause is proven. The user sees that: the block of step 3 stands in a message no later than the first edit of code or test (a trial file may come earlier). Every changed line follows from it.

## 1. Reproduce

Find one command that shows this fault, not one that looks like it, and run it before you form an opinion. Make it small: one test file or one call. Keep secrets out of what you show.

- **Red CI job.** Read the cause of the job first ("Red CI" in the repo file), never a whole log. Then run that one check here on the same commit. Green here? The difference is the lead: versions, `main` brought in, order, time, a clean checkout.
- **Wavering test.** Repeat it until it fails and write down how often: 3 of 200. Raise that number with load, order or a fixed clock. A retry, a longer wait or a skip hides the fault and is no fix.
- **Wrong result.** Write down what came out, what should have come out and where that is laid down (spec, test, docs). Laid down nowhere: that is a decision, ask it.
- **It does not show.** Then fix nothing: report what you tried and what you need.

## 2. Narrow down

- What changed: your own uncommitted work, then `git log --oneline -10 -- <file>`. Something alike that does work: what differs?
- One guess at a time. Say what you will see when it is true, in a place you have not looked at yet; then look.
- Follow the wrong value back to the place where it first is wrong. Cut the input down until every part that is left is needed.

## 3. Name the cause

Send this block as a message, filled in, in the same response as the first edit at the latest. A summary afterwards does not count: it can no longer stop a wrong fix.

```text
Fault: <what goes wrong, and the command that shows it>
Cause: <file:line, and step by step why that gives this fault>
Evidence: <the output that proves it, and what you ruled out>
```

A step that is only "somehow" or "probably" is a gap: back to step 2.

## 4. Test, then fix

- First a test that fails on the old code because of this cause; run it and see it fail. A test that is already red for this cause counts. No place for one: say why.
- A red test does not say which side is wrong. The spec, or the commit that changed the behaviour, does.
- Fix it where the value first goes wrong, not where it shows: a fault in something shared is fixed there, so every user of it is helped. Change nothing else, and name other places with the same mistake.
- Then run the command of step 1, the new test and the tests of the files you changed. For a wavering test: at least three times as many runs as it took to fail.
- Remove your own prints and trial files. The commit message names the cause.

## When a fix fails

Undo it, say which evidence proves the cause wrong, and go back to step 2. After two failed fixes stop, as "Stop rules" in the repo file says, with the exceptions there. Report what you tried, what each attempt showed, and the one decision you need.

## Sources

`supermatt`, `mattpocock-skills`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
