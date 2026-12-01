---
soort: gewijzigd
---

- De resetlink van een admin ("Link sturen") loopt via de mail-outbox (spec mail-outbox, deel D): de route wist de oude
  reset-tokens en zet een `core.password_reset`-rij in de outbox; de worker (`sendCoreMail`) maakt de link en verstuurt de
  mail, alleen bij een actief account. De melding luidt nu "Resetlink voor {e-mail} staat klaar om te versturen."
- Let op in een app: `AppServices.invitations.sendResetLink` heeft geen `lifecycle`-parameter meer (was `(userId, lifecycle?)`, nu
  `(userId)`); een eigen stub of aanroep met `afterCommit` moet mee.
