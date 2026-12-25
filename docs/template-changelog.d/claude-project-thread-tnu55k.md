---
kind: changed
---

- The invitation screen and the invitation mail come from core (spec account-module, PR 4): the screen is `InvitationPage` with `accountRoutes.invitation`, and core makes the mail with `createInvitationMail`. Screen, links, mail, answers and order of steps are the same for an app that sets nothing.
- `INVITATION_INVALID`, `RESET_LINK_INVALID` and `AUTH_BUSY` are core error codes, with their texts in `src/core/web/copy/errors.ts`.
- New for an app: the path of the invitation screen (`invitation` in `defineAccountPaths`) and own texts of the invitation mail (`accountMailTexts` in `src/shared/account.ts`).

### When updating

- In `src/shared/account.ts` add `accountMailTexts: AccountMailTexts`, `{}` for the kit wording. Move an own wording of the invitation mail there: nothing reads the old mail file any more, so the mail would get the kit text.
- In `src/api/server.ts` replace `invitationMail` by `account: { paths: accountPaths, mailTexts: accountMailTexts }` in the call of `runServer`.
- Delete `invitation.ts` in `src/api/mail/` with its test and snapshot (own mails in that folder stay), and `invitation-page.tsx` in `src/web/features/invitation/`.
- Make `src/web/routes/uitnodiging.tsx` the thin form: `createFileRoute('/uitnodiging')({ ...accountRoutes.invitation, component: InvitationPage })`. With the old route file `route-guard` refuses it and the registration test names `invitation`.
- Remove the group `invitation` from `src/web/copy/ui.ts`: with it the screen keeps those texts without an error and gets no later text fix from core. An own wording goes in the second argument of `overrideTexts`. Keep `login.visibilityLabel`.
- Remove the three codes from `src/shared/errors.ts`: with them the API does not start. Remove their texts from `src/web/copy/errors.ts`, with an own wording as second argument of `overrideTexts`.
- Take `newPasswordInput` from `src/core/shared/account/schemas.ts`.
- Pass `paths` in every own call of `createAuth`.
- `defineAccountPaths` also refuses `/assets` and every path below it: the server answers those itself.
- In `vite.config.ts` keep the group `zod` under `codeSplitting` next to an own group: without it the browser reports a CSP violation at every start of the built app.
- Keep the route file of the invitation outside `_app`: it is public, and the registration test refuses it inside a layout with a guard.
