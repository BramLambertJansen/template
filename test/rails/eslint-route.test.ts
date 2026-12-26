import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'vitest';
import { ruleId } from '../support/rule-ids.ts';

// proza-checks (docs/template/specs/proza-checks.md), R-WEB-01: three lint rules for the route frame of the web zone.
// Per fixture the set of rail messages is exactly one of `rails/route-guard`, `rails/router`, `rails/web-globaal` or
// empty (`rule: null`). Shape and helper follow test/rails/eslint-web.test.ts.
// The test names get their prefix via test.each ('proza-checks/$name'); for the AC coverage of check-docs the ids are
// spelled out here: proza-checks/AC-1, proza-checks/AC-2, proza-checks/AC-3, proza-checks/AC-4, proza-checks/AC-5,
// proza-checks/AC-6, proza-checks/AC-7, proza-checks/AC-8, proza-checks/AC-9.
const eslint = new ESLint({ cwd: process.cwd(), overrideConfig: [tseslint.configs.disableTypeChecked] });

async function meldingen(filePath: string, code: string): Promise<{ ruleId: string; message: string }[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? [])
    .map((message) => ({ ruleId: message.ruleId ?? 'parse-error', message: message.message }))
    .filter(({ ruleId }) => ruleId.startsWith('rails/') || ruleId === 'parse-error');
}

async function railsIn(filePath: string, code: string): Promise<string[]> {
  return [...new Set((await meldingen(filePath, code)).map(({ ruleId }) => ruleId))];
}

interface Fixture {
  name: string;
  file: string;
  code: string;
  rule: 'rails/route-guard' | 'rails/router' | 'rails/web-globaal' | null;
}

const ROUTE = 'src/web/routes/_app/x.tsx';
const IMPORTS =
  "import { createFileRoute } from '@tanstack/react-router';\nimport { guard } from '#web/lib/session.ts';\n";
const route = (opties: string) => `${IMPORTS}export const Route = createFileRoute('/_app/x')(${opties});\n`;
const MET_GUARD = "{ beforeLoad: guard('accounts:read'), component: X }";

// The routes themselves, as they are now (AC-13: every file under src/web/routes complies).
const REPO = path.resolve(import.meta.dirname, '../..');
const lees = (bestand: string) => readFileSync(path.join(REPO, bestand), 'utf8');

// A made-up public route without a guard.
const PUBLIC_ROUTE = [
  "import { createFileRoute } from '@tanstack/react-router';",
  "import { z } from 'zod';",
  "import { WelcomePage } from '#web/features/welcome/welcome-page.tsx';",
  '',
  "export const Route = createFileRoute('/welkom')({",
  '  validateSearch: z.object({ token: z.string().optional().catch(undefined) }),',
  '  component: WelcomePage,',
  '});',
  '',
].join('\n');

const LOGIN = [
  "import { createFileRoute } from '@tanstack/react-router';",
  '',
  "export const Route = createFileRoute('/login')({",
  '  beforeLoad: async ({ context }) => {',
  '    await context.queryClient.fetchQuery({});',
  '  },',
  '  component: LoginRoute,',
  '});',
  '',
].join('\n');

const AC1: Fixture[] = [
  {
    name: 'AC-1 without beforeLoad',
    file: ROUTE,
    code: `import { createFileRoute } from '@tanstack/react-router';\nexport const Route = createFileRoute('/_app/x')({ component: X });\n`,
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-1 own beforeLoad without guard',
    file: ROUTE,
    code: route('{ beforeLoad: async () => {}, component: X }'),
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-1 guard(p) without a text literal',
    file: ROUTE,
    code: route('{ beforeLoad: guard(p), component: X }'),
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-1 guard() without a permission',
    file: ROUTE,
    code: route('{ beforeLoad: guard(), component: X }'),
    rule: 'rails/route-guard',
  },
  {
    name: "AC-1 guard('a', 'b') with two arguments",
    file: ROUTE,
    code: route("{ beforeLoad: guard('a', 'b'), component: X }"),
    rule: 'rails/route-guard',
  },
  {
    name: "AC-1 other('a') instead of guard",
    file: ROUTE,
    code: route("{ beforeLoad: other('a'), component: X }"),
    rule: 'rails/route-guard',
  },
  {
    name: "AC-1 beforeLoad with can('a') instead of guard",
    file: ROUTE,
    code: route("{ beforeLoad: async () => can('a'), component: X }"),
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-1 the options as a variable',
    file: ROUTE,
    code: `${IMPORTS}const opts = ${MET_GUARD};\nexport const Route = createFileRoute('/_app/x')(opts);\n`,
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-1 edge case: guard in an own function is refused, write it inline',
    file: ROUTE,
    code: route("{ beforeLoad: (c) => guard('a')(c), component: X }"),
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-1 edge case: spread stays silent when beforeLoad: guard with text is there literally',
    file: ROUTE,
    code: route("{ ...base, beforeLoad: guard('a') }"),
    rule: null,
  },
];

