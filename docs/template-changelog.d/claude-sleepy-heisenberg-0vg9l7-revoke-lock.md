---
soort: opgelost
---

- Uitnodiging intrekken (spec `accountbeheer-uitbreiding`, accounts/AC-15): `revokeLocked`
  (`src/core/api/auth/revoke-invitation.ts`) wist nu eerst de open `reset-password:*`-tokens en zet daarna de user-rij op slot
  (`for update`), in dezelfde volgorde als accepteren. De omgekeerde volgorde gaf bij gelijktijdig intrekken en accepteren een
  deadlock op applicatieniveau die pas na `statement_timeout` brak; de uitkomsten (`revoked`, `active`, `not-found`) blijven
  gelijk.
