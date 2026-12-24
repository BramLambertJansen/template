---
soort: opgelost
---

- `pnpm check:migrations` and `pnpm check:secdef` take only what dbmate takes for a down marker: SQL after
  `-- migrate:downx` is checked as the up section it is (spec migratiepoorten, AC-14).
- `pnpm check:roadmap` reports a `docs/roadmap.md` or `docs/roadmap-archief.md` that git cannot read on the base, instead of
  treating it as missing (spec roadmap, AC-19).
