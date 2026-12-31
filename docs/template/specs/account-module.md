---
status: approved
namespace: account-module
---

# Account module in core

Elaboration of [ADR 0124](../adr/0124-account-module-in-core.md) (leading); roadmap ST-17, tickets 51, 53 and 54, design record `docs/plans/backlog/app-updates.md`
§3 to §5. Risk work (auth, permissions, core): a separate tester. Behaviour stays in the existing specs, except PR 2b (AC-35 to AC-38), the return path (AC-39, AC-39a) and the refusal of an own account service (AC-57 to AC-61, AC-72, AC-73), and is not
repeated here: [accountbeheer](accountbeheer.md), [accountbeheer-uitbreiding](accountbeheer-uitbreiding.md), [eigen-account](eigen-account.md),
[privacy](privacy.md), [lijstpagina](lijstpagina.md), [rollenregister](rollenregister.md) and [beheeroverzichten](beheeroverzichten.md).

## Goal

Login, invitation, own account and account management run from `src/core` as one module that the app registers, so a fix reaches every app
through an update. The moves change no behaviour. PR 2b is no move: it changes when the browser loads the sign-in client. PR 5 adds one refusal at startup (OV-5). PR 6 fixes the login policy (OV-2) and adds the refusal of a second role registry (ADR 0124, point 3). PR 7 changes no behaviour.

### Part PRs

Each PR is green on its own, starts from the `main` of that moment and never mixes a move with a behaviour change; the exceptions are the refusal in PR 5, by the owner's yes (OV-5), and in PR 6 the fixed login policy (OV-2) and the check on one role registry (ADR 0124, point 3).

| PR | Ticket | Content | ACs |
|---|---|---|---|
| **1 — core schema and rails** | 53 | core schema from the generator; all rails of "Also affects" cover the module folders, each with a failing fixture. No account code moves | AC-1 to AC-9 |
| **2 — session base and account list** | 53 | paths (`login`, `accounts`, `home`, `adminHome`), session and guard configuration, `GET /me` with its route, the ten account contracts, the list route, the whole account list screen with its dialogs, the permissions `me:read` and `accounts:*`, the limits, the texts of these screens | AC-10 to AC-20, AC-30, AC-32, AC-34 |
| **2b — sign-in client on demand** | 54 | no move: sign-out loads the Better Auth client when it is used, so the entry no longer holds it; entry budget from 190 to 175 kB | AC-35 to AC-38 |
| **3 — account actions** | 54 | the nine other routes on accounts, their services (`invitations`, `sessions.revokeAll`) and error translation | AC-21, AC-22, AC-33 |
| **4 — invitation and mail** | 54 | invitation and reset screen, invitation mail, path `invitation` in the mail links | AC-23, AC-24, AC-45 to AC-56; AC-22 and AC-33 for its codes |
| **5 — own account** | 54 | the other `/me` routes with sessions and export, permission `me:update`, their services, the screens account (with the backup codes section) and email confirmation, `Section` to the base kit, paths `account` and `emailConfirm`; the server refuses an own account service (OV-5) | AC-25, AC-44, AC-57 to AC-73; AC-22 and AC-33 for its codes |
| **6 — login** | 54 | login with the second step and backup codes, login policy, the check on one role registry, the end of the file name exceptions in `route-guard` | AC-26 to AC-28, AC-31, AC-74 to AC-93; AC-22 and AC-33 for its codes |
| **7 — closing** | 54 | the tests of the module become `kit`, with a test that keeps it so; the login policy a required field of the auth configuration; the web examples in golden path and starter docs; ST-17 ticked. Nothing moves for ST-22: its screens do not exist | AC-29, AC-94 to AC-102 |

Schemas, error codes (each with its text) and shared parts move with the first PR that needs them:

