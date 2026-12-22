# 45: Housekeeping

**What to build:** small loose ends that mislead a reader or cost the owner one click. Separate small PRs.

**Blocked by:** None

**Lands:** the owner (owner paths and GitHub settings)

**Status:** ready-for-agent; what follows "owner:" is a click

**Source:** review of 22 December 2026; D41; dashboard #710

- [ ] `LICENSE` (MIT, D41); the roadmap line that still says proprietary goes. **Owner decides** whether an app made from
      the starter gets the file too
- [ ] `SECURITY.md` that points to GitHub's private vulnerability reporting; owner: switch that on, and Dependabot alerts
- [ ] `START-NIEUWE-APP.md` and `docs/nieuwe-app.md` open with one line: no real app before stage F2 is done
- [ ] Roadmap: the line that lets stage D remove the conversion tooling (now stage H, D4); ST-09 waits for stage F instead
      of the English conversion, and its protocol uses `kit:update`; the known gaps of the role gate become input for P9
- [ ] `dbmate`: one version in `mise.toml` and `compose.yaml`, one Renovate group and an equality test
- [ ] #710: land the grouped minor updates before 28; nodemailer 11 apart, with `test:db`; betterleaks 2 only after a
      planted secret is still refused. TypeScript 7 and Postgres 18 wait
- [ ] Issues: #1557 closes as solved (`.claude/agents/developer.md`); #1286 gets one clause in `opleveren` or the owner
      closes it; owner: close #1120 as not planned, because its proposal would let a cancelled run pass a required check
