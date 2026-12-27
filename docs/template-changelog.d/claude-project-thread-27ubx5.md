---
kind: changed
---

- The role gate reads each command also with a reader that follows quotes, substitutions, here-documents and comments nested in each other as bash does
  (`rails/hooks/lib/shell-exact.mjs`, spec `gate-launchers`). It refuses a text that it cannot follow for sure, for every role, and names the reason
  and a route; `docs/operations/gate-limits.md` has the two forms that daily work can meet.
