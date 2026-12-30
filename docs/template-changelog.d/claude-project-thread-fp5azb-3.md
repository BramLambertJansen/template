---
kind: added
---

- An app keeps its style in one style book, `docs/design/style-book.md`, with recipes in `docs/design/_style-recipes.md`
  (spec `docs/template/specs/style-book.md`, `scripts/kit/style-book.mjs`). `pnpm check:catalog` asks a row with its
  reasons for each own component in `src/web/ui`, and now refuses an own component without a good `@purpose` line. This
  replaces the sentence "Until then `pnpm check:catalog` stays green and names it" of the note on the component search.
  The owner lands every change of the style book: `pnpm pr:merge` refuses it.

### When updating

- The update adds the style book. In the PR of the update, give each own component in `src/web/ui` its
  `/** @purpose <what it is for> */` line and its row under "Own components"; `pnpm check:catalog` names them.
- Add `/docs/design/style-book.md` with your handle to your own `.github/CODEOWNERS`.
- An app that already has another file at `docs/design/style-book.md` moves it first.
