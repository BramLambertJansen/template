---
kind: changed
---

- The skill `deliver`, for template and app, leaves a red check on another commit than the head of the PR alone: no log, no fix, wait for the checks of the head. A run that a newer push
  cancelled can report `failure`, and an agent then looked for a cause that was not there (deliver/AC-28, lesson #1120).
