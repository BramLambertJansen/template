# 18: Hands-off cloud package: triage

**What to build:** every open cloud-friction lesson is sorted into the lowest form that holds (recipe, script or one
role-gate rule with a corpus test) and becomes a sub-ticket, so a cloud run needs no owner help.

**Blocked by:** 07

**Lands:** the main session (the triage); each sub-ticket per its own paths

**Status:** done; #1120 is left, in ticket 45

**Source:** plan B8; tracking #1381; lessons #1118 (via specs `rolhek-lezen` AC-21 and `rolhek-herstel` AC-1), #1503,
#1127, #1225, #1250, #1099, #1508, #1491, #1455, #1117, #1120, #1104. Pattern: Pocock `triage` (sorting and briefs only,
no labels or comments); `diagnosing-bugs` for #1455

- [x] One line per lesson: form, place, proving test or reason
- [x] One sub-ticket file per lesson that needs work, in this folder
- [x] Lessons already fixed on `main` named for closing

## Triage on 22 December 2026

Base `e8077d70`. Ticket 07 has all three starting values in
[the baseline](../../../operations/token-baseline.md). This covers the children of #1381, the lessons named in
step 8 and the related cloud reports below. #1381 stays open as the index. The issues remain the work records
(D37). The briefs below give the acceptance tests for existing issues. The triage itself changes no issue status.

### Remaining work

**Update, later on 22 December 2026:** of this table only #1113 (ticket 17) and #1120 (ticket 45) are still open. #1118,
#1225, #1503, #1517, #1537, #1389 and #1106 are closed. #1381 can close once #1113 and #1120 are settled.

**Update, 26 December 2026:** #1381 is closed. All its sub-issues are, and #1120, the one point left, stands on its own.

| Issue | Smallest change and evidence |
|---|---|
| #1118 | [Read recipe and role-gate corpus](18-1118-read-search.md). Literal search terms still trip two independent guards. |
| #1225 | [Base check](18-1225-base.md). The first successful fetch can leave both local refs behind GitHub. |
| #1503 | [Branch start recipe](18-1503-switch.md). The combined start command can switch before checking protected paths. |
| #1517 | [Push check](18-1517-push.md). Ticket 09 covers review at merge (`test/scripts/pr-merge-vloer.test.ts`, AC-15). The follow-up reports a separate race before push. |
| #1537 | [Spec review recipe](18-1537-skill.md). Auto mode can refuse permission changes even after approval in chat. |
| #1389 | [Role boundary review](18-1389-write-scope.md). Signals show some edits after the fact. They cannot attribute all writes to a role. |
| #1106 | [Test edits](18-1106-test-writes.md). Ticket 22 exposes the result (`test/scripts/signals.test.ts`, AC-7). PR #1551 needed owner approval after the write. Prevent the retry at handover. |
| #1113 | [Ticket 17](17-issue-leerpunt.md) already owns the missing cloud issue recipe. Prove submission without the MCP issue tool. |
| #1120 | [Ticket 13](13-terse-verify-log.md) owns the old-head cancellation fixture. Check selection already compares the SHA in `scripts/kit/pr-verify.mjs:32`. |

### Closed after triage with evidence on main

| Issue | Evidence |
|---|---|
| #1104 | [Commit recipe](18-1104-staged-paths.md) delivered in #1599. The commit row covers earlier staging and the full diff. |
| #1099 | The shipping skill checks protected paths before merging. The recovery script distinguishes identical leftovers from differing files (`test/scripts/bijhalen.test.ts:609`). Editing protected files still needs owner approval. |
| #1117 | The [CodeQL recipe](../../../operations/recepten.md#failed-codeql-result-main-session-only) reads current-head annotations even when analysis jobs pass. The main session reads them. |
| #1250 | [Cloud signing](../../../operations/recepten.md) separates staging from signing and covers already staged changes. |
| #1455 | #1550 waits for both invitation filters before opening the menu in `e2e/account-revoke.spec.ts:95` (accounts/AC-15). This addresses a possible rerender between click and selection. The original CI timeout was not reproduced locally. |

### Already closed

| Issue | Evidence |
|---|---|
| #1119 | The design-system axe test now has a 90-second timeout (`62a5c2b1`, `e2e/design-system.spec.ts`). |
| #1127 | Pinned toolchain at push (`41563dc6`, `test/scripts/toolchain-cloudoorzaak.test.ts`). |
| #1287 | Both log readers use the same transport (`test/scripts/ci-job-log.test.ts`, AC-10). |
| #1440 | Ticket 22 supplies the lockfile diff (`test/scripts/signals.test.ts`, AC-11). |
| #1491 | Mail error tests handle checkout paths containing token (`src/core/api/auth/mail-outcome.test.ts`, #1493). |
| #1508 | [Cancelled job recipe](../../../operations/recepten.md#retry-a-cancelled-required-job) checks the current head and the cancelled step before retry. |
| #1569 | [Run setup](../../../operations/token-baseline.md) verifies the source and session startup. #1591 reports missing transcript directories. |
| #1571 | Same startup check as #1569. A late attachment is not a valid measurement run. |
