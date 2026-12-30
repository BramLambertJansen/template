---
kind: changed
---

- The skill `deliver` asks one line in every PR text: what the change can hit when it goes wrong, how to undo it and what stays behind after a revert (spec `deliver`, AC-29).
- The skill `debug` also covers something slow, and says what comes first when users of a running app are hurt by a fault now: limit the harm and keep the evidence, as
  `docs/operations/incidents.md` says. The person who operates the app takes that step (spec `skill-additions`).
