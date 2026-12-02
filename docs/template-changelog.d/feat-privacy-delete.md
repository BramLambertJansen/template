---
soort: toegevoegd
---

- Account verwijderen (spec `privacy`, deel C; R-PRIV-02): `DELETE /api/accounts/:id` (`src/api/routes/accounts.ts`) via
  `ctx.privacy.deleteAccount(id)`, dat de databasefunctie `app.delete_account` (`db/migrations/20261201130000_delete_account.sql`)
  en daarna de verwijderaars van de app (`createApp({ privacy })`, `defineEraser` in `src/core/api/privacy/index.ts`) in
  dezelfde transactie draait. Alleen een admin met MFA, niet het eigen account, niet de laatste telbare beheerder; auditregel
  `core.account.delete`. `app_definer` krijgt delete op `better_auth."user"` en `verification` en select op
  `verification."value"` (R-DB-14). In `/admin/accounts` staat de rijactie "Verwijderen" (laatste, niet bij het eigen account);
  `Notice` kreeg een optionele `focusRef` om de focus na de actie op de statusregel te zetten.

### Bij een update

- Heeft de app data met persoonsgegevens zonder foreign key naar `better_auth."user"`, registreer dan een verwijderaar met
  `defineEraser` in `privacy.erasers` (`src/api/privacy.ts`; `docs/gouden-pad.md`, "Eigen data in de export en bij
  verwijderen"). Data met een foreign key verdwijnt via de cascade en vraagt geen verwijderaar.
