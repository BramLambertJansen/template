---
soort: gewijzigd
---

- De wachtwoordvelden bij uitnodiging en reset (`src/web/features/invitation/invitation-page.tsx`) en bij wachtwoord wijzigen
  (`src/web/features/account/password-section.tsx`) gebruiken `PasswordInput` met de knop "Wachtwoord tonen", net als
  inloggen. Nieuwe test `src/web/lib/nav-guard.test.tsx`: per rol leidt elk zichtbaar menu-item uit `navItems` naar een
  bestaande route die de guards doorlaten. `docs/ui-kit-basics.md` zegt wanneer `busy` en wanneer `disabled`; verouderde
  zinnen in de ui-docs over DataTable, Gallery, Wizard en bestanden zijn rechtgezet (review 2026-12-01, WP15).

### Bij een update

- Een menu-item in `src/web/lib/nav.ts` met een andere permissie dan de guard van zijn route, of met een `href` zonder route,
  laat nu `src/web/lib/nav-guard.test.tsx` falen: zet de permissie van het item gelijk aan die van de guard.
