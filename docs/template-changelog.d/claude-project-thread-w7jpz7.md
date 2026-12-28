---
kind: changed
---

- `pnpm check:language` is a fast gate of the template: it names each changed file that gained Dutch texts against the merge-base and fails a pull request without a `Dutch-kept:` line in the body; the count per directory is now `pnpm check:language --count`. The tests that compared translated files with frozen lists are removed (spec `docs/template/specs/english-part-tests-retired.md`, ADR 0132).

### When updating

- Nothing to do: the check reports nothing in an app.
