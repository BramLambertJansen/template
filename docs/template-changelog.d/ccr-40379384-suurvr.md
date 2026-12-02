---
soort: opgelost
---

- Leerpuntenbundel voor de werkstraat. De pre-push start `gate:fast` via `mise exec --` (`lefthook.yml`), zodat een
  Node- of pnpm-pinbump ook in een cloudsessie door de pre-push komt (#1087). De suite `db` van `scripts/runner.sh` draait
  alle diensten door en faalt aan het eind met een overzicht, zodat één CI-ronde alle pgTAP- en integratiefouten toont
  (#1080). `check:snapshot` drukt in CI bij een verschil de gegenereerde bestanden tussen sha256-markers af, en
  `pnpm db:generate --van-pr <nr>` zet ze terug zonder docker (`scripts/kit/snapshot-van-ci.mjs`, #1079, #1047).
  `feiten.mjs specs` noemt bij een open spec het roadmap-id, zodat het akkoord voor `docs/roadmap.md` vooraf wordt gevraagd
  (#1076). `pnpm template:status` zet notities met "eerst in een eigen PR" apart onder "Vóór de merge (eigen PR)" (#808).
  De spec-skill, tester en reviewer toetsen AC's die samen gelden onderling (#1081); `opleveren` meldt een leerpunt alleen
  met zijn nummer en eindigt met de sessieregel (#560).

### Bij een update

- Lokaal moet `mise.toml` vertrouwd zijn voor de pre-push, zoals al voor de pre-commit (`mise trust`).
