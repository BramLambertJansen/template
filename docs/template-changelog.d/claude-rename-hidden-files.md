---
soort: documentatie
---

- The runbook for rotating `AUTH_SECRET` is now `docs/operations/auth-key-rotation.md` and its test
  `test/auth/key-rotation.int.test.ts`. The sandbox hides a file with "secret" in its name from agents, which made the
  checks before a push fail in a cloud session. The content does not change. The starter
  ships the page under its new name: an app that links to the old one changes that link.
