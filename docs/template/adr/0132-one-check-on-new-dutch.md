# 0132 — One check on new Dutch replaces the part tests of the translation

Status: accepted

Revised: 2026-12-30: by [0116](0116-english-as-repository-language.md), phase 9: point 2 and the risk of a swap: every new Dutch text or name is red, also an edit within a Dutch text; a departed text pays only for its own move. `--all` lists what is left in the tree. Point 4 lapses with `check:invariance` (owner, spec `english-conversion-contract`, rule 3)

Thresholds: A3 (a standing check on all docs and most code goes, a new one comes) and A4 (changes [0116](0116-english-as-repository-language.md): criteria A and D, phases 6 and 7, and the accepted risk).
Decision of the owner, 27 December 2026: four old pieces go before the translation continues, "one check that stops new Dutch comes in their place", and what still protects something moves first (ticket 25). Elaboration: [spec](../specs/english-part-tests-retired.md).

## Context

Each finished part of the translation has a test that compares its files with a frozen list: 64 part tests, the test of the rulebook, a test of the shared helper and about 71,600 lines of fixtures. They proved the translation of their part, and that
proof is given. What they still do is stop a change that touches a listed text: 67 of the 253 PRs merged since 20 December 2026 had to edit one of these files. On the parts that nobody has translated yet they say nothing.

`check:language` was to be the lasting guard (0116, criterion D). It counts per directory, runs only by hand, and a removed Dutch text hides a new one elsewhere in the same directory.

## Decision

1. **The part tests, their helpers and their fixtures go**, with the test of the rulebook and its lists of allowed Dutch. No list of allowed Dutch texts comes back.
2. **`check:language` becomes a fast gate of the template.** It judges what a change adds, per file: a Dutch text that is new and has not moved is red on a pull request when the file gained more of them than it lost. An edit within an existing Dutch text stays
   allowed (R-CODE-10). This replaces the count per directory of criterion D; the end state of 0 in phase 9 stays.
3. **Dutch that has to stay is named, not listed:** a line `Dutch-kept: <reason>` in the PR body. The line makes it visible to the reviewer and the owner; it is no consent.
4. **The parts still to do get no part test:** strings B, C, F and U, all of phase 7, and `.env.example`. Their proof is `check:invariance` on the range of the PR, the new check and the reviewer. The other decisions in the specs of those parts keep binding.
5. **Behaviour that only a part test guarded moves first**, to a test named after what it guards. The spec lists each case.
6. **These ACs are withdrawn**, with their text after `Was:`, because every test they name goes, will never be written, or tests a rule that this ADR replaces:
   - english-conversion-comments: AC-7 to AC-16, AC-18 to AC-27 and AC-30;
   - english-conversion-docs: AC-4 to AC-10, AC-12, AC-13, AC-18 and AC-20;
   - english-conversion-strings: AC-7 to AC-34;
   - english-conversion-rulebook: AC-10, AC-11, AC-13, AC-15, AC-17, AC-19 and AC-20;
   - english-conversion-identifiers: AC-9 and AC-11 to AC-31;
   - english-conversion-tools: AC-8, AC-24 and AC-25;
   - schaduwmodus-weg: AC-9;
   - push-gate-by-path: AC-2, AC-3, AC-5, AC-6, AC-11, AC-12, AC-15, AC-18 and AC-23.

   An AC that also names a test that stays is rewritten to what that test proves.

## Alternatives

- **Keep the part tests until phase 9:** every PR that touches a listed text keeps paying, and phase 7 would edit nearly all of them.
- **Red on every changed Dutch text:** forces a translation into each small fix, against R-CODE-10.
- **Keep the count per directory and make it a gate:** a deletion hides an addition, and the message names no line.
- **A list of allowed exceptions in the repository:** the maintenance that this decision removes.

## Consequences

- Replayed on the same 253 PRs, 20 would have needed the line or a translation, against 67 that edited a fixture (counted before test names in templates were read). Some of the 20 were real misses, such as Dutch test names.
- Accepted risk: the check trusts the language detector. A string of at most two words, a string in a test file and a file name are not judged, as before; the reviewer reads those. A test name counts, also in a template.
- Accepted risk: a file can swap one Dutch text for another without a finding. The number of Dutch texts cannot grow that way.
- Accepted risk: an untranslated text that comes back into a finished doc is stopped only in the PR that adds it, no longer by a standing test.
- The pre-push loses the two rules that chose part tests by path.
