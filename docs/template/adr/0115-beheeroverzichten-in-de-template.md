# 0115 — Beheeroverzichten voor audit log, mail-outbox en achtergrondtaken

Status: geaccepteerd

Revised: 2026-12-07: translated to English (ADR 0116, phase 4); no change in decision

Wijzigt [0051](0051-audit-log-en-avg.md) punt 7 (wel een scherm in de template) en [0050](0050-achtergrondtaken-en-mail-outbox.md)
punt 4 (de admin ziet meer dan de status van de laatste uitnodiging). Drempel: A3 (een admin leest outbox-rijen en start mails en taken opnieuw) en A4.
Besluit van de eigenaar, 2026-11-30: drie overzichten met een grid in het beheerdeel; applicatielogs niet; het auditscherm
los van ST-17; één roadmap-item onder Volgende (ST-22); een vastgelopen mail of taak kan de admin opnieuw starten.

## Context

Een admin kan nu niet zien welke mails de app verstuurde, of een achtergrondtaak liep of faalde, en welke beheeracties zijn
vastgelegd. De gegevens bestaan deels: `app.audit_log` (0051) en `app.mail_outbox` (0050, deel A van spec mail-outbox).
Taakrondes worden alleen naar stdout gelogd; er is geen tabel. 0051 punt 7 sloot een auditscherm in de template uit en
schoof het door naar ST-17 (accountbeheer als core-module). 0050 punt 4 beperkt wat de admin van de outbox ziet tot de
uitnodigingsstatus in `app.accounts`.

## Besluit

1. **Drie overzichten.** De template krijgt onder het beheerdeel een overzicht van de audit log, van de mail-outbox en van
   de rondes van achtergrondtaken. Elk is een grid met de bestaande kitcomponenten (tabel, filterbalk), nieuwste eerst, met
   cursorpaginering. De audit log is alleen lezen; geen export.
2. **Alleen een admin met MFA.** Elk overzicht heeft een eigen permissie; lezen gaat via `withUser()` en een view of functie
   met een select-policy `to app_definer` en de controle `app.is_mfa_admin()`, zoals `app.accounts` (0050 punt 4). Geen
   policy voor `app_authenticated` op de brontabellen.
3. **Geen inhoud of persoonsgegevens buiten wat al mag.**
   - Audit log: zoals 0051 punt 7: namen bij het lezen, een verwijderd account toont "verwijderd account".
   - Mail: soort, account (naam of "verwijderd account"), toestand (wachtrij, verstuurd, mislukt), pogingen, foutcode en
     tijden. Nooit `recipient`, link, token of SMTP-tekst; ook niet zolang de rij wacht.
   - Taken: per ronde taaknaam, start, einde, uitkomst (gelukt, overgeslagen, mislukt), aantallen en foutcode; geen payload.
4. **Taakrondes worden vastgelegd.** Een nieuwe tabel voor taakrondes, geschreven door `app_jobs` via een functie van klasse
   `job` (0050 punt 5), met RLS, grants, pgTAP en een rij in de bewaarcatalogus (0051 punt 14). Termijn en kolommen legt
   de spec vast. Het vastleggen mag een ronde niet laten falen of vertragen buiten de eigen transactie van de taak.
5. **Opnieuw starten van wat vastzit.** Een admin met MFA kan een mail of taak die vastzit opnieuw aftrappen, met een eigen
   permissie per soort, een auditregel in dezelfde transactie en een rate limit. Wat "vastzit" is (bijv. mislukt, of een
   ronde zonder einde na een vaste tijd) legt de spec vast.
   - Mail: een nieuwe rij via `app.enqueue_mail` voor dezelfde soort en gebruiker; de oude rij blijft als geschiedenis. De
     regels van 0050 punt 4 gelden: dubbelcontrole, link pas bij verzenden, geen mail aan een account dat niet meer
     actief is.
   - Taak: een verzoek dat de runner bij zijn volgende ronde oppakt, onder dezelfde lock als de geplande ronde (0050), zodat
     een taak nooit twee keer tegelijk loopt. De API voert de taak niet zelf uit.
   - Een gelukte rij of ronde wordt niet opnieuw gestart.
6. **Applicatielogs blijven buiten de app.** Logregels van API en runner gaan naar stdout en de host; de template slaat ze
   niet op en toont ze niet (besluit van de eigenaar).
7. **Plaats en volgorde.** Routes en schermen staan als startcode naast accountbeheer (`src/api/routes`, `src/web/features`)
   tot ST-17 ze in de core-module opneemt; ST-17 neemt dan ook deze overzichten mee. Eerst de audit log (de data bestaat),
   dan de taakrondes, dan de mail-outbox na deel B van spec mail-outbox. Eén spec met een deel per overzicht.

## Alternatieven

- **Wachten op ST-17 (0051 punt 7):** het auditscherm hangt dan aan een besluit-PR over zones die nog niet gepland is.
- **Applicatielogs ook opslaan:** vraagt opslag, termijn en een PII-filter voor vrije tekst; de host doet dit al.
- **De outbox zichtbaar via `app.accounts` houden:** toont alleen de laatste uitnodiging, niet resetmails of eerdere pogingen.
- **Alleen lezen, opnieuw starten via een script:** de eigenaar wil het vanuit het beheerdeel; een script vraagt
  databasetoegang die een admin niet heeft.
- **De oude mailrij terugzetten in plaats van een nieuwe rij:** wist de geschiedenis van pogingen en botst met de
  claim-identiteit uit spec mail-outbox.
- **Taakrondes afleiden uit stdout:** de app kan de host-logs niet lezen zonder provider-koppeling (R-PRIN-05).

## Gevolgen

- Nieuwe permissies, routes, contracten, een migratie en schermen: spec vóór de bouw, risicowerk (rollen en RLS), met een
  test per verboden rol (R-TEST-03) en een pgTAP-test per policy.
- Een app erft de overzichten; een app-auditactie (`defineAuditActions`) en een app-mailsoort verschijnen zonder core-wijziging.
- Aanvaard: de admin ziet meer metagegevens (wie kreeg wanneer welke soort mail); dat valt binnen het doel van beheer en
  staat in het verwerkingsregister van de app (0051 punt 15).
