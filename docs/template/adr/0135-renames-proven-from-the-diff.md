# 0135 — Renames of identifiers are proven from the diff

Status: accepted

Revised: 2026-12-30: by [0116](0116-english-as-repository-language.md), phase 9: the renames are done, so check A5, `check:invariance`, the rename map and their tests are gone. Point 4 stays (owner, spec `english-conversion-contract`, rule 4)

Thresholds: A3 (check A5 accepts renames that no list names, also of properties) and A4 (changes [0116](0116-english-as-repository-language.md): criteria A and C for identifiers). Elaboration: spec `english-conversion-identifiers` (deleted since, R-CI-06).

## Context

Phase 7 of the translation renames about 2,100 Dutch names in 831 code files. Under 0116 an identifier rename is proven by "an equal AST after the rename map". The map wants one entry per name per file, so about 8,000 entries, kept by hand or by a
tool, for a file that phase 9 removes. It also cannot describe a property, so the check refuses those.

The map proves that the diff does what the map says. It does not prove that the map is right: whoever makes the rename also writes the map.

## Decision

1. **Check A5 reads the renames from the diff.** In a `rename` commit a file may change only in its names: the old text with those names replaced, and formatted, equals the new text. Each variable, type and import with a declaration in the file still points to the same
   declaration. Identifiers get no entries in the rename map.
2. **A property may change**, but within a file one old name gets one new name and two old names never get the same one, so a swap is red. Across files A5 lets TypeScript read the code before and after: a changed import or property must still mean the same declaration. Typecheck, which also reads the `.mjs` files, proves that all files agree on a property that a type requires. It misses an
   optional property that arrives through a spread, a name read as text and untyped data: for those the rename tool prints a list, and the PR decides each place.
3. **App-facing names change without an alias**, with the old and new names in the changelog. The old name fails the typecheck of an app, except an optional field that arrives through a spread; the changelog names those apart.
4. **`check:language` also judges names**: a new Dutch name is red on a pull request, by the rules of [0132](0132-one-check-on-new-dutch.md).
5. **Withdrawn, with their text after `Was:`:** english-conversion-identifiers AC-1, AC-4, AC-5 and AC-10.

The rename map stays for the other kinds of names (files, scripts, labels) in phase 8.

## Alternatives

- **Keep the map, written by the tool:** the same trust in the tool, with thousands of lines to review and to merge.
- **Trust typecheck and the tests alone:** a changed string or a name caught by another declaration of the same type passes both.
- **Aliases until phase 9:** a second change for every app; the lint rule on deprecated names makes the app change at once anyway.

## Consequences

- The reviewer reads a list of names and the places read as text, not a map.
- Accepted risk: a name read as text that is on the list but judged wrongly, and has no test, breaks unseen. In the parts with app code, the role gate or the gate scripts a tester adds the missing test first.
- Accepted risk: an app that uses old names has a red typecheck after its update until it takes the new ones.
