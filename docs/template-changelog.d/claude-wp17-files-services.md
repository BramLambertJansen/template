---
soort: gewijzigd
---

- `runServer` geeft de bestandsservice uit `files` mee aan `createServices(auth, { files })`; `buildApp({ files })` vervangt
  `services.files` niet meer en geeft alleen grenzen en de dev-route (`src/core/api/server/compose.ts`, `src/api/services.ts`,
  `src/api/app.ts`, spec `create-server`, AC-12, AC-13).

### Bij een update

- Een app met een eigen `createServices` neemt het tweede argument `deps: { readonly files?: FileService }` over en zet
  `deps.files` in `services.files`. Negeert ze `deps`, dan geeft elke bestandsroute `STORAGE_UNAVAILABLE`, want `buildApp`
  vervangt `services.files` niet meer. Een app met de oude parameter `files: FileService` faalt op de typecheck.
