# Extra readers and questions in a review

For the main session. Points 1 to 5, the readers, are for ultra; point 6, the questions, holds on every route. The reviewer gives the only verdict; everything else here feeds it.

1. **Start.** Before the reviewer, start two readers together, each with agent type `Explore` and model `opus`. Hand over: the path of its brief, the base and the head commit, and the path of the spec.
   The briefs are `.claude/review/swallowed-errors.md` and `.claude/review/hollow-tests.md`.
2. **Whole reports.** Give both reports whole to the reviewer, also when nothing was found. They are research, no review.
3. **Only docs, or words only.** When every file in the diff is `.md` there are no readers; the handover to the reviewer says so. The same for `words only`, below. Any other diff has both: code without a test file can still make an old test untrue.
4. **A failed reader.** A reader that stops or gives no report is not started again: the reviewer covers its question. It also covers what a reader says it did not check.
5. **After a fix.** A reader runs again only when the fix touches a file that was not in the diff, and then on the fix alone.
6. **A question.** Answer every question of the reviewer with evidence, in the PR. The answer to a question that blocks goes back to the reviewer, also without a change in the code; the reviewer calls it settled or not.
   While one is open the review is no approval. An answer that shows a defect makes it a finding with its own weight. Not settled after a second answer: put it to the owner, with the other open findings in one question.

## Words only

An ultra change is `words only` when the whole diff changes nothing but:

- the words of a message, comment or description that already stands there and that no code reads: no condition, pattern, parser or other script depends on them, and a message does not send the reader another way than before; or
- one number or version that already stands there, when no check, limit or right gets looser by it; and
- with it: new tests, existing assertions that only follow the new words or number, the changelog, the spec of this change, and docs that change no other rule or instruction.

It is not when anything else changes: a condition, a pattern, a list of what is allowed or refused, an order, a setting, a step that comes or goes, a rule or instruction for people or agents, a test that is removed, skipped or loosened, or anything about login, rights, data isolation, money or a dependency.

Then there is no separate tester and there are no extra readers: the builder writes the failing test first, as on full. The spec and its review, the reviewer, the skill `security-review` and the landing by the owner stay.
The main session writes `words only` in the reason of the route line, and the handover to the builder and to the reviewer says so. The reviewer checks it on the real diff; in doubt, or when a later commit goes beyond it, the tester's part and both readers still come before the approval.

## Sources

Ideas only, no text: pr-review-toolkit 1.0.1 (Anthropic, Apache-2.0, commit unknown) and supermatt 0.22.0 (MIT; its adversarial part comes from `ce-code-review` by Every, MIT).
