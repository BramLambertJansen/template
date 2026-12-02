---
name: nieuw-component
description: Een component of variant aan de kit toevoegen (src/web/ui of src/core/web/ui), met catalogus, contrast en tests. Alleen als geen bestaand component past.
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# Nieuw component of variant

Een nieuwe capability, interactie of component-API is volledig werk; alleen een beperkte fix aan een bestaand component
kan licht zijn (framework §8). Een kleine variant is niet vanzelf een lichte fix.

Bestaande componenten:

!`node scripts/kit/feiten.mjs componenten`

Eerst: past een bestaand component met een variant? Dan een variant (afleiden uit de variantkaart van core, niet forken).
1. App-specifiek: `src/web/ui/`; voor elke app: `src/core/web/ui/` (gate-pad en eigenaarpad: de eigenaar merget). Exporteer via `src/web/ui/index.ts`.
2. Alleen tokens (geen hex of benoemde kleuren), 44 px aanraakdoel en de focusring uit het recept; native elementen alleen hier.
3. Zet het voorbeeld op `/design-system` in het passende `*-examples.tsx` in `src/web/features/design-system/` (vak uit `vakken.ts`, paneel in `vak-panels.tsx`, vindplaats in `example-targets.ts`), niet in `design-system-page.tsx`: `pnpm check:catalogus` eist een bereikbaar voorbeeld voor elk component en elke eindige variant (ADR 0048). Geen uitzonderingslijst.
4. Nieuwe Button-variant: een rij in `test/ui/contrast.test.ts`.
5. Een componenttest (`*.test.tsx`, jsdom) voor gedrag en toegankelijke naam; `pnpm ui:check` voor axe in licht en donker.
