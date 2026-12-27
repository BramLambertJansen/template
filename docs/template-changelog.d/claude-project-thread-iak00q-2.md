---
kind: added
---

- App code that works around a problem of the kit carries `kit-lesson: #<nr>`, or `kit-lesson: to-file` while the kit has no lesson for it (spec `kit-lesson-marker`). `pnpm lint` of the app refuses any other form and names the file and the line, so that a later update can list the workarounds that may go. A workaround without a marker is not seen.
