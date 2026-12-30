---
kind: changed
---

- The skill `debug` answers with a short block when users of a running app are hurt by a fault now, and waits: first what limits the harm at the host, then the log to save.
  It looks for the cause after that, or at once when nobody is there to answer (spec `skill-additions`, AC-1).
