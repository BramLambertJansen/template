# Changelogfragmenten

Een template-PR met een wijziging die een gebruiker of app merkt, voegt hier een fragment toe in plaats van een regel in
`docs/template-changelog.md` (spec `template-release`, ADR 0094). Zo botsen twee open PR's niet op hetzelfde bestand.
`pnpm template:release <x.y.z>` voegt de fragmenten samen tot een release en verwijdert ze. Dit bestand is geen fragment.

## Naam

De branchnaam in kleine letters, met elk teken buiten `a-z`, `0-9` en `-` vervangen door `-`, plus `.md`:

| Branch | Fragment |
|---|---|
| `docs/spec-template-release` | `docs-spec-template-release.md` |
| `chore/template-release-0.3.0` | `chore-template-release-0-3-0.md` |
| `dependabot/npm_and_yarn/vite-7.1.2` | `dependabot-npm-and-yarn-vite-7-1-2.md` |

Een fragment heeft één soort. Heeft een PR items van meer dan één soort, dan voegt ze per soort een fragment toe met het
achtervoegsel `-2`, `-3` (`docs-spec-template-release-2.md`).

Staat een fragment met die naam al op `main` (een hergebruikte branchnaam, zoals in een cloudsessie), dan is het nog niet
uitgebracht: laat het staan en neem het eerstvolgende vrije achtervoegsel. `pnpm ratchet` weigert een gewijzigd fragment
dat al op de merge-base staat (`docs:fragment-behoud:<bestand>`, leerpunt #877). Moet zo'n fragment bewust anders,
verwijder het dan en voeg een nieuw fragment toe.

Een uitgebrachte sectie `## [x.y.z]` in `docs/template-changelog.md` wijzigt evenmin: `template:release` neemt alleen
fragmenten mee, dus een regel daar valt buiten elke release. `pnpm ratchet` weigert een gewijzigde of verdwenen uitgebrachte
sectie tegenover de merge-base (`docs:changelog-behoud:<versie>`, leerpunt #837); zet de wijziging als fragment hier.

The one exception is a translation out of Dutch: the heading line stays byte-equal, the B1 buckets and B2 structure stay
equal, and every changed text unit goes from Dutch to English (spec english-conversion-docs D1,
`scripts/kit/check-docs.mjs` rule 19).

## Vorm

```markdown
---
soort: toegevoegd
---

- <wat verandert, met spec en pad>

### Bij een update

- <wat een app moet doen, zelfstandig leesbaar>
```

- `soort` is één van `toegevoegd`, `gewijzigd`, `opgelost`, `verwijderd`, `documentatie`; het bepaalt de subkop in de release.
- Daarna minstens één lijstitem (`- …`); een vervolgregel van een item springt in.
- De enige toegestane kop is `### Bij een update`, hoogstens één keer en met minstens één lijstitem eronder. Laat de kop weg
  als een app niets hoeft te doen. Een notitie staat in de release los van het item erboven: schrijf haar zo dat ze zonder dat
  item te begrijpen is. Met een notitie wordt de volgende release een minor, anders een patch.
- Moet een notitie vóór de templatemerge gebeuren (in een eigen PR op `main` van de app), dan bevat ze letterlijk het
  merkteken `eerst in een eigen PR` (bijvoorbeeld "Voeg eerst in een eigen PR … toe"). `pnpm template:status` zet zo'n notitie
  bovenaan onder "Vóór de merge (eigen PR):" en de rest onder "Na de merge:" (`scripts/kit/template-status.mjs`, `VOORAF`,
  leerpunt #808). Zonder merkteken voert een app de notitie pas na de merge uit.

`check-docs` toetst de vorm (`docs:changelog-fragment:<bestand>`, via `pnpm ratchet`). In de template waarschuwt
`pnpm check:docs-drift` als een PR iets buiten `docs/` en `test/` wijzigt zonder fragment; dat blokkeert niet, de reviewer
beoordeelt of een app de wijziging merkt.
