---
soort: gewijzigd
---

- The guard of an app asks less. Harmless commands now pass: version checks, `cut`, `sort`, `uniq`, `tr`,
  `pnpm new:resource`, `pnpm test:unit <path>` and `prettier --write` on files that may be edited without a question. The
  `tester` may check its own files with `pnpm typecheck`, `eslint` and `prettier --check`. A known wrong form is refused
  with the right one in the text, so an agent goes on by itself: `pnpm --dir` with its own folder, `sed -i`, `perl -pi`,
  Python with its script in the command, and `for`, `while` and `until` loops. A running app gets this with its next
  update of the kit (spec `guard-fewer-questions`).
