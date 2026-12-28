---
soort: toegevoegd
---

- UI language sets, part C (spec `ui-language`): password resets, email address changes and invitations follow
  `APP_LANGUAGE` in the server and recovery commands. The Dutch wording is unchanged. The HTML uses `nl-NL` for the
  Dutch locale and `en-GB` for the English locale.

### Bij een update

- Complete the `APP_LANGUAGE` step from 0.9.0. `admin:create` and `account:recover` now read that export from
  `src/shared/app.ts` to select their mail texts and locale.
- Create `src/api/domain/mail-language.ts` and export `appMailLanguage` with `texts: mailTextSets[APP_LANGUAGE]`,
  `invitationTexts: invitationMailTextSets[APP_LANGUAGE]` and `locale: UI_LOCALES[APP_LANGUAGE]`. In that file, import
  `mailTextSets` from `#core/api/mail/texts.ts`, `invitationMailTextSets` from `#core/shared/account/mail-texts.ts`,
  `UI_LOCALES` from `#core/shared/language.ts` and `APP_LANGUAGE` from `#shared/app.ts`.
- In `src/api/server.ts`, import `appMailLanguage` from `./domain/mail-language.ts` and pass
  `mailLanguage: appMailLanguage` to `runServer`. Keep `runServer` as the entry point's only import from core.
- Omitting `mailLanguage` keeps the Dutch defaults. Existing `account.mailTexts` wording overrides the selected
  invitation set.
