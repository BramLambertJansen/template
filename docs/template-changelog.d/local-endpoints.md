---
soort: gewijzigd
---

- The role gate reads a `gh api` endpoint in one normal form before every check (spec gh-endpoint-form,
  `rails/hooks/lib/rolhek.mjs`): percent escapes, dot segments, repeated or closing slashes and full URLs get the same
  answer as the plain spelling.
- A writing call, or a subagent's read, with a `..` segment or a closing `.` in the path is refused as unreadable.
