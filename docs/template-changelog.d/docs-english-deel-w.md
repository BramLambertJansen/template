---
soort: gewijzigd
---

- `pnpm app:init` writes the English origin sentence `Built on [<repo>](https://github.com/<repo>).` as line 3 of the
  app's `README.md`, instead of the Dutch one (spec english-conversion-docs, deel W; `scripts/kit/app-init.mjs`). An
  existing app keeps its README line; nothing reads it back.
