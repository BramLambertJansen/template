---
soort: documentatie
---

- The setup of an app says how to take Renovate out of silent mode. In that mode it runs but makes no PR and no issue, so a new
  kit release goes unnoticed (`starter/docs/landing-boundary.md`, `docs/nieuwe-app.md`).

### Bij een update

- Look once at `https://developer.mend.io/github/<owner>/<repo>`. If it shows **Silent** behind Dependency Updates, follow step 6 of
  "Setup" in `docs/landing-boundary.md`: until then Renovate reports no kit release.
