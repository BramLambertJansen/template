# Eerste admin en nooduitgang

Er is altijd een weg naar binnen, maar alleen voor wie de database beheert (spec accountbeheer). Er staat geen vast
wachtwoord in de code; lokaal zijn er de seed-accounts (README).

## Wanneer

- Een nieuwe omgeving (staging, productie) heeft nog geen admin.
- Een admin is zijn wachtwoord of zijn TOTP-telefoon kwijt en er is geen andere admin die kan helpen. Is alleen de telefoon
  kwijt, dan logt hij eerst in met een herstelcode (inlogscherm: "Gebruik een herstelcode"; ADR 0113) en maakt daarna op
  `/account` nieuwe codes. `--reset-mfa` is de weg zonder bruikbare codes.
- Alle admins zijn onbruikbaar geraakt (bijvoorbeeld geblokkeerd via de database, of zonder werkend wachtwoord). De app laat de laatste telbare admin niet blokkeren, degraderen of verwijderen (LAST_ADMIN); `admin:create` haalt een blokkade niet weg, dus deblokkeer zo'n account eerst via de accountlijst of de database (`blocked_at` leegmaken).

## Voorwaarden

- Toegang tot de omgevingsvariabelen van die omgeving: `APP_ORIGIN`, `AUTH_SECRET`, `AUTH_DATABASE_URL`, `SMTP_URL` en
  `MIGRATOR_DATABASE_URL` (alleen voor beheerders; nooit in de app).
- Een checkout van exact de versie die in die omgeving draait.

## Stappen

| Situatie | Commando | Daarna |
|---|---|---|
| Nieuwe admin | `pnpm admin:create --email jij@bedrijf.nl --name "Je Naam"` | Mail openen, wachtwoord instellen (≥ 12 tekens), inloggen, TOTP instellen |
| Wachtwoord kwijt | `pnpm admin:create --email jij@bedrijf.nl --reset-password` | Resetmail "Nieuw wachtwoord instellen" (link 1 uur geldig); alle sessies vervallen na het instellen |
| TOTP-telefoon kwijt, geen herstelcode meer | `pnpm admin:create --email jij@bedrijf.nl --reset-mfa` | Inloggen met wachtwoord, TOTP opnieuw instellen |
| Beide kwijt | `pnpm admin:create --email jij@bedrijf.nl --reset-mfa --reset-password` | Eerst wachtwoord, dan TOTP |

Lokaal leest het commando `.env.local`; in een echte omgeving zet je de variabelen in de shell (niet in een bestand in de repo).

`--reset-mfa` trekt alle bestaande sessies direct in. Bij alleen `--reset-password` vervallen de sessies pas nadat
de beheerder via de gemailde link een nieuw wachtwoord heeft ingesteld; een inlogpoging die nog met het oude wachtwoord begon,
vervalt dan ook. Is er nog een andere admin met MFA, dan stuurt die de link sneller via `/admin/accounts` ("Resetlink sturen",
zelfde mail). Een account dat nog nooit een wachtwoord had (uitgenodigd), krijgt de uitnodiging van 7 dagen.

## Controle

- Het commando eindigt zonder fout (exitcode 0). De melding `✓ <adres>: rol admin` bevestigt de roltoekenning;
  eventuele herstelstappen volgen daarna en moeten ook slagen.
- Bij een nieuw account meldt de uitvoer `nieuw admin-account; uitnodiging verstuurd`.
- Bij `--reset-mfa` volgt `2FA gewist en sessies ingetrokken`; bij `--reset-password` volgt
  `link om een nieuw wachtwoord in te stellen verstuurd`.
- De uitnodiging en de link gaan direct uit, niet via de mail-outbox: dit commando draait ook als de API (en dus de worker)
  niet draait. Kan de mail niet weg (SMTP), dan eindigt het met exitcode 1 en de melding `✗ <adres>: … kon niet worden
  verstuurd (SMTP)`; de rol is dan al toegekend. Herstel `SMTP_URL` en draai het commando opnieuw met `--reset-password`.
- Na inloggen met TOTP opent `/admin`. Zonder TOTP vraagt de app eerst "Tweestapsverificatie instellen".

De uitvoer en volgorde staan in [admin-create.mjs](../../scripts/admin-create.mjs).

## Wat het commando niet doet

- Het verstuurt geen wachtwoord en toont geen link in de terminal: de link gaat alleen naar het e-mailadres.
- Het maakt geen admin zonder e-mail; zonder werkende `SMTP_URL` faalt het.
