---
soort: toegevoegd
---

- `pnpm account:recover --email <address>` gives an account that lost its phone and recovery codes access again, without changing its role (spec
  `accountbeheer`, AC-47 to AC-60). It ends the old password, the second factor, sessions and open links, and mails a link for a new password.
  Check the person first: `docs/operations/eerste-admin.md`, "A user who lost phone and recovery codes".

### Bij een update

- Add the line `"account:recover": "node --env-file-if-exists=.env.local scripts/account-recover.mjs"` to the scripts in `package.json`.
