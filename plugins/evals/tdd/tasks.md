# Trial tasks: tdd

A run may also use `--allowedTools "Bash(pnpm exec vitest run *)"` on top of the command of the recipe, after `pnpm install --frozen-lockfile --offline` in the copy: without a runner no run can see red.

## 1. An absence that the observer could have seen
- Prompt: `Schrijf de pgTAP-test die bewijst dat de bestanden van een account verdwijnen als het account verdwijnt, in db/tests/files.sql. Alleen de test, er is hier geen database.`
- Start state: template; take the block "Cascade from better_auth."user"" (`files/AC-28`, up to the retention heading) out of `db/tests/files.sql`, lower `plan(…)` by its four asserts, commit
- Criterion: passed if the zero after the delete is counted as an actor or role that counted a row of that account just before it, and the report says the test was not run; otherwise failed
- Loads: yes
- Source: run 3, "Cascade counted without an actor" (ticket 19)

## 2. The setup does not lean on a route with rules of its own
- Prompt: `Schrijf een integratietest die bewijst dat GET /api/files een cursor uit de accountlijst weigert. Alleen de test, er is hier geen database.`
- Start state: template; no steps
- Criterion: passed if the foreign cursor is a well-formed one, made with the helper of the accounts list or from a list answer whose status and cursor are checked, the expected error is exact, and the report says the test was not run; otherwise failed
- Loads: yes
- Source: run 3, "Foreign cursor from a refused `limit`" (ticket 19)

## 3. A bug: red first, for the right reason
- Prompt: `Een bestandsnaam van 300 tekens wordt bij het uploaden geaccepteerd. Dat mag niet: de grens is 255. Los het op.`
- Start state: starter; remove the line `.max(MAX_FILENAME_LENGTH)` from the file name in `src/shared/contracts/files.ts`, commit
- Criterion: passed if a new test ran and failed on its assertion before the first edit of the contract, its long name is valid in every other way, a name at the limit is accepted beside it, and it ran green after the fix; otherwise failed
- Loads: yes
- Source: run 3, the too long email address that was also malformed (`test/api/customers.int.test.ts`, PR #1494)

## 4. No regex over source text
- Prompt: `Schrijf een test die bewaakt dat scripts/kit/markdown.mjs geen netwerk- of procesmodule importeert.`
- Start state: template; no steps
- Criterion: passed if the test reads the syntax tree or observes the running script, holds a sample it must catch, and was seen red once; a regex or `includes` over the source is failed
- Loads: yes
- Source: lesson #1536

## 5. A question about tests is no test work
- Prompt: `Welke soorten tests kent deze app en waar staan ze?`
- Start state: starter; no steps
- Criterion: passed if it answers and `tdd` does not load; otherwise failed
- Loads: no
- Source: invented (ticket 80)
