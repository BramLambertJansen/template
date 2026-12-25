# 45: Housekeeping

**What to build:** small loose ends that mislead a reader or cost the owner one click. Separate small PRs.

**Blocked by:** None

**Lands:** the owner (owner paths and GitHub settings)

**Status:** part done (#1744: `LICENSE`, `SECURITY.md`, the start line, `dbmate`); the rest ready-for-agent; what follows "owner:" is a click

**Source:** review of 22 December 2026; D41; dashboard #710

- [x] `LICENSE` (MIT, D41), and the roadmap line that said proprietary is gone (#1744). Owner decision, 25 December 2026: the licence covers
      the template, not an app. `app:init` removes the file and the starter does not ship it
- [ ] `SECURITY.md` that points to GitHub's private vulnerability reporting: the file is there (#1744); owner: switch that on, before #1744 lands, and Dependabot alerts
- [x] `START-NIEUWE-APP.md` and `docs/nieuwe-app.md` open with one line: no real app before F1, F2 and the trial build (42) are done (#1744)
- [x] Roadmap: the conversion tooling stays until stage H (D4); ST-09 waits for F1, F2 and the trial build (42) instead of the English conversion; the Now item no longer names a
      measurement round (D52). The ST-09 protocol moves to `kit:update` in ticket 59, because that command does not exist yet
- [ ] Roadmap: the known gaps of the role gate become input for P9. Waits for #1755 and #1756, which change the same item
- [x] `dbmate`: one version in `mise.toml` and `compose.yaml`, one Renovate group and an equality test (#1744). Renovate cannot move the image itself, because ghcr.io gives no release
      date: that stays a step by hand
- [ ] #710: land the grouped minor updates; nodemailer 11 apart, with `test:db`; betterleaks 2 only together with
      the changes under "Betterleaks 2" below. TypeScript 7 and Postgres 18 wait
- [ ] Issues: #1557 is closed. #1286 needs no clause any more: the check it ran into, `scripts/kit/leerpunt-bewijs.mjs`, is gone (`test/rails/leerpunt-bewijs-weg.test.ts`);
      owner: close it as outdated. #1120
      stays open: look for a form that tells a cancelled run on an old SHA apart without letting it pass a required check

## Tried beforehand (25 December 2026)

Both majors were tried outside the repository, against the version that is pinned now.

**Nodemailer 11.1.0** needs no change in `src/core/api/mail/smtp.ts`: it compiles, and against a small local SMTP server it accepted and
refused the same recipients and senders as 10.6.7 (plus sign, apostrophe, capitals, `no-reply@localhost`, an IP address as host, two
addresses in one field), and it still refuses a server without TLS under `requireTLS`. Its breaking change is about malformed addresses, which `z.email()` already
refuses. Not run: `test:db`.

**Betterleaks 2.0.3** is not a pin bump. It refuses the current command and the current config, so with only the pin every commit and the required check
`secrets` are red (nothing gets through unseen). At least these changes belong in one PR, on the route for a safeguard:

| Where | Now | Version 2 |
| --- | --- | --- |
| `lefthook.yml`, `starter/lefthook.yml` | `betterleaks git --pre-commit --staged` | `git diff --cached --no-ext-diff --no-textconv --no-color --src-prefix=a/ --dst-prefix=b/`, piped into `betterleaks stdin --git-diff`, with `pipefail` |
| `ci.yml`, `starter/github/workflows/ci.yml` | `--log-opts "origin/main..HEAD"` and `--log-opts "HEAD"` | `--revision origin/main..HEAD` and `--revision HEAD` |
| all four | `--ignore-gitleaks-allow` | `--no-allow-signatures` |
| `scripts/kit/betterleaks.toml` | `[[allowlists]]` with `regexTarget = "match"` | a global `filter` with `matchesAny(finding.match, [...])` and the same two patterns; its comment on line 3 names the old flag |
| `docs/template/specs/ci-bewijs.md`, `test/rails/ci-scan.test.ts` | ask for `--log-opts` on every line and `--ignore-gitleaks-allow` | ask for the new flags |
| `.kit/floor.json`, `test/scripts/fixtures/english-conversion/strings/o.json` | hold the title of the AC-4 test | the new title, with a `Floor-drop:` line in the PR |
| `mise.toml` | the pin 1.10.1 | the new pin |

With those changes version 2 refused the same planted secrets as 1.10.1 (a GitHub token, one behind an inline `betterleaks:allow`, and a password), staged and in a commit range, also after a
later commit removed them. It let the local demo values through, found nothing in the history of `main`, and ended red on a range that does not exist. The staged form ran in bash, not through lefthook; a plain `sh` such as dash can refuse `set -o pipefail`, so the hook has to call bash itself. Version 1 still gets maintenance
releases, so this can wait.
