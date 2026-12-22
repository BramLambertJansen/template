---
soort: gewijzigd
---

- `pnpm pr:log <nr>` shows per red CI job the cause with its `file:line` when every red tool is recognised completely;
  otherwise it keeps the lines around each error (`scripts/kit/ci-cause.mjs`, spec ci-log point 10).
- `pnpm pr:verify <nr> --watch` prints only the checks that change state and one `Result:` line
  (`scripts/kit/pr-verify.mjs`, spec ci-bewijs/AC-9 and AC-10). Without `--watch` the output is unchanged.
