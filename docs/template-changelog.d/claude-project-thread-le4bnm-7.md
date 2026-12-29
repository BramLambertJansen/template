---
soort: gewijzigd
---

- The guard of an app asks in three more cases: before a shell command writes to `.github`, `package.json` or
  `pnpm-lock.yaml`, as Edit already did; before `npx`, `pnpx` or `mise exec` can fetch a package that the app does not
  have; and before a command under `find -execdir` writes. A running app gets this with its next update of the kit (spec
  `guard-asks-like-edit`).
