---
name: migratie
description: Een databasemigratie schrijven met RLS, grants, policies en pgTAP-tests, en het schema opnieuw genereren. Alleen met een goedgekeurde spec.
allowed-tools: Bash(node scripts/kit/feiten.mjs *)
---

# Migratie

Eerst: een spec met `status: goedgekeurd` en een spec-review zonder open blokkerende bevindingen (R-WERK-07). Een gecommitte
migratie wijzig je nooit; maak een nieuwe (het rolhek weigert het ook).

Feiten nu:

!`node scripts/kit/feiten.mjs migraties`

Een nieuwe resource met een eigenaar per rij begint met `pnpm new:resource <naam> --rollen …` (hoofdsessie): die schrijft de
migratie met het tabelpatroon. In de route "Spec met bouw" bevat een PR hoogstens één nieuwe migratie, met precies één
owner-tabel (`docs/operations/agent-doorloop.md`): de velden en hun kolomgrants komen in die gegenereerde migratie zolang ze
nog niet gecommit is. Andere SQL-vormen (functies, views, rollen, extra tabellen) zijn kritiek werk: in een app eerst een
besluit-PR (R-WERK-05).

Regels (AGENTS.md, `.claude/rules/database.md`):
1. `db/migrations/<tijdstempel>_<naam>.sql`; nooit rollen maken. Het tijdstempel is later dan dat van elke bestaande migratie (`check:migrations`); botst het doordat main intussen een latere migratie kreeg, vernieuw dan het tijdstempel van je eigen, nog niet gemergde migratie.
2. Elke tabel: RLS aan en geforceerd, expliciete grants in dezelfde migratie. Policies met `(select app.current_user_id())`.
3. Elke nieuwe functie in `public` of `app` (ook invoker- en triggerfuncties) krijgt een regel in de catalogus in `db/tests/functies.sql`, met klasse (`client`, `intern`, `auth` of `job`; de test toetst de grants die bij die klasse horen, R-DB-11). `security definer` alleen met `set search_path = ''`, volledig gekwalificeerde namen en eigenaar `app_definer` (`pnpm check:secdef`).
4. pgTAP per policy in `db/tests/`, met een assert waarvan de beschrijving met de policynaam begint (`'<naam>: …'`): check-policies in `pnpm test:db` eist dat. Elk pgTAP-bestand heeft de vorm van R-TEST-05 (`pnpm ratchet`).
5. Elke nieuwe tabel in `public` of `app` krijgt een rij in `app.retention`, alleen in de vorm van de uitzondering in R-DB-17 (`no force` → alleen die rij invoegen → `force`); verder zet je RLS nooit uit of terug. Een FK naar `better_auth."user"` heeft `on delete cascade` of `set null` (R-DB-14); een view volgt R-DB-10. Details en de rest: `.claude/rules/database.md`.
6. `pnpm db:generate` voor `db/schema.snapshot.sql` en `src/api/db/schema.ts` (gegenereerd; nooit met de hand). Zonder docker, bijvoorbeeld in een cloudsessie: commit en push de migratie, wacht op de rode `gate:slow (check:snapshot)` en draai dan `pnpm db:generate --van-pr <nr>`. Dat haalt beide bestanden met sha256-toets uit de joblog (`docs/operations/agent-doorloop.md`, "Migratie in de cloud"). Nieuwe id-kolom: `db/ids.json`.
7. Bewijs: `pnpm check:secdef`, `pnpm check:migrations`, `pnpm test:db` en `pnpm check:snapshot` (of `pnpm gate:slow`).
