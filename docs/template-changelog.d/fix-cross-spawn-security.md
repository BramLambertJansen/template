---
soort: opgelost
---

- `cross-spawn` (via ESLint) van 7.0.6 naar 7.1.2 voor GHSA-ghv9-86vm-4v8m (kritiek, opgelost vanaf 7.1.0). Omdat 7.1.2
  jonger is dan 7 dagen, staat de exacte versie met reden in `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` (R-SEC-06);
  die uitzondering gaat weg zodra de versie ouder is dan 7 dagen.

### Bij een update

- Neem `pnpm-lock.yaml` en `pnpm-workspace.yaml` over en draai `pnpm install --frozen-lockfile`.
