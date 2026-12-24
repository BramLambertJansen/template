# 45: Housekeeping

**What to build:** small loose ends that mislead a reader or cost the owner one click. Separate small PRs.

**Blocked by:** None

**Lands:** the owner (owner paths and GitHub settings)

**Status:** part done (#1744: the files `LICENSE` and `SECURITY.md`, the line in `START-NIEUWE-APP.md`, `dbmate`); the rest ready-for-agent; what follows "owner:" is a click

**Source:** review of 22 December 2026; D41; dashboard #710

- [ ] `LICENSE` (MIT, D41); the file is there (#1744); the roadmap line that still says proprietary goes, after #1741. **Owner decides** whether an app made from
      the starter gets the file too
- [ ] `SECURITY.md` that points to GitHub's private vulnerability reporting: the file is there (#1744); owner: switch that on, before #1744 lands, and Dependabot alerts
- [ ] `START-NIEUWE-APP.md` and `docs/nieuwe-app.md` open with one line: no real app before F1 and F2 are done (the first is there with #1744, the second waits for #1735)
- [ ] Roadmap: the line that lets stage D remove the conversion tooling (now stage H, D4); ST-09 waits for F1 and F2 instead
      of the English conversion, and its protocol uses `kit:update`; the Now item no longer names a measurement round (D52; done with that decision); the known gaps of the role gate become input for P9
- [x] `dbmate`: one version in `mise.toml` and `compose.yaml`, one Renovate group and an equality test (#1744). Renovate cannot move the image itself, because ghcr.io gives no release
      date: that stays a step by hand
- [ ] #710: land the grouped minor updates; nodemailer 11 apart, with `test:db`; betterleaks 2 only after a
      planted secret is still refused. TypeScript 7 and Postgres 18 wait
- [ ] Issues: #1557 closes as solved (`.claude/agents/developer.md`); #1286 gets one clause in `opleveren`. #1120
      stays open: look for a form that tells a cancelled run on an old SHA apart without letting it pass a required check
