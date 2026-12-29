---
soort: documentatie
---

- The setup of an app says how to take Renovate out of silent mode. In that mode it runs but makes no PR and no issue, so a new
  kit release goes unnoticed (`starter/docs/landing-boundary.md`, `docs/nieuwe-app.md`).

### Bij een update

- Open `https://developer.mend.io/github/<owner>/<repo>` once. Whatever the page shows, turn **Silent mode** off and
  **Automated PRs** on under Settings, save, and start a run under **Actions**. The issue "Dependency Dashboard" then appears in the
  repository; if not, see step 6 of "Setup" in `docs/landing-boundary.md`.