const OPTIES_GOED = "createFileRoute('/_app/x')({ beforeLoad: guard('a'), component: X })";
const AC2: Fixture[] = [
  {
    name: 'AC-2 own guard as const',
    file: ROUTE,
    code: `import { createFileRoute } from '@tanstack/react-router';\nconst guard = (p: string) => async () => {};\nexport const Route = ${OPTIES_GOED};\n`,
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-2 own guard as function',
    file: ROUTE,
    code: `import { createFileRoute } from '@tanstack/react-router';\nfunction guard() {}\nexport const Route = ${OPTIES_GOED};\n`,
    rule: 'rails/route-guard',
  },
  {
    name: "AC-2 guard from '#web/lib/other.ts'",
    file: ROUTE,
    code: `import { createFileRoute } from '@tanstack/react-router';\nimport { guard } from '#web/lib/other.ts';\nexport const Route = ${OPTIES_GOED};\n`,
    rule: 'rails/route-guard',
  },
  {
    name: "AC-2 guard from '../../lib/session.ts' (relative)",
    file: ROUTE,
    code: `import { createFileRoute } from '@tanstack/react-router';\nimport { guard } from '../../lib/session.ts';\nexport const Route = ${OPTIES_GOED};\n`,
    rule: 'rails/route-guard',
  },
  {
    name: "AC-2 another export as guard (`other as guard`) from '#web/lib/session.ts'",
    file: ROUTE,
    code: `import { createFileRoute } from '@tanstack/react-router';\nimport { other as guard } from '#web/lib/session.ts';\nexport const Route = ${OPTIES_GOED};\n`,
    rule: 'rails/route-guard',
  },
];

const AC3: Fixture[] = [
  { name: 'AC-3 invitation content in _app/x.tsx', file: ROUTE, code: PUBLIC_ROUTE, rule: 'rails/route-guard' },
  {
    name: 'AC-3 invitation content in login/index.tsx',
    file: 'src/web/routes/login/index.tsx',
    code: PUBLIC_ROUTE,
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-3 invitation content in uitnodiging-nieuw.tsx',
    file: 'src/web/routes/uitnodiging-nieuw.tsx',
    code: PUBLIC_ROUTE,
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-3 refused: login.tsx without guard',
    file: 'src/web/routes/login.tsx',
    code: LOGIN,
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-3 refused: uitnodiging.tsx without guard',
    file: 'src/web/routes/uitnodiging.tsx',
    code: PUBLIC_ROUTE,
    rule: 'rails/route-guard',
  },
  {
    name: 'AC-3 allowed: __root.tsx as it is now',
    file: 'src/web/routes/__root.tsx',
    code: lees('src/web/routes/__root.tsx'),
    rule: null,
  },
  {
    name: 'AC-3 allowed: -delen/x.tsx with only a component (no createFileRoute)',
    file: 'src/web/routes/-delen/x.tsx',
    code: 'export function X() {\n  return null;\n}\n',
    rule: null,
  },
];

const AC4: Fixture[] = [
  { name: 'AC-4 allowed: guard with a text literal from session.ts', file: ROUTE, code: route(MET_GUARD), rule: null },
  {
    name: 'AC-4 allowed: with validateSearch and loaderDeps added',
    file: ROUTE,
    code: route(
      "{ beforeLoad: guard('accounts:read'), validateSearch: (s) => s, loaderDeps: ({ search }) => search, component: X }",
    ),
    rule: null,
  },
];

