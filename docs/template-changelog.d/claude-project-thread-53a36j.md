---
kind: changed
---

- The starter manifest says of every shipped file whose it is in an app: the kit's, the app's, merged or generated. A file
  without a class, or with two, stops the assembly (`.kit/starter.json`, `scripts/kit/starter-assemble.mjs`,
  `test/scripts/starter-classes.test.ts`).
- The workflows of the starter get their action pins and the mise version from the template's own workflows when the starter
  is assembled (#1609; `scripts/kit/starter-versions.mjs`).
