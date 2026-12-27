---
kind: changed
---

- The minimum Claude Code version for work on the template is 2.1.314 (was 2.1.295). `scripts/doctor.sh` gives a ✗ and exit 1 for an older version and `werkstraat session-start` reports it; both messages now name the minimum itself (spec `rolhek-dicht` AC-3).

### When updating

- Update Claude Code to 2.1.314 or newer before you work in a checkout with `scripts/doctor.sh`; from 2.1.295 to 2.1.313 that script passed before and now fails, and `scripts/bootstrap.sh`, which runs it, stops there.
