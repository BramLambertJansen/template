---
kind: added
---

- An app made from the starter has the required check `check:kit` (spec `check-kit`): it compares the PR, combined with `main`, with the kit release that `.kit/owned.json` names. Red: an edited, missing or extra kit file, an own configuration file of mise such as `mise.local.toml`, an edited birth card, an older release, or a release whose content changed. The message names each file and what to do. Merged files such as `package.json` are not compared yet. A repository made before the first release with a birth card does not get this check.
