---
soort: toegevoegd
---

- UI language sets, part C (spec `ui-language`): password resets, email address changes and invitations follow
  `APP_LANGUAGE` in the server and recovery commands. The template still sends the same Dutch emails.

### Bij een update

- To select a language for email, pass `mailLanguage: { texts, invitationTexts, locale }` to `runServer`
  (`src/api/server.ts`). Use `mailTextSets[APP_LANGUAGE]`, `invitationMailTextSets[APP_LANGUAGE]` and `APP_LANGUAGE`
  respectively. The same values can be passed in recovery commands (`scripts/db/recovery-steps.mjs`).
- Omitting `mailLanguage` keeps the Dutch defaults. Existing `account.mailTexts` wording overrides the selected
  invitation set.
