# 45: Housekeeping

**What to build:** small loose ends that mislead a reader or cost the owner one click. Separate small PRs.

**Blocked by:** None

**Lands:** the owner (owner paths and GitHub settings)

**Status:** done

**Source:** review of 22 December 2026; D41; dashboard #710

- [x] `LICENSE` (MIT, D41), and the roadmap line that said proprietary is gone (#1744). Owner decision, 25 December 2026: the licence covers
      the template, not an app. `app:init` removes the file and the starter does not ship it
- [x] `SECURITY.md` that points to GitHub's private vulnerability reporting: the file is there (#1744); the reporting and Dependabot alerts are on (25 December 2026)
- [x] `START-NIEUWE-APP.md` and `docs/nieuwe-app.md` open with one line: no real app before F1, F2 and the trial build (42) are done (#1744)
- [x] Roadmap: the conversion tooling stays until stage H (D4); ST-09 waits for F1, F2 and the trial build (42) instead of the English conversion; the Now item no longer names a
      measurement round (D52). The ST-09 protocol moves to `kit:update` in ticket 59, because that command does not exist yet
- [x] Roadmap: the known gaps of the role gate are input for P9
- [x] `dbmate`: one version in `mise.toml` and `compose.yaml`, one Renovate group and an equality test (#1744). Renovate cannot move the image itself, because ghcr.io gives no release
      date: that stays a step by hand
- [x] #710: land the grouped minor updates: #1792 (25 December), #1870 and #1871 (28 December). What Renovate opens after that is ordinary upkeep, no part
      of this ticket. A new major of TypeScript or Postgres waits; its box in #710 brings it back
- [x] Nodemailer 11.1.0, in its own PR with `test:db`: no change in our code
- [x] Betterleaks 2.0.3, with the new flags, config and hook in template and starter (spec `ci-bewijs`, AC-4 and AC-11 to AC-18; `test/rails/ci-scan.test.ts`,
      `test/rails/scan-hook.test.ts`)
- [x] Issues: #1557 is closed. #1286 needs no clause any more: the check it ran into, `scripts/kit/leerpunt-bewijs.mjs`, is gone;
      the owner removed it. #1120:
      no safe form found. `if: always()` stays, because GitHub counts a skipped required check as passed; the skill `deliver` now says to leave red on another commit than the head alone (deliver/AC-28)

## Tried beforehand (25 December 2026)

Tried outside the repository, against the version that was pinned then. What was tried for Betterleaks 2 is in the spec `ci-bewijs`.

**Nodemailer 11.1.0** needs no change in `src/core/api/mail/smtp.ts`: it compiles, and against a small local SMTP server it accepted and
refused the same recipients and senders as 10.6.7 (plus sign, apostrophe, capitals, `no-reply@localhost`, an IP address as host, two
addresses in one field), and it still refuses a server without TLS under `requireTLS`. Its breaking change is about malformed addresses, which `z.email()` already
refuses. On 29 December 2026 again against 10.6.9, the version it replaces: 20,000 generated addresses that `z.email()` accepts gave the same
envelope in both. `test:db` runs in the CI of the PR with the update.
