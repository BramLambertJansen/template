// An assembled app that is changed on every point an app may choose (spec account-module, AC-99): every screen path,
// every plain text of the module, the role labels, an own role without `beheer`, both start screens, the menu, `duur` 1
// and no screens of the files feature.
import { mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { routeTree } from '../../../scripts/kit/new-resource.mjs';
import { writeInApp } from '../../scripts/helpers/assembled-app.ts';

type Change = readonly [from: string, to: string];

/** Replaces each text once or more; a text that is not there is an error, so no change can silently drop out. */
function change(app: string, file: string, changes: readonly Change[]): void {
  let text = readFileSync(path.join(app, file), 'utf8');
  for (const [from, to] of changes) {
    if (!text.includes(from)) throw new Error(`own app: ${file} does not hold ${from}`);
    text = text.replaceAll(from, to);
  }
  writeInApp(app, file, text);
}

const OWN_PATHS = `defineAccountPaths({
  login: '/inloggen',
  invitation: '/welkom',
  account: '/mijn-account',
  emailConfirm: '/adres-bevestigen',
  accounts: '/beheer/mensen',
  adminHome: '/beheer/start',
})`;

// The thin route files and the start of the admin: old file, new file, old route id, new route id.
const ROUTES = [
  ['login', 'inloggen', '/login', '/inloggen'],
  ['uitnodiging', 'welkom', '/uitnodiging', '/welkom'],
  ['_app/account', '_app/mijn-account', '/_app/account', '/_app/mijn-account'],
  ['_app/email-bevestigen', '_app/adres-bevestigen', '/_app/email-bevestigen', '/_app/adres-bevestigen'],
  ['_app/admin/accounts', '_app/beheer/mensen', '/_app/admin/accounts', '/_app/beheer/mensen'],
  ['_app/admin/index', '_app/beheer/start', '/_app/admin/', '/_app/beheer/start'],
] as const;

function ownPaths(app: string): void {
  change(app, 'src/shared/account.ts', [['defineAccountPaths({})', OWN_PATHS]]);
  mkdirSync(path.join(app, 'src/web/routes/_app/beheer'), { recursive: true });
  for (const [from, to, oldId, newId] of ROUTES) {
    renameSync(path.join(app, `src/web/routes/${from}.tsx`), path.join(app, `src/web/routes/${to}.tsx`));
    change(app, `src/web/routes/${to}.tsx`, [[`'${oldId}'`, `'${newId}'`]]);
  }
  change(app, 'src/web/features/layout/app-layout.tsx', [
    ["'/account'", "'/mijn-account'"],
    ["'/login'", "'/inloggen'"],
  ]);
  change(app, 'src/web/lib/router.ts', [["'/login'", "'/inloggen'"]]);
  change(app, 'src/web/lib/nav.ts', [["'/admin'", "'/beheer/start'"]]);
  change(app, 'src/web/features/dashboard/dashboard-page.tsx', [['to="/admin/accounts"', 'to="/beheer/mensen"']]);
}

// Gives every text of the module an own form: a plain text, and what a text function returns.
const PREFIXED = `function prefixed(texts: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(texts).flatMap(([key, value]: [string, unknown]): [string, unknown][] => {
      if (typeof value === 'string') return [[key, \`Eigen \${value}\`]];
      if (typeof value === 'function') {
        return [[key, (...args: unknown[]) => \`Eigen \${String(Reflect.apply(value, undefined, args))}\`]];
      }
      return typeof value === 'object' && value !== null ? [[key, prefixed(value)]] : [];
    }),
  );
}
`;

// Not covered, because an app cannot override them: the fixed texts of the base kit (uiTexts), validation messages and
// the subjects of the core mails.
function ownTexts(app: string): void {
  change(app, 'src/web/copy/errors.ts', [
    ['...overrideTexts(coreErrorTexts, {})', '...overrideTexts(coreErrorTexts, prefixed(coreErrorTexts))'],
    ['export const errorTexts = {', `${PREFIXED}\nexport const errorTexts = {`],
  ]);
  change(app, 'src/web/copy/ui.ts', [
    ["{ user: 'Gebruiker', admin: 'Beheerder' }", "{ user: 'Medewerker', planner: 'Planner', admin: 'Hoofd' }"],
    ['...overrideTexts(accountTexts, {})', '...overrideTexts(accountTexts, prefixed(accountTexts))'],
    ['export const copy = {', `${PREFIXED}\nexport const copy = {`],
    [
      "nav: { home: 'Home', dashboard: 'Dashboard', files: 'Bestanden' }",
      "nav: { home: 'Begin', dashboard: 'Beheer', files: 'Stukken' }",
    ],
    [
      "menu: { account: 'Mijn account', logout: 'Uitloggen' }",
      "menu: { account: 'Mijn gegevens', logout: 'Afmelden' }",
    ],
    ["home: { title: 'Home' }", "home: { title: 'Start' }"],
    ["dashboard: { title: 'Dashboard'", "dashboard: { title: 'Overzicht'"],
  ]);
}

function ownRole(app: string): void {
  change(app, 'src/shared/roles.ts', [['defineRoles({})', 'defineRoles({ planner: { beheer: false } })']]);
  change(app, 'src/shared/permissions.ts', [["['user', 'admin']", "['user', 'admin', 'planner']"]]);
  change(app, 'src/api/dev/seed-accounts.ts', [
    ['  admin: {', "  planner: { email: 'planner@template.test', name: 'Local Planner' },\n  admin: {"],
  ]);
}

/** The screens of the files feature and the two tests of them; the API side stays. */
function withoutFilesScreens(app: string): void {
  change(app, 'src/web/lib/nav.ts', [
    ["  { label: copy.nav.files, href: '/bestanden', permission: 'files:read', icon: FileText },\n", ''],
    ['FileText, ', ''],
  ]);
  const gone = [
    'src/web/features/files',
    'src/web/routes/_app/bestanden.tsx',
    'src/web/session-switch-messages.test.tsx',
    'src/web/files-refresh-failure.test.tsx',
  ];
  // Without `force`: a file that is no longer there makes the fixture out of date.
  for (const file of gone) rmSync(path.join(app, file), { recursive: true });
}

/** Changes the app and generates its route tree again. */
export async function makeOwnApp(app: string): Promise<void> {
  ownPaths(app);
  ownTexts(app);
  ownRole(app);
  change(app, 'src/shared/limits.ts', [['duur: 10 }', 'duur: 1 }']]);
  withoutFilesScreens(app);
  await routeTree(app);
}
