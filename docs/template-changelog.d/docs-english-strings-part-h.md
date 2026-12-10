---
soort: gewijzigd
---

- The output of the kit scripts from `scripts/kit/ac-dekking.mjs` to `scripts/kit/conflictmarkers.mjs` is English
  (spec english-conversion-strings, part H): check messages of `check-docs`, `check:migrations`, `check:secdef`,
  `check:roadmap`, `check-core`, `check:catalogus`, `check:schillen`, `bijhalen.mjs`, `check-toolchain.mjs` and the
  others. Parsed words, config keys, script and flag names stay as they are until phase 8.
- `pnpm app:init` writes the `docs/app.md` skeleton with English headings ("What the app is", "Provider and host",
  "Roles", "Terms", "Own commands and pitfalls") and the `CHANGELOG.md` line `- Started from template v<version> (<sha>).`
  An existing app keeps its own `docs/app.md`.
- `.github/CODEOWNERS` has an English header. When updating: regenerate it with
  `node scripts/kit/codeowners.mjs --schrijf` if the merge conflicts on it.
- A violation key that carries its message (`docs:paden:<glob>:<message>`, `docs:gates-app:<message>`,
  `docs:app-md:<message>`) changes with the text. When updating: an app that kept such a key in `.kit/baseline.json`
  fixes the violation instead of carrying the old key.
