---
kind: added
---

- An app and a kit release can no longer pick the same database name or migration version by accident: `check:migrations` refuses, in an added migration of an app, a name that starts with `kit_`, a name the kit already has (`scripts/kit/kit-names.json`) and a version that ends in 60 to 99; an added migration of the kit needs `kit_` names (or listed ones) and such a version. A migration that is already on `main` is not judged, and one that a kit release or the template brings unchanged is exempt (spec `kit-names`).
