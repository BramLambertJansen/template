# Sessiebeleid op directe authenticatieroutes

## Summary (English)

Follow-up note, dated 2026-10-19, to the code review fixes in `2026-10-19-review-regressions.md`: the gateway refused a
blocked account or a session older than seven days, but direct Better Auth routes skipped that check. A shared decision in
`src/core/api/auth/session-policy.ts` now guards the direct endpoints too: `get-session` returns `null` for an invalid
session and other session actions return 401 `UNAUTHENTICATED`, while sign-in, the password reset path and sign-out stay
available. Integration tests against the real database, Better Auth and Mailpit prove it. This is maintenance in phase 1
within ADR 0003 and ADR 0026, with no new routes, permissions or migrations. The Dutch text below is the original, kept
unchanged.

Vervolg op de [codereview](2026-10-19-review-regressions.md): de gateway weigerde een geblokkeerd account of een sessie
ouder dan zeven dagen, maar directe Better Auth-routes gebruikten die controle niet. Na een mislukte sessie-opruiming
kon zo'n bestaande sessie nog accountgegevens uitlezen of authenticatie-instellingen wijzigen.

`src/core/api/auth/session-policy.ts` bevat de gedeelde beslissing voor blokkade en absolute duur. De bestaande
gatewaycontrole blijft bestaan. De Better Auth-hooks controleren ook de directe endpoints vóór hun actie. Voor
`get-session` wordt het resultaat na de sessie-opvraging gecontroleerd: een ongeldige sessie geeft `null`, zonder
sessiegegevens of token. Andere sessie-acties geven 401 `UNAUTHENTICATED`. De verlopen cookie wordt gewist met
Better Auths cookiehelper. Het verwijderen van de sessierijen is opruimwerk: een fout wordt gelogd en maakt de
sessie niet alsnog bruikbaar.

Inloggen, het eenmalige wachtwoord-resetpad en uitloggen blijven beschikbaar met een oude sessiecookie. Die acties
verlenen geen toegang op basis van die oude sessie; blokkade bij het maken van een nieuwe sessie blijft afgedwongen
door de bestaande databasehook. MFA-, verse-sessie-, CSRF- en rate-limitcontroles blijven gelden.

`test/auth/session-policy.int.test.ts` gebruikt de echte database, Better Auth en Mailpit. De tests laten een sessie
na blokkeren staan, maken een sessie ouder dan de absolute grens en laten sessie-opruiming vastlopen met een echte
rijlock. Ze controleren ook dat het oude wachtwoord blijft werken na een geweigerde wijziging en dat geldige
sessies TOTP kunnen instellen en kunnen uitloggen. Dit is onderhoud in fase 1, binnen ADR 0003 en ADR 0026;
de PR vermeldt de werkelijk uitgevoerde checks. Er zijn geen nieuwe routes, permissies of migraties.