const AC5: Fixture[] = [
  {
    name: 'AC-5 createRouter without defaultErrorComponent',
    file: 'src/web/lib/x.ts',
    code: "import { createRouter } from '@tanstack/react-router';\nexport const r = createRouter({ routeTree });\n",
    rule: 'rails/router',
  },
  {
    name: 'AC-5 createRouter with defaultErrorComponent: undefined',
    file: 'src/web/lib/x.ts',
    code: "import { createRouter } from '@tanstack/react-router';\nexport const r = createRouter({ routeTree, defaultErrorComponent: undefined });\n",
    rule: 'rails/router',
  },
  {
    name: 'AC-5 createRouter with the options as a variable',
    file: 'src/web/lib/x.ts',
    code: "import { createRouter } from '@tanstack/react-router';\nexport const r = createRouter(opts);\n",
    rule: 'rails/router',
  },
  ...['false', 'null', 'undefined'].map((waarde): Fixture => ({
    name: `AC-5 a route with errorComponent: ${waarde}`,
    file: ROUTE,
    code: route(`{ beforeLoad: guard('accounts:read'), errorComponent: ${waarde}, component: X }`),
    rule: 'rails/router',
  })),
  {
    name: 'AC-5 allowed: src/web/lib/router.ts as it is now',
    file: 'src/web/lib/router.ts',
    code: lees('src/web/lib/router.ts'),
    rule: null,
  },
  {
    name: 'AC-5 allowed: createRouter({ routeTree }) in a test',
    file: 'src/web/lib/x.test.tsx',
    code: "import { createRouter } from '@tanstack/react-router';\nexport const r = createRouter({ routeTree });\n",
    rule: null,
  },
];

const AC6: Fixture[] = [
  ...['createRoute', 'createLazyRoute', 'createLazyFileRoute'].flatMap((naam) => [
    {
      name: `AC-6 ${naam} in a feature`,
      file: 'src/web/features/a/x.tsx',
      code: `import { ${naam} } from '@tanstack/react-router';\nexport const r = ${naam}('/x');\n`,
      rule: 'rails/router' as const,
    },
    {
      name: `AC-6 ${naam} in core-web`,
      file: 'src/core/web/ui/x.tsx',
      code: `import { ${naam} } from '@tanstack/react-router';\nexport const r = ${naam}('/x');\n`,
      rule: 'rails/router' as const,
    },
  ]),
  {
    name: 'AC-6 rr.createRoute via a namespace import',
    file: 'src/web/features/a/x.tsx',
    code: "import * as rr from '@tanstack/react-router';\nexport const r = rr.createRoute({});\n",
    rule: 'rails/router',
  },
  {
    name: 'AC-6 allowed: createRoute in a test',
    file: 'src/web/features/a/x.test.tsx',
    code: "import { createRoute } from '@tanstack/react-router';\nexport const r = createRoute({});\n",
    rule: null,
  },
];

// AC-7: device detection, in a screen, in core-web and in a test (the rule applies to all of WEB, tests too).
const DETECTIE = [
  "export const v = window.matchMedia('(min-width: 1px)');",
  "export const v = matchMedia('x');",
  "export const v = window['matchMedia']('(min-width: 1px)');",
  'export const v = navigator.userAgent;',
  'export const v = window.navigator.userAgent;',
  "export const v = navigator['userAgent'];",
  'export const v = navigator.userAgentData;',
  'const { userAgent } = navigator;\nexport const v = userAgent;',
  'export const isMobile = true;',
  'export const v = useIsMobile();',
  'export const v = { isMobileDevice: 1 };',
];
const DETECTIE_PADEN = ['src/web/features/a/x.tsx', 'src/core/web/ui/x.tsx', 'src/web/features/a/x.test.tsx'];
const AC7: Fixture[] = DETECTIE_PADEN.flatMap((file) =>
  DETECTIE.map((code) => ({
    name: `AC-7 ${file}: ${code.split('\n')[0] ?? ''}`,
    file,
    code: `${code}\n`,
    rule: 'rails/web-globaal' as const,
  })),
);

// AC-8: a store library, static, as a re-export and as import().
const STORES = [
  'zustand',
  'zustand/middleware',
  'jotai',
  'valtio',
  'recoil',
  'mobx',
  'mobx-react-lite',
  'redux',
  'react-redux',
  '@reduxjs/toolkit',
  'nanostores',
  '@nanostores/react',
  'effector',
  '@tanstack/store',
  '@tanstack/react-store',
];
const AC8: Fixture[] = [
  ...STORES.map((bron): Fixture => ({
    name: `AC-8 import from ${bron}`,
    file: 'src/web/features/a/x.tsx',
    code: `import { s } from '${bron}';\nexport const v = s;\n`,
    rule: 'rails/web-globaal',
  })),
  {
    name: 'AC-8 export … from zustand',
    file: 'src/web/features/a/x.tsx',
    code: "export { create } from 'zustand';\n",
    rule: 'rails/web-globaal',
  },
  {
    name: 'AC-8 import() of zustand',
    file: 'src/web/features/a/x.tsx',
    code: "export const m = await import('zustand');\n",
    rule: 'rails/web-globaal',
  },
];