| PR | Schemas | Error codes | Shared parts |
|---|---|---|---|
| 2 | `inviteInput`, list search, `GET /me` | — | `useMe`, `useLogout`, `useSameUser` (from #1747), `focusAfterDialog` |
| 3 | — | `ALREADY_ACTIVE`, `LAST_ADMIN`, `OWN_ACCOUNT`, `ACCOUNT_INVITED`, `ACCOUNT_BLOCKED`, `ACCOUNT_DEACTIVATED` | — |
| 4 | `newPasswordInput` | `INVITATION_INVALID`, `RESET_LINK_INVALID`, `AUTH_BUSY` | `overrideTexts` to `src/core/shared/`; the text `login.visibilityLabel`, which login and own account share |
| 5 | `renameInput`, `changePasswordInput`, `changeEmailInput`, `generateBackupCodesInput` | `WRONG_PASSWORD`, `SESSION_NOT_FRESH`, `EMAIL_LINK_INVALID` | `Section`; `BackupCodesList` with its texts, which the login page imports from core until PR 6 |
| 6 | `loginInput`, `totpInput`, `backupCodeInput` | `INVALID_CREDENTIALS`, `INVALID_TOTP`, `INVALID_BACKUP_CODE` | — |

- PR 2 moves the screen folder of account management in one piece, because the list screen renders the dialogs. A slot for app dialogs would be an
  extension point that lives for one PR. Until PR 3 the action routes stay in the app and take their contracts from core.
- PR 3 also proves AC-40 to AC-43 and PR 5 also AC-44; the shape of PR 3 is under "Account actions (PR 3)".
- The shape of PR 4 is under "Invitation and mail (PR 4)", that of PR 5 under "Own account (PR 5)", that of PR 6 under "Login (PR 6)", that of PR 7 under "Closing (PR 7)".
- After PR 2 the developer records in the PR what the shape costs: lines moved and added, tokens, entry size and heaviest
  route against `src/web/bundle-budget.ts`. A spike on 22 December 2026 compiled the type claims behind the signatures and kept the account list in its own chunk; it did not cover `roles` on `RouteDef` and `App`. If a budget must rise, or a signature needs `as`, stop and ask the owner before PR 3.
- PR 2 also touches the login that is still in the app: `src/web/routes/login.tsx` and `src/web/features/login/queries.ts` (withdrawn) go to the start of the role by `href`, because `homeFor` gives a `string`,
  and the second one takes `safeRedirect` from `account`, because that function needs the login path in force.
- Ticket 51 comes before PR 2 and builds what it needs from "Kit part of the registers": `overrideTexts`, the kit table inside `definePermissions` with
  the grants for own roles, and the two-part error codes and limits. The account rows arrive in PR 2 to PR 6.
- **Return path** (ticket 54, piece 2): a PR of its own beside the table, because it changes behaviour and moves nothing. It waits for no other part. `safeRedirect` in
  `src/core/web/account/session.ts` compares whole path segments with the login path instead of the start of the text: AC-39 and AC-39a.
- **Ticket 33** ends sessions and open links after a 2FA, password or email change. The move starts from `main` after its first PR. According to the
  session that builds it (not verified in code) it stays inside `src/core/api/auth`, without a new contract, error code, text or
  permission; the only overlap is `options.ts` and the mail links there, which PR 4 and PR 5 touch.

## Roles and who sees what

Unchanged: the permission table of today moves row by row. `user` and `admin` stay fixed.

| Who | What the app may do |
|---|---|
| `user`, `admin` | nothing: a grant that names them stops at startup |
| own role with `beheer` | get any kit permission, per role; it needs MFA, as now |
| own role without `beheer` | get a kit permission that `user` has: `{ planner: ['me:read', 'me:update'] }`; any other stops at startup |

The second limit follows from the kit row: a permission whose roles all have `beheer` is for `beheer` only. It therefore also holds for `design-system:read` and for
each permission of ST-22, without a mark or a name rule. Without it such a role passes `can()` without MFA, and `POST /accounts/invite` then answers `ALREADY_EXISTS` or
`FORBIDDEN`, which tells whether an address has an account (OV-4). The refusal by the database (`app.is_mfa_admin()`) stays as the second layer.

**One role registry.** The app names its registry in `definePermissions` and in `devLogin` of `runServer`. The module reads it from `permissions.roles`, the login policy from `devLogin.roles`.
`createAccountApi` and `createAccountWeb` throw when the contracts were made with another registry object. `RouteDef` gets a
read-only field `roles`, always filled by `createRouteKit`; `App` gets an optional one, the `roles` that `createApp` was given. `createApp` compares the routes only when it has `roles`, so an app object without them keeps working in
tests. `composeServer` is strict: it throws when the app carries no registry or another one than `devLogin`.

## Data changes (with grants)

No migration, no grant, no policy. Only generated TypeScript changes (PR 1):

- `scripts/db/kit-tables.mjs` holds the fixed list of kit tables and views, each marked `core` or `seed`. `seed` are the two tables of the files feature,
  `public.files` and `app.file_deletions`; all others are `core`. Ticket 58 reuses this list for the reserved names.
- `src/core/api/db/schema.ts` holds exactly the `core` rows. It imports only `drizzle-orm` and `src/core/shared/ids.ts`.
- `src/api/db/schema.ts` gets `export * from '#core/api/db/schema.ts'` and every other table. Existing imports in the app keep working.
- A `core` row whose id brand is not in core, and a listed table that is missing from the database, make the generator fail. A table that is
  not on the list goes to the app schema, never an error: an app has its own tables. That the list is complete is checked by a test that stays in the template (AC-4).
- If an app migration changes a `core` table, the core schema comes out different. `check:snapshot` is then red and the file may not be changed in an
  app: that is a lesson.

## Routes and error codes

No new route. Method, path, permission, input, output, rate limit, error order and codes stay as in the specs named above.

| Method | Path | Permission | Moves in |
|---|---|---|---|
| GET | `/me` | `me:read` | PR 2 |
| GET | `/accounts` | `accounts:read` | PR 2 |
| POST, DELETE | the nine actions under `/accounts` | `accounts:invite`, `accounts:manage` | contract PR 2, route PR 3 |
| PATCH, GET, POST, DELETE | the six other routes under `/me` | `me:update`, or what the contract has now | PR 5 |

Path parameters keep their schema (`id`: text of 1 to `MAX_ID_LENGTH` characters, otherwise `VALIDATION`) and the order role, MFA, input, row. The account
error codes become entries of `coreErrorCodes`. `statusFor` gives an app code 409 by default and a core code its own entry, so each
one gets 409 there and the answer does not change.

### Kit part of the registers

| Register | Kit part | App part | Duplicate or wrong key |
|---|---|---|---|
| permissions | `src/core/shared/permissions.ts` (new) | `src/shared/permissions.ts`: own table and grants | `definePermissions` throws at load; with `defineRoles({})` a grant for a base role is not a type error, only this throw |
| error codes | `src/core/shared/errors.ts` | `src/shared/errors.ts` | `defineErrorCodes` throws, as now |
| limits | `src/core/shared/limits.ts` (`ACCOUNTS_PAGE_SIZE`, `MAX_NAME_LENGTH`) | `src/shared/limits.ts`: own limits; `RATE_LIMITS` stays there, `APP_LIMITS` starts empty | `src/shared/limits.test.ts` fails (AC-32) |
| audit actions | the database, prefix `core.` | `src/shared/audit.ts` | `defineAuditActions` throws, as now. Nothing moves |
| error texts | `src/core/web/copy/errors.ts` | `src/web/copy/errors.ts` | override allowed |
| screen texts | `src/core/web/copy/account.ts` (new) | `src/web/copy/ui.ts` | override allowed; an unknown key is a type error and throws |
| role names | — | `roleLabels` in `src/web/copy/ui.ts`, for every role, as now | a missing role is a type error |

### Public surface

Function bodies are left out. Folders: contracts, paths, schemas and mail texts in `src/core/shared/account/`; routes, services, invitation mail and login policy in
`src/core/api/account/`; provider, session and one folder per flow (`accounts`, `login`, `invitation`, `own-account`, later `overviews`) in `src/core/web/account/`.

```ts
// src/core/shared/can.ts: the part of the app's table that core needs. Without `names`, so a wider table fits a narrower one.
export type PermissionCheck<P extends string> = Omit<Permissions<P>, 'names'>;
export function definePermissions<Name extends string, const T extends Table>(
  roles: Roles<Name>,
  own: T,
  grants?: Readonly<Partial<Record<Exclude<Name, BaseRole>, readonly KitPermission[]>>>,
): Permissions<KitPermission | (keyof T & string)>;
// createContracts takes Pick<Permissions<P>, 'names'>, so a constant contract needs no table of the app.
// createRouteKit and GuardConfig take PermissionCheck.

// src/core/shared/account/
export interface AccountPaths {
  readonly login: string; // /login
  readonly invitation: string; // /uitnodiging
  readonly account: string; // /account
  readonly emailConfirm: string; // /email-bevestigen
  readonly accounts: string; // /admin/accounts
  readonly home: string; // / : an app screen, the start after login
  readonly adminHome: string; // /admin : an app screen, the start for whoever has accounts:read
}
export function defineAccountPaths(own: Partial<AccountPaths>): AccountPaths;
export function createAccountContracts(roles: Roles): {
  readonly all: readonly [/* the seventeen contracts */];
  readonly accountsSearch: ListSearch;
  readonly inviteInput: z.ZodObject;
  readonly roles: Roles;
  // Also by name what the app and the tests need: the three contracts that depend on the roles, `meOutput` and `accountItem`.
};
export type AccountContracts = ReturnType<typeof createAccountContracts>;

// src/core/api/account/
// services.ts, imported from there; index.ts takes only its type. This is the interface of PR 3; the whole one is under "Own account (PR 5)".
export interface AccountServices {
  readonly invitations: {
    readonly invite: (
      input: { readonly name: string; readonly email: string },
      beforeMail: (userId: string) => Promise<void>,
      lifecycle?: Pick<InvitationLifecycle, 'afterRollback'>,
    ) => Promise<{ userId: string }>;
    readonly reinvite: (userId: string) => Promise<void>;
    readonly revoke: (userId: string) => Promise<void>;
    readonly sendResetLink: (userId: string) => Promise<void>;
  };
  readonly sessions: { readonly revokeAll: (userId: string) => Promise<void> };
}
export function createAccountServices(auth: Auth): AccountServices;
// me.ts: the type every route factory of the module takes
export type DefineAccountRoute = ReturnType<typeof createRouteKit<KitPermission, AccountServices>>['defineRoute'];
// index.ts: the services come in through ctx.services, not through this configuration
export function createAccountApi(config: {
  readonly permissions: PermissionCheck<KitPermission>;
  readonly contracts: AccountContracts;
}): readonly RouteDef<Contract, AccountServices>[];

// src/core/api/server/compose.ts: replaces `invitationMail` (PR 4) and `loginRequiresMfa` (PR 6)
readonly account: {
  readonly paths: AccountPaths;
  readonly mailTexts: AccountMailTexts; // {} for the kit texts; required, so an app that forgets to pass its own does not compile; TextOverrides<typeof invitationMailTexts>
};

// src/core/api/auth: AuthConfig (and so CreateAuthConfig) gets `readonly paths: AccountPaths` (PR 4), required, so a caller that forgets it does not compile.

// src/core/web/copy/override.ts (ticket 51); from PR 4 in src/core/shared/override-texts.ts, and the old path passes it on
export function overrideTexts<const T extends object>(kit: T, own: TextOverrides<T>): TextsOf<T>;

// src/core/web/account/
export function createAccountWeb(config: {
  readonly permissions: PermissionCheck<KitPermission>;
  readonly contracts: AccountContracts;
  readonly paths: AccountPaths;
  readonly texts: AccountTexts;
  readonly roleLabels: Readonly<Record<string, string>>;
}): AccountWeb;
export interface AccountWeb {
  // One entry per screen, each with its own type, so the router keeps the type of its search. No entry for a missing option.
  readonly routes: { readonly accounts: { readonly beforeLoad: …; readonly validateSearch: … } /* later screens follow */ };
  // For the app's own guard: createGuard({ permissions, ...account.guardConfig }).
  readonly guardConfig: Omit<GuardConfig<string, AccountRouterContext>, 'permissions'>;
  // What the screens read through useAccount().
  readonly texts: AccountTexts;
  readonly paths: AccountPaths;
  readonly contracts: AccountContracts; // roles for the filter and the invite form, inviteInput, accountsSearch
  readonly roleLabel: (role: string) => string; // a role without a name shows its own name, as now
  readonly loginHref: (search: LoginSearch) => string;
  readonly safeRedirect: (target: string | undefined) => string | null;
  readonly homeFor: (actor: CanActor) => string;
  readonly actorFromMe: (me: { readonly role: string }) => CanActor;
}
export interface AccountRouterContext { readonly queryClient: QueryClient }
export const meQuery: …; // queryOptions on GET /me; needs no configuration
export function expireSession(queryClient: QueryClient): boolean;
export function useMe(): UseQueryResult<Me>;
export function useLogout(): UseMutationResult; // to the login path in force
export function useSameUser(): () => () => boolean; // call at the start of long work; the answer: still the same user?
export function AccountProvider(props: { readonly account: AccountWeb; readonly children: ReactNode }): ReactNode;
export function useAccount(): AccountWeb; // throws without a provider
```

How this stays free of app types:

- **Roles.** `Roles.names` is typed as text, so `z.enum(roles.names)` gives `string`. The contract types therefore do not depend on the registry, only
  the accepted values do. Contracts without a role field are constants; `createAccountContracts` makes only the role-dependent ones.
- **API client.** The module calls `createApiClient<AccountContracts['all']>()` itself. The factory takes no argument and keeps no state.
- **Auth client.** `src/core/web/lib/auth.ts` stays out of the entry and is no part of `AccountWeb`. The screens that need it (login, invitation, own account) import it statically in their own chunk: through
  `src/web/lib/auth.ts` (withdrawn) while they are in the app, directly after their move; that app file disappears in PR 6. `useLogout` is in the entry and loads it with `await import('../lib/auth.ts')` inside its `mutationFn`, then calls
  `createAuthApi(window.location.origin).signOut()`. Only a failure of that import becomes an error class of its own inside `src/core/web/account/queries.ts`, and `onError` shows `texts.signOut.notLoaded` for it; every other error keeps
  `useErrorText()`. No new error code, no preloading, and no automatic reload. The app keeps no failed
  promise; whether the browser asks again for a module that failed differs, so the text says to reload.
- **No `window` at load.** `createAccountWeb` does not touch `window`: `src/web/lib/session.ts` loads it, and the session tests run in the node project.
- **Paths.** The router types `to` with the routes of the app, also inside core. Core uses `href`, like `src/core/web/lib/guard.ts` does, and reads
  search with `useSearch({ strict: false })` followed by its own schema.
- **Constants from texts or roles.** What a screen computes at load today, such as the filter options, moves into the component.
- **Error texts.** A screen that imports `errorTexts` today uses `useErrorText()({ code })`; the invite dialog, which replaces one text, reads the whole map with a new `useErrorTexts()` next to it.
- **Services.** `AppServices extends AccountServices`; the app spreads `createAccountServices(auth)` into its own object ("Account actions (PR 3)"), and from PR 5 `composeServer` refuses another service under one of its names.
- **Bundle.** `createAccountWeb` imports no screen. Only the route file does, so the router plugin keeps splitting per screen.

### Account actions (PR 3)

A move: every answer, audit row, mail row and order of steps stays. The nine handlers of `src/api/routes/accounts.ts` (withdrawn) go to `src/core/api/account/actions.ts`, one factory per
route in the form of `createMeRoute`, and the old file goes away. The list stays in `accounts.ts` there: it carries its own query and row parser, which no action uses; R-WORK-09 (one file per resource) is about the app. `src/core/api/account/services.ts` gets the two groups of services.

- **Routes.** `createAccountApi` makes one kit, `createRouteKit<KitPermission, AccountServices>`, and returns eleven routes: the two of PR 2 and the nine actions. `src/api/app.ts` keeps its one
  spread and drops the import and the nine names. A route that asks for `AccountServices` fits `createApp<AppServices>` because `AppServices` extends it; no `as`, no extra argument.
- **Services in the app.** Until PR 5 `src/api/services.ts` keeps `profile`, `files` and three functions of `sessions`:

  ```ts
  export interface AppServices extends AccountServices {
    readonly profile: { /* rename, confirmEmail: as now */ };
    readonly sessions: AccountServices['sessions'] & { /* list, revoke, revokeOthers: as now */ };
    readonly files: FileService;
  }
  // createServices(auth, deps = {}) keeps its signature:
  const account = createAccountServices(auth);
  return { ...account, files, profile, sessions: { ...account.sessions, list, revoke, revokeOthers } };
  ```

  `createServices`, `src/api/kit.ts`, `src/api/server.ts` and `BuildAppConfig` do not change.
- **Error translation.** One private `translate` per file, each for the classes that its own functions can throw. Core so never names `EMAIL_LINK_INVALID` while that is an app code. Any other error
  passes through as the same object, and `sessions.revokeAll` translates nothing, as now.

  | Class of core auth | Code | Thrown by | Translated in |
  |---|---|---|---|
  | `AccountExistsError` | `ALREADY_EXISTS` | `inviteUser` | core, PR 3 |
  | `AccountNotFoundError` | `NOT_FOUND` | `reinviteUser`, `revokeInvitation`, `sendResetLink` | core, PR 3 |
  | `AccountAlreadyActiveError` | `ALREADY_ACTIVE` | `reinviteUser`, `revokeInvitation` | core, PR 3 |
  | `SessionNotFoundError` | `NOT_FOUND` | `revokeOwnSession` | core, PR 5 |
  | `CurrentSessionError` | `VALIDATION` | `revokeOwnSession` | core, PR 5 |
  | `EmailLinkInvalidError` | `EMAIL_LINK_INVALID` | `confirmEmail` | core, PR 5 |

- **Audit.** The module keeps `defineAuditActions({})` and calls no `ctx.audit`: that function refuses names with `core.`. The rows come from the database functions the handlers already call:
  `app.assign_role` (invite: the role change), `app.audit_account_action` (invite, reinvite, revoke, reset link), `app.set_account_blocked`, `app.set_account_deactivated` and `app.delete_account`. Only the comment in
  `src/core/api/account/index.ts` that the module only reads becomes untrue and changes.
- **Error codes.** The six codes leave the list in `src/shared/errors.ts` and their texts leave `src/web/copy/errors.ts`; `overrideTexts(coreErrorTexts, {})` there passes them on, so an app can still change one. In
  `src/core/api/errors.ts` each gets its own 409. The texts, word for word:

  | Code | Text |
  |---|---|
  | `ALREADY_ACTIVE` | This account is already active. A new invitation is not needed. |
  | `LAST_ADMIN` | At least one administrator must remain. |
  | `OWN_ACCOUNT` | You cannot do this with your own account. |
  | `ACCOUNT_INVITED` | This account is not active yet. Invite again or revoke the invitation. |
  | `ACCOUNT_BLOCKED` | This account is blocked. Unblock it first. |
  | `ACCOUNT_DEACTIVATED` | Email address or password is incorrect. |

- **Facts script.** `sourceOf` in `scripts/kit/facts-sections.mjs` takes the handler folder from the routes that `createAccountApi({ permissions, contracts: accountContracts })` returns, by identity of the contract, instead of
  from two names. It is exported as `sourceOf(contract, { account, handled })`, with `handled` the set of those contracts, so a test can give it another set. The place of the contract still follows from `account.all`.
  This is why `index.ts` imports only the type of the services: a value import would load Better Auth and `pg` for a list of routes.

### Invitation and mail (PR 4)

A move for an app that sets nothing: screen, links, mail, answers and order of steps stay. New for an app only: the path of the screen and the texts of the invitation mail.

```ts
// src/core/shared/override-texts.ts (new): TextsOf, TextOverrides and overrideTexts, moved unchanged
// src/core/web/copy/override.ts keeps its path for the app and only passes on:
export { overrideTexts, type TextOverrides, type TextsOf } from '../../shared/override-texts.ts';

// src/core/shared/account/paths.ts: AccountPaths and the defaults get `invitation: '/uitnodiging'`

// src/core/shared/account/schemas.ts (new): newPasswordInput, moved word for word

// src/core/shared/account/mail-texts.ts (spec ui-language, part C)
export const invitationMailTextSets: Readonly<Record<UiLanguage, InvitationMailTexts>>;
export const invitationMailTexts: InvitationMailTexts; // the set for DEFAULT_UI_LANGUAGE
export type AccountMailTexts = TextOverrides<typeof invitationMailTextsEn>;

// src/core/api/account/invitation-mail.ts: lays the app's wording over the selected set
export function createInvitationMail(config: {
  readonly appName: string;
  readonly texts: AccountMailTexts;
  readonly language?: MailLanguage | undefined;
}): (invitation: Invitation) => Mail;

// src/core/web/account/invitation/search.ts (new): the schema of the route of today, both keys with .catch(undefined)
export const invitationSearch: z.ZodObject; // { token?: string; soort?: 'uitnodiging' | 'reset' }

// src/core/web/account/types.ts: AccountScreen = 'accounts' | 'invitation'; AccountRoutes gets
readonly invitation: { readonly validateSearch: typeof invitationSearch }; // no beforeLoad: public

// src/core/web/account/invitation/invitation-page.tsx (new): no props
export function InvitationPage(): ReactNode;
```

- **Where `overrideTexts` lives.** The production image has no `src/core/web` (`Dockerfile`, the `COPY` lines) and `api-niet-naar-web` refuses the import, so the API cannot take it from there. `src/web/copy/ui.ts` and
  `src/web/copy/errors.ts` of every app import the old path, so that one stays as a file that only passes on; its test stays there too and so proves both. Core code imports the new path: `types.ts` of the module, `mail-texts.ts` and `invitation-mail.ts`.
- **Mail.** `mail-texts.en.ts` defines the keys and `mail-texts.nl.ts` implements the same shape. `createInvitationMail` uses the selected invitation set, locale and fallback link wording from `language`. Without it, core uses its defaults. `createInvitationMail` calls `overrideTexts` before anything is sent, so a wrong key stops the server at startup. An own text has the kind of the kit text: a function stays a function, but may ignore its argument.
  It never gets the link: address, link and app name in the footer stay core's. All parts except the subject go through `renderMail`, which escapes HTML and turns a line break into a space, so markup in an own text shows as text.
  Only `greeting` gets something a user typed (the name); `subject` gets only the app name, so no user input reaches a mail header. `days` is `INVITATION_TTL_SECONDS` in days.
- **One place for the own mail texts.** The server and `scripts/db/recovery-steps.mjs` (for `admin:create` and `account:recover`) both send this mail. The app therefore exports its overrides from `src/shared/account.ts` as `accountMailTexts` (`{}` by default) and both pass that one; a literal in
  `src/api/server.ts` would leave the commands with the kit wording. That file imports only the type of the texts, so the kit mail text stays out of the browser. It is an owner path in an app (`.claude/gates.json`), which fits a mail that carries a login link.
- **Server.** `ServerConfig` loses `invitationMail` and gets `account`; `loginRequiresMfa` stays beside it until PR 6. `composeServer` makes the mail function first and passes `paths: config.account.paths` to `createAuth`. The app passes
  `account: { paths: accountPaths, mailTexts: accountMailTexts }`.
- **Links.** `INVITATION_PATH` goes; its only user is `invitationLink` in `src/core/api/auth/options.ts`, which takes `config.paths.invitation`. `&soort=reset`, the encoding of the token and the reset mail stay. `createMailing` keeps
  `EMAIL_CONFIRM_PATH` and `MailingConfig` does not change until PR 5, although `AuthConfig` already has all `paths`.
- **`mailTexts` and `texts` are required**, with `{}` for the kit wording: an optional field that a caller forgets would send the kit text of an app with its own, without an error.
- **`paths` is required.** Core tests pass `defineAccountPaths({})`; the scripts, `test/` and `e2e/support/` pass `accountPaths`. The scripts can load `src/shared/account.ts`: it reaches only `src/shared` and `src/core/shared`, by the `imports` of `package.json`, without an environment
  variable. They run from a checkout and are not in the image; `src/api/server.ts` is, together with both folders.
- **Screen.** What changes is only where it gets its input:

  | Today | In core |
  |---|---|
  | `token` and `soort` as props of the route file | `invitationSearch.parse(useSearch({ strict: false }))`; `soort` defaults to `'uitnodiging'` in the component. The schema never throws, also not the second time |
  | `copy.invitation` | `useAccount().texts.invitation`, the group word for word in `src/core/web/copy/account.ts` |
  | `copy.login.visibilityLabel` | `useAccount().texts.login.visibilityLabel` |
  | `errorTexts.INVITATION_INVALID`, `errorTexts.RESET_LINK_INVALID` | `useErrorText()({ code: … })` |
  | `auth.setPassword` of `src/web/lib/auth.ts` (withdrawn) | `createAuthApi(window.location.origin).setPassword(…)` inside the submit, with a static import in the chunk of this screen |
  | `navigate({ to: '/login', search })` | `navigate({ href: loginHref(…) })` with `{ gewijzigd: true }` after a reset, otherwise `{ ingesteld: true }` |

  A `href` without a scheme stays a navigation inside the router, with its search, and adds a step to the history as now; the page does not reload. `useLogout` does the same.
- **The label "Wachtwoord tonen"** is also used by the login page and two sections of the own account, still in the app. The kit texts get a group `login` with only `visibilityLabel`; the app keeps its own group `login` below the spread, which wins until PR 6
  moves the rest. The type `AccountTexts` demands the key there, so an app that has its own wording keeps it on this screen without doing anything.
- **Schema.** Only this screen uses `newPasswordInput`. `changePasswordInput` has the same limits and stays in the app until PR 5.
- **Route.** `src/web/routes/uitnodiging.tsx` becomes the thin form with `accountRoutes.invitation` and `InvitationPage`. `ACCOUNT_SCREENS` in `eslint.config.js` gets a row for it, so the public options accept no other screen, and the exception by file name goes.
- **Error codes.** The three codes and their texts move as in PR 3; each gets 409 in `src/core/api/errors.ts`. No API route of `defineRoute` throws them: the web makes them from the answers of Better Auth, whose 400 and 503 stay. The texts, word for word:

  | Code | Text |
  |---|---|
  | `INVITATION_INVALID` | This invitation has expired or has already been used. Ask an administrator for a new one. |
  | `RESET_LINK_INVALID` | This link has expired or has already been used. Ask an administrator for a new one. |
  | `AUTH_BUSY` | This is temporarily unavailable. Try again in a minute. |

### Own account (PR 5)

A move for an app that sets nothing: both screens, the six routes, the links in the mails, answers and order of steps stay. New for an app: the paths `account` and `emailConfirm`, the texts of both screens through the overrides, and one refusal: a server whose app replaces an account service of the kit does not start.

```ts
// src/core/shared/account/paths.ts: AccountPaths and the defaults get `account: '/account'` and `emailConfirm: '/email-bevestigen'`

// src/core/shared/account/contracts.ts: from src/shared/contracts/me.ts (withdrawn), word for word, as constants because none has a role field that depends on the registry
export const renameContract, sessionsListContract, revokeSessionContract, revokeOtherSessionsContract, confirmEmailContract, exportContract;
export const renameInput, sessionItem, exportCore, exportOutput;
// `names` gets 'me:update' and 'app.use'; `all` becomes the tuple of seventeen

// src/core/shared/account/schemas.ts: generateBackupCodesInput, changePasswordInput, changeEmailInput, word for word

// src/core/api/account/services.ts: the whole interface
export interface AccountServices {
  readonly invitations: { /* as in PR 3 */ };
  readonly profile: {
    readonly rename: (userId: string, name: string) => Promise<void>;
    readonly confirmEmail: (who: SessionOwner & { readonly name: string }, token: string, headers: Headers) => Promise<'old' | 'new'>; // until eigen-account/AC-50: 'oud' | 'nieuw'
  };
  readonly sessions: {
    readonly revokeAll: (userId: string) => Promise<void>;
    readonly list: (who: SessionOwner) => Promise<OwnSession[]>;
    readonly revoke: (who: SessionOwner, id: string) => Promise<void>;
    readonly revokeOthers: (who: SessionOwner) => Promise<void>;
  };
}
export function createAccountServices(auth: Auth): AccountServices;
// Throws when `invitations`, `profile` or `sessions` is in `services` and is not an object that createAccountServices made; otherwise returns `services` itself
export function requireKitAccountServices<Services>(services: Services): Services;

// src/core/api/account/own-account.ts: one factory per route, in the form of actions.ts
export function createRenameRoute, createSessionsListRoute, createRevokeSessionRoute, createRevokeOtherSessionsRoute, createConfirmEmailRoute, createExportRoute; // (defineRoute: DefineAccountRoute) => RouteDef

// src/core/api/auth/mailing.ts: EMAIL_CONFIRM_PATH goes
export interface MailingConfig { /* origin, sendMail, appName as now */ readonly paths: Pick<AccountPaths, 'emailConfirm'> }

// src/core/web/account/own-account/search.ts: the schema of the route of today
export const emailConfirmSearch: z.ZodObject; // { token?: string }, with .catch(undefined)

// src/core/web/account/types.ts: AccountScreen gets 'account' | 'emailConfirm'; AccountRoutes gets
readonly account: { readonly beforeLoad: … }; // guard('me:update')
readonly emailConfirm: { readonly beforeLoad: …; readonly validateSearch: typeof emailConfirmSearch }; // guard('me:update')

// src/core/web/account/own-account/account-page.tsx and email-confirm-page.tsx: no props
export function AccountPage(): ReactNode;
export function EmailConfirmPage(): ReactNode;
// src/core/web/account/own-account/backup-codes-list.tsx: props as now
```

- **Files.** The ten files of `src/web/features/account/` go to `src/core/web/account/own-account/` under the same names; `search.ts` is the only addition. The six routes of `src/api/routes/me.ts` (withdrawn) go to `own-account.ts`; `GET /me` stays in `me.ts` of the module. `Section` goes to
  `src/core/web/ui/section.tsx` and `src/web/ui/kit.ts` exports it from there. The four old places go away: the feature folder, the route file, the contract file and the old `Section`.
- **Routes.** `createAccountApi` returns seventeen routes, one for each contract of `contracts.all`. `src/api/app.ts` drops the import and the six names, `src/shared/contracts/index.ts` the six contracts. Permission, rate limit, error order and answers stay.
- **Screens.** What changes is only where they get their input:

  | Today | In core |
  |---|---|
  | `copy.account`, `copy.backupCodes` | `useAccount().texts.account` and `.backupCodes`, both groups word for word in `src/core/web/copy/account.ts` |
  | `copy.login.visibilityLabel` (password and backup codes section) | `useAccount().texts.login.visibilityLabel` |
  | `errorTexts.EMAIL_LINK_INVALID` | `useErrorText()({ code: 'EMAIL_LINK_INVALID' })` |
  | `token` as a prop of the route file | `emailConfirmSearch.parse(useSearch({ strict: false }))`; the schema never throws |
  | `TextLink href="/account"` | `TextLink href={paths.account}` |
  | `api` of `src/web/lib/api.ts` | the client in `src/core/web/account/api.ts` |
  | `auth` of `src/web/lib/auth.ts` (withdrawn) | `createAuthApi(window.location.origin)` inside each `mutationFn`, with a static import in the chunk of these screens |
  | components from the barrel of the app | the same ones from `src/core/web/ui` |
  | schemas from `src/shared/schemas/auth.ts` (withdrawn) and `src/shared/contracts/me.ts` (withdrawn) | `src/core/shared/account/` |

  Order of the sections, the condition on the backup codes section, query keys and what each mutation invalidates stay, the account list (`['accounts']`) after step 2 included.
- **Route files.** `src/web/routes/_app/account.tsx` and `email-bevestigen.tsx` there become the thin form with `accountRoutes.account` and `accountRoutes.emailConfirm`. `ACCOUNT_SCREENS` in `eslint.config.js` gets a row for each.
- **Return path.** A visitor who opens the link signed out goes, as now, to the login path with `redirect` set to the whole address, token included, and comes back after signing in. The guard and `safeRedirect` already read the login path in force; nothing changes there.
- **Services in the app.** `src/api/services.ts` keeps only what is the app's own:

  ```ts
  export interface AppServices extends AccountServices {
    readonly files: FileService;
  }
  // createServices(auth, deps = {}) keeps its signature:
  return { ...createAccountServices(auth), files: deps.files ?? createFileService(undefined) };
  ```

- **Own account service refused (OV-5).** `createAccountServices` freezes its three group objects (`Object.freeze`) and puts them in a module-level `WeakSet`; `composeServer` calls `requireKitAccountServices(config.createServices(…))` before `buildApp`. The check goes by identity, so it also refuses a group that an app rebuilt by hand
  (`sessions: { ...account.sessions, revokeAll: own }`) and the form of `src/api/services.ts` from PR 3. The error names the key and says to spread `createAccountServices(auth)` unchanged. The names come from an object that `satisfies Record<keyof AccountServices, true>`, so a fourth group cannot be forgotten;
  the value is read with `Reflect.get` as `unknown`, so there is no `as` and a getter of a class counts too.
  - The freeze and the `WeakSet` have the shape of `issued` in `src/core/api/integrations/reading.ts`. It only remembers which objects core made and holds no input of an app, so it is not the registration that R-LAYER-02 forbids.
  - A name that is absent passes: the compiler already asks for it, because the routes of the module need `AccountServices`. Services in a test without these names keep working, and `Services` stays free in type.
  - Not chosen: the check in `createApp` (refuses the stubs of `test/security/`); core makes the services and hands them to `createServices` (changes that signature and `create-server/AC-12`); core lays its own over those of the app (the own one then disappears without a word).
  - A group is closed as a whole: an app that only adds a function to it (`sessions: { ...account.sessions, listAll: own }`) is refused too, because the check cannot tell an addition from a replacement by looking at the object. The way out is a group with an own name (`ownSessions: { listAll }`), which `AppServices` declares next to `files`.
  - The freeze closes the other way in: assigning to a function of a group, or `Object.assign` on it, throws at that moment (AC-72). No test in the repo spies on or writes to a group.
  - It stops a mistake, not intent: a service that an app replaces inside its own `buildApp` is not seen.
- **Error translation.** Two private functions in `services.ts`: that of `invitations` stays as in PR 3 (AC-42 pins that it passes the other classes on), the new one covers only `sessions.revoke` and `profile.confirmEmail`. `rename`, `list` and `revokeOthers` translate nothing, as now.
- **Mail.** `createMailing` builds both links of an email change from `config.paths.emailConfirm`. `createAuth` already gets all paths and passes its whole configuration, so no caller outside core changes. The texts of these mails stay fixed.
- **Permission.** `me:update` goes from the own table to the kit row `{ roles: ['user', 'admin'] }`. A grant to an own role without `beheer` is allowed, because `user` has it.
- **Error codes.** As in PR 3: out of `src/shared/errors.ts` and `src/web/copy/errors.ts`, 409 each in `src/core/api/errors.ts`. The web makes `WRONG_PASSWORD` and `SESSION_NOT_FRESH` from answers of Better Auth, whose own statuses stay. The first text stays a constant of its own, because the secret scan reads it as a password. The texts, word for word:

  | Code | Text |
  |---|---|
  | `WRONG_PASSWORD` | Your current password is incorrect. |
  | `SESSION_NOT_FRESH` | Sign in again to change this. |
  | `EMAIL_LINK_INVALID` | This link has expired or has already been used. Request the change again. |

- **Login page, until PR 6.** It stays in the app and imports `BackupCodesList` from `#core/web/account/own-account/backup-codes-list.tsx`. That component reads its text through `useAccount()`, which works there because `AccountProvider` stands in `__root.tsx`. The page keeps `copy.backupCodes.title` and `.explanation`,
  which now come in through the spread, and so show an override of the app too. `src/web/lib/auth.ts` (withdrawn) has only the login left as its user.
- **Text groups the app keeps:** `login`, `totp`, `backupCode` and `totpSetup` until PR 6, and for good everything outside the module, such as `nav`, `menu` (with "Mijn account" in the profile menu) and `home`.
- **Bundle.** The six contracts and `emailConfirmSearch` enter the entry; the texts were already in it. The screens, their `queries.ts` (it imports the sign-in client, AC-35), `schemas.ts` and `Section` stay out (AC-71). The budget stays 175 kB; the developer measures again and records it in the comment of `src/web/bundle-budget.ts`.
- **ST-23** (own sections of an app on this page) is not built here. The page stays a plain list of sections in one component without props, so a later slot changes no signature.

### Login (PR 6)

A move for an app that sets nothing: the screen with its steps, the notices, the return path, answers and order of steps stay. Different for an app: the texts of the four groups can be overridden, the login policy is fixed (OV-2), and a server with a second role registry does not start (AC-31).

```ts
// src/core/web/account/login/search.ts: the schema of the route of today, every key with .catch(undefined), so it never throws
export const loginSearch: z.ZodObject; // { redirect?: string; ingesteld?: boolean; gewijzigd?: boolean; sessie?: 'verlopen' }

// src/core/web/account/types.ts: takes only the type of loginSearch, and nothing from skip-sign-in.ts
export type LoginBeforeLoad = (options: {
  readonly context: AccountRouterContext;
  readonly search: z.output<typeof loginSearch>;
}) => Promise<void>;
// AccountScreen gets 'login'; AccountRoutes gets
readonly login: { readonly beforeLoad: LoginBeforeLoad; readonly validateSearch: typeof loginSearch }; // public: no can() guard

// src/core/web/account/login/skip-sign-in.ts: the beforeLoad of the route of today, word for word; takes both types from types.ts
export function skipSignIn(session: Pick<AccountWeb, 'homeFor' | 'actorFromMe'>): LoginBeforeLoad;

// src/core/web/account/login/queries.ts
export function useFinishLogin(redirect: string | undefined): () => Promise<void>;
// src/core/web/account/login/login-page.tsx: no props
export function LoginPage(): ReactNode;

// src/core/shared/account/schemas.ts: loginInput, totpInput, backupCodeInput, word for word

// src/core/api/account/login-policy.ts: the registry comes in as an argument
export function createLoginPolicy(roles: Roles, withUser: WithUser): (userId: string) => Promise<boolean>;

// src/core/api/server/compose.ts: ServerConfig loses loginRequiresMfa; createAuth gets
loginRequiresMfa: createLoginPolicy(config.devLogin.roles, withUser), // the guarded withUser

// src/core/api/route/kit.ts: RouteDef gets
readonly roles: Roles; // permissions.roles, filled by defineRoute and definePartnerRoute
// src/core/api/http/create-app.ts: App gets
readonly roles?: Roles; // config.roles, absent when createApp was given none
```

- **Compiled.** A throwaway copy with these signatures compiles without `as`, and the route file, the router and the tests of `src/web/` accept the spread as it is. dependency-cruiser, run there as the ratchet runs it, finds nothing in `src/`.
- **`LoginBeforeLoad` stands in `types.ts`.** Next to `skipSignIn` it makes two cycles that `geen-cycles` refuses, because type imports count: `skip-sign-in.ts` → `types.ts` → back, and `skip-sign-in.ts` → `queries.ts` → `provider.tsx` → `types.ts` → back. `login/search.ts` imports only zod, so `types.ts` can take its type.
- **Screen.** What changes is only where it gets its input:

  | Today | In core |
  |---|---|
  | `notice` and `redirect` as props of the route file | `loginSearch.parse(useSearch({ strict: false }))`; the order stays `ingesteld`, `gewijzigd`, `sessie`, and only the first one shows |
  | `copy.login`, `copy.totp`, `copy.backupCode`, `copy.totpSetup`, `copy.backupCodes` | the same groups of `useAccount().texts`; the first four move word for word to `src/core/web/copy/account.ts` |
  | `auth` of `src/web/lib/auth.ts` (withdrawn) | `createAuthApi(window.location.origin)` inside each submit, with a static import in the chunk of this screen |
  | `account.safeRedirect`, and `homeFor`, `actorFromMe` and `meQuery` of `src/web/lib/session.ts` | `useAccount()` and `src/core/web/account/queries.ts` |
  | components from the barrel of the app | the same ones from `src/core/web/ui` |
  | schemas from `src/shared/schemas/auth.ts` (withdrawn) | `src/core/shared/account/schemas.ts` |

- **What stays exactly so**, because it is easy to lose in a move: `sessie=verlopen` skips the look for a session, so the form shows although the server session may still live (spec idle-sign-out); every other failure of `GET /me` in `beforeLoad` also shows the form, whatever the error is (known, not
  changed here); after the password only `MFA_REQUIRED` leads to enrolment; the recovery codes show after the first correct code and before `GET /me`; password, key and codes stay in the memory of the page.
- **Dead text.** `totpSetup.code` is read nowhere: the enrolment form shows `totp.code`. It moves along unchanged, because this PR changes no text.
- **Route.** `src/web/routes/login.tsx` becomes the thin form with `accountRoutes.login` and `LoginPage`. `ACCOUNT_SCREENS` in both ESLint configs gets a row for it, so the public options open no other screen, and the list of exceptions of `route-guard` is empty. The message becomes: "Every screen route in src/web/routes sets
  `beforeLoad: guard('<permissie>')` in createFileRoute(…)({ … }), with guard from '#web/lib/session.ts', or is the thin form of a screen of the account module: `{ ...accountRoutes.<screen>, component: <Page> }` (R-WEB-01, R-EXC-03)."
- **Public, with a `beforeLoad`.** The registration test calls a screen public when it has no `beforeLoad`. Login has one that is no guard, so inside the layout `_app` it would pass the test, while a visitor is sent from login to login without end. The test therefore names the public screens, `invitation` and `login` (AC-90).
- **Literal `/login` in the app.** `src/web/lib/router.ts` and `src/web/features/layout/app-layout.tsx` keep `to: '/login'`: they navigate with the typed routes of the app, and after a rename the compiler names both. The search type still follows `loginSearch`, through the spread.
- **What the policy does.** It decides when a sign-in counts as completed, for "Laatst ingelogd" (`completeLogin` and `prepareChallenge` in `src/core/api/auth/account-lifecycle.ts`). It does not enforce MFA: `check` in `src/core/shared/can.ts` and `app.is_mfa_admin()` do, both by registry. So the answer of an own policy, true or false, never protected anything, and nothing is lost with it.
- **An own policy that throws** is different: it does refuse. `completeLogin` then ends the new session of a user without a second step who signs in with the password, and `prepareChallenge` fails a request for the second step inside a session without MFA. An app that refused users that way loses the refusal, and there is no other place for it: a lesson.
- **MFA for an own role** comes only with `beheer: true`, in both places that must match (`docs/golden-path.md`): `defineRoles` in `src/shared/roles.ts`, and a migration with `select app.register_role('<role>', true);`, because the database reads `app.roles`. The role then passes every policy and function that asks `app.is_mfa_admin()`, so it reads
  the whole audit log and the roles of all users, and it counts for the last-admin rule. MFA without admin rights does not exist; an app that wants it has a lesson, not a setting.
- **Policy fixed.** `composeServer` makes the policy itself, from `devLogin.roles`. A `loginRequiresMfa` that is still passed is a type error in an object literal (TS2353), as in `src/api/server.ts` of the starter. A configuration built in a variable first gives no error, and the value has no effect (AC-26).
  Considered and not chosen: a refusal at startup when the field is still there. No app exists yet, and the owner approved a fixed policy, not another refusal. The type error, the fragment and AC-26 stay the whole answer; the PR shows this choice to the owner.
- **One registry.** `createApp` compares every route with `roles` when it was given one, in `checkConfig`, and the error names method and path: ``createApp: route GET /x was made with another role registry than `roles` ``. `composeServer` compares `app.roles` with `devLogin.roles` right after `buildApp` and throws, also when the app has none:
  "composeServer: the app has another role registry than devLogin; pass the same `roles` to createApp and devLogin". The comparison goes by identity, so two registries with the same roles are also refused. `createWebApp` gives an app without `roles`; it is made after the check.
- **Error codes.** As in PR 3 to 5: out of `src/shared/errors.ts` and `src/web/copy/errors.ts`, 409 each in `src/core/api/errors.ts`. The web makes them from the answers of Better Auth, whose own statuses (401) stay. The texts, word for word:

  | Code | Text |
  |---|---|
  | `INVALID_CREDENTIALS` | Email address or password is incorrect. |
  | `INVALID_TOTP` | This code is incorrect. Try again. |
  | `INVALID_BACKUP_CODE` | This recovery code is incorrect or has already been used. |

- **Files that go away:** `src/web/features/login/`, `src/web/lib/auth.ts` (withdrawn), `src/api/login-policy.ts` (withdrawn) and `src/shared/schemas/`. The last user of `src/web/lib/auth.ts` (withdrawn) was the login page.
- **Bundle.** Nothing new enters the entry: `loginSearch` and the `beforeLoad` were already in it through the route file, and the texts through `src/web/copy/`. The page, its `queries.ts`, the sign-in client and `schemas.ts` stay out (AC-92, AC-35, AC-71). Measured in the throwaway copy against the same copy without the move:
  entry 172,6 → 172,2 kB (budget 175), `/login` above the entry 39,0 → 39,2 (budget 45, the shared `schemas.ts` is a little larger). `src/web/bundle-budget.ts` records 172,2 and 38,6 today; the developer measures again and updates its comment. No budget changes.
- **Budget test.** `test/ui/bundle-budget.test.ts` is kit and finds the login chunk by the file name `src/web/routes/login.tsx`, so an app that renames that file gets a red test it may not edit. From now on it takes the dynamic route chunk whose static closure holds the module `src/core/web/account/login/login-page.tsx` (new), so also when the bundler puts that module in a shared chunk (AC-93). In the build of the throwaway copy that is exactly one chunk, the one of the login route.
  None or more than one fails: with two, another screen loads the login page too.

### Closing (PR 7)

No code moves and no screen changes. The tests of the module become `kit`, so an update replaces them and an app may no longer edit them. They must therefore pass in an app with own paths, own texts and own roles. Nothing moves for ST-22: its screens do not exist.

**Rule.** A test has the class of what it tests. A test of the account module is `kit`. A test of an app screen or an app register is `seed`, also when it signs in or names an account path. The layout `src/web/features/layout/app-layout.tsx` is such an app file: its menu, its reaction to another user in a second tab and its way out after a refused `/me` belong to the app.

| Decision | Files |
|---|---|
| **a. `kit`, unchanged** (18) | in `test/api/`: `account-audit-race`, `account-blocking`, `account-lifecycle`, `account-mail-failure`, `account-reset-link`, `account-revoke`, `accounts-audit`, `accounts-cursor-validation`, `accounts-uitnodiging-contract`, `e-maillengte`, `eigen-account`, `eigen-account-deel2`, `me`, `me-english-fields`, `me-tweestap`, `review-transactions`; `src/shared/contracts/accounts-cursor.test.ts`; `test/ui/typography-and-layout.test.ts`, which reads only kit sources |
| **b. `kit`, after a change** (26) | in `e2e/`: `account-blocking`, `account-delete`, `account-lifecycle`, `account-reset-link`, `account-revoke`, `backup-codes`, `eigen-account-deel2`, `lijstpagina`, `lijstpagina-sort`, `login-idle-sign-out`, `login-password-visibility`, `login-second-step`, `mail-outbox`, `me-export`, `rate-limit`; in `src/web/`: `account-deel2`, `account-herstelcodes`, `accounts-status-line`, `email-change-mail-failure`, `session-expiry`; in `test/api/`: `account-delete`, `accounts`, `accounts-english-sorts`, `accounts-search-escape` and `accounts-sort`, only for the rate limit, and `mail-outbox-reset`, only for the required policy |
| **c. stays `seed`** (15) | `e2e/login-user-switch.spec.ts`, `e2e/shell.spec.ts`; in `src/web/`: `logout-failure`, `routes`, `session-expiry-unsaved` (`leaveExpiredSession` of `src/web/lib/router.ts`), `session-switch-messages`, `session-switch-unfinished`, `session-user-switch`, `lib/session.test.ts`, `copy/word-list.test.ts`; `src/web/features/files/`: `files-page`, `upload-close`, `upload-user-switch`; `src/shared/email-length.test.ts` (the app passes the limit on); `test/api/files.int.test.ts` |
| **d. split** (5): the module part becomes `kit` under the present name, the app part goes to a `seed` file | `e2e/accounts.spec.ts` and `e2e/own-account.spec.ts` to `e2e/start-screens.spec.ts` (new); `src/web/account.test.tsx` to `src/web/profile-menu.test.tsx` (new); `src/web/refresh-failure.test.tsx` to `src/web/files-refresh-failure.test.tsx` (new); `test/api/me-export.int.test.ts` to `test/api/files-export.int.test.ts` (new) |

So 49 tests become `kit` (a, b and the kept part of d). Not in the table, because the scan of AC-29 does not see them and they test registers of the app: in `src/shared/` `permissions`, `roles`, `limits`, `errors` and `contracts/rate-limit`; in `src/web/` `copy/errors`, `copy/eigen-account`, `lib/session-roles`, `lib/nav-guard` and `features/layout/build-info-pad` (it names `/api/me` only in a comment). They stay `seed`.

**How a test finds its expected value.** An assertion keeps what it proves; only the source of the value changes. A test title stays, also when it quotes a text or path of the template.

- **Text:** `copy` of `src/web/copy/ui.ts` for the groups of the module, called with the same values when it is a function: `copy.accounts.rowActions(user.name)`. Error texts come from `src/web/copy/errors.ts`. Fixed texts of core come from `uiTexts` or stay literal: `Annuleren` in a `ConfirmDialog` is `uiTexts.cancel`, the one in the invite dialog is `copy.inviteDialog.cancel`. In `e2e/` a fixed text that is also a text of the module always comes from `uiTexts`, because AC-96 cannot tell the two apart. Validation messages, the subjects of core mails and the example forms on `/design-system` are fixed too and stay literal.
- **No pattern from a text.** An own text can hold `.` or `?`. Playwright gets the text itself, with `exact: true` unless the accessible name holds more than the text. Testing Library gets the whole name. So `/Beëindigen/` becomes the name with the device, `/^Acties voor/` the name with that account, and `/^Het apparaat .+ wordt uitgelogd\.$/` the function with the device that the row shows.
- **Path:** `accountPaths`; a pattern may be built from it, because a path holds only `a-z`, `0-9`, `-` and `/`. A typed `to: '/login'` or `to: '/'` becomes `href`.
- **Role:** `roleLabels.user`, or the value `user` in a select. Kit tests use only `user` and `admin`, whose kit permissions an app cannot change (AC-15), so an own role never decides an outcome.
- **Limit of the app:** an app may lower its `RATE_LIMITS`, `duur` even to 1, and several tests make more `duur` calls as one user within a minute.
  - Integration: `createTestApp` in `test/auth/harness.ts` and the six tests of the 49 that call `buildApp` themselves (`accounts`, `accounts-sort`, `accounts-english-sorts`, `accounts-search-escape`, `account-delete`, `me-export`) pass `rateLimits: RATE_LIMIT_MAX` of `src/core/shared/limits.ts`. `buildApp` takes that option already. In the template the values are the same, so no outcome changes.
  - Browser: the server there has the limits of the app. `mail-outbox` (four `duur` calls), `account-revoke` (up to three) and `eigen-account-deel2` (two) end the window of their user with `endRateLimitWindow`, directly after the answer to each such call that another one follows: later the purge may have removed the row, and the helper throws without one. `rate-limit` tests the limit itself, so it counts to `RATE_LIMITS.duur` of `src/shared/limits.ts` instead of to 10 and never calls that helper.
  - Other limits need nothing. `IDLE_SIGN_OUT_SECONDS` (at least 300) does not reach the integration tests; `login-idle-sign-out` computes with it; `ageSessionsOf` changes only the start of a session and not its end. The page sizes of the accounts list are kit limits, and none of the 49 reads `FILE_LIMITS`.
- **Arrival after signing in:** by path, never by a heading, menu or link of the app.

```ts
// e2e/support/own-account.ts (kit)
// Waits until the browser is on this path. The screen there can be of the app, so nothing on it is read.
export async function expectPath(page: Page, path: string): Promise<void>;
// signIn: ends when the path is no longer accountPaths.login, instead of at the button "Profile menu"

// e2e/support/accounts.ts (kit)
// Sets window_start of the row `duur:<user id>` in app.rate_limits 60 s back, through the pool of setInvitationState;
// throws when there is no such row. An update, because a policy allows a delete only of an expired window.
export async function endRateLimitWindow(email: string): Promise<void>;
```

`signIn` replaces the own admin sign-in of ten specs; a sign-in that has to fail, or that stops at a step, fills the form itself with the texts of `copy`. `openAccount` moves to `e2e/start-screens.spec.ts` (new), because it reads `copy.menu`; the kit specs open `accountPaths.account`.

**Classes.** In `.kit/starter.json` these patterns go to `kit`, and the same ones leave `seed`; where a wide `seed` pattern matches them too, they go into its `except`:

- `e2e/`: `account*.spec.ts`, `backup-codes.spec.ts`, `eigen-account*.spec.ts`, `lijstpagina*.spec.ts`, `login-idle-sign-out.spec.ts`, `login-password-visibility.spec.ts`, `login-second-step.spec.ts`, `mail-outbox.spec.ts`, `me-export.spec.ts`, `rate-limit.spec.ts`
- `src/`: `src/shared/contracts/accounts-cursor.test.ts` (`except` of `src/shared/**`); `src/web/account*.test.tsx`, `src/web/email-change-mail-failure.test.tsx`, `src/web/refresh-failure.test.tsx` and `src/web/session-expiry.test.tsx` (`except` of `src/web/*.test.tsx`; the first takes the place of `account-registration`)
- `test/`: `test/api/account*.test.ts`, `test/api/e-mail-length.int.test.ts`, `test/api/eigen-account*.int.test.ts`, `test/api/me*.int.test.ts`, `test/api/mail-outbox*.int.test.ts`, `test/api/review-transactions.int.test.ts`, `test/ui/typography-and-layout.test.ts`
- `seed` gets `e2e/start-screens.spec.ts` (new) and `e2e/login-user-switch.spec.ts` by name, and `test/api/files*.int.test.ts` instead of the one file.

The fixed lists of app files in `test/scripts/starter-classes.test.ts` do not grow: the 49 tests import `app.ts` and `services.ts` of `src/api`, `account.ts` and `limits.ts` of `src/shared`, and `copy/ui.ts`, `copy/errors.ts`, `lib/router.ts` and `lib/session.ts` of `src/web`, all on them already.

**How the scan recognises an account test** (AC-29). A test file outside `src/core/` that imports a module below `src/core/{api,web,shared}/account/`, `src/core/web/copy/account.ts` (or its `account.en.ts`, `account.nl.ts`), `src/shared/account.ts`, `src/web/lib/account.ts` or `test/api/account-harness.ts`, or that writes `/api/me`, `/api/accounts` or a source path below `src/core/{api,web,shared}/account/`. Only literals and imports count, a comment does not. On `main` of 26 December 2026 that gives 64 `seed` tests, with the one of #1819: the 49 and the 15 of row c. A test that only signs in with `signIn` and names no account path or route is not seen (`e2e/offline-and-print.spec.ts`, `e2e/files.spec.ts`); it tests another screen.

**How the scan recognises a path or text** (AC-96). It is one more exported function in `test/scripts/helpers/e2e-app-content.ts`, on the parser and the plain text of a pattern that are there; `appContent` and its test do not change. It looks at string literals, the fixed parts of templates and patterns, not at comments or test titles.

- **Path:** a default path of the module, in whole segments: the end, `/`, `?` or `#` follows. A literal or template begins with it; a pattern holds it anywhere; the text of a `RegExp` begins with it, after an optional `^`. In both, an anchor, group, choice, class, escape or `.*` ends the path too. So `/admin/accounts?sort=name-asc` is found, and `/accounts/invite` and `/api/accounts` pass. `home` is left out: `/` is in AC-97.
- **Text**, only in `e2e/`, against the texts of `accountTexts` and `roleLabels`:
  - a literal that equals one, or that is a part of one from 8 characters with a space in it: `is ingetrokken`, `mail mislukt`;
  - a pattern whose plain text, from 4 letters, is part of one: `/^Acties voor/`;
  - a literal, template or pattern that holds a fixed part of a text function, from 8 characters: `Acties voor Bea Blokkade`.

  So a name such as `Gert Gebruiker` passes. In `src/web/` AC-99 shows the same by running the tests.

**Proof that the 49 hold in an own app**, in three layers:

1. The scans find a written-out path in every one of them, and a text or app name in the browser tests, also in what needs a database or a browser: AC-96, AC-97 and, for the headings, menu links and own texts of the app, kit-app-parts/AC-42, which covers every kit file of `e2e/`.
2. AC-99 runs those that need neither in an assembled app that is changed on every point.
3. Once, the integration and browser tests in such an app in CI (OV-6).

**Login policy required.** `loginRequiresMfa` in `AuthConfig` (`src/core/api/auth/options.ts`) loses its `?` and `undefined`, and `createAccountLifecycle` its default that answers `false`. A server that forgets the policy then does not compile, instead of quietly counting every password sign-in as completed.

| Caller | Passes |
|---|---|
| `src/core/api/server/compose.ts`, `test/auth/harness.ts`, `test/auth/password-hashing.int.test.ts` | `createLoginPolicy(roles, withUser)`, as now |
| `scripts/seed.mjs`, `scripts/db/recovery-steps.mjs` (`admin:create` and `account:recover`), `scripts/auth-schema.mjs`, `e2e/support/accounts.ts`, `e2e/support/rate-limit.ts` | `() => Promise.resolve(false)`, today's default written out, with the comment that this process handles no sign-in: it creates accounts, sends mail or reads the schema, so the policy is never asked. A real policy would need the database as `api_user`, which these processes do not have |
| tests that make their own auth object: `blocked`, `email-change-mail-failure`, `endpoints`, `options-reset`, `purge` and `runtime-warning-log` in `src/core/api/auth/`, `auth` and `invitee-guard-pool` in `test/auth/`, `mail-outbox` and `mail-outbox-reset` in `test/api/` | the same, for the same reason; no assertion changes |

No exported "no policy" constant: it would be an easy way past the required field.

**Examples in the docs.** `docs/golden-path.md` steps 8, 9 and 11, `starter/docs/golden-path.md` step 11 and `.claude/skills/new-screen/SKILL.md` step 5 point to the files feature: `src/web/features/files/queries.ts`, `files-page.tsx` and `upload-dialog.tsx` there, and `e2e/files.spec.ts`. The list with search and sorting keeps its source in core for the route (step 7), because the files feature has none; so do `test/api/accounts.int.test.ts` in step 6, the thin route form in step 10 and the comment in `scripts/kit/templates/page.tsx.tmpl`. These point to kit code to read, not to app files to copy.

### What the app holds

| File | Class | Content |
|---|---|---|
| `src/shared/account.ts` (new) | seed | `accountPaths = defineAccountPaths({})`, `accountContracts = createAccountContracts(permissions.roles)` and, from PR 4, `accountMailTexts: AccountMailTexts = {}` |
| `src/web/lib/account.ts` (new) | seed | `account = createAccountWeb({ … })` and `accountRoutes = account.routes` |
| `src/web/lib/session.ts` | seed | `guard` from `account.guardConfig`; passes on `meQuery`, `expireSession`, `actorFromMe`, `homeFor` and `RouterContext` under their present names, so `src/web/main.tsx` and `src/web/dev/queries.ts` do not change |
| `src/web/routes/__root.tsx` | seed | `AccountProvider` around the outlet |
| `src/api/app.ts`, `services.ts`, `server.ts` under `src/api`, `src/shared/contracts/index.ts` | seed | spread the routes, services, configuration and contracts of core |
| `src/web/features/layout/app-layout.tsx`, `src/web/features/dashboard/dashboard-page.tsx` | seed | import `useMe` and `useLogout` from the module |
| `src/web/copy/ui.ts` | seed | `overrideTexts(accountTexts, { … })`, and `roleLabels` |
| `src/web/routes/_app.tsx` | seed | the idle sign-out of the module around the layout |
| `src/web/features/files/upload-dialog.tsx` | seed | `useSameUser` of the module: another user in a second tab closes the dialog |
| `src/web/features/files/files-page.tsx` | seed | `useSameUser` of the module: a failed download is reported only to the user who started it (`page-buttons/AC-49`) |
| `src/web/dev/switch-role.ts` | set by ticket 49 | `navigate({ href: homeFor(…) })`, because `homeFor` now gives a `string` |
| five thin route files | seed | the path is the file name |

A thin route file is always this, with exactly one spread and then one `component`:

```tsx
export const Route = createFileRoute('/_app/admin/accounts')({ ...accountRoutes.accounts, component: AccountsPage });
```

`login` and `invitation` have no guard; that they are public is in core. Changing a path takes two steps in the app: rename the route file and set the key in
`defineAccountPaths`. App code keeps its typed literals (`to: '/account'` in the profile menu, `/admin/accounts` on the dashboard, `/login` in `src/web/lib/router.ts` and `src/web/features/layout/app-layout.tsx`):
after a rename the compiler names every one that is left. Only a value that comes from the module goes through `href`.

**Wrong path.** `defineAccountPaths` throws unless every value starts with `/`, has segments of `a-z`, `0-9` and `-`, is not `/api` or `/assets` or below one of them (the server answers those itself), has no trailing slash
(except `home`) and is unique. The API loads it too, so it stops at startup. A path without a route file, or a route file that dropped the options or shows
another screen, fails `src/web/account-registration.test.tsx` (new) (class kit) in `gate:fast`. The lint rule also ties each set of options to its own screen, so the
public options of `login` cannot open another screen.

**Kit tests** read paths from `src/shared/account.ts` (new) and texts in force from `src/web/copy/ui.ts`; both go on the fixed list of app files that a kit file may
import. Component tests in core render with the kit texts through a test helper. A test of exact wording checks the kit part only.

## Integration

n/a — no external service. Mail keeps going through the outbox and SMTP as now.

## Copy the shape of

- `src/core/api/privacy/index.ts` — a module in core that gets its app input as an argument and uses the query builder.
- `src/core/web/ui/error-texts.tsx` — a React context with input from the app.
- `src/core/web/lib/guard.ts` — navigation by `href`, without the app's route types.
- `src/core/shared/errors.ts` — a kit part plus own entries, with a refusal of duplicates at load.
- `scripts/db/schema-source.mjs` — the pure renderer that gets the table filter.

## Reuse and UX

- Existing components: the same ones as today, imported from `src/core/web/ui` instead of the barrel of the app: `AsyncView`, `Form`, `FormField`, `Table`, `ListToolbar`,
  `Dialog`, `ConfirmDialog`, `DropdownMenu`, `Notice`, `PageHeader`, `CenteredCard`, `PasswordInput`, `TextLink`.
  `Section` moves in PR 5 with its two tests from `src/web/ui` to `src/core/web/ui`, because six own account sections use it; the barrel of the app exports it from there, so nothing else changes. No new component.
- States per screen: unchanged; loading, empty, error, busy, success and stale as in the specs named at the top.
- All visible text verbatim: unchanged; the texts move word for word to `src/core/web/copy/account.ts` (new). Validation messages move with their schema.
  One new text, PR 2b, in that file as `signOut.notLoaded`, shown as an error toast like a sign-out that the server refuses: "Uitloggen is niet gelukt. Vernieuw de pagina en probeer het opnieuw."
- Focus order and keyboard: unchanged.

## Acceptance criteria

PR 1:

- **account-module/AC-1** — Given a catalogue, when the schema is rendered, then the core file holds exactly the `core` rows of the list, and the app file holds the re-export and every other table. Test: `test/scripts/schema-source.test.ts`
- **account-module/AC-2** — Given the same catalogue with extra tables of an app, then the core file is byte-identical. Test: `test/scripts/schema-source.test.ts`
- **account-module/AC-3** — A `core` row with an id brand outside core, and a listed table that is missing from the catalogue, make the renderer throw with the table name; so does a row of `db/ids.json` for a column of a `core` table. Test: `test/scripts/schema-source.test.ts`
- **account-module/AC-4** — In the template every table and view of the migrated database is on the list; the test file does not go to an app. Test: `test/data-path/kit-tables.int.test.ts`
- **account-module/AC-5** — `check:snapshot` is red when only the core schema differs from the migrations. Test: `test/scripts/check-snapshot-order.test.ts`
- **account-module/AC-6** — `pnpm db:generate --van-pr` writes both schema files from the CI log. Test: `test/scripts/snapshot-cloud-route.test.ts`
- **account-module/AC-7** — A colour class in `src/core/web/account` is refused by `klassen`, as in `features/`. Test: `test/rails/eslint-classes.test.ts`
- **account-module/AC-8** — In `src/core/api/account` an own cursor decoder is refused by `lijstquery` and an import of `hono` by `hono`; `src/core/api/http` may still import `hono`. Test: `test/rails/eslint.test.ts`
- **account-module/AC-9** — In `src/core/api/account` a database driver is refused by `api-alleen-querybouwer` and the outbound client factory by `uitgaande-client-alleen-in-core`; the query builder and `src/core/api/db/schema.ts` are allowed. Test: `test/rails/depcruise.test.ts`

PR 2:

- **account-module/AC-10** — For every screen that the module has, the router of the app has a route at the path in force, with the `beforeLoad` and `validateSearch` of `account.routes` (the object from `createAccountWeb`, not the exported `accountRoutes`) and the screen of core; no other route has a screen of the module, and a screen without `beforeLoad` stands in no layout that has one. Removing the spread, or naming a path without a route, makes the test fail with the screen name. Test: `src/web/account-registration.test.tsx`
- **account-module/AC-11** — `route-guard` accepts the thin route form, and refuses it when `accountRoutes` does not come from `#web/lib/account.ts`, when anything else than one spread and then one `component` is in the object (a second spread, a computed key, an own `beforeLoad` or `validateSearch`), when `component` is not imported from `#core/web/account/`, or when it is the screen of other options. Test: `test/rails/eslint-route.test.ts`
- **account-module/AC-12** — `defineAccountPaths({})` gives today's paths; a value without a leading slash, with a query, hash, parameter, capital or trailing slash, equal to `/api` or `/assets` or below one of them, or used twice, throws with the key name; `/api-uitleg` is accepted. Test: `src/core/shared/account/paths.test.ts`
- **account-module/AC-13** — The moved contracts equal a written-out list of method, path, permission and rate limit category. Test: `src/core/shared/account/contracts.test.ts`
- **account-module/AC-14** — With an own role `planner` in the registry the role filter and the invitation accept `planner`; without it they refuse `planner`. Test: `src/core/shared/account/contracts.test.ts`
- **account-module/AC-15** — An own permission with the name of a kit permission, a grant for `user` or `admin`, a grant for a role outside the registry, a grant of an unknown permission, and a grant of `accounts:invite` to a role without `beheer` each throw; the same grant to a role with `beheer` is accepted. Test: `src/core/shared/can.test.ts`
- **account-module/AC-16** — A grant gives the own role exactly the named kit permissions; the roles of `user` and `admin` stay the same. Test: `src/core/shared/can.test.ts`
- **account-module/AC-17** — With an overridden title the account list shows that title and the kit text everywhere else. Test: `src/core/web/account/accounts/accounts-texts.test.tsx`
- **account-module/AC-18** — A module screen without `AccountProvider` throws an error that names the provider. Test: `src/core/web/account/provider.test.tsx`
- **account-module/AC-19** — With other values for `login`, `home` and `adminHome`, the guard, logout and `homeFor` use those values, and the return path after login is never the chosen login path. Test: `src/core/web/account/session.test.tsx`
- **account-module/AC-20** — The browser bundle contains no code from `src/core/api` or `src/api` and no `drizzle-orm`. Test: `test/ui/bundle.test.ts`
- **account-module/AC-30** — `createAccountApi` throws when `contracts` and `permissions` come from different registries. Test: `src/core/api/account/registry.test.ts`
- **account-module/AC-34** — `createAccountWeb` throws in the same case. Test: `src/core/web/account/registry.test.tsx`
- **account-module/AC-32** — An own limit above `MAX_PAGE_SIZE`, or with the name of a kit limit, is reported by name; the empty `APP_LIMITS` passes. Test: `src/shared/limits.test.ts`

PR 2b:

- **account-module/AC-35** — Given the production build, then neither the entry nor the layout `src/web/routes/_app.tsx`, each with everything it imports statically, holds `src/core/web/lib/auth.ts` or a module of the packages `better-auth` and `@better-auth/*`; the entry does hold `src/core/web/account/queries.ts`, and a chunk outside both holds the client and `better-auth`, so the check sees them. Test: `test/ui/bundle.test.ts`
- **account-module/AC-36** — When the import of the client fails at sign-out, then the text `signOut.notLoaded` in force shows (the kit text, or that of an app that overrides it), no sign-out request goes out, and the page and the query cache stay. Test: `src/core/web/account/logout.test.tsx`
- **account-module/AC-37** — When the client loads and the server refuses the sign-out with a 500, then the text of `INTERNAL_ERROR` shows and not that of AC-36, and the page and the query cache stay. Test: `src/core/web/account/logout.test.tsx`
- **account-module/AC-38** — Given a signed-in user who loads `/` afresh while the request for the client is blocked, when he chooses "Uitloggen", then that request was made, the text of AC-36 shows, the address stays and `GET /api/me` gives 200; after a reload without the block "Uitloggen" leads to `/login` and `GET /api/me` gives 401. Test: `e2e/start-screens.spec.ts`

Return path (its own PR):

- **account-module/AC-39** — With login path `/in`, `safeRedirect` returns `/instellingen` unchanged, with `/login` `/login-hulp` and `/login%2Fx`, and with `/auth/in` `/auth/instellingen` and `/auth`: such a path is not the login path and does not continue it with a `/`. Test: `src/core/web/account/session.test.tsx`
- **account-module/AC-39a** — With login path `/in`, `safeRedirect` gives `null` for the login path and everything below it: `/in`, `/in/`, `/in/stap`, `/in?x=1`, `/in#a` and `/x/../in`; with `/auth/in` also for `/auth/in` and `/auth/in/stap`. Test: `src/core/web/account/session.test.tsx`

PR 3 to PR 7:

- **account-module/AC-21** — Whichever of the four functions of `invitations` meets it, `AccountExistsError` gives `ALREADY_EXISTS`, `AccountNotFoundError` gives `NOT_FOUND` and `AccountAlreadyActiveError` gives `ALREADY_ACTIVE`, as an `AppError` with the original as `cause`. Test: `src/core/api/account/services.test.ts`
- **account-module/AC-22** — Every error code moved so far (table under "Part PRs") is a core code with status 409, and `defineErrorCodes` refuses it as an own code. Test: `src/core/api/errors.test.ts`
- **account-module/AC-33** — Each of those codes has today's text in the kit error texts. Test: `src/core/web/copy/errors.test.ts`
- **account-module/AC-40** — `facts.mjs routes` names `src/core/api/account/` as the handler folder of the eleven routes that the module has in PR 3, and `src/api/routes/` for the six other routes under `/me` and the five of files; from PR 5 the seventeen of the module and the five of files, both lists written out in the test; a contract of `accountContracts.all` that is not in `handled` also gets `src/api/routes/`. Test: `test/scripts/facts-route-source.test.ts`
- **account-module/AC-41** — No tracked file names `src/api/routes/accounts.ts` (withdrawn) without that marker directly after it (after the closing backtick; a marked mention carries no line number), except as history: `docs/template-changelog.md`, `docs/template-changelog.d/`, `docs/template/adr/`, `docs/plans/`, `test/scripts/fixtures/` and the test itself. A bare mention, also with a line number, in a source written in the test is found; `src/api/routes/accounts.int.test.ts` (example) and `src/core/api/account/accounts.ts` are not. Test: `test/scripts/account-module-paths.test.ts`
- **account-module/AC-42** — An error that AC-21 does not name leaves each function of `invitations` as the same object, and `sessions.revokeAll` passes every error on untranslated. Test: `src/core/api/account/services.test.ts`
- **account-module/AC-43** — `createAccountApi` gives exactly one route for each contract of `contracts.all`, the same object, and none besides; in PR 3 those are the eleven that the test writes out by method and path, from PR 5 the seventeen. Test: `src/core/api/account/registry.test.ts`
- **account-module/AC-44** (PR 5) — `SessionNotFoundError` gives `NOT_FOUND`, `CurrentSessionError` gives `VALIDATION` and `EmailLinkInvalidError` gives `EMAIL_LINK_INVALID` from `sessions.revoke` and `profile.confirmEmail` of the module, as an `AppError` with the original as `cause`. Test: `src/core/api/account/services.test.ts`
- **account-module/AC-23** — With another `invitation` path the invitation link and the reset link point to it; with the default path they equal the links of today. Test: `src/core/api/auth/options-reset.test.ts`
- **account-module/AC-24** — Without overrides the invitation mail equals the present snapshot; an overridden subject changes only the subject. Test: `src/core/api/account/invitation-mail.test.ts`
- **account-module/AC-45** — With `mailTexts.subject` in the field `account` of the server configuration, the mail that `sendInvitation` sends has that subject. Test: `src/core/api/server/compose.test.ts`
- **account-module/AC-46** — An own mail text under a key that the kit does not have makes `createInvitationMail` throw with that key, before it is given an invitation. Test: `src/core/api/account/invitation-mail.test.ts`
- **account-module/AC-47** — Markup in an own mail text (`<b>` in `intro`) stands escaped in the HTML of the mail. Test: `src/core/api/account/invitation-mail.test.ts`
- **account-module/AC-48** — With a token and an unknown `soort` in the address the screen shows the form under the title of the invitation. Test: `src/core/web/account/invitation/invitation-page.test.tsx`
- **account-module/AC-49** — With a `token` that is no text (`?token=1`) the screen shows the text of `INVITATION_INVALID` in force and no form. Test: `src/core/web/account/invitation/invitation-page.test.tsx`
- **account-module/AC-50** — With `soort=reset` and no token the screen shows the title for a reset and the text of `RESET_LINK_INVALID` in force, and no form. Test: `src/core/web/account/invitation/invitation-page.test.tsx`
- **account-module/AC-51** — With login path `/aanmelden`, a password set through an invitation leads inside the same router to `/aanmelden` with the search `ingesteld=true`. Test: `src/core/web/account/invitation/invitation-page.test.tsx`
- **account-module/AC-52** — In the same case with `soort=reset` the search is `gewijzigd=true`. Test: `src/core/web/account/invitation/invitation-page.test.tsx`
- **account-module/AC-53** — With an overridden `invitation.title` and an own `login.visibilityLabel` the screen shows those two and the kit text everywhere else. Test: `src/core/web/account/invitation/invitation-page.test.tsx`
- **account-module/AC-54** — With a wrong key in `mailTexts`, `composeServer` throws with that key and does not call `createAuth`. Test: `src/core/api/server/compose.test.ts`
- **account-module/AC-55** — When the server refuses the token of a reset link with a 400, the screen shows the text of `RESET_LINK_INVALID` in force and not that of the invitation. Test: `src/core/web/account/invitation/invitation-page.test.tsx`
- **account-module/AC-56** — In the production build the setting of zod (`src/core/web/lib/zod-config.ts`) is in the chunk of zod itself, after it, and that chunk holds nothing else (group `zod` in `vite.config.ts`). Otherwise a schema of core in a shared chunk, such as the search of the invitation, is made before the setting and zod tries `new Function`, which the CSP reports. Test: `test/ui/bundle.test.ts`
- **account-module/AC-25** — With another `emailConfirm` path both links of an email change point to it; with the default path they equal the links of today. Test: `src/core/api/auth/mailing.test.ts`
- **account-module/AC-57** — With an own group under `invitations`, `profile` or `sessions` in what `createServices` returns, `composeServer` throws an error with that name and does not call `buildApp`; one case per name. Test: `src/core/api/server/compose.test.ts`
- **account-module/AC-58** — The same refusal, with the name `sessions`, when the app spreads the group of `createAccountServices` into a new object and replaces only `revokeAll`. Test: `src/core/api/server/compose.test.ts`
- **account-module/AC-59** — `createAccountServices(auth)` spread next to an own group with another name is accepted, and `buildApp` gets the same object that `createServices` returned. Test: `src/core/api/server/compose.test.ts`
- **account-module/AC-60** — Services that have none of the three names are accepted, services that are `undefined` included. A name with the value `undefined` counts as present, so it is refused as in AC-57. Test: `src/core/api/server/compose.test.ts`
- **account-module/AC-61** — `requireKitAccountServices` accepts what `createServices` of the app itself returns, so an app that replaces a group is red in `gate:fast` and not only at startup. Test: `test/auth/account-services.test.ts`
- **account-module/AC-62** — `profile.rename`, `sessions.list` and `sessions.revokeOthers` pass every error on as the same object, the three classes of AC-44 included. Test: `src/core/api/account/services.test.ts`
- **account-module/AC-63** — An error that AC-44 does not name leaves `sessions.revoke` and `profile.confirmEmail` as the same object. Test: `src/core/api/account/services.test.ts`
- **account-module/AC-64** — Without a token the screen of `emailConfirm` shows the text of `EMAIL_LINK_INVALID` in force and no button. Test: `src/core/web/account/own-account/email-confirm-page.test.tsx`
- **account-module/AC-65** — With a `token` that is no text (`?token=1`) it shows the same, and sends no request. Test: `src/core/web/account/own-account/email-confirm-page.test.tsx`
- **account-module/AC-66** — With another `account` path, the link after step 2 points to that path. Test: `src/core/web/account/own-account/email-confirm-page.test.tsx`
- **account-module/AC-67** — With `emailConfirm` at `/profiel/e-mail` and login at `/aanmelden`, a signed-out visitor of `/profiel/e-mail?token=abc` lands on `/aanmelden` with a `redirect` that `safeRedirect` returns unchanged and that leads to that address with the token. Test: `src/core/web/account/own-account/email-confirm-page.test.tsx`
- **account-module/AC-68** — With an overridden `account.title` and an own `login.visibilityLabel`, the own account page shows those two and the kit text everywhere else. Test: `src/core/web/account/own-account/account-page.test.tsx`
- **account-module/AC-69** — `BackupCodesList` shows `backupCodes.saved` in force. Test: `src/core/web/account/own-account/backup-codes-list.test.tsx`
- **account-module/AC-70** — The kit groups `account` and `backupCodes` hold today's texts, written out in the test. Test: `src/core/web/copy/account.test.ts`
- **account-module/AC-71** — In the production build the entry, with everything it imports statically, holds `src/core/web/account/own-account/search.ts` and no other module of that folder, nor `src/core/shared/account/schemas.ts` or `src/core/web/ui/section.tsx`; a chunk outside it holds `account-page.tsx`, so the check sees them. Test: `test/ui/bundle.test.ts`
- **account-module/AC-72** — `Object.assign` with an own function on `invitations`, `profile` or `sessions` of `createAccountServices(auth)` throws, and the group keeps its function; one case per group. Test: `src/core/api/account/services.test.ts`
- **account-module/AC-73** — `composeServer` also refuses, with the name `sessions`, a group that holds every function of the kit unchanged plus one of the app. Test: `src/core/api/server/compose.test.ts`
- **account-module/AC-26** — The login policy demands MFA for every role with `beheer` in `devLogin.roles`, with the guarded `withUser`; a `loginRequiresMfa` in the server configuration has no effect. Test: `src/core/api/server/compose.test.ts`
- **account-module/AC-31** — With a registry in `devLogin` that differs from that of the app or of one route, or with an app without a registry, the server does not start and the message names the registry; `createApp` without `roles` accepts routes of any registry. Test: `src/core/api/server/compose.test.ts`
- **account-module/AC-27** — `route-guard` has no exception by file name: a route file `login.tsx` without guard and without the thin route form is refused. Test: `test/rails/eslint-route.test.ts`
- **account-module/AC-28** — With another value for every path, a user who sets a password on the invitation screen lands on the login path in force, and after signing in there on the `home` in force, inside the same router. Test: `src/core/web/account/paths-in-force.test.tsx`
- **account-module/AC-74** — With the same paths, an admin who gives the password and a correct code lands on the `adminHome` in force. Test: `src/core/web/account/paths-in-force.test.tsx`
- **account-module/AC-75** — With the same paths, an admin who gives a recovery code instead of the code lands on the `adminHome` in force. Test: `src/core/web/account/paths-in-force.test.tsx`
- **account-module/AC-76** — With the same paths, an admin without a second step sees the enrolment after the password, the recovery codes after the first correct code, and lands on the `adminHome` in force only after "Ik heb ze bewaard". Test: `src/core/web/account/paths-in-force.test.tsx`
- **account-module/AC-77** — With the same paths, a signed-in visitor who opens the login path lands on the start of his role in force and sees no form. Test: `src/core/web/account/paths-in-force.test.tsx`
- **account-module/AC-78** — With `redirect=/bestanden?map=1` in the address, signing in leads to that address, with its search. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-79** — With a `redirect` to another origin (`//elders.test`), or one that is no text (`?redirect=1`), signing in leads to the start of the role. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-80** — `ingesteld=true`, `gewijzigd=true` and `sessie=verlopen` each show their own notice above the form; with all three in the address only that of `ingesteld` shows. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-81** — With wrong values (`ingesteld=1`, `gewijzigd=ja`, `sessie=x`) the form shows without a notice and without an error screen. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-82** — With `sessie=verlopen` and a session that still lives, the form shows and no `GET /api/me` goes out before the user signs in. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-83** — When `GET /api/me` fails on opening the login path, the form shows without a notice: one case each for a 401, a 403 with `MFA_REQUIRED`, a 500 and a failed connection. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-84** — When `GET /api/me` fails after "Ik heb ze bewaard", the recovery codes stay on the screen with the text of the error, and pressing the button again goes on once it works. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-85** — "Gebruik een herstelcode" and "Gebruik je authenticator-app" switch between the two forms of the second step, each time with the focus in the code field, and send no request. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-86** — When `GET /api/me` answers a 500 after a correct password, the form stays with the text of `INTERNAL_ERROR` and no enrolment starts. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-87** — From the password up to and including the recovery codes, neither the address nor `localStorage` or `sessionStorage` holds the password, the TOTP key or a recovery code; the test first sees the key and the codes on the screen. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-88** — With an overridden `login.title` and `totp.title`, the two steps show those and the kit text everywhere else. Test: `src/core/web/account/login/login-page.test.tsx`
- **account-module/AC-89** — The kit groups `login`, `totp`, `backupCode` and `totpSetup` hold today's texts and nothing besides, written out in the test. Test: `src/core/web/copy/account.test.ts`
- **account-module/AC-90** — Given a login route inside a layout with a `beforeLoad`, the registration check names `login`, although login has a `beforeLoad` of its own. Test: `src/web/account-registration.test.tsx`
- **account-module/AC-91** — `createApp` with `roles` throws on a route that was made with another registry, also one with the same roles, and names its method and path; one case each for `defineRoute` and `definePartnerRoute`. Test: `src/core/api/http/create-app-routes.test.ts`
- **account-module/AC-92** — In the production build the entry, with everything it imports statically, holds of the folder `src/core/web/account/login/` only `search.ts` and `skip-sign-in.ts`; a chunk outside it holds `login-page.tsx`, so the check sees it. Test: `test/ui/bundle.test.ts`
- **account-module/AC-93** — The budget test finds login as the one dynamic route chunk whose static closure holds the screen of core, in the real build and on made-up lists of chunks: with the route file `src/web/routes/aanmelden.tsx` (example), and with the screen in a shared chunk that the route chunk imports. With no such route chunk, or two, it fails with a message that names login. Test: `test/ui/bundle-budget.test.ts`
- **account-module/AC-29** — In the assembled starter the `seed` tests that the scan recognises as account tests (rule under "Closing (PR 7)") are exactly the list in the test, each with the app screen or app register that it tests: the 15 of row c and, of the new files, those that the scan recognises. An account test that is `seed` and not on the list is named, and so is a row that no longer matches a file. Test: `test/starter/account-classes.test.ts`
- **account-module/AC-94** — A list outside that scan, frozen in `test/starter/fixtures/account-tests.json` from rows a, b and d of the table, holds 49 tests: each is in the assembled starter with class `kit`, and the scan recognises each by itself, so a scan that sees less is red. Test: `test/starter/account-classes.test.ts`
- **account-module/AC-95** — In the assembled starter the `seed` files other than tests that import the account module or write a route path `/me` or `/accounts` are exactly the frozen list: the 19 files under "What the app holds" (`app.ts`, `services.ts` and `server.ts` of `src/api`; `account.ts` and `contracts/index.ts` of `src/shared`; in `src/web/` `copy/ui.ts`, `lib/account.ts`, `lib/session.ts`, `app-layout.tsx`, `dashboard-page.tsx`, `files-page.tsx`, `upload-dialog.tsx`, `routes/__root.tsx`, `routes/_app.tsx` and the five thin route files), and `e2e/screens.ts`, which opens the screens of the module (spec [screen-check](screen-check.md)). Test: `test/starter/account-classes.test.ts`
- **account-module/AC-96** — None of the 49 tests writes a default path of the module, and none in `e2e/` writes a text of `accountTexts` or `roleLabels`, by the rules under "How the scan recognises a path or text". The only exceptions are in a list with file, text, number of times and reason: the field `Naam` of the example form on `/design-system` in `e2e/login-idle-sign-out.spec.ts`. Test: `test/starter/account-classes.test.ts`
- **account-module/AC-97** — None of the 49 tests, nor a helper in `e2e/support/`, reads a group of `copy` that is not of the kit (`copy.nav`, `copy.menu`, `copy.home`, `copy.dashboard`, `copy.files`) or opens a route of the app: `/`, `/bestanden`. Test: `test/starter/account-classes.test.ts`
- **account-module/AC-98** — On made-up sources the scans of AC-96 and AC-97 name file, line and text of each of these: a literal, `/admin/accounts?sort=name-asc`, a row of `test.each`, a template that begins with a path, a pattern, a part of a text, a fixed part of a text function, `copy.menu.logout`, and `goto('/')`; and they pass a test title, a comment with a path and a text, `accountPaths.login`, `copy.login.title`, `/api/accounts`, `/accounts/invite`, `/design-system`, `Gert Gebruiker` and `uiTexts.cancel`. Test: `test/starter/account-classes.test.ts`
- **account-module/AC-99** — In an assembled app with another value for every path, an own form of every text and text function of the module and of the error texts of core, other role labels, an own role without `beheer`, other headings on both start screens, another menu, no screen of the files feature and `duur` 1, the tests of AC-94 that need no database and no browser pass, with `src/web/account-registration.test.tsx` and the two tests of the catalogue links, `account-links.test.tsx` and `wizard-example-busy.test.tsx` in `src/web/features/design-system/`; in the same app `src/web/routes.test.tsx` fails, also on a case of a start screen, which shows that the changes reach the tests. Test: `test/starter/account-own-app.test.ts`
- **account-module/AC-100** — The kit groups `accounts`, `inviteDialog`, `invitation`, `signOut` and `idleSignOut` hold today's texts and nothing besides, written out in the test, because the browser tests no longer write them out. Test: `src/core/web/copy/account.test.ts`
- **account-module/AC-101** — `loginRequiresMfa` in `AuthConfig` is exactly `(userId: string) => Promise<boolean>`, without `undefined`; `pnpm typecheck` is red otherwise. Test: `src/core/api/auth/options-policy.test.ts`
- **account-module/AC-102** — `docs/golden-path.md`, `starter/docs/golden-path.md` and `.claude/skills/new-screen/SKILL.md` do not name `e2e/accounts.spec.ts` or the files `queries.ts`, `accounts-page.tsx` and `invite-dialog.tsx` of the accounts screen, and each names `e2e/files.spec.ts`. Test: `test/starter/account-classes.test.ts`
- **account-module/AC-103** — No `kit` file of `src/web/` but a test writes a default path of the module, by the same rules: the example links of the design system to the accounts and account screens read `accountPaths`. Found by the proof of OV-6: with an own path they led nowhere, and `e2e/kit-shell.spec.ts`, which an app may not change, was red. Test: `test/starter/account-classes.test.ts`

## Edge cases

| Situation | Behaviour | Error code |
|---|---|---|
| App changes `invitation` or `emailConfirm` while mails are out | old links show "Pagina niet gevonden" until they expire (an invitation 7 days); an admin invites again | — |
| Kit adds a module screen that the app does not have | `defineAccountPaths` fills the default; the registration test is red until the app adds the route file; the update names it in the PR text | — |
| Own role named like a base role | `defineRoles` throws, as now | — |
| App updates to PR 3 but keeps one of the six codes in its own list | `defineErrorCodes` throws at load, so the API does not start; the changelog fragment says to remove them | — |
| App updates to PR 3 but keeps its own `invitations` or `sessions.revokeAll` in `src/api/services.ts` | it compiles and works, but runs its old copy, so a later fix in core does not reach it; the fragment names this. From PR 5 the server does not start | — |
| App updates to PR 3 but still registers its own action routes | `createApp` refuses the double method and path at startup; the fragment says to delete the file | — |
| App updates to PR 4 but keeps one of its three codes in its own list | `defineErrorCodes` throws at load, as in PR 3; the fragment names them | — |
| App updates to PR 4 but still passes `invitationMail` to `runServer` | a type error that names the missing field `account`; started without a typecheck it stops at once, because `config.account` is missing | — |
| App updates to PR 4 but keeps its old group `invitation` in `src/web/copy/ui.ts` | the screen works with those texts, without an error; a later text fix in core does not reach it. The fragment names this | — |
| App updates to PR 4 but keeps its own `uitnodiging.tsx` | `route-guard` refuses it and the registration test names `invitation` | — |
| App has its own wording in its old `src/api/mail/` | nothing reads the file any more, so the mail would get the kit text; the fragment says to move the wording to `accountMailTexts` | — |
| Own mail text without the number of days, or an empty one | sent as it is: what the text says is the choice of the app; the link is always in the mail | — |
| App updates to PR 5 but keeps `profile` or `sessions` in `src/api/services.ts` | the server does not start, with the name (AC-57, AC-58), and the test of AC-61 is red; the fragment gives the new form | — |
| App really wants another behaviour of an account service | not possible under the kit names; an own service gets a name of its own, with own routes. A wish for the kit is a lesson | — |
| App only adds a function to a kit group, such as `sessions.listAll` | refused like a replacement (AC-73): the function goes to a group with an own name in `AppServices`, and the own routes call it there | — |
| App updates to PR 5 but keeps one of its three codes, or its own row `me:update` | `defineErrorCodes`, or `definePermissions` ("Permission 'me:update' already exists in core"), throws at load; the fragment names them | — |
| App gave an own role `me:update` through its old own row | the row has to go, and with it the role loses its own account page: `FORBIDDEN`, without an error at startup or a type error. The role goes to `kitGrants` in `src/shared/permissions.ts`, such as `{ planner: ['me:read', 'me:update'] }` (the page also needs `me:read`, which it already had there); the fragment says so in the same sentence as the removal | `FORBIDDEN` |
| App updates to PR 5 but still registers its own `/me` routes | `createApp` refuses the double method and path at startup; the fragment says to delete the file | — |
| App updates to PR 5 but keeps its groups `account` or `backupCodes` in `src/web/copy/ui.ts` | the screens work with those texts, without an error; a later text fix in core does not reach them. The fragment names this | — |
| App updates to PR 5 but keeps its own `account.tsx` or `email-bevestigen.tsx` with an own page | an own guard is a valid route form, so lint passes; the registration test names `account` or `emailConfirm` (AC-10) | — |
| App has added an own section to its old account page | the page of core does not show it. Until ST-23 it needs a route of its own; the fragment says so before it says to delete the folder | — |
| `account` or `emailConfirm` set to a path below the login path | `safeRedirect` gives `null` (AC-39a), so a signed-out visitor starts at `home` after signing in and opens the link again | — |
| App updates to PR 6 but still passes `loginRequiresMfa` | a type error in an object literal; in a configuration built in a variable first there is none, and the value has no effect (AC-26). The fragment names both | — |
| App had an own login policy, such as MFA for a role without `beheer` | its answer never demanded MFA, it only moved the moment that "Laatst ingelogd" is written. A role that must use MFA gets `beheer: true` in the registry and in the database, and with it the admin rights there ("MFA for an own role"); MFA without those is a lesson | — |
| App had an own login policy that throws, to refuse certain users | those users can sign in after the update, and the fragment warns for it. Blocking an account still refuses one user; a rule of the app at sign-in is a lesson | — |
| App passes no `roles` to `createApp`, or wraps the app in an object of its own | the server does not start (AC-31); a wrapper passes `roles` on | — |
| App builds its registry twice, with the same roles | refused, because the comparison goes by identity (AC-91); one `defineRoles` in `src/shared/roles.ts` | — |
| App updates to PR 6 but keeps one of its three codes in its own list | `defineErrorCodes` throws at load; the fragment names them | — |
| App updates to PR 6 but keeps its groups `login`, `totp`, `backupCode` or `totpSetup` in `src/web/copy/ui.ts` | the screen works with those texts, without an error; a later text fix in core does not reach it. The fragment names this | — |
| App updates to PR 6 but keeps its own `login.tsx` | `route-guard` refuses it (AC-27) and the registration test names `login` (AC-10) | — |
| App has added something of its own to its old login page, such as a link | the page of core does not show it, and there is no slot (Out of scope): a lesson. The fragment says so before it says to delete the folder | — |
| App puts the login route inside `_app` | every visitor would go from login to login; the registration test names it (AC-90) | — |
| App edited an account test before PR 7 | the update stops on that file ("seed becomes kit, edited", `docs/plans/backlog/app-updates.md`). A changed text, path or role needs no edit any more; an own case goes to a file with a name outside the kit patterns | — |
| App replaced its dashboard, home page or menu | the kit tests do not look there; `e2e/start-screens.spec.ts` (new) and `src/web/profile-menu.test.tsx` (new) are of the app, which changes or deletes them | — |
| App deleted the files feature | the kit tests use only the tables `public.files` and `app.file_deletions`, which one kit migration makes, and never the screen, the routes or the exporter; the app deletes the two new tests of that feature, `files-refresh-failure` and `files-export`. Proven for the screens (AC-99); for the API side it follows from the code, because the app of the proof keeps that side | — |
| App lowers `RATE_LIMITS.duur`, down to 1 | the integration tests run with the maxima of the kit, the browser tests end the window between their `duur` calls | — |
| App lowers `lezen` or `schrijven` so far that one user cannot get through a browser test within a minute | that test is red, and the users of the app meet the same limit: the app picks a higher one | — |
| App layout without the profile menu of the kit | `signIn` no longer waits for it. The account screens still render inside the layout of the app, so a layout that shows nothing without an answer of its own API leaves the unit tests without a screen: a lesson, not an edit | — |
| App gives `home` or `adminHome` a screen that itself navigates on | the browser tests that check the arrival are red: these two are the start after login, so the app sets them to the last path | — |
| Own text that is the same as, or part of, another text on the screen | `exact: true` keeps a part apart. Two controls with the same name on one screen are not told apart and the test is red; a screen reader does not tell them apart either, so the app picks another text | — |
| App makes its own auth object with `createAuth` | a type error until it passes a policy; the fragment gives both forms | — |
| A second step whose cookie expired | as now: the text of `UNAUTHENTICATED` in the form, and the user reloads to start again | `UNAUTHENTICATED` |
| Own role without `beheer` with a kit permission that only `beheer` roles have | `definePermissions` throws, so API and web do not start | — |
| App table with the name of a kit table | the migration fails in Postgres; ticket 58 adds the check on names | — |
| App adds a column to a `core` table | `check:snapshot` red; a lesson | — |
| Sign-out in a tab from before a deploy, whose chunk is gone | the error of AC-36; the user reloads. The router reloads by itself only for the chunk of a route (`lazyRouteComponent`) | — |
| Sign-out while the browser reports no connection | as now: TanStack Query holds the mutation and runs it once there is a connection; no message until then | — |
| Route file moved to a path outside `_app` | the guard still works; the screen has no menu, by choice of the app | — |

## Also affects

**Rails that look at a path** (PR 1 unless named otherwise; each change also in its starter twin `starter/eslint.config.js.overlay` or `starter/.dependency-cruiser.mjs`):

| Rail | Change |
|---|---|
| ESLint `klassen` | add `src/core/web/account/**` |
| ESLint `lijstquery` | add `src/core/api/account/**` |
| ESLint `hono` | the exception `src/core/**` becomes `src/core/api/http/**` and `src/core/api/obs/**`, the only users |
| ESLint `route-guard` | PR 2: accept the thin route form; PR 4 and PR 6: drop the exceptions `uitnodiging.tsx` and `login.tsx` |
| dependency-cruiser `database-alleen-in-core-db`, `api-alleen-querybouwer` | add `account` next to `jobs` and `privacy` |
| dependency-cruiser `db-alleen-via-index` | allow `schema.ts` |
| dependency-cruiser `uitgaande-client-alleen-in-core` | exempts all of `src/core/api` now; take `src/core/api/account` out of that exemption |
| `koppeling-via-poort` | no change: core cannot import `src/api/integrations` at all |
| Already cover core: ESLint `router`, `web-globaal`, `netwerk-api`, `query-hooks`, `use-form`, `console-error`, `process-env`, `import-meta-env`, `fetch`, `elementen`, `sql-sessie`, `sql-instellingen`, `import`, `no-restricted-imports`, `rules-of-hooks`, the size rules; dependency-cruiser `core-niet-naar-app`, `web-niet-naar-api`, `api-niet-naar-web`, `shared-alleen-shared`, `testing-alleen-in-tests`, `geen-cycles`, `niet-oplosbaar` | one fixture on a module path for `elementen` and `query-hooks`; no change |
| Not for this module: `klassen-kit` (base kit only), `geheim`, `poort-zonder-http` | — |

**Other path lists:**

- Part lists of the English conversion, each PR that moves a listed file: `comments/b.json`, `comments/d.json` and `strings/d.json` under `test/scripts/fixtures/english-conversion/`. The path goes from `files`, `acIds` and `kept` to `removed` as `{ file, reason }`;
  the new path is not listed. `removed` counts only for a file that had Dutch at the base; another one just leaves the list. Parts B and D of the comments also get the test on `removedProblems` that parts I and L have.
- `rails/hooks/lib/functional-ui.mjs`: no change. The module holds login and account screens, and the light route for functional UI excludes auth (R-WORK-18).
- Ticket 56: the landing floor of an app also names `src/shared/account.ts` (new) and `src/web/lib/account.ts` (new).
- Spec `create-server`, PR 4 and PR 6: the text of AC-4 and the list of configuration fields there. PR 4 replaces `invitationMail` by `account`; `loginRequiresMfa` of the app follows in PR 6.
- Generated schema, PR 1: `scripts/db-introspect.mjs`, `scripts/db-generate.sh`, `scripts/check-snapshot.sh`, `scripts/kit/snapshot-from-ci.mjs`, `scripts/kit/pr-snapshot.mjs`, `scripts/kit/gates.mjs`,
  `scripts/kit/check-docs-drift.mjs`, `rails/hooks/lib/workflow.mjs`, the list `gegenereerd` in `.claude/gates.json`, `.kit/starter.json` (also the exclusion of `test/data-path/kit-tables.int.test.ts`), and the starter twins of the two shell scripts and `starter/hooks/guard.mjs`.
- `.claude/gates.json`, PR 2: `src/shared/account.ts` (new) and `src/web/lib/account.ts` (new) get `besluit: eigenaar`, with `CODEOWNERS` derived from it; PR 6 drops the row of the login policy. The module itself already falls under `src/core/**`.
- PR 3 in those lists: only `comments/d.json` names `src/api/routes/accounts.ts` (withdrawn), which goes to `removed`. `strings/d.json` does not list it, and `src/api/services.ts` stays in both, with its two `kept` rows in the second. The frozen samples in `labelled-sample.json`, `docs/deel-p/` and `expand/deel-j/new-resource/` stay.
- `scripts/kit/facts-sections.mjs`, PR 3: the handler folder (AC-40); the place of a new error code stays the app file. `scripts/kit/check-shells.mjs` looks at layout routes only: no change.
- `scripts/kit/new-resource.mjs` and its templates: anchors in lists that now start with a spread, and an `APP_LIMITS` that can be empty (PR 2). `scripts/admin-create.mjs` (since `account:recover` in `scripts/db/recovery-steps.mjs`), `scripts/seed.mjs` and `scripts/auth-schema.mjs`, PR 4: all three pass `paths: accountPaths`; only the first sends mail and makes it with `createInvitationMail({ appName: APP_NAME, texts: accountMailTexts, language: mailLanguage })`. The recovery commands select `mailLanguage` from `APP_LANGUAGE` (spec [ui-language](ui-language.md), part C).
- `scripts/kit/folder-layout.mjs` checks R-ARCH-10, so that rule changes in the PR that adds or empties a folder.
- **Old path, PR 3** (AC-41). A text that uses the file as the example goes to `src/api/routes/files.ts`, a text that says where account code lives goes to `src/core/api/account/`:
  - Example: `.claude/skills/new-route/SKILL.md` step 5, `.claude/rules/api.md` ("Example of everything together"), `docs/golden-path.md` (the generated spec, and step 7 for the actions), `starter/docs/golden-path.md`, `docs/specs/_template.md` and `_mini.md` there with their
    copies under `starter/docs/specs/`, `scripts/kit/templates/spec.md.tmpl` with its copy in `starter/` (the two lines become one, because the next line already names the files route).
  - Place: `.claude/rules/api.md` (audit, mail outbox, deletion, and that both services files translate errors), `docs/operations/mail-outbox.md` (twice), the comment in `test/security/probe-owner.ts` (the list, so `src/core/api/account/accounts.ts`).
  - Specs: `check-docs` rule 14 already refuses a dead path in an approved spec, so these are live: `audit-log`, `beheeroverzichten`, `bestandsopslag`, `build-skills`, `lijstpagina` (AC-22 there too), `mail-outbox` and `privacy` (also `src/shared/errors.ts` as the place of two codes),
    and by hand `rollenregister` and `resource-generator`, which write the path without its folder, and `accountbeheer-uitbreiding`, which places the service calls and their error translation in `src/api/services.ts`. A line about today gets the new path; a line about how it was built gets "(withdrawn)". `kit-and-app-parts` says that core has no services: that row follows.
    The main session or the architect edits them, not the developer.
- **Code beside the move, PR 3:** `src/core/web/account/testing.tsx` drops its three stand-in texts, `errorTexts` there is `coreErrorTexts`; comments in `src/core/api/errors.ts` (`LAST_ADMIN` as an app code) and `src/core/api/account/accounts.ts` (the reset link route "of the app").
- **Not touched by PR 3** (checked): `.claude/gates.json` and `CODEOWNERS` (`src/core/**` covers the new files), `.kit/starter.json` (core is kit; the class of the account tests in `test/api/` is AC-29, PR 7), the list of app files in `starter-classes.test.ts`, ESLint, dependency-cruiser,
  the anchors of `scripts/kit/new-resource.mjs` in `src/api/app.ts` (the import of `AppServices` and the list `routes` stay), `AppServices` stubs in `test/security/`, and every file in `e2e/`.
- **Changelog fragment, PR 3**, "When updating": delete the old route file with its import and nine names in `src/api/app.ts`; let `AppServices` extend `AccountServices` and spread `createAccountServices(auth)`; remove the six codes from `src/shared/errors.ts` and their texts from `src/web/copy/errors.ts`, with own wording
  as second argument of `overrideTexts`, because an old text below the spread wins without an error. An app that skips the change in `src/api/services.ts` gets no error and keeps running its old copy: the fragment says so.
- **Old path, PR 4** (sweep of 25 December 2026, on names, folders and texts that place the behaviour). The mail file and the screen file are named outside history only in the files below.
  - Rails: `ACCOUNT_SCREENS`, the exception list and the message of `route-guard` ("exception only login.tsx.") in `eslint.config.js` and `starter/eslint.config.js.overlay`.
  - Registers: the glob for `src/api/mail/` in `.kit/starter.json`, which would match nothing; `src/api/mail/invitation.ts` (withdrawn) in the list of app files in `test/scripts/starter-classes.test.ts`.
  - Conversion lists: `comments/b.json` (`src/web/features/invitation/invitation-page.tsx` (withdrawn) to `removed`, with its row in `acIds`), `comments/d.json` and `strings/d.json` (`src/api/mail/invitation.ts` (withdrawn) and its test to `removed`, with their `kept` rows in the second); in `strings/d.json` also the `kept` row of
    `src/shared/schemas/auth.test.ts` (withdrawn), whose text moves. `src/web/routes/uitnodiging.tsx` and `src/shared/schemas/auth.ts` (withdrawn) stay listed. The comment in `test/scripts/english-strings-d.test.ts` (withdrawn) that names the mail folder. `strings/g.json`, `strings/o.json`, `strings/s.json`, `strings/t.json` (its row on the subject has class `ui-text`, which the stale check skips) and the frozen samples stay.
  - Comments that write `/uitnodiging` as the fixed path of the link: `mailing.ts` and `options.ts` in `src/core/api/auth/`, `src/core/api/mail/password-reset.ts`. The one in `src/web/routes/_app/email-bevestigen.tsx` stays true until PR 5.
  - Specs, edited with this one: `create-server`, `proza-checks` (the message, the scope and AC-3), `kit-and-app-parts` (the place of `overrideTexts`), `english-conversion-strings`, `ui-language`, `wachtwoordherstel` and `accountbeheer` (the place of the error texts). `accountbeheer-uitbreiding`, `mail-outbox`, `eigen-account`,
    `schillen` and `offline-en-print` name only the default path or files that stay.
- **Not touched by PR 4** (checked): `.claude/gates.json` and `CODEOWNERS` (no row names a moved file), `.kit/floor.json`, `eslint-suppressions.json`, dependency-cruiser, `docs/operations/`, `docs/golden-path.md` and its starter version, the skills, `Dockerfile` and `scripts/check-image.sh`, `src/web/bundle-budget.ts` (the texts were
  already in the entry; only a small search schema comes in), `scripts/kit/new-resource.mjs`, and `src/web/lib/auth.ts` (withdrawn), which login and own account still use. `.claude/rules/web.md` R-EXC-03: see "Text for the rulebook".
- **Changelog fragment, PR 4**, "When updating": in `src/shared/account.ts` add `accountMailTexts`, with own wording of the invitation mail; in `src/api/server.ts` replace `invitationMail` by `account`; delete `src/api/mail/invitation.ts` (withdrawn) with its test and snapshot (own mails in that folder stay) and `src/web/features/invitation/invitation-page.tsx` (withdrawn); make `src/web/routes/uitnodiging.tsx` the thin form;
  remove the group `invitation` from `src/web/copy/ui.ts` and the three codes from `src/shared/errors.ts` with their texts, with own wording as second argument of `overrideTexts`; keep `login.visibilityLabel`; take `newPasswordInput` from core; pass `paths` in every own call of `createAuth`. It also names what is new: the path and the mail texts.
- **Old path, PR 5** (sweep of 26 December 2026, on names, folders and texts that place the behaviour).
  - Rails: two rows in `ACCOUNT_SCREENS` of `eslint.config.js` and `starter/eslint.config.js.overlay`. `composeServer` gets the check of OV-5.
  - Registers: the glob `src/web/ui/section*` in `.kit/starter.json`, which would match nothing (core is kit already).
  - Conversion lists: `comments/b.json` (twelve files of `src/web/features/account/`, all but `refresh-failure.test.tsx`, and `section.tsx`, `section.test.tsx` and `section-heading.test.tsx` of `src/web/ui/` to `removed`, with their rows in `acIds` and `kept`; for `src/web/copy/ui.ts` the `acIds` row of privacy/AC-10 and the `kept` row of the account texts go). `comments/d.json`:
    `src/api/routes/me.ts` (withdrawn), `me.ts`, `me.test.ts` and `me-sessions.test.ts` of `src/shared/contracts/` and `src/shared/schemas/change-password.test.ts` (withdrawn) to `removed`. `strings/d.json`: the same without the route file, with their `kept` rows; also the two rows of `src/api/services.ts` (`oud`, `nieuw`) and the two of
    `src/shared/schemas/auth.ts` (withdrawn) whose text moves. Both route files of the screens stay listed.
  - Rules and docs: `.claude/rules/api.md` (the export route, and which services are in core), `.claude/rules/web.md` (which screens are in core), `docs/ui-kit-basics.md` and `docs/design-system-catalogue.md` (the path of `Section`).
  - Comments that name an old place or the fixed path: `src/core/api/errors.ts`, `src/core/api/auth/mailing.ts`, `src/api/services.ts`, `src/web/ui/kit.ts`, both route files.
  - Specs: `kit-and-app-parts` and `create-server` are edited with this one. The others change in the commit that moves the file, by the main session or the architect, because a `Test:` label must name a file that exists: `eigen-account`, `privacy`, `designsystem-toolbox`, `klassenrail`, `schillen`, `text-link`,
    `typografie-en-layout`, `ui-language`, `web-kit-correctheid`, `rollenregister`, and `e-maillengte` where it places the schemas. The tables "Alle zichtbare tekst" stay: they are frozen samples.
- **Not touched by PR 5** (checked): `.claude/gates.json` and `CODEOWNERS`, `.kit/floor.json`, dependency-cruiser, `test/security/` (the kit oracle already has `me:update` and the six routes), the two fixed lists of app files in `starter-classes.test.ts` (`test/auth/` already imports `src/api/services.ts`), `scripts/kit/facts-sections.mjs` (it follows the
  contract), `scripts/kit/new-resource.mjs` and the goldens of `expand-kit`, `docs/golden-path.md` and its starter version, the skills, `Dockerfile`, the scripts and `src/api/server.ts`.
- **Changelog fragment, PR 5**, "When updating", in this order: move an own section of the account page to a route of its own; delete `src/web/features/account/`, `src/api/routes/me.ts` (withdrawn) with its import and six names in `src/api/app.ts`, `src/shared/contracts/me.ts` (withdrawn) with its six contracts in `src/shared/contracts/index.ts`; `section.tsx` in `src/web/ui/` is kit and goes with the update, so own code that imports `#web/ui/section.tsx` takes `Section` from `#web/ui/index.ts`;
  make both route files the thin form; reduce `src/api/services.ts` to the form above, and say that the server does not start with an own `invitations`, `profile` or `sessions`, also when the app only added a function to one: such a function goes to a group with an own name; remove the row `me:update` from `ownPermissions` and give an own role that stood in it `me:update` through `kitGrants`, otherwise it loses its account page without an error; remove the three codes with their texts, and the groups `account` and `backupCodes`, with own wording as second argument of `overrideTexts`; keep `login.visibilityLabel`;
  take the three moved schemas from core; on the login page import `BackupCodesList` from core. It also names what is new: the two paths, that a changed path also needs the route file renamed, and that open confirmation links to the old path stop working.
  The fragment also names the tests that are of the app (class `seed` in `.kit/starter.json`, checked) and break on update:
  - Delete, because the kit brings them from core: `me.test.ts` and `me-sessions.test.ts` in `src/shared/contracts/`, `change-password.test.ts` in `src/shared/schemas/`, `sessions-typography.test.tsx` in the old feature folder.
  - Move to `src/web/`: `account-part2.test.tsx` and `refresh-failure.test.tsx` from that folder.
  - New import path: `accounts-cursor.test.ts` in `src/shared/contracts/`, `email-length.test.ts` in `src/shared/`, `account-length-messages.test.ts` in `src/shared/schemas/`, `me-export.int.test.ts` in `test/api/`.
  - New source path of `Section` and the sessions section: `typography-and-layout.test.ts` in `test/ui/`.
  - `permissions.test.ts` in `src/shared/`: the row `me:update` leaves the table `own`, and an own role with it goes to `ownRoles`.
- **Old path, PR 6** (sweep of 26 December 2026, on names, folders, error codes, text groups and `/login`).
  - Rails: in `eslint.config.js` and `starter/eslint.config.js.overlay` a row in `ACCOUNT_SCREENS`, an empty list of exceptions and the new message of `route-guard`.
  - Registers: the row `src/api/login-policy.ts` (withdrawn) in `.claude/gates.json`, with its line in `.github/CODEOWNERS`; the policy then falls under `src/core/**`. Editing `.claude/gates.json` asks the owner in the session. The frozen `test/rails/fixtures/path-table/gates-30cc352.json` stays.
  - Rulebook: R-EXC-03 and R-ARCH-10 in `docs/framework.md`, the first also in `.claude/rules/web.md`; see "Text for the rulebook".
  - Conversion lists: `comments/b.json` (`login-page.tsx` and `queries.ts` of `src/web/features/login/` to `removed`, with the `acIds` row of the first; `src/web/routes/login.tsx` stays listed). `comments/d.json`: `src/api/login-policy.ts` (withdrawn) with its test, `src/shared/schemas/auth.ts` (withdrawn) and `backup-code-input.test.ts` there to `removed`, with the `acIds` row
    of the policy test. `strings/d.json`: the policy test and the five files of `src/shared/schemas/` to `removed`, with the `acIds` row and the eight `kept` rows of these files. The comment in `test/scripts/english-strings-d.test.ts` (withdrawn) that names `src/shared/schemas`. `ci-cause.test.ts` with its fixture and `labelled-sample.json` hold old output and stay.
  - Rules and docs: `.claude/rules/web.md` (the auth client goes no longer through `src/web/lib/auth.ts` (withdrawn), and all screens of the module are in core), `docs/ui-input-utilities.md` (the path of the login page).
  - Comments that name an old place: `src/core/web/copy/account.ts` ("Only the label that …"), `src/shared/errors.ts`, `src/core/api/server/compose.ts` ("the login policy of the app"), the head of `compose.test.ts` next to it.
  - Specs, in the commit that moves the file, by the main session or the architect. New content, not only a path:
    - `proza-checks`: the message as above; the scope loses "without `src/web/routes/login.tsx`"; AC-3: "a route without guard in `src/web/routes/login.tsx` gives nothing" becomes "so does a route without guard in `src/web/routes/login.tsx`".
    - `create-server`: the field `loginRequiresMfa(withUser)` goes from the list, with "the login policy is made in core from `devLogin.roles` (spec account-module, PR 6)" in its place; "Unchanged" loses `login-policy.ts`; a line on the refusal of another registry (account-module/AC-31);
      AC-4: "`loginRequiresMfa` = what the app returns for the guarded `withUser`" becomes "`loginRequiresMfa` = the login policy of core on `devLogin.roles` and the guarded `withUser`".
    - `rollenregister`: "The app reads the registry" names the policy in core, which gets the registry as an argument; the code list too.
    - `idle-sign-out`: the rule on `sessie=verlopen` stands in `src/core/web/account/login/skip-sign-in.ts`, in the table, under "After the end" and in the list of edits, which becomes three.
    - Path only: `check-kit`, `stappenformulier` (twice), `ui-language`, `wachtwoordherstel`, `english-conversion-strings`.
- **Not touched by PR 6** (checked): `.kit/starter.json` (every glob still matches a file), `.kit/floor.json` (names `test/auth/backup-codes.int.test.ts`, which stays), `eslint-suppressions.json`, the rules of dependency-cruiser (no violation in the throwaway copy with the move, with `LoginBeforeLoad` in `types.ts`), `test/security/` (its two own `createApp` calls pass no `roles`, which AC-31 allows), `test/auth/roles-routes.int.test.ts` and
  `roles-register.int.test.ts` there (one registry each), `scripts/`, `e2e/support/accounts.ts`, `Dockerfile`, `docs/golden-path.md` and its starter version, the skills, `docs/operations/`, the contracts (AC-13) and the paths (AC-12, `login` is in it since PR 2).
- **Changelog fragment, PR 6**, "When updating", in this order: something of its own on the login page has no place there any more; delete `src/web/features/login/`, make `src/web/routes/login.tsx` the thin form; delete `src/api/login-policy.ts` (withdrawn) with its test and drop `loginRequiresMfa` with its import from `src/api/server.ts`, and say that a configuration
  built in a variable gives no type error, that an own policy has no effect any more, and that its answer never demanded MFA, but that a policy that throws did refuse the sign-in, and that this refusal is gone; a role that must use MFA gets `beheer: true` in `src/shared/roles.ts` and a migration with `select app.register_role('<role>', true);`, and then passes every admin check in the database, the audit log included,
  while MFA without admin rights does not exist (a lesson); pass the same `roles` to `createApp` and `devLogin`, otherwise the server does not start; remove the three codes with their texts, and the groups `login` (now with `visibilityLabel`), `totp`, `backupCode`
  and `totpSetup`, with own wording as second argument of `overrideTexts`; take `loginInput`, `totpInput` and `backupCodeInput` from core and delete `src/shared/schemas/auth.ts` (withdrawn); delete `src/web/lib/auth.ts` (withdrawn), or keep it when an own screen uses it. Tests of the app (class `seed`) to delete, because the kit brings them from core: `auth.test.ts`,
  `account-length-messages.test.ts`, `backup-code-input.test.ts` and `login-email-length.test.ts` in `src/shared/schemas/`. A fragment on `main` may not change (`docs/template-changelog.d/README.md`), so this one also names the earlier notes it takes the place of: the import of `BackupCodesList` on the login page and "keep `login.visibilityLabel`" (PR 5),
  `sessie=verlopen` in `login.tsx` (idle-sign-out), `href` in `login.tsx` and `features/login/queries.ts` (PR 2), and `src/web/lib/auth.ts` (withdrawn) as the import for own screens (PR 2b), which becomes `createAuthApi` of `src/core/web/lib/auth.ts`.
- **Closing, PR 7** (sweep of 26 December 2026).
  - Registers: the patterns and the `$comment` of `.kit/starter.json`. There "Account code is `seed` until it moves into src/core (tickets 53 and 54)." becomes "Account code is in src/core and its tests are `kit` (test/starter/account-classes.test.ts); a test of an app screen or an app register is `seed`."
  - Docs: the three files under "Examples in the docs". `docs/plans/backlog/app-updates.md` §3, row **kit**: "the account code once it is in core (section 5)" becomes "the account code in core with its tests (section 5)". `docs/roadmap.md`: ST-17 ticked with AC-29, AC-94, AC-95 and AC-99 as its proof; the overviews of ST-22 stay under ST-22. Ticket 54 (status, all boxes, "Piece 7") and its row in the `README.md` of the tickets to done.
  - Comments that name a place: `src/web/routes.test.tsx:13` says that the real flows of accounts/AC-1, AC-2, AC-3 and AC-7 are in `e2e/accounts.spec.ts` and names `e2e/start-screens.spec.ts` (new) too; `e2e/account-reset-link.spec.ts:90` names "Home" and "Dashboard" and says the start screen by path instead.
  - The skill is changed only in the main session with Edit, with the approval of the owner (`docs/ENVIRONMENT.md`); no `allowed-tools` changes.
  - Conversion lists under `test/scripts/fixtures/english-conversion/`: a row goes only when its text or AC id leaves the file. `comments/u.json`: in the `acIds` row of `e2e/accounts.spec.ts` `accounts` 2 and 10, in that of `e2e/own-account.spec.ts` `eigen-account` 1. The `acIds` rows of `test/api/me-export.int.test.ts` in `comments/s.json` and `strings/s.json` stay, and there its `kept` row `bestanden` goes. The new files are not listed.
  - Language: a test that moves to a new file takes its Dutch title along. `pnpm check:language` counts per folder, so the total stays; a new title is English.
  - Specs, in the commit that moves the test, by the main session or the architect, because a `Test:` label must name a file that has the id. To `e2e/start-screens.spec.ts` (new): AC-38 here, `accountbeheer` accounts/AC-2 and `eigen-account` AC-1. That file added next to the present one: `accountbeheer` accounts/AC-3 and `eigen-account` AC-2. `test/api/files-export.int.test.ts` (new) added: `privacy` AC-4.
    `kit-and-app-parts`, table "PR 4: kit tests per file": the row of `semantische-tokens-beweging` names the new spec as the place of the expectation; `signIn` waits for the path and `openAccount` is in the new spec, also in "Login helper". `design-system`: the test on the theme switch and the dashboard link are in the new spec.
    `mail-outbox`, `beheeroverzichten`, `bestandsopslag` and `ui-language` name `e2e/accounts.spec.ts` for what stays there: no change.
- **Not touched by PR 7** (checked): the two fixed lists in `test/scripts/starter-classes.test.ts`, `test/scripts/account-module-paths.test.ts` (it guards one withdrawn path; the scan of AC-96 needs the classes and stands with AC-29), `test/scripts/kit-e2e-app-content.test.ts` (its scan covers every kit file of `e2e/`, so from now on also these; its helper only gets a function, and the present ones stay), `plugins/evals/reviewer/tasks.md:10` (that trial runs on the frozen commit `b1d0046f`, where `e2e/accounts.spec.ts` still holds the menu list), `.kit/floor.json` (names none of these files), `.claude/gates.json` and `CODEOWNERS`,
  the CI of the starter (it runs every test, whatever its class), `docs/landing-boundary.md` and its starter version, `eslint-suppressions.json`, `src/web/bundle-budget.ts`. `test/starter/` stays in the template. "The route tree without Vite equals the committed one" in `test/rails/new-resource.test.ts` was red in a trial app only because its route files were renamed without a new `src/web/routeTree.gen.ts`: not a fault of the test.
- **Changelog fragment, PR 7**, "When updating": the tests of the account module are kit from now on, listed by pattern; an update takes over an untouched one and stops on an edited one. Take the kit version when the edit was only a text, path, role or heading; move an own case to a file with a name outside the patterns, such as `src/web/own-account-rule.test.tsx` (example). Four new files are of the app: `e2e/start-screens.spec.ts` (new), `src/web/profile-menu.test.tsx` (new), `src/web/files-refresh-failure.test.tsx` (new) and
  `test/api/files-export.int.test.ts` (new); an app with other start screens, another menu or no files feature changes or deletes them, and moves its edits of the same cases there. An own call of `createAuth` passes `loginRequiresMfa`: `createLoginPolicy(roles, withUser)` where users sign in, `() => Promise.resolve(false)` in a script that handles no sign-in.
  A limit to name: the account screens render inside the layout of the app, so a layout that shows nothing without an answer of its own API turns the kit unit tests of those screens red. That is a lesson to the kit, not an edit of the test.
- `src/web/bundle-budget.ts`, PR 2b: `entry` 175, `loginBovenEntry` stays 45, and its comment gets the new measurement. The file is seed, so an existing app keeps its own number; the changelog fragment names the new one and the removed `AccountWeb.auth`, plus two ways an app turns red on update:
  its own layout or entry imports `src/web/lib/auth.ts` (withdrawn) statically (AC-35; use `useLogout` or a dynamic import), and `/login` above the entry grows by about 13 kB (measure `loginBovenEntry` again).
  `.claude/rules/web.md`, PR 2b: the line on the auth client says that sign-out loads it on demand.
- `eslint-suppressions.json`: the entries for the moved files move along; no new entry.
- `test/security/resources.ts` and `test/security/fixtures.ts`: the same routes and oracle rows; only imports change. Checks: `test:db`, `check:snapshot`, `pnpm ratchet`, `test/ui/bundle-budget.test.ts`, the permission test per forbidden role.
- Docs per PR: `.claude/rules/api.md`, `web.md` and `core.md` there, `AGENTS.md` within its budget, `docs/golden-path.md` and its starter version (the files feature becomes the example of a route in PR 3 and of a screen in PR 7), dead paths in the specs named at
  the top and in this one, a changelog fragment.

**Existing tests that change** (R-TEST-02; sweep of `src/`, `test/` and `e2e/` on 22 December 2026, for PR 4 again on 25 December 2026, for PR 5 and PR 6 on 26 December 2026). The PR names each one with this reason; any other changed assertion is a finding.

| Test | PR | What changes and why |
|---|---|---|
| `snapshot-cloudroute`, `snapshot-cloudroute-interleave`, `snapshot-van-ci`, `snapshot-symlink` and `check-snapshot-volgorde` in `test/scripts/` | 1 | the generator gives a third file: the fixtures get it, and an assertion that lists every file written or printed names it |
| `test/scripts/starter-classes.test.ts` | 1 | its exact list of generated files gets the core schema |
| `test/rails/build-skills.test.ts` | 1 | pins the sentence of the starter golden path, which now says three files |
| `test/rails/eslint-network.test.ts` | 1 | the `hono/client` fixture in core moves to `src/core/api/http`, where Hono is still allowed, so it tests only `netwerk-api` |
| `src/core/shared/can-roles.test.ts` | 2 | its own table uses `me:read` and `accounts:*`, now refused as kit names: other names, and the exact list of `names` gets the kit permissions added |
| `src/web/lib/session-roles.test.ts`, `test/auth/roles-routes.int.test.ts` | 2 | same collision: the own rows become grants for `planner`, `eigenaar` and `toezicht`; every outcome stays |
| `src/core/shared/can.test.ts`, `src/core/shared/permissions.test-helper.ts`, `src/shared/permissions.test.ts` | 2 | the four moved permissions go from the hand-written table of the app to that of the kit, and `kit-app-parts/AC-1` names them; every role keeps its test |
| `src/web/lib/session-redirect.test.ts` (withdrawn) | 2 | moves to `src/core/web/account/session-redirect.test.ts` (new) and takes `safeRedirect` from `createAccountWeb` with the default paths; assertions stay |
| `src/shared/limits.test.ts` | 2 | `APP_LIMITS.ACCOUNTS_PAGE_SIZE` no longer exists; AC-32 replaces the assertion |
| `src/api/routes/accounts-list-query.test.ts` (withdrawn) | 2 | reads the route file next to it and pins its import line: moves along, with the import path of core |
| `test/scripts/starter-classes.test.ts` | 2 | the fixed list of app files that a kit test may import gets `src/shared/account.ts`, `src/web/lib/account.ts` and `src/web/lib/router.ts` (for `account-registration`) and loses the old contract file |
| `test/scripts/expand-kit.test.ts` (withdrawn) | 2 | its golden hash of a generated page follows one comment that names the moved list screen |
| `test/ui/bundle-budget.test.ts`, `test/ui/bundle.test.ts` | 2b | no assertion changes; both read the lower entry budget, and the second one's chunk helper also keeps file name and imports, for AC-35 |
| `src/core/web/account/session.test.tsx` | 2b | loads `../lib/auth.ts` up front, so the first load of the client does not run inside the `waitFor` of AC-19; no assertion changes |
| `src/web/features/design-system/token-components-usage.test.ts` | 2 | needs a file in `src/web/features/accounts/` and does not look at core: reads `src/core/web/account/` too, with that folder and `src/web/features/layout/` as proof that it reads anything |
| `src/web/copy/word-list.test.ts` | 2 | does not see the kit screen texts: they are added, otherwise the word list loses them |
| `test/ui/typography-and-layout.test.ts` | 2, 5 | reads sources by path: the accounts page (PR 2), `Section` and the sessions section (PR 5) |
| `test/rails/eslint-route.test.ts` | 4, 6 | the rows that allow `uitnodiging.tsx` (PR 4) and `login.tsx` (PR 6) by name turn into refusals, and the literal message loses that name. PR 4: the fixture with the old content of the invitation route becomes a made-up public route, and AC-11 gets rows: the thin form of the invitation is accepted, its public options with `AccountsPage` and the options of the list with `InvitationPage` are refused |
| `src/core/shared/account/paths.test.ts` | 4 | its exact defaults and its list of keys get `invitation` |
| `src/web/account-registration.test.tsx` | 4 | `COMPONENTS` and `NAMES` get the invitation screen, which has no `beforeLoad`; the controls stay |
| `roles` in `test/auth/`, `accounts` and `mail-outbox` in `test/api/` | 4 | pin the kit greeting of the invitation mail; with `auth` in `test/auth/` they take the greeting in force from the mail that `createInvitationMail` makes, so an app with own wording stays green; same value here |
| `src/web/routes.test.tsx` | 4 | opens the invitation at `accountPaths.invitation` instead of the written-out path, so it holds in an app with another path; no assertion |
| `src/core/api/errors.test.ts`, `src/core/web/copy/errors.test.ts` | 4 | the lists of AC-22 and AC-33 get the three codes |
| `src/shared/schemas/auth.test.ts` (withdrawn) | 4 | its two tests on setting a password move to `src/core/shared/account/schemas.test.ts` (new), title and assertions unchanged; the third stays |
| `test/scripts/starter-classes.test.ts` | 4 | the fixed list of app files that a kit test may import loses `src/api/mail/invitation.ts` (withdrawn) |
| `src/core/api/errors.test.ts` | 3 | uses `LAST_ADMIN` as the example of an app code; it becomes a core code, so an own code is added to keep the default 409 covered |
| `src/core/api/account/registry.test.ts` | 3 | the first test of AC-30 pins exactly `GET /me` and `GET /accounts`; it keeps only that those two are among the routes, as the counterpart of the two refusals of AC-30, which stay; AC-43 holds the exact list of eleven |
| `src/core/api/account/accounts-cursor.test.ts` | 3 | its own route kit gets the type argument `AccountServices`, otherwise it no longer fits `DefineAccountRoute`; no assertion |
| `test/scripts/expand-kit.test.ts` (withdrawn) | 3 | the goldens `specTemplate`, `specMini`, `specSkeletonTemplate` and `newResourceSkeleton` in `expand/deel-j/golden.json` follow the new example path; `newResourceBuild` stays |
| `src/core/api/server/compose.test.ts` | 4, 6 | `create-server/AC-4` asserts the exact configuration of `createAuth` and the mail and policy of the app. PR 4: the first test gets `paths`, also in its title, and the one on `sendInvitation` expects the kit mail for the app name instead of the outcome of a mock. PR 6: the kit policy |
| `compose-build`, `compose-files`, `compose-jobs`, `compose-start-failure` next to it; in PR 6 also `compose-session-idle` | 4, 6 | configuration only: PR 6 drops `loginRequiresMfa`; `account` with the default paths instead of `invitationMail` (PR 4, twice in `compose-files`); `compose-start-failure` passes `createApp` without a registry and gets `roles` (PR 6) |
| callers of `createAuth` or its options: `blocked`, `endpoints`, `purge`, `options-reset` and `runtime-warning-log` in `src/core/api/auth/`; `test/auth/harness.ts`, `auth`, `password-hashing` and `invitee-guard-pool` there; `mail-outbox` and `mail-outbox-reset` in `test/api/`; `e2e/support/accounts.ts` and `rate-limit.ts` there | 4 | the required field `paths`; no assertion |
| `test/auth/harness.ts`, `admin-create-recovery-harness.ts`, `password-hashing` and `invitee-guard-pool` there; `test/api/mail-outbox.int.test.ts` | 4 | make the mail with `createInvitationMail` and the texts of `src/shared/account.ts` instead of the function of the app; no assertion |
| `test/auth/harness.ts` (`tokenFrom`), `auth` and `admin-create-recovery` there; `account-reset-link`, `mail-outbox` and `mail-outbox-reset` in `test/api/`; `e2e/support/accounts.ts` | 4 | write out `/uitnodiging`: they take `accountPaths.invitation`, same value. `auth` also writes out the subject of the invitation and takes the one in force from `createInvitationMail`. The checks that no log holds the link would otherwise prove nothing in an app with another path. Titles stay |
| `src/api/mail/invitation.test.ts` (withdrawn), `src/api/login-policy.test.ts` (withdrawn) | 4, 6 | move to core; app name and registry come in as arguments instead of an import or a mock; assertions stay. The title of the first is the key of its snapshot: it stays outside a `describe`, and the snapshot file moves along byte for byte |
| `src/web/copy/own-account.test.ts` | 5 | the assertions on `copy.account` move to `src/core/web/copy/account.test.ts`, against the kit texts; those on the menu and the error text stay |
| `src/web/account-registration.test.tsx` | 5 | `COMPONENTS` and `NAMES` get both screens |
| `test/rails/eslint-route.test.ts` | 5 | AC-11 gets rows: the thin form of each screen is accepted, and the options of one with the page of the other refused |
| `src/core/shared/account/paths.test.ts` | 5 | its exact defaults and its list of keys get `account` and `emailConfirm` |
| `src/core/shared/account/contracts.test.ts`, `src/core/api/account/registry.test.ts` | 5 | the written-out lists of AC-13 and AC-43 go from eleven to seventeen, also in the title |
| `test/scripts/facts-route-source.test.ts` | 5 | the six `/me` routes go from the list of the app to that of the module (AC-40), also in the titles |
| `src/core/api/errors.test.ts`, `src/core/web/copy/errors.test.ts` | 5 | the lists of AC-22 and AC-33 get the three codes |
| `src/core/shared/can.test.ts`, `src/core/shared/can-roles.test.ts`, `src/core/shared/permissions.test-helper.ts`, `src/shared/permissions.test.ts` | 5 | `me:update` goes from the own table to the exact lists of the kit; every role keeps its test |
| `src/core/api/auth/runtime-warning-log.test.ts` | 5 | passes `paths` to `createMailing`; no assertion |
| `src/web/features/design-system/app-examples.test.tsx` | 5 | imports `Section` from `#web/ui/section.tsx`: takes it from `#web/ui/kit.ts`, because this kit test may not import a file of the app; no assertion |
| `account-harness` in `test/api/`; `support/eigen-account`, `eigen-account`, `eigen-account-deel2`, `backup-codes`, `me-export` and `login-idle-sign-out` in `e2e/`; `account`, `account-herstelcodes`, `account-deel2`, `refresh-failure`, `logout-failure`, `session-expiry`, `session-user-switch` and `routes` in `src/web/` | 5 | write out `/account` or `/email-bevestigen`: they take `accountPaths`, same value; titles and assertions stay |
| `src/core/api/server/compose.test.ts` | 6 | `create-server/AC-4`: the first test compares every field but the policy exactly and the policy by its answers for `planner` and `admin`; the second loses "of the app" in its title and calls the policy that `createAuth` got instead of the mock of the app |
| `test/rails/eslint-route.test.ts` | 6 | `proza-checks/AC-3`: the row "allowed: login.tsx without guard" becomes "refused"; the literal message; AC-11 gets rows: the thin form of login is accepted, in `login.tsx` and in another file, and its public options with `AccountsPage` and the options of the list with `LoginPage` are refused |
| `src/web/account-registration.test.tsx` | 6 | `COMPONENTS` and `NAMES` get login; the check on public screens goes by name, next to a missing `beforeLoad` (AC-90), and its control passes that too |
| `src/core/api/errors.test.ts`, `src/core/web/copy/errors.test.ts` | 6 | the lists of AC-22 and AC-33 get the three codes |
| `src/web/email-change-mail-failure.test.tsx` | 6 | new on `main` during PR 5 and writes out `/account` and `/email-bevestigen`: takes `accountPaths`, same value; titles and assertions stay |
| `src/shared/errors.test.ts` | 6 | one title says "the account codes" instead of "the app codes", because two of them are now of core; the list and the assertions stay |
| `test/scripts/starter-classes.test.ts` | 6 | the fixed list of app files that a kit test may import loses `src/api/login-policy.ts` (withdrawn) |
| `test/auth/harness.ts`, `password-hashing.int.test.ts` there | 6 | make the policy with `createLoginPolicy(roles, withUser)` of core and the registry of `src/shared/roles.ts`; no assertion |
| `src/shared/schemas/auth.test.ts` (withdrawn) | 6 | its last test moves to `src/core/shared/account/schemas.test.ts`, title and assertions unchanged |
| `test/ui/bundle-budget.test.ts` | 6 | finds the login chunk by the screen in its static closure (AC-93); every budget and assertion stays |
| in `e2e/`: `account-blocking`, `account-delete`, `account-lifecycle`, `account-reset-link`, `account-revoke`, `accounts`, `backup-codes`, `design-system`, `eigen-account-deel2`, `lijstpagina`, `lijstpagina-sort`, `login-idle-sign-out`, `login-password-visibility`, `login-user-switch`, `mail-outbox`, `rate-limit`, `shell`, `ui-ux-patterns` and `support/eigen-account` | 6 | write out `/login`, also in a pattern: they take `accountPaths.login`, same value; titles and assertions stay |
| in `src/web/`: `account`, `account-deel2`, `logout-failure`, `routes`, `session-expiry`, `session-expiry-unsaved`, `session-switch-unfinished` and `lib/session` | 6 | the same. A typed `to: '/login'`, as in `session-expiry` and `features/files/upload-user-switch`, stays: the compiler names it after a rename |
| `e2e/accounts.spec.ts` | 7 | split. Stay: accounts/AC-1 (opens `accountPaths.account` instead of `/`), the wrong code of accounts/AC-3, AC-4, AC-5 with AC-6 and outbox/AC-27, the existing address, AC-8. Texts from `copy` and `errorTexts`, the role from `roleLabels`; the arrival `Dashboard` or `Home` becomes the path in force; the accounts screen opens by path, not by the link on the dashboard. To `e2e/start-screens.spec.ts` (new), unchanged: accounts/AC-2 with AC-10, account-module/AC-38, accounts/AC-3 with the link, AC-7, the role switcher, the narrow menu, the theme switch: they test start screens, menu and layout of the app |
| `e2e/own-account.spec.ts` | 7 | split. The rename of AC-2 keeps the message and `/api/me`; the way through the profile menu (AC-1) and the new initials (AC-2) go to `e2e/start-screens.spec.ts` (new), because the menu is of the app. Texts from `copy` and `errorTexts` |
| `e2e/account-blocking.spec.ts` | 7 | `signIn` instead of its own; texts and dialogs from `copy`, the refused sign-in from `errorTexts`; the arrival `Home` becomes `accountPaths.home`; the own row is looked up by its own name instead of `/^Acties voor/` |
| `e2e/account-delete.spec.ts` | 7 | `signIn`; texts from `copy`; the same for the own row |
| `e2e/account-lifecycle.spec.ts` | 7 | `signIn`; texts, role and refused sign-in from `copy`, `roleLabels` and `errorTexts`; the arrival `Home` by path |
| `e2e/account-reset-link.spec.ts` | 7 | `signIn`; texts from `copy`, also the exact list of menu items; the arrival after the new password by path |
| `e2e/account-revoke.spec.ts` | 7 | `signIn`; texts, role and errors from `copy`, `roleLabels` and `errorTexts`; the exact list of menu items too; `endRateLimitWindow` between the `duur` calls |
| `e2e/backup-codes.spec.ts` | 7 | texts from `copy`; the arrival `Dashboard` becomes `accountPaths.adminHome` |
| `e2e/own-account-part2.spec.ts` | 7 | opens the account screen by path; texts from `copy` and `errorTexts`; the patterns on "Beëindigen" and "Het apparaat … wordt uitgelogd." become the text with the device of the row; `endRateLimitWindow` between the two confirmations |
| `e2e/list-page.spec.ts`, `e2e/list-page-sort.spec.ts` | 7 | `signIn`; texts from `copy`, "Filters wissen" from `uiTexts`; the address `/admin/accounts` in a pattern from `accountPaths.accounts` |
| `e2e/login-idle-sign-out.spec.ts` | 7 | texts from `copy`; signed in again is seen by the path instead of the profile menu; the example form keeps its fixed texts |
| `e2e/login-password-visibility.spec.ts` | 7 | texts from `copy`; the arrival by path instead of the profile menu |
| `e2e/login-second-step.spec.ts` | 7 | came with #1819 while this PR was open; the arrival `/admin` becomes `accountPaths.adminHome` |
| `e2e/mail-outbox.spec.ts` | 7 | `signIn`; the three states and the message from `copy`; that the sent row has no addition is checked against the two whole texts of the other states, which stay absent in it; `endRateLimitWindow` between the `duur` calls |
| `e2e/me-export.spec.ts` | 7 | texts from `copy`; the file name equals `copy.account.export.filename` of the day before or after the click; the name `bestanden` in the export goes to the integration test of the app part |
| `e2e/rate-limit.spec.ts` | 7 | `signIn`; texts from `copy` and `errorTexts`; the limit from `RATE_LIMITS.duur`, which an app may lower |
| `e2e/support/accounts.ts` | 7 | gets `endRateLimitWindow`; it also makes an auth object and passes a policy |
| `e2e/support/own-account.ts` | 7 | `expectPath`; `signIn` ends at the path; `openAccount` goes to the start screens spec. The kit specs that use `signIn` keep their assertions |
| `src/web/account.test.tsx` | 7 | split. AC-1 (order and texts of the profile menu) and the initials of AC-2 go to `src/web/profile-menu.test.tsx` (new); the rest takes its texts from `copy` |
| `src/web/account-part2.test.tsx`, `src/web/account-backup-codes.test.tsx`, `src/web/email-change-mail-failure.test.tsx` | 7 | texts from `copy` and `errorTexts`; a pattern on a text becomes the whole text, also where it must be absent |
| `src/web/accounts-status-line.test.tsx` | 7 | the two lines from `copy.accounts.shown` |
| `src/web/session-expiry.test.tsx` | 7 | navigates by `href` to `accountPaths.login` with the same search, and starts at `accountPaths.home`, so it compiles after a rename |
| `src/web/refresh-failure.test.tsx` | 7 | split. The files list goes to `src/web/files-refresh-failure.test.tsx` (new), unchanged; the field `Naam` from `copy` |
| `test/auth/harness.ts`; in `test/api/` `account-delete`, `accounts`, `accounts-english-sorts`, `accounts-search-escape` and `accounts-sort` | 7 | pass `rateLimits: RATE_LIMIT_MAX`; no assertion |
| `test/api/me-export.int.test.ts` | 7 | passes `rateLimits: RATE_LIMIT_MAX`; split. The empty list of files, the exporter of files and the files part of privacy/AC-4 go to `test/api/files-export.int.test.ts` (new); that no text of B is in the export of A stays, without the file name, which the new file proves |
| `test/scripts/starter-classes.test.ts` | 7 | `e2e/rate-limit.spec.ts` is `kit`; the comment above it names only the home page |
| `src/core/web/copy/account.test.ts` | 7 | gets the five remaining groups (AC-100); nothing else changes |
| `src/core/api/server/compose.test.ts` | 7 | `loginRequiresMfa?.(id)` loses the `?`, because the field is always there; no assertion |
| `wizard-example.test.tsx`, `wizard-example-busy.test.tsx` and `account-links.test.tsx` in `src/web/features/design-system/` | 7 | read `accountPaths.accounts` instead of the written path, and stappenformulier/AC-14 also allows the import of `src/shared/account.ts` (AC-103, found by the proof of OV-6) |
| `stappenformulier`, `input-utilities` and `ui-ux-patterns` in `e2e/` | 7 | arriving at the accounts screen from an example is seen by `accountPaths.accounts` instead of an address that ends in `/accounts` (AC-103) |
| the tests that make their own auth object (table under "Closing (PR 7)") | 7 | pass a policy; no assertion |

Moved without a changed assertion in PR 5: `account-deel2` and `refresh-failure` to `src/web/`, `sessions-typografie` to `src/core/web/account/own-account/`, `section` and `section-heading` to `src/core/web/ui/`, and `me`, `me-sessions` and `change-password` to `src/core/shared/account/`.
In PR 6: `account-length-messages`, `backup-code-input` and `login-email-length` to `src/core/shared/account/`, with the limits of core, and `login-policy` to `src/core/api/account/` (its row above).
Only an import path changes in the tests of the contracts and schemas, in `test/rails/web-role-guide.test.ts` and in the integration tests that import `src/shared/contracts/`, `src/shared/limits.ts` or the login policy.
The other own permission tables use no kit name. No own error code collides, and no assertion in `e2e/` changes: its files only take the path from `accountPaths` ("Test plan"), except `prod-spa.smoke.spec.ts`, which runs without `src/` (`scripts/check-image.sh`).

**ST-22.** An overview built after PR 2 goes straight into the folders of the module; the location lines in `beheeroverzichten` then follow ADR 0124 and change in
that PR. Its screens add a key to `AccountPaths`.

### Text for the rulebook

Lands in `docs/framework.md` and, where mirrored, `.claude/rules/`, only with the PR named (R-DOC-10). The marker "(new)" is not part of the text.

- **PR 1, R-DB-12:** `db/schema.snapshot.sql` is the only schema file; `pnpm db:generate` writes it with `src/core/api/db/schema.ts` (kit tables that core uses, from the list in `scripts/db/kit-tables.mjs`, the same in every app) and `src/api/db/schema.ts` (re-exports that one and adds the other tables), never by hand; read the snapshot, not all migrations (0042, 0124)
- **PR 1, R-LAYER-06:** in the present text "(the only files besides index, testing, types; …)" becomes "(the only files besides index, schema (generated tables, no connection), testing, types; …)" and the source becomes (0042, 0124)
- **PR 1, R-LAYER-05:** Only `src/core/api/db` (driver `pg`, Drizzle) and `src/core/api/auth` (Better Auth as `auth_service`: schema `better_auth`, plus only `execute` on functions of class `auth` in `app`) make database connections; `src/api` and `src/core/api/{account,jobs,privacy}` use only `drizzle-orm[/pg-core]` with the `tx` they get, never a driver (0042, 0043, 0075, 0124)
- **PR 2, R-LAYER-01:** Zones: `src/core/{api,web,shared}` is template (in an app only through a template merge), including the account module in `account/` of each; app code in `src/{api,web,shared}` (0040, 0124)
- **PR 2, R-LAYER-02:** the list of composition roots becomes "(`src/api/app.ts`, `src/api/kit.ts`, `src/api/server.ts`, `src/shared/account.ts` (new), `src/web/lib/api.ts`, `src/web/lib/account.ts` (new))"; the rest stays (0040, 0124)
- **PR 2, R-LAYER-03:** the last part becomes "data only through `src/web/lib/api.ts`; the account module in core makes its own client with the same `createApiClient`" (0040, 0124)
- **PR 2, R-ARCH-02:** after `src/shared/{permissions,roles,errors,limits,ids,audit}.ts` add "; a duplicate key is an error except for a text; the account module through `src/shared/account.ts` (new) and `src/web/lib/account.ts` (new)" (0040, 0092, 0124)
- **PR 2, R-ARCH-03:** add "kit permissions for it through the grants of `definePermissions`, never for `user` or `admin`, and one that only `beheer` roles have only for a role with `beheer`" (0092, 0124)
- **PR 2 to PR 6, R-ARCH-10:** PR 2 adds `account` to `src/core/api/`, `src/core/web/`, `src/core/shared/` and `src/shared/`, and `permissions` to `src/core/shared/` if ticket 51 did not; PR 4 drops `mail` from `src/api/` and adds `override-texts` to `src/core/shared/`; PR 6 drops `login-policy` from `src/api/` and `schemas` from `src/shared/`, once empty
- **PR 2, R-WEB-01:** Every route has an ErrorBoundary and a `beforeLoad` guard with `can()`, its own or, for a screen of the account module, through the spread of `accountRoutes`; the rest stays (fw, 0124)
- **PR 2, R-WEB-02:** "only in `features/<resource>/queries.ts`" becomes "only in `queries.ts` of a feature or of a flow in `src/core/web/account`" (rules)
- **PR 2, R-WEB-05:** ticket 51 already gave the rule this content; only the source becomes (fw, 0124)
- **PR 2, R-UI-02 and R-UI-04:** R-UI-02 adds "the account module imports the base kit directly"; in R-UI-04 "In `features/` and `routes/`" becomes "In `features/`, `routes/` and `src/core/web/account`"
- **PR 2, R-WORK-09:** after `src/shared/contracts/<resource>.ts` add "(account module: `src/core/shared/account/`)"
- **PR 3:** no change. No folder or module of the first level comes or goes (`src/api/routes/` keeps `files.ts` and `me.ts`), so R-ARCH-10 stays
- **PR 4:** only R-ARCH-10, as above. R-EXC-03 waits for PR 6: its two paths are still true for the default app and in this repository. For an app with another path it is narrower than the lint rule from PR 4 on, as it already is for `login` since PR 2; one change in PR 6 covers both screens
- **PR 5:** no change. `src/shared/contracts` and `schemas` and `src/api/routes` keep files, so R-ARCH-10 stays; that a kit service cannot be replaced already follows from R-ARCH-01
- **PR 6, R-EXC-03:** A screen route has a `can()` guard; exception: the login and the invitation screen of the account module, wherever the app puts them; spec before route: exception `GET /api/health`, `GET /api/ready` (0049, 0124)
- **PR 6, R-ARCH-10:** `login-policy` goes from the list of `src/api/` and `schemas` from that of `src/shared/`; the rest stays
- **R-ARCH-07:** no change; `check-core` already covers all of `src/core/`

## Out of scope

- Any other change in behaviour, text, contract or database than PR 2b, AC-39, AC-39a, the refusal of OV-5, and in PR 6 the fixed login policy and the refusal of a second registry, also when a mistake turns up during the move: separate PR.
- A lighter login screen: it needs the client at once, so PR 2b moves that weight from the entry to its own chunk.
- Other mails of core (password reset, email change): their texts are fixed today and stay fixed.
- The dashboard on `/admin`, layout, menu and dev role switcher: app code.
- File classes and the starter repository themselves (tickets 40 to 49, D46); this spec only names classes.
- Slots, replaceable screens, extra columns or extra actions in module screens: a lesson. Own sections on the account page: ST-23.
- "Stay signed in on this device" (`docs/plans/backlog/idle-sign-out.md`, piece 2), and the login form that shows on every error of `GET /me`: PR 6 moves the screen as it is. PR 7 adds neither, nor another text for a refused sign-in or the screens of ST-22.

## Test plan

- A moved test keeps its title and assertions, except as listed under "Existing tests that change". Only path, imports and a render helper with `AccountProvider` change; the PR lists the moved files (R-TEST-02).
- The layer rules hold for tests too. A test that renders the router of the app cannot go to core: `account.test.tsx`, `account-backup-codes.test.tsx` and `routes.test.tsx` stay in `src/web/`, and
  `accounts-status-line.test.tsx` (PR 2) and `account-part2.test.tsx` and `refresh-failure.test.tsx` (PR 5) move there from their feature folder.
- Unit tests move with their code. Integration tests in `test/`, pgTAP and `e2e/` stay where they are and swap written-out paths for `accountPaths`.
- **Floor.** On 22 December 2026 `.kit/floor.json` names no test file of the account screens, routes or contracts. It does name `src/shared/permissions.test.ts`, `test/security/routes.int.test.ts` and
  `test/security/ownership.int.test.ts`: file and titles stay. If a listed test moves after all, its path in the floor changes in the same PR; a title never.
- **PR 2b.** e2e runs against the Vite dev server (`playwright.config.ts`), where the client is not a chunk but the module request that ends in `/src/core/web/lib/auth.ts`; block that one. The login screen has already loaded it in the same tab, so
  the test loads `/` afresh after signing in and checks that the blocked request was made. That the built app has a separate chunk is proven by AC-35. `src/web/logout-failure.test.tsx` and AC-19
  cover the ordinary sign-out. The tests of AC-19 and AC-37 load the client up front, so its first load does not eat the time of a `waitFor`.
- Existing evidence that must stay green in every PR: `test:db`, e2e including axe, `test/security/`, `test/rails/`; an assertion changes only where that list says so.
- Each PR of the table runs the assembled starter once with one overridden text and one changed path, as a step in the PR.
- Tester first for PR 2 to PR 7: stubs with the signatures above, then tests, then the move.
- PR 3: the stubs are `services.ts` and `actions.ts` with functions that throw "not built", and `sourceOf` with its new signature and old outcome. The tests of AC-40 and AC-41 stay in the template: `.kit/starter.json` names the files of `test/scripts/` that go to an app one by one, and these two are not among them. Red before the build: AC-21, AC-22, AC-33 and AC-40 to AC-43. The unit test replaces the functions of `src/core/api/auth/index.ts`
  and keeps its error classes. That nothing changed is proven by the existing tests, without a changed assertion: in `test/api/` `accounts*`, `account-blocking`, `account-lifecycle`, `account-revoke`, `account-reset-link`, `account-delete`, `mail-outbox*` and `rate-limit`, and `test/security/`.
- PR 4: the stubs are `override-texts.ts` (the moved code, because the mail texts need its types), `mail-texts.ts`, `invitation-mail.ts`, `schemas.ts`, `search.ts` and `invitation-page.tsx` with their final signatures and no work in them, and the fields `paths` and `account`. Red before the build: AC-23, AC-24, AC-45 to AC-55, the new rows of AC-10, AC-11, AC-12, AC-22 and AC-33, and `create-server/AC-4`.
  The screen tests render the real page in a memory router with a login route and stub only `fetch`. That nothing changed is proven without a changed assertion by the moved snapshot, `src/web/routes.test.tsx`, `accounts`, `account-reset-link` and `account-revoke` in `e2e/`, and `account-reset-link`, `account-revoke`, `mail-outbox*` and `admin-create*` in `test/`.
- PR 4, the step with the assembled starter: the changed path is `invitation` and the overridden text the subject of the mail. Build, typecheck, lint and the unit tests of `src/` run there. That server and script really send with the path and texts in force is shown by AC-45 and, in CI, by the integration tests that read them from `src/shared/account.ts`; both fields are required, so a caller that forgets them does not compile.
- PR 4, before landing: a claude-security scan of the branch (owner, 25 December 2026).
- PR 5: the stubs are complete enough that a test fails on its assertion, not on a type or a missing key:
  - moved code: the six contracts with their schemas (the old contract file and `src/shared/schemas/auth.ts` (withdrawn) pass them on until the build, and the six names leave `src/shared/contracts/index.ts`, because `accountContracts.all` holds them), the text groups `account` and `backupCodes`, and the kit row `me:update`, which leaves the own table in the same step because a guard and the contracts name it;
  - final: the two paths, `emailConfirmSearch`, and the entries `account` and `emailConfirm` in `AccountScreen`, `AccountRoutes` and the `routes` of `createAccountWeb`;
  - empty: `own-account.ts` with its factories, `backup-codes-list.tsx` and both pages that render nothing, the new functions of `createAccountServices` that reject with "not built", and `requireKitAccountServices` that returns its argument.
  Red before the build: AC-25, AC-44, AC-57, AC-58, AC-62 to AC-66, AC-68, AC-69, AC-71 to AC-73 and the new rows of AC-10, AC-11, AC-22, AC-33, AC-40 and AC-43. Green with the stubs: AC-67 and AC-70 with the new rows of AC-12 and AC-13 (final or moved code; the tester shows with a temporary change that each can fail), and AC-59 to AC-61, which guard against a check that
  refuses too much; AC-61 turns red when the check is built and `src/api/services.ts` still has its old form.
  That nothing changed is proven without a changed assertion by the moved tests, `src/web/account.test.tsx`, `account-backup-codes.test.tsx` there, `eigen-account*`, `backup-codes` and `me-export` in `e2e/`, `eigen-account*` and `me*` in `test/api/`, and `test/security/`.
- PR 5, the step with the assembled starter: the changed paths are `account` and `emailConfirm`, the overridden text `account.title`. Once more with an own `sessions` in `src/api/services.ts`: the test of AC-61 is red there.
- PR 5, before landing: a claude-security scan of the branch (owner, 26 December 2026).
- PR 6: the stubs are complete enough that a test fails on its assertion, not on a type or a missing key. The old page keeps working until the build:
  - moved code: the four text groups and the three schemas (`src/shared/schemas/auth.ts` (withdrawn) passes them on until the build);
  - final: `loginSearch`, the entry `login` in `AccountScreen` and `AccountRoutes`, and the fields `roles` of `RouteDef` and `App`, filled but not compared;
  - empty: `skipSignIn` that does nothing, `useFinishLogin` that rejects with "not built", `LoginPage` that renders nothing, `createLoginPolicy` that answers `false`; `ServerConfig` keeps `loginRequiresMfa` as an optional field that still decides.
  Red before the build: AC-26 to AC-28, AC-31, AC-74 to AC-88, AC-91, AC-92, the run of AC-93 on the real build and the new rows of AC-10, AC-11, AC-22 and AC-33. Green with the stubs: AC-89 (moved text), and AC-90 and the made-up lists of AC-93 (the check is in the test itself); the tester shows with a temporary change that each can fail.
  No unit test covers the login page today, only `e2e/`. So the tester also runs the cases of AC-78 to AC-87 once against the old page, before the move, to show that they describe today's behaviour; that run stands in the PR.
  That nothing changed is proven without a changed assertion by `accounts`, `backup-codes`, `login-*`, `account-blocking` and `rate-limit` in `e2e/`, `src/web/routes.test.tsx`, and `backup-codes`, `login-tracking`, `enrollment-login` and `session-policy` in `test/auth/`.
- PR 6, the step with the assembled starter: the changed paths are `login` (with the route file renamed) and `adminHome`, the overridden text `login.title`; typecheck, build, lint, the unit tests and both bundle tests run there. Once more with a second `defineRoles` in `src/api/server.ts`: the server does not start.
- PR 6, before landing: a claude-security scan of the branch (owner, 26 December 2026).
- PR 7: no stub, except `expectPath` and `endRateLimitWindow` with a body that throws "not built"; both are test code, so the tester also builds them. The tester writes the new tests and changes the existing ones; the developer changes `.kit/starter.json`, the auth options with their callers in `src/` and `scripts/`, and the docs. A changed test must be green on the present screens before its class changes.
  Red before the build: AC-29, AC-94, AC-96, AC-97 and AC-99 (on the tests of today), AC-101 (in `pnpm typecheck`) and AC-102. Green from the start: AC-95 and AC-98 (a guard and its controls) and AC-100 (texts that are there already); the tester shows with a temporary change that each can fail: a `seed` file that imports the module, a scan that skips `test.each`, one changed text.
  AC-99 goes through `test/scripts/helpers/assembled-app.ts`, with a fixture that renames the route files, sets all seven paths, adds the role with its label, seed account and permissions, prefixes the texts, sets `duur` to 1, renames the menu items, and makes the route tree again with `routeTree` of `scripts/kit/new-resource.mjs`. Its time in CI goes in the PR.
  From the files feature the fixture deletes `src/web/features/files/`, `src/web/routes/_app/bestanden.tsx`, its menu item, `src/web/session-switch-messages.test.tsx` and `src/web/files-refresh-failure.test.tsx` (new). Tried on an assembled app of today, without the last one: `tsc -b` stays green and the new route tree has no `/bestanden`. The API side stays, because AC-99 runs no API test and that side is in every composition root of `src/api`.
  That nothing changed for the user is proven by the same assertions on the template: `pnpm test:db` and `pnpm ui:check` in CI.
- PR 7, the step with the assembled starter: `pnpm typecheck`, `pnpm lint` and the unit tests in the app of AC-99, and the proof of OV-6.
- Return path PR: tester first too, without a stub, because `safeRedirect` exists. Only AC-39 fails before the build, except its example `/auth`; AC-39a already holds and guards against a comparison that is too narrow. No existing assertion changes; `session-redirect.test.ts` keeps proving the refusal of another origin. No browser test: with the default paths
  no route of the app other than the login page starts with `/login`, so `e2e/` cannot show the difference.

## Open questions

- **OV-1** — Validation messages in the account forms ("Vul een naam in.") sit in the schemas and an app can edit them today. After the move: fixed, or overridable like screen texts? Recommendation: fixed; overriding needs texts as an argument of every schema and no app asks for it. A wish comes in as a lesson.
- **OV-2** — An app can today also change the page size of the account list, the maximum name length and the login policy. After the move these are fixed. Recommendation: accept; they are not on the owner's list (theme, texts, menu, paths). For the login policy the owner has approved it, with PR 6. The reason given here before, that a fixed policy keeps an app from loosening MFA, was wrong: the answer of the policy never enforced MFA, see "What the policy does" under "Login (PR 6)".
- **OV-4** — `app-updates.md` §4 lets an app give its own roles a kit permission, without a limit. May a role without `beheer` get one that only `beheer` roles have? Recommendation: refuse at startup. Such a role would skip MFA and could test which addresses have an account; the screens would show it nothing anyway. A wish comes in as a lesson.
- **OV-5 ✅ decided** — an own service under the name of a kit service is refused, in PR 5, once `invitations`, `profile` and `sessions` are wholly in core: the server does not start, also when an app spreads a group by hand. Owner, 26 December 2026; the mechanism is under "Own account (PR 5)".
- **OV-6** — The integration and browser tests cannot run in the changed app of AC-99 on a normal CI run. Prove them there once? Recommendation: yes, in the way of "PR 4: end proof" in [kit-and-app-parts](kit-and-app-parts.md): one temporary commit on the branch changes only the scripts `test:db` and `ui:check` in `package.json`, both run once in that app, with `duur` 1, and the commit is reverted before the owner lands the PR, with an empty diff against the reviewed head as proof. Without it only the scan stands for these 39 files. The main session follows the recommendation, as a one-time proof; the owner has not decided on it.
- **OV-3 ✅ decided** — the module as a whole and the screens of ST-22 in it: owner, 22 December 2026 (D45) and ADR 0115.
