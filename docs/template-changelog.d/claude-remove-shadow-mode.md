---
soort: verwijderd
---

- Shadow mode is removed (spec `schaduwmodus-weg`; R-PRIN-13 and ADR 0106 are gone): `pnpm meting --schaduw` and the
  `Schaduw` metrics record, the register `.kit/schaduw.json` with its ratchet channels `schaduw-register` and
  `schaduw-termijn`, the `schaduw: ` hits in `gate:fast` and `pnpm pr:verify`, and the release refusal for a filled
  register. Nothing reads `.kit/schaduw.json` any more, so an app may delete it. The role gate no longer allows
  `pnpm meting --schaduw` as a read form; an old metrics line `Schaduw` is counted by `pnpm meting` as any other unknown
  event name.