const AC9: Fixture[] = [
  {
    name: 'AC-9 allowed: a media query in text',
    file: 'src/web/features/a/x.tsx',
    code: "export const css = '@media (min-width: 640px)';\n",
    rule: null,
  },
  {
    name: 'AC-9 allowed: userAgentLabel as a name',
    file: 'src/web/features/a/x.tsx',
    code: "export const userAgentLabel = 'x';\n",
    rule: null,
  },
  {
    name: 'AC-9 allowed: thisMobile holds isMobile only in the middle of the name',
    file: 'src/web/features/a/x.tsx',
    code: 'export const thisMobile = 1;\n',
    rule: null,
  },
  {
    name: 'AC-9 allowed: session.userAgent (another object than navigator)',
    file: 'src/web/features/a/x.tsx',
    code: "const session = { userAgent: 'x' };\nexport const v = session.userAgent;\n",
    rule: null,
  },
  {
    name: 'AC-9 allowed: useQuery from @tanstack/react-query in queries.ts',
    file: 'src/web/features/a/queries.ts',
    code: "import { useQuery } from '@tanstack/react-query';\nexport const q = useQuery;\n",
    rule: null,
  },
  {
    name: 'AC-9 allowed: navigator.userAgent outside the web zone (src/api)',
    file: 'src/api/x.ts',
    code: 'export const v = navigator.userAgent;\n',
    rule: null,
  },
];

test.each([...AC1, ...AC2, ...AC3, ...AC4, ...AC5, ...AC6, ...AC7, ...AC8, ...AC9])(
  'proza-checks/$name',
  async ({ file, code, rule }) => {
    expect(await railsIn(file, code)).toStrictEqual(rule === null ? [] : [rule]);
  },
);

// The messages verbatim from the spec, one fixture per rule.
// CHANGED (english-conversion-expand/AC-30): the ids in the lint messages are resolved through ruleId
test.each([
  {
    name: 'AC-1 rails/route-guard reports the literal text',
    file: ROUTE,
    code: route('{ component: X }'),
    rule: 'rails/route-guard',
    message: `Every screen route in src/web/routes sets \`beforeLoad: guard('<permissie>')\` in createFileRoute(…)({ … }), with guard from '#web/lib/session.ts', or is the thin form of a screen of the account module: \`{ ...accountRoutes.<screen>, component: <Page> }\` (${ruleId('R-WEB-01')}, ${ruleId('R-EXC-03')}).`,
  },
  {
    name: 'AC-5 rails/router reports the literal text',
    file: 'src/web/lib/x.ts',
    code: 'export const r = createRouter({ routeTree });\n',
    rule: 'rails/router',
    message: `Routes only as a file route in src/web/routes (no createRoute, createLazyRoute or createLazyFileRoute); createRouter sets defaultErrorComponent and a route does not switch errorComponent off (${ruleId('R-WEB-01')}).`,
  },
  {
    name: 'AC-7 rails/web-globaal reports the literal text',
    file: 'src/web/features/a/x.tsx',
    code: 'export const v = navigator.userAgent;\n',
    rule: 'rails/web-globaal',
    message: `No matchMedia, userAgent, isMobile or store library in the web zone: breakpoints in CSS, UI state in the URL, server data via queries.ts (${ruleId('R-WEB-01')}).`,
  },
])('proza-checks/$name', async ({ file, code, rule, message }) => {
  const gevonden = await meldingen(file, code);

  expect([...new Set(gevonden.map((m) => `${m.ruleId}: ${m.message}`))]).toStrictEqual([`${rule}: ${message}`]);
});

function bestandenOnder(map: string): string[] {
  return readdirSync(path.join(REPO, map), { withFileTypes: true }).flatMap((entry) => {
    const pad = `${map}/${entry.name}`;
    if (entry.isDirectory()) return bestandenOnder(pad);
    return /\.(ts|tsx)$/.test(entry.name) ? [pad] : [];
  });
}

test('proza-checks/AC-13 every route under src/web/routes complies with the three rules', async () => {
  const bestanden = bestandenOnder('src/web/routes').filter((pad) => !pad.endsWith('routeTree.gen.ts'));
  expect(bestanden.length).toBeGreaterThan(0);

  const meldingenPerBestand = await Promise.all(
    bestanden.map(async (pad) => ({ pad, regels: await railsIn(pad, lees(pad)) })),
  );

  expect(meldingenPerBestand.filter(({ regels }) => regels.length > 0)).toStrictEqual([]);
});

