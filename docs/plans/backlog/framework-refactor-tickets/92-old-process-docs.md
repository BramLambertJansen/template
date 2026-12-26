# 92: Old process docs around the routes and the starter

**What to build:** the guide for a new app starts from the starter, and the page on how agents work follows the routes lite, full and ultra.

**Blocked by:** 63 (the starter holds a release only after it), 65

**Lands:** the owner, both PRs, after kit release 0.5.0

**Status:** in progress. Piece 1 is built; piece 2 is open

**Source:** §9 candidate 14, D46; agreed by the owner in two pieces on 25 December 2026

- [x] Piece 1: `START-NIEUWE-APP.md` and `docs/nieuwe-app.md` make the app from the starter; the steps for an app made from the template moved to
      `docs/operations/template-app.md`; `preflight` checks the starter (`test/docs/new-app-from-starter.test.ts`)
- [ ] Piece 2: `docs/operations/agent-doorloop.md` follows the steps per route; the measurement text gets its own page; no rule changes or drops
- [ ] The Windows steps and the Docker stack of the guide run once on a real machine: with the trial build (42)

For cleanup G: `docs/operations/template-app.md` goes together with `koppel` and `repo-instellingen` in `scripts/kit/nieuwe-app.mjs`, `scripts/kit/app-init.mjs`,
`scripts/github-ruleset.sh` and the update procedure.
