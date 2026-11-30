---
soort: gewijzigd
---

- Accountlijst toont de status van de uitnodigingsmail (spec mail-outbox, deel C): `accountItem` (`src/shared/contracts/accounts.ts`)
  krijgt `uitnodiging` (`wachtrij`, `verstuurd`, `mislukt` of `null`), de statuskolom toont "Uitgenodigd · mail in de wachtrij"
  of "Uitgenodigd · mail mislukt", en de melding na (opnieuw) uitnodigen is "Uitnodiging voor {email} staat klaar om te versturen."
  (`copy.inviteDialog.sent`).

### Bij een update

- `GET /api/accounts` geeft in elk item het veld `uitnodiging`; een app die `accountItem` zelf bouwt of de lijst mockt, voegt het veld
  toe (`null` voor een account dat niet uitgenodigd is). Een eigen test of e2e die de tekst "Uitnodiging verstuurd naar" verwacht, volgt
  de nieuwe meldingstekst.