// Spec account-module: the thin route file of a module screen. Its guard is in accountRoutes, so the file holds exactly
// one spread of its own options and then the component of that screen.
const PAGE_IMPORT = "import { AccountsPage } from '#core/web/account/accounts/accounts-page.tsx';";
const ROUTES_IMPORT = "import { accountRoutes } from '#web/lib/account.ts';";
const THIN = '{ ...accountRoutes.accounts, component: AccountsPage }';

function thin(options: string, imports: readonly string[] = [PAGE_IMPORT, ROUTES_IMPORT]): string {
  return [
    "import { createFileRoute } from '@tanstack/react-router';",
    "import { guard } from '#web/lib/session.ts';",
    ...imports,
    `export const Route = createFileRoute('/_app/admin/accounts')(${options});`,
    '',
  ].join('\n');
}

const THIN_ROUTE = 'src/web/routes/_app/admin/accounts.tsx';
const REFUSED: readonly (readonly [string, string])[] = [
  ['accountRoutes from another file', thin(THIN, [PAGE_IMPORT, "import { accountRoutes } from '#web/lib/other.ts';"])],
  [
    'accountRoutes from a relative path',
    thin(THIN, [PAGE_IMPORT, "import { accountRoutes } from '../../../lib/account.ts';"]),
  ],
  ['an own accountRoutes', thin(THIN, [PAGE_IMPORT, 'const accountRoutes = { accounts: {} };'])],
  [
    'another export as accountRoutes',
    thin(THIN, [PAGE_IMPORT, "import { other as accountRoutes } from '#web/lib/account.ts';"]),
  ],
  ['a second spread', thin('{ ...accountRoutes.accounts, ...base, component: AccountsPage }')],
  ['a computed key', thin("{ ...accountRoutes.accounts, ['beforeLoad']: undefined, component: AccountsPage }")],
  ['an own beforeLoad', thin("{ ...accountRoutes.accounts, beforeLoad: guard('a'), component: AccountsPage }")],
  ['an own validateSearch', thin('{ ...accountRoutes.accounts, validateSearch: (s) => s, component: AccountsPage }')],
  ['the component before the spread', thin('{ component: AccountsPage, ...accountRoutes.accounts }')],
  ['no component', thin('{ ...accountRoutes.accounts }')],
  [
    'a component from the app',
    thin(THIN, ["import { AccountsPage } from '#web/features/accounts/accounts-page.tsx';", ROUTES_IMPORT]),
  ],
  ['an own component', thin(THIN, ['function AccountsPage() {\n  return null;\n}', ROUTES_IMPORT])],
  [
    'another component of the module',
    thin(THIN, [
      "import { InviteDialog as AccountsPage } from '#core/web/account/accounts/invite-dialog.tsx';",
      ROUTES_IMPORT,
    ]),
  ],
  ['the options of another screen', thin('{ ...accountRoutes.other, component: AccountsPage }')],
];

test('account-module/AC-11: route-guard accepts the thin route form', async () => {
  expect(await railsIn(THIN_ROUTE, thin(THIN))).toStrictEqual([]);
  // As in the real file: without any import of guard.
  const bare = thin(THIN).replace("import { guard } from '#web/lib/session.ts';\n", '');
  expect(bare).not.toContain('guard }');
  expect(await railsIn(THIN_ROUTE, bare)).toStrictEqual([]);
});

test.each(REFUSED)('account-module/AC-11: route-guard refuses %s', async (_, code) => {
  expect(await railsIn(THIN_ROUTE, code)).toStrictEqual(['rails/route-guard']);
});

// The invitation screen is public: its options have no beforeLoad, and they open only its own screen.
const INVITATION_ROUTE = 'src/web/routes/uitnodiging.tsx';
const INVITATION_IMPORT = "import { InvitationPage } from '#core/web/account/invitation/invitation-page.tsx';";
const invitationThin = (options: string, imports: readonly string[] = [INVITATION_IMPORT, ROUTES_IMPORT]) =>
  [
    "import { createFileRoute } from '@tanstack/react-router';",
    ...imports,
    `export const Route = createFileRoute('/uitnodiging')(${options});`,
    '',
  ].join('\n');

// Both screens imported, so only the pairing of options and screen can refuse.
const BOTH_IMPORTS = [PAGE_IMPORT, INVITATION_IMPORT, ROUTES_IMPORT];

