---
name: tdd
description: Write a test that fails for the right reason, before the code. Load it before you write or change a test, and before you build or fix behavior in code. Not for a question, docs or a change without behavior.
---

# Tests first

Read [`.claude/repo.md`](../../repo.md), the repo file, first, together with your other first reads: it says what holds in this repository.

A test earns its place when a real fault turns it red. "Tests" in the repo file says who writes them, where they stand, how you run one and when an existing one may change.

## Before you write it

- **Name the break**: one sentence, "red when …", with a fault someone could make in the code. If only a deliberate choice (a constant, a wording) turns it red, test the behavior that depends on that choice. No break: no test.
- **Cheapest level that still shows that fault**: a plain function, then a route or query on the real database, then the browser. One fault, one level; higher up only what lower down cannot show.
- A bug whose cause you do not know: find the cause first. Then the test reproduces it.

## What the test holds

- **From outside**: call it as its user does and check what that user gets. A stand-in only in a unit test and only for what lies outside the app, never for the thing you test.
- **Expected value by hand**: a literal, a worked example or the spec, never calculated by the code under test or its helpers. No empty or trivial assertion.
- **A refusal**: the input is wrong in one way only, and beside it the nearest right input is accepted. Check the exact error. A text that is too long and also malformed proves nothing about the length.
- **Nothing there** (zero rows, gone, no message): the same observer, with the same rights, saw it before. Someone who may see nothing always counts zero. Limit it to the object of that criterion, and lay every absence assertion beside the other tests over the same data; report a contradiction in the spec, do not choose.
- **The setup** shows that it worked, and takes the shortest way: build a value with its own helper, not through a route with rules of its own.
- **No reading of source text to prove behavior**: run it and look at the effect. Only a claim about the code itself ("imports no network module") reads code: through the syntax tree, with a sample of each form it must catch.
- **A safety rule in a text for agents** (what they may not do, when they stop): test what it says, not one word of it. Turn it around ("never" becomes "always") and see the test go red.
- **"Every X"**: count X a second time in another way, by hand or with another reader, and freeze that list. Each item is found by itself, not as part of another.
- **Two lists compared**: one case each for something added, something removed and a changed order.

## See it fail

1. Building it yourself: one test, its code, then the next. Writing tests for someone else's build: all of them first. Run only the tests that belong to the change.
2. Red counts when the assertion on the named break fails. An import, a type, a typo or a failed setup is not red: repair the test and run again. Missing code first gets an empty form with the right names and types; if you may write only tests, ask for that form.
3. Green at once: the behavior exists already, or the test sees nothing. Break the code on purpose, see red, put it back; if you may write only tests, leave the code alone and report that it was green at once.
4. Then write just enough code to make it green. Never bend the test to the code.
5. Built it yourself: when all is green, break every condition, limit and refusal in your code, one at a time, also those nobody asked for. Turn it around or take it out; of a list each item, of a pattern each part and what ties it to the start or end. A test must fail on its assertion; a break that does not compile proves nothing. Nothing turns red: write the missing test. No input can show it: report it, and take it out only when it protects nothing. A guard that keeps files outside the worktree from being deleted or overwritten: only in the cage (`scripts/kit/kooi.mjs`). Put the code back with an edit, never with git, which drops your other work too, and see all green again.

A test you cannot run here: say so, and name the line that will fail and why. Never report it as seen red.

## Report

Per test: the break, the message it failed with, and the result now. Built it yourself: also how many breaks you made in step 5, which stayed green at first and which you could not show. "Not run" is an answer; silence is not.

## Sources

`supermatt`, `superpowers`. Licences: `plugins/THIRD-PARTY-NOTICES.md`.
