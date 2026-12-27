---
kind: added
---

- `scripts/bootstrap.sh` of an app from the starter checks the minimum Claude Code version: with an older or unreadable version it prints a ✗ line with the minimum and stops with exit 1, before it trusts or installs anything. Without `claude` on the path it goes on.

### When updating

- A clone that was already set up is not checked by itself: run `scripts/bootstrap.sh` again, or update Claude Code to 2.1.314 or newer.