test.each([INVITATION_ROUTE, 'src/web/routes/welkom.tsx'])(
  'account-module/AC-11: route-guard accepts the thin form of the invitation in %s',
  async (file) => {
    const code = invitationThin('{ ...accountRoutes.invitation, component: InvitationPage }');

    expect(await railsIn(file, code)).toStrictEqual([]);
  },
);

test.each([
  [
    'the public options of the invitation with AccountsPage',
    invitationThin('{ ...accountRoutes.invitation, component: AccountsPage }', BOTH_IMPORTS),
  ],
  [
    'the options of the list with InvitationPage',
    invitationThin('{ ...accountRoutes.accounts, component: InvitationPage }', BOTH_IMPORTS),
  ],
])('account-module/AC-11: route-guard refuses %s', async (_, code) => {
  expect(await railsIn(INVITATION_ROUTE, code)).toStrictEqual(['rails/route-guard']);
});

// The two screens of the own account (spec account-module, PR 5): each set of options opens only its own screen.
const OWN_SCREENS = [
  {
    screen: 'account',
    component: 'AccountPage',
    other: 'EmailConfirmPage',
    file: 'src/web/routes/_app/account.tsx',
    path: '/_app/account',
  },
  {
    screen: 'emailConfirm',
    component: 'EmailConfirmPage',
    other: 'AccountPage',
    file: 'src/web/routes/_app/email-bevestigen.tsx',
    path: '/_app/email-bevestigen',
  },
] as const;

// Both screens imported, so only the pairing of options and screen can refuse.
const ownThin = (path: string, screen: string, component: string) =>
  [
    "import { createFileRoute } from '@tanstack/react-router';",
    "import { AccountPage } from '#core/web/account/own-account/account-page.tsx';",
    "import { EmailConfirmPage } from '#core/web/account/own-account/email-confirm-page.tsx';",
    ROUTES_IMPORT,
    `export const Route = createFileRoute('${path}')({ ...accountRoutes.${screen}, component: ${component} });`,
    '',
  ].join('\n');

test.each(OWN_SCREENS)(
  'account-module/AC-11: route-guard accepts the thin form of $screen',
  async ({ file, path: routePath, screen, component }) => {
    expect(await railsIn(file, ownThin(routePath, screen, component))).toStrictEqual([]);
  },
);

test.each(OWN_SCREENS)(
  'account-module/AC-11: route-guard refuses the options of $screen with $other',
  async ({ file, path: routePath, screen, other }) => {
    expect(await railsIn(file, ownThin(routePath, screen, other))).toStrictEqual(['rails/route-guard']);
  },
);

// The login screen (spec account-module, PR 6): public, with a beforeLoad of its own in accountRoutes.
const LOGIN_ROUTE = 'src/web/routes/login.tsx';
const LOGIN_IMPORT = "import { LoginPage } from '#core/web/account/login/login-page.tsx';";
const loginThin = (options: string, imports: readonly string[] = [LOGIN_IMPORT, ROUTES_IMPORT]) =>
  [
    "import { createFileRoute } from '@tanstack/react-router';",
    ...imports,
    `export const Route = createFileRoute('/login')(${options});`,
    '',
  ].join('\n');

test.each([LOGIN_ROUTE, 'src/web/routes/aanmelden.tsx'])(
  'account-module/AC-11: route-guard accepts the thin form of login in %s',
  async (file) => {
    expect(await railsIn(file, loginThin('{ ...accountRoutes.login, component: LoginPage }'))).toStrictEqual([]);
  },
);

test.each([
  [
    'the public options of login with AccountsPage',
    loginThin('{ ...accountRoutes.login, component: AccountsPage }', [PAGE_IMPORT, LOGIN_IMPORT, ROUTES_IMPORT]),
  ],
  [
    'the options of the list with LoginPage',
    loginThin('{ ...accountRoutes.accounts, component: LoginPage }', [PAGE_IMPORT, LOGIN_IMPORT, ROUTES_IMPORT]),
  ],
])('account-module/AC-11: route-guard refuses %s', async (_, code) => {
  expect(await railsIn(LOGIN_ROUTE, code)).toStrictEqual(['rails/route-guard']);
});

test('account-module/AC-27: route-guard has no exception for a route file login.tsx', async () => {
  expect(await railsIn(LOGIN_ROUTE, LOGIN)).toStrictEqual(['rails/route-guard']);
});
