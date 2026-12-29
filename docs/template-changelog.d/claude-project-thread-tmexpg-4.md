---
soort: opgelost
---

- Setting a password with a reset or invitation token that holds a NUL character now answers 400 `INVALID_TOKEN`, like any other wrong token, instead of 500
  (spec `eigen-account`, AC-57). Nothing leaked or changed before; an app changes nothing.
