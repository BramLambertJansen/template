import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

import klassenKit from './rails/eslint/klassen-kit.mjs';
import fileSystemRace from './rails/eslint/file-system-race.mjs';

// Rails (framework §2, §4, §7): each rule is its own alias of no-restricted-syntax, so that each rule has its own
// file scope (one no-restricted-syntax per file would override each other). The message names the right helper.
// Each rule has fixtures in test/rails/eslint.test.ts, also for known workarounds.
const restrictedSyntax = builtinRules.get('no-restricted-syntax');
const ruleNames = [
  'process-env',
  'import-meta-env',
  'fetch',
  'elementen',
  'sql-sessie',
  'sql-instellingen',
  'hono',
  'import',
  'query-hooks',
  'use-form',
  'console-error',
  'axe-import',
  'axe-uitzondering',
  'axe-scan',
  'bestandskiezer',
  'klassen',
  'afwezigheid',
  'ac-sjabloon', // KIT-ONLY (S2): the starter drops this entry with its rule below
  'negatieve-tabel',
  'kooi',
  'korte-ref',
  'netwerk-api',
  'geheim',
  'lijstquery',
  'route-guard',
  'router',
  'web-globaal',
];
// A rule that needs more than selectors (klassen-kit reads every class in a string) lives as a module in rails/eslint/.
const rails = {
  rules: {
    ...Object.fromEntries(ruleNames.map((name) => [name, restrictedSyntax])),
    'klassen-kit': klassenKit,
    'file-system-race': fileSystemRace,
  },
};

const SRC = ['src/**/*.{ts,tsx}'];
const CODE = [
  'src/**/*.{ts,tsx,mjs}',
  'scripts/**/*.{mjs,js,ts}',
  'rails/**/*.mjs',
  '.claude/hooks/**/*.mjs',
  'starter/**/*.mjs',
  'test/**/*.ts',
  'e2e/**/*.ts',
];
const TESTS = ['**/*.test.{ts,tsx}', '**/*.spec.ts', 'test/**/*.ts', 'e2e/**/*.ts'];
const WEB = ['src/web/**/*.{ts,tsx}', 'src/core/web/**/*.{ts,tsx}'];
const AXE_UITZONDERING = '/^(disableRules|exclude|include|options|withRules|setLegacyMode|disableFrameSandbox)$/';
const NEGATIEF_REGEX = '/^(toMatch|stringMatching)$/';
const TESTFUNCTIE = '/^(test|it|describe)$/';
const REGEX_METHODE = '/^(test|exec)$/';
const TEKST_METHODE = '/^(match|search)$/';
// expect(…) followed by a comparison with a fixed value; assert(…) or assert.ok(…) with a negation.
const VERGELIJK =
  "CallExpression[callee.property.name=/^(toBe|toEqual|toStrictEqual|toBeNull|toBeFalsy|toBeTruthy|toBeUndefined)$/] > MemberExpression.callee > CallExpression.object[callee.name='expect']";
// The same comparison with an outcome that means "not found": false, null, undefined or -1, or not true.
const NIET_WAAR =
  "CallExpression:matches([callee.property.name='toBeTruthy'], [callee.property.name=/^(toBe|toEqual|toStrictEqual)$/][arguments.0.value=true]) > MemberExpression.callee > MemberExpression.object[property.name='not'] > CallExpression.object[callee.name='expect']";
const NIET_GEVONDEN = `:matches(${NIET_WAAR}, CallExpression:matches([callee.property.name=/^(toBeNull|toBeUndefined|toBeFalsy)$/], [callee.property.name=/^(toBe|toEqual|toStrictEqual)$/]:matches([arguments.0.value=false], [arguments.0.raw='null'], [arguments.0.type='Identifier'][arguments.0.name='undefined'], [arguments.0.operator='-'])) > MemberExpression.callee > CallExpression.object[callee.name='expect'])`;
// A search with a pattern: the literal itself, or a name (`pattern.exec(text)`, `text.match(pattern)`). A named pattern
// on a literal or template text is a test of the pattern, so that form may.
const ZOEKT_LITERAL = `:matches([callee.property.name=${REGEX_METHODE}][callee.object.regex], [callee.property.name=${TEKST_METHODE}][arguments.0.regex])`;
const ZOEKT_NAAM = `:matches([callee.property.name=${REGEX_METHODE}][callee.object.type='Identifier'][arguments.0.type!=/^(Literal|TemplateLiteral)$/], [callee.property.name=${TEKST_METHODE}][callee.object.type!=/^(Literal|TemplateLiteral)$/][arguments.0.type='Identifier'])`;
const ASSERT = "CallExpression:matches([callee.name='assert'], [callee.property.name='ok'], [callee.name='expect'])";
// An assertion that the outcome is false: toBe/toEqual/toStrictEqual(false), toBeFalsy(), not.toBe(true), not.toBeTruthy().
const ONWAAR = [
  'CallExpression[callee.property.name=/^(toBe|toEqual|toStrictEqual)$/][arguments.0.value=false]',
  "CallExpression[callee.property.name='toBeFalsy']",
  "CallExpression[callee.property.name='toBe'][callee.object.property.name='not'][arguments.0.value=true]",
  "CallExpression[callee.property.name='toBeTruthy'][callee.object.property.name='not']",
].join(', ');
const ELEMENTS = '/^(button|input|select|textarea|dialog|a)$/';
// A text that starts with origin/main as a ref (also `^{…}`, `:pad`, `~n`, `...` and `X..origin/main`). esquery: `[/]` for `/`.
const KORTE_REF_PATROON = '/^(\\S*[.][.][.]?|\\S*[=^])?origin[/]main($|[~^:@]|[.][.])/';
const KORTE_REF = `Literal[value=${KORTE_REF_PATROON}]`;
const KORTE_REF_TEMPLATE = `TemplateElement[value.cooked=${KORTE_REF_PATROON}]`;
const IMPORTS = ['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression'].join(', ');

function fromModule(sourceRegex) {
  return `:matches(${IMPORTS})[source.value=${sourceRegex}]`;
}

function restrict(rule, files, ignores, message, selectors) {
  return {
    files,
    ignores,
    plugins: { rails },
    rules: { [`rails/${rule}`]: ['error', ...selectors.map((selector) => ({ selector, message }))] },
  };
}

// Rail lijstquery (spec lijstpagina, AC-21): five forms. esquery cannot handle a `/` in a regex, hence `[/]` and `[.]`.
const CURSOR_BRON = '/core[/]shared[/]cursor[.]ts$/';
const CURSOR_FUNCTIE = '/^(decodeCursor|encodeCursor)$/';
const ESCAPE_TEKEN = String.raw`/^[%_\\]$/`;
const ESCAPE_PATROON = String.raw`/%|_|\\/`;
const BACKSLASH = String.raw`/\\/`;
const LIJSTQUERY_SELECTORS = [
  // 1. Cursor functions, namespace or default from shared/cursor.ts, also via re-export or import(); pageSchema etc. may.
  `ImportDeclaration[source.value=${CURSOR_BRON}] > ImportSpecifier[imported.name=${CURSOR_FUNCTIE}]`,
  `ImportDeclaration[source.value=${CURSOR_BRON}] > :matches(ImportNamespaceSpecifier, ImportDefaultSpecifier)`,
  `ExportNamedDeclaration[source.value=${CURSOR_BRON}] > ExportSpecifier[local.name=${CURSOR_FUNCTIE}]`,
  `ExportAllDeclaration[source.value=${CURSOR_BRON}]`,
  `ImportExpression[source.value=${CURSOR_BRON}]`,
  `ImportExpression[source.type='TemplateLiteral'][source.quasis.0.value.raw=${CURSOR_BRON}]`,
  // 2. A regex literal with both % and _.
  'Literal[regex.pattern=/%/][regex.pattern=/_/]',
  // 3. RegExp(…) or new RegExp(…) with a string or an expressionless template literal with both % and _.
  ":matches(CallExpression, NewExpression)[callee.name='RegExp'][arguments.0.type='Literal'][arguments.0.value=/%/][arguments.0.value=/_/]",
  ":matches(CallExpression, NewExpression)[callee.name='RegExp'][arguments.0.type='TemplateLiteral'][arguments.0.expressions.length=0][arguments.0.quasis.0.value.raw=/%/][arguments.0.quasis.0.value.raw=/_/]",
  // 4. .replace/.replaceAll of %, _ or \ where the second argument holds a \ or is a function; naam.replaceAll('_', ' ') may.
  `CallExpression[callee.property.name=/^(replace|replaceAll)$/]:matches([arguments.0.value=${ESCAPE_TEKEN}], [arguments.0.regex.pattern=${ESCAPE_PATROON}]):matches([arguments.1.value=${BACKSLASH}], [arguments.1.quasis.0.value.raw=${BACKSLASH}], [arguments.1.quasis.1.value.raw=${BACKSLASH}], [arguments.1.type=/^(ArrowFunctionExpression|FunctionExpression)$/])`,
  // 5. An own declaration with the name of a helper.
  'FunctionDeclaration[id.name=/^(containsPattern|decodeListCursor)$/]',
  'VariableDeclarator[id.name=/^(containsPattern|decodeListCursor)$/]',
];

// Layout utilities that features/ and routes/ may set themselves (framework §7, spec klassenrail); color, typography, border
// and shadow come from the kit. One token: at most one responsive prefix plus a layout class, never arbitrary or `!`.
const N = String.raw`(\d+(\.5)?|px)`;
const LAYOUT_TOKEN = [
  'flex|inline-flex|grid|inline-grid|block|inline-block|inline|hidden|contents',
  'flex-(row|col|wrap)(-reverse)?|flex-nowrap|flex-1|flex-auto|flex-none|grow|grow-0|shrink|shrink-0',
  'items-(start|end|center|baseline|stretch)|justify-(start|end|center|between|around|evenly|stretch)',
  'self-(auto|start|end|center|stretch|baseline)',
  `gap-${N}|gap-[xy]-${N}|space-[xy]-${N}|p[trblxyse]?-${N}|-?m[trblxyse]?-${N}|m[trblxyse]?-auto`,
  String.raw`(min-|max-)?[wh]-[a-z0-9.\/]+|grid-cols-\d+|col-span-(\d+|full)`,
  'sr-only|break-all|break-words|truncate',
].join('|');
const TOKEN = `((sm|md|lg|xl|2xl):)?(${LAYOUT_TOKEN})`;
const LAYOUT_CLASSES = String.raw`/^\s*${TOKEN}(\s+${TOKEN})*\s*$/`;

// Cage (ADR 0072, spec kooi AC-5): a shell with a command text only via inKooi from scripts/kit/kooi.mjs. child_process
// only with named imports, so that exec/execSync and a shell call are visible here.
const CHILD = '/^(node:)?child_process$/';
const STARTER = 'CallExpression[callee.name=/^(spawn|spawnSync|execFile|execFileSync)$/]';
const SHELL = String.raw`[arguments.0.value=/^(.*\/)?(ba|z|da|k)?sh$/]`;
const KOOI_SELECTORS = [
  `${STARTER}${SHELL}:has(Literal[value=/^-[a-zA-Z]*c[a-zA-Z]*$/])`,
  `${STARTER}${SHELL}:not([arguments.1.type='ArrayExpression'])`,
  `${STARTER} > ObjectExpression > Property:matches([key.name='shell'], [key.value='shell']):not([value.value=false])`,
  // Another name for a starter would get around the rules above.
  ...['spawn', 'spawnSync', 'execFile', 'execFileSync'].map(
    (naam) =>
      `ImportDeclaration[source.value=${CHILD}] > ImportSpecifier[imported.name='${naam}']:not([local.name='${naam}'])`,
  ),
  `ImportDeclaration[source.value=${CHILD}] > ImportSpecifier[imported.name=/^exec(Sync)?$/]`,
  `ImportDeclaration[source.value=${CHILD}] > :matches(ImportNamespaceSpecifier, ImportDefaultSpecifier)`,
  `ImportExpression[source.value=${CHILD}]`,
  `ImportExpression[source.type='TemplateLiteral'][source.quasis.0.value.raw=${CHILD}]`,
  `CallExpression[callee.name='require'][arguments.0.value=${CHILD}]`,
];

// Network from api and shared code (R-CODE-12, ADR 0077, spec netwerk-en-geheim-rails): only the outbound client, the
// SMTP adapter and the own server may load network modules. Type imports load nothing; an inline `type` does.
// esquery cannot handle a `/` in a regex, not even escaped: hence `[/]`.
const NETWERK_MODULE =
  '/^((node:)?(http|https|http2|net|tls|dgram|child_process|cluster|inspector|worker_threads|vm|module)($|[/])|undici($|[/])|nodemailer($|[/])|hono[/]client$|data:)/';
const NETWERK_GLOBAAL = '/^(fetch|XMLHttpRequest|EventSource|WebSocket|globalThis|global|self|window|eval)$/';
// The same name as a property, key, method, type field or in a type position is no reference to the global.
const GEEN_VERWIJZING = [
  'MemberExpression[computed=false] > Identifier.property',
  'Property[shorthand=false] > Identifier.key',
  ':matches(MethodDefinition, PropertyDefinition, TSAbstractMethodDefinition, TSAbstractPropertyDefinition, TSPropertySignature, TSMethodSignature) > Identifier.key',
  'TSEnumMember > Identifier.id',
  'TSTypeQuery Identifier',
  'TSQualifiedName > Identifier',
  'TSTypeReference > Identifier.typeName',
  ':matches(TSClassImplements, TSInterfaceHeritage) > Identifier.expression',
  'TSModuleDeclaration > Identifier.id',
].join(', ');
const NETWERK_SELECTORS = [
  `:matches(ImportDeclaration[importKind!='type'], ExportNamedDeclaration[exportKind!='type'], ExportAllDeclaration[exportKind!='type'], ImportExpression)[source.value=${NETWERK_MODULE}]`,
  `CallExpression[callee.name='require'][arguments.0.value=${NETWERK_MODULE}]`,
  `TSImportEqualsDeclaration[importKind!='type'] > TSExternalModuleReference[expression.value=${NETWERK_MODULE}]`,
  `Identifier[name=${NETWERK_GLOBAAL}]:not(${GEEN_VERWIJZING})`,
  `MemberExpression[computed=true] > Literal.property[value=${NETWERK_GLOBAAL}]`,
];

// Secret of an integration (R-SEC-05, ADR 0077): in src/api/env.ts a secret key only with secret(ctx, …) from
// core-env. An own secret, another import or a widening of the schema would get around that requirement.
const GEHEIME_SLEUTEL = [
  '(^|_)(SECRET|TOKEN|PASSWORD|PASSPHRASE|API_KEY|PRIVATE_KEY|SIGNING_KEY|SECRET_KEY|ACCESS_KEY)$',
  '(^|_)(secret|token|password|passphrase|api_key|private_key|signing_key|secret_key|access_key)$',
  '^[a-z][a-zA-Z0-9]*(Secret|Token|Password|Passphrase|ApiKey|PrivateKey|SigningKey|SecretKey|AccessKey)$',
].join('|');
const ZONDER_SECRET = ":not([value.type='CallExpression'][value.callee.name='secret'])";
const GEHEIM_SELECTORS = [
  ...['key.name', 'key.value', 'key.quasis.0.value.raw'].map(
    (sleutel) => `ObjectExpression > Property[${sleutel}=/${GEHEIME_SLEUTEL}/]${ZONDER_SECRET}`,
  ),
  "Identifier[name='secret']:not(CallExpression > Identifier.callee, ImportDeclaration[source.value='#core/api/env.ts'] > ImportSpecifier[imported.name='secret'] > Identifier)",
  `:matches(${IMPORTS})[source][source.value!=/^(zod|#core[/]api[/]env[.]ts)$/]`,
  'CallExpression > MemberExpression.callee[property.name=/^(partial|deepPartial|or|and|catch|catchall|passthrough|loose|looseObject|merge|record|union|discriminatedUnion|preprocess)$/]',
];

// Route frame of the web zone (R-WEB-01, spec proza-checks). A screen route literally sets `beforeLoad: guard('<tekst>')`,
// with guard as `{ guard }` from '#web/lib/session.ts'; the selectors hook onto the call createFileRoute(…)(…).
const FILE_ROUTE = "CallExpression[callee.type='CallExpression'][callee.callee.name='createFileRoute']";
const GUARD_BEFORE_LOAD =
  "Property[computed=false][key.name='beforeLoad'][value.type='CallExpression'][value.callee.name='guard'][value.arguments.length=1][value.arguments.0.type='Literal'][value.arguments.0.value=/^/]";
const SESSIE_GUARD =
  "ImportDeclaration[importKind!='type'][source.value='#web/lib/session.ts'] > ImportSpecifier[importKind!='type'][imported.name='guard'][local.name='guard']";
// The other form, the thin route file of a module screen (spec account-module): the options are one spread of
// `accountRoutes.<screen>` from '#web/lib/account.ts' and then `component`, the screen of core that belongs to it.
const ACCOUNT_SCREENS = [
  { screen: 'accounts', component: 'AccountsPage', source: '#core/web/account/accounts/accounts-page.tsx' },
  { screen: 'invitation', component: 'InvitationPage', source: '#core/web/account/invitation/invitation-page.tsx' },
  { screen: 'account', component: 'AccountPage', source: '#core/web/account/own-account/account-page.tsx' },
  {
    screen: 'emailConfirm',
    component: 'EmailConfirmPage',
    source: '#core/web/account/own-account/email-confirm-page.tsx',
  },
  { screen: 'login', component: 'LoginPage', source: '#core/web/account/login/login-page.tsx' },
];
const named = (source, name) =>
  `ImportDeclaration[importKind!='type'][source.value='${source}'] > ImportSpecifier[importKind!='type'][imported.name='${name}'][local.name='${name}']`;
const thinOptions = ({ screen, component }) =>
  "ObjectExpression[properties.length=2][properties.0.type='SpreadElement'][properties.0.argument.type='MemberExpression']" +
  "[properties.0.argument.computed=false][properties.0.argument.object.name='accountRoutes']" +
  `[properties.0.argument.property.name='${screen}'][properties.1.type='Property'][properties.1.computed=false]` +
  `[properties.1.key.name='component'][properties.1.value.name='${component}']`;
const THIN_OPTIONS = `:matches(${ACCOUNT_SCREENS.map(thinOptions).join(', ')})`;
const GUARDED_ROUTE = `${FILE_ROUTE}:not(:has(> ${THIN_OPTIONS}.arguments))`;
const THIN_SELECTORS = [
  `${FILE_ROUTE} > ObjectExpression.arguments:has(> SpreadElement[argument.object.name='accountRoutes']):not(${THIN_OPTIONS})`,
  ...ACCOUNT_SCREENS.flatMap((entry) =>
    [named('#web/lib/account.ts', 'accountRoutes'), named(entry.source, entry.component)].map(
      (required) => `Program:not(:has(${required})) ${FILE_ROUTE} > ${thinOptions(entry)}.arguments`,
    ),
  ),
];
const ROUTE_GUARD_SELECTORS = [
  `${FILE_ROUTE}:not([arguments.0.type='ObjectExpression'])`,
  `${FILE_ROUTE} > ObjectExpression.arguments:not(:has(> ${GUARD_BEFORE_LOAD})):not(${THIN_OPTIONS})`,
  `Program:not(:has(${SESSIE_GUARD})) ${GUARDED_ROUTE}`,
  `Program:has(:matches(FunctionDeclaration[id.name='guard'], VariableDeclarator[id.name='guard'])) ${FILE_ROUTE}`,
  ...THIN_SELECTORS,
];
// Only file routes, and the ErrorBoundary of the router stays on.
const CODE_ROUTE = '/^(createRoute|createLazyRoute|createLazyFileRoute)$/';
const CREATE_ROUTER = "CallExpression:matches([callee.name='createRouter'], [callee.property.name='createRouter'])";
const ROUTER_SELECTORS = [
  `${CREATE_ROUTER}:not([arguments.0.type='ObjectExpression'])`,
  `${CREATE_ROUTER} > ObjectExpression.arguments:not(:has(> Property[key.name='defaultErrorComponent']))`,
  "Property[key.name=/^(default)?[eE]rrorComponent$/]:matches([value.type='Identifier'][value.name='undefined'], [value.type='Literal'][value.raw=/^(null|false)$/])",
  `ImportDeclaration[source.value='@tanstack/react-router'] > ImportSpecifier[imported.name=${CODE_ROUTE}]`,
  `ExportNamedDeclaration[source.value='@tanstack/react-router'] > ExportSpecifier[local.name=${CODE_ROUTE}]`,
  `MemberExpression[property.name=${CODE_ROUTE}]`,
];
// No device detection or global store: breakpoints in CSS, UI state in the URL, server data via queries.ts.
const USER_AGENT = '/^userAgent(Data)?$/';
const NAVIGATOR =
  ":matches([name='navigator'], [type='MemberExpression'][object.name='window'][property.name='navigator'])";
const STORE_LIBRARY =
  '/^(zustand|jotai|valtio|recoil|mobx|mobx-react-lite|redux|react-redux|@reduxjs[/]toolkit|nanostores|@nanostores[/]react|effector|@tanstack[/]store|@tanstack[/]react-store)($|[/])/';
const WEB_GLOBAAL_SELECTORS = [
  "Identifier[name='matchMedia']",
  "MemberExpression[computed=true] > Literal.property[value='matchMedia']",
  `MemberExpression:has(> ${NAVIGATOR}.object):matches([property.name=${USER_AGENT}], [property.value=${USER_AGENT}])`,
  `VariableDeclarator:has(> ${NAVIGATOR}.init) > ObjectPattern > Property[key.name=${USER_AGENT}]`,
  'Identifier[name=/^(isMobile|useIsMobile)/]',
  fromModule(STORE_LIBRARY),
];

const railConfigs = [
  restrict(
    'route-guard',
    ['src/web/routes/**/*.{ts,tsx}'],
    [],
    "Every screen route in src/web/routes sets `beforeLoad: guard('<permissie>')` in createFileRoute(…)({ … }), with guard from " +
      "'#web/lib/session.ts', or is the thin form of a screen of the account module: " +
      '`{ ...accountRoutes.<screen>, component: <Page> }` (R-WEB-01, R-EXC-03).',
    ROUTE_GUARD_SELECTORS,
  ),
  restrict(
    'router',
    WEB,
    // testing.tsx: the contract test of a shell (spec schillen) builds a router in memory; only from tests
    // (dependency-cruiser: testing-alleen-in-tests).
    [...TESTS, 'src/core/web/ui/testing.tsx'],
    'Routes only as a file route in src/web/routes (no createRoute, createLazyRoute or createLazyFileRoute); ' +
      'createRouter sets defaultErrorComponent and a route does not switch errorComponent off (R-WEB-01).',
    ROUTER_SELECTORS,
  ),
  restrict(
    'web-globaal',
    WEB,
    [],
    'No matchMedia, userAgent, isMobile or store library in the web zone: breakpoints in CSS, UI state in the URL, ' +
      'server data via queries.ts (R-WEB-01).',
    WEB_GLOBAAL_SELECTORS,
  ),
  restrict(
    'netwerk-api',
    [
      'src/api/**/*.{ts,tsx}',
      'src/core/api/**/*.{ts,tsx}',
      'src/shared/**/*.{ts,tsx}',
      'src/core/shared/**/*.{ts,tsx}',
    ],
    [
      ...TESTS,
      'src/core/api/outbound/client.ts',
      'src/core/api/outbound/testing.ts',
      'src/core/api/outbound/config.ts',
      'src/core/api/mail/smtp.ts',
      'src/core/api/http/serve.ts',
    ],
    "Network from api and shared code only via the outbound client: use integrations.client(…) from the registry in '#core/api/integrations' " +
      '(R-CODE-12, ADR 0077). No node:http(s), net, tls, undici, nodemailer, child_process, worker_threads, vm, ' +
      'node:module, data: import, eval, global fetch/WebSocket or globalThis.',
    NETWERK_SELECTORS,
  ),
  restrict(
    'geheim',
    ['src/api/env.ts'],
    [],
    "A secret of an integration only via secret(ctx, …) from '#core/api/env.ts' in readEnv((ctx) => …) (R-SEC-05, " +
      'ADR 0077); no own secret, no other imports, no .partial/.or/.catch/z.union.',
    GEHEIM_SELECTORS,
  ),
  restrict(
    'kooi',
    [...CODE, 'deploy/**/*.{ts,mjs,js}', '*.{mjs,js}'],
    ['scripts/kit/kooi.mjs'],
    'A shell with a command text only via inKooi from scripts/kit/kooi.mjs (ADR 0072, R-TOOL-03); child_process only with named imports, without exec/execSync.',
    KOOI_SELECTORS,
  ),
  // Short ref (lesson #934): `origin/main` as a git argument first resolves `refs/heads/origin/main`, so a local
  // branch with that name shadows the trusted ref (#927, #932). A text that starts with the ref counts; a message that
  // names origin/main does not. verse-main.mjs recognizes the command text of the agent itself, no git argument.
  restrict(
    'korte-ref',
    ['rails/**/*.mjs', 'scripts/kit/**/*.mjs'],
    ['rails/hooks/lib/verse-main.mjs'],
    'Read origin/main as a git argument with the full name refs/remotes/origin/main: the short name can be shadowed by a local branch ' +
      'refs/heads/origin/main (lesson #934).',
    [KORTE_REF, KORTE_REF_TEMPLATE],
  ),
  restrict(
    'query-hooks',
    WEB,
    ['**/queries.ts', '**/*.test.{ts,tsx}'],
    'useQuery/useMutation only in features/<resource>/queries.ts (framework §5): call a hook from there.',
    [
      "ImportDeclaration[source.value='@tanstack/react-query'] > ImportSpecifier[imported.name=/^use(Suspense)?(Query|Queries|InfiniteQuery|Mutation)$/]",
      "ImportDeclaration[source.value='@tanstack/react-query'] > ImportNamespaceSpecifier",
      "ExportNamedDeclaration[source.value='@tanstack/react-query'] > ExportSpecifier[local.name=/^use(Suspense)?(Query|Queries|InfiniteQuery|Mutation)$/]",
    ],
  ),
  restrict(
    'use-form',
    WEB,
    ['src/core/web/ui/form.tsx', '**/*.test.{ts,tsx}'],
    "Forms via <Form> and useZodForm from '#web/ui/index.ts' (framework §5), not useForm itself.",
    [
      "ImportDeclaration[source.value='react-hook-form'] > ImportSpecifier[imported.name='useForm']",
      "ImportDeclaration[source.value='react-hook-form'] > ImportNamespaceSpecifier",
    ],
  ),
  restrict(
    'console-error',
    ['src/**/queries.ts', 'src/core/web/lib/api-client.ts', 'src/web/lib/api.ts'],
    [],
    'No bare console.error in queries.ts or the API client (framework §6): an error goes as an ApiError to AsyncView/Form.',
    [
      "CallExpression > MemberExpression.callee[object.name='console'][property.name='error']",
      "CallExpression > MemberExpression.callee[object.name='console'][computed=true]",
    ],
  ),
  restrict(
    'process-env',
    SRC,
    ['src/core/api/env.ts'],
    "process.env only in src/core/api/env.ts: import `env` from '#core/api/env.ts' (framework §4).",
    [
      "Identifier[name='process']",
      "MemberExpression[computed=true] > Literal.property[value='process']",
      fromModule('/^(node:)?process$/'),
    ],
  ),
  restrict(
    'import-meta-env',
    SRC,
    ['src/core/web/lib/env.ts'],
    'import.meta.env only in src/core/web/lib/env.ts: import the value from there (framework §4).',
    [
      "MemberExpression[object.type='MetaProperty'][property.name='env']",
      "MemberExpression[object.type='MetaProperty'][computed=true]",
      "VariableDeclarator[init.type='MetaProperty']",
    ],
  ),
  restrict(
    'fetch',
    WEB,
    ['src/core/web/lib/api-client.ts'],
    "Network traffic only via the API client: use `api` from '#web/lib/api.ts' (framework §5).",
    [
      'Identifier[name=/^(fetch|XMLHttpRequest|EventSource|WebSocket|sendBeacon)$/]',
      'MemberExpression[computed=true] > Literal.property[value=/^(fetch|XMLHttpRequest|EventSource|WebSocket|sendBeacon)$/]',
    ],
  ),
  restrict(
    'elementen',
    WEB,
    ['src/core/web/ui/**', 'src/web/ui/**'],
    'No raw <button>, <input>, <select>, <textarea>, <dialog> or <a> outside the UI kit: use a component from ' +
      "'#web/ui/…' (the exports of src/web/ui/index.ts). If none fits, propose a variant (framework §7).",
    [
      `JSXOpeningElement[name.name=${ELEMENTS}]`,
      `CallExpression[callee.name='createElement'][arguments.0.value=${ELEMENTS}]`,
      `CallExpression[callee.property.name='createElement'][arguments.0.value=${ELEMENTS}]`,
      fromModule('/^react\\/jsx(-dev)?-runtime$/'),
    ],
  ),
  restrict(
    'sql-sessie',
    SRC,
    [],
    'Never SET ROLE, SET SESSION AUTHORIZATION or set_config(…, false): on a shared connection that leaks to the ' +
      "next user. Use withUser() from src/core/api/db (framework §4, 'Geen sessielek').",
    [
      'Literal[value=/\\bset\\s+(session\\s+)?(role|authorization)\\b/i]',
      'TemplateElement[value.raw=/\\bset\\s+(session\\s+)?(role|authorization)\\b/i]',
      'Literal[value=/set_config\\s*\\([^)]*,\\s*false\\s*\\)/i]',
      'TemplateElement[value.raw=/set_config\\s*\\([^)]*,\\s*false\\s*\\)/i]',
    ],
  ),
  restrict(
    'sql-instellingen',
    SRC,
    ['src/core/api/db/**'],
    'set_config and current_setting only in src/core/api/db: otherwise a query can pretend to be another user or MFA. ' +
      'Use ctx.actor (framework §4).',
    [
      'Literal[value=/\\b(set_config|current_setting)\\b/i]',
      'TemplateElement[value.raw=/\\b(set_config|current_setting)\\b/i]',
    ],
  ),
  restrict(
    'hono',
    SRC,
    ['src/core/api/http/**', 'src/core/api/obs/**'],
    'Hono only in src/core/api/http and src/core/api/obs: a route comes from defineRoute(), the app from createApp() (ADR 0040).',
    [fromModule('/^(hono|@hono\\/[^/]+)(\\/|$)/')],
  ),
  restrict(
    'import',
    SRC,
    [],
    "Only import('literal path'): dependency-cruiser does not see a computed path, so neither do the layer rules.",
    ["ImportExpression[source.type!='Literal']"],
  ),
  // List query (spec lijstpagina, Lijstquery-helpers, lesson #662): the cursor decoder and the ilike escape live once in
  // core. Not covered: a template literal with expressions, a path or pattern from a variable, another escape or a
  // function under another name; there the review stays the boundary.
  restrict(
    'lijstquery',
    ['src/api/**/*.ts', 'src/core/api/account/**/*.ts'],
    TESTS,
    'List query: decode the cursor with decodeListCursor and escape the search term with containsPattern from ' +
      '#core/api/route/list-query.ts; make the cursor with search.encodeCursor. No own copy (spec lijstpagina, lesson #662).',
    LIJSTQUERY_SELECTORS,
  ),
  // Style in screens only via the kit (framework §7, spec klassenrail): className as a plain string with layout tokens.
  restrict(
    'klassen',
    // The screens of the account module in core follow the same rule.
    ['src/web/features/**/*.{ts,tsx}', 'src/web/routes/**/*.{ts,tsx}', 'src/core/web/account/**/*.{ts,tsx}'],
    ['**/*.test.{ts,tsx}'],
    'In features/ and routes/ only layout classes as a plain string (flex, grid, gap, padding, width); colour, ' +
      'typography, border, shadow, arbitrary values, `!`, `dark:` and `style` come from components. Use `Text`, ' +
      "`Heading`, `Stack` or `Inline` from '#web/ui/…' (list: `node scripts/kit/feiten.mjs componenten`). If " +
      'none fits, propose a variant (framework §7).',
    [
      "JSXAttribute[name.name='className'][value.type!='Literal']",
      "JSXSpreadAttribute > ObjectExpression > Property[key.name='className']",
      `JSXAttribute[name.name='className'] > Literal[value!=${LAYOUT_CLASSES}]`,
      "JSXAttribute[name.name='style']",
    ],
  ),
  // Absence (lesson #402): `not.toMatch(/mandat/i)` stayed green while the source named "taakmandaat". A negative
  // regex assertion therefore only goes via expectAbsent, which first proves that the pattern recognizes the forms in the source.
  restrict(
    'afwezigheid',
    TESTS,
    ['test/support/absence.ts'],
    'An absence test proves something only if the pattern recognises the forms in the source (lesson #402): use ' +
      "expectAbsent(text, pattern, { recognizes: ['mandaat', 'mandate'] }) from test/support/absence.ts and name every " +
      'form and language variant that can be in the source.',
    [
      `MemberExpression[object.property.name='not'][property.name=${NEGATIEF_REGEX}]`,
      `MemberExpression[object.property.name='not'][property.value=${NEGATIEF_REGEX}]`,
      `MemberExpression[object.property.value='not'][property.name=${NEGATIEF_REGEX}]`,
      `MemberExpression[object.property.value='not'][property.value=${NEGATIEF_REGEX}]`,
      "MemberExpression[property.name='doesNotMatch']",
      "MemberExpression[property.value='doesNotMatch']",
      "VariableDeclarator > MemberExpression.init[property.name='not']",
      "VariableDeclarator[init.type='CallExpression'] > ObjectPattern.id > Property[key.name='not']",
      // Rewrites to a boolean or null: expect(/re/.test(x)).toBe(false), expect(x.match(/re/)).toBeNull(),
      // assert.ok(!/re/.test(x)). Write a positive form of these as toMatch; a count (toHaveLength) may.
      `${VERGELIJK} > CallExpression.arguments[callee.property.name=${REGEX_METHODE}][callee.object.regex]`,
      `${VERGELIJK} > CallExpression.arguments[callee.property.name=${TEKST_METHODE}][arguments.0.regex]`,
      `${ASSERT} > UnaryExpression.arguments[operator='!'] > CallExpression[callee.property.name=${REGEX_METHODE}][callee.object.regex]`,
      `${ASSERT} > UnaryExpression.arguments[operator='!'] > CallExpression.argument${ZOEKT_NAAM}`,
      // The same with a named pattern or an optional chain (lesson #1237): expect(pattern.exec(x)?.[0]).toBeUndefined().
      // Not covered: `new RegExp(…)`, a call or a property (`PATTERNS.a`) as the pattern, `?? null` around the search, a
      // method call after it (`?.[0]?.trim()`) and assert.equal. The rule sees no types: a `match(name)` or `exec(name)` of something else (a router, a database) is
      // refused too; put its result in a variable first.
      `${NIET_GEVONDEN} > CallExpression.arguments${ZOEKT_NAAM}`,
      `${NIET_WAAR} > CallExpression.arguments${ZOEKT_LITERAL}`,
      ...['', '> MemberExpression.expression', '> MemberExpression.expression > MemberExpression.object'].map(
        (path) =>
          `${NIET_GEVONDEN} > ChainExpression.arguments ${path} > CallExpression:matches(${ZOEKT_LITERAL}, ${ZOEKT_NAAM})`,
      ),
    ],
  ),
  // KIT-ONLY (repo split, S2): the AC coverage (ac-dekking) stays in the kit, so the starter drops this rule and its
  // 'ac-sjabloon' entry in ruleNames. Block runs from here to the matching END marker.
  // AC names (lesson #1285): the AC coverage reads `<ns>/AC-n` as a literal in the source of a test file. A test or
  // describe name built as `<ns>/AC-${n}` stays green at run time but the AC silently stops counting as covered.
  // Not covered: a name built elsewhere and passed as a variable, or with `+`; a literal number behind a variable
  // namespace (`${ns}/AC-1`); printf or `$` placeholders in an `.each` name (`'ns/AC-%s'`); a tagged-template `.each`;
  // there the review stays the boundary.
  restrict(
    'ac-sjabloon',
    TESTS,
    [],
    'The AC coverage (rails/hooks/lib/ac-dekking.mjs) reads `<namespace>/AC-n` as a literal in the source (lesson #1285): ' +
      'write the full id in every test name instead of building it with a template literal, or the AC counts as not covered.',
    [
      `CallExpression:matches([callee.name=${TESTFUNCTIE}], [callee.object.name=${TESTFUNCTIE}], [callee.object.object.name=${TESTFUNCTIE}]) > TemplateLiteral.arguments > TemplateElement[tail=false][value.raw=/[/]AC-$/]`,
      `CallExpression[callee.type='CallExpression']:matches([callee.callee.object.name=${TESTFUNCTIE}], [callee.callee.object.object.name=${TESTFUNCTIE}]) > TemplateLiteral.arguments > TemplateElement[tail=false][value.raw=/[/]AC-$/]`,
    ],
  ),
  // END KIT-ONLY (ac-sjabloon)
  // Negative table (lesson #401): all rows gave `false`, but the shared base was already false itself, so that
  // removing a guarded condition left everything green. A table that demands false per row goes via
  // expectNegativeTable, which first proves that the base is true.
  restrict(
    'negatieve-tabel',
    TESTS,
    ['test/support/negative-table.ts'],
    'A negative table proves something only if the base is true first (lesson #401): use ' +
      'expectNegativeTable({ base, check, cases }) from test/support/negative-table.ts; every row changes one condition. ' +
      'If `false` is a side assertion in a positive table, write it as not.toHaveClass or not.toContain.',
    [
      `CallExpression[callee.callee.property.name=/^(each|for)$/]:has(${ONWAAR})`,
      `CallExpression[callee.tag.property.name=/^(each|for)$/]:has(${ONWAAR})`,
    ],
  ),
  // Accessibility (framework §7): one axe scan without exceptions. Switching off a rule or element must
  // visibly be a gate change, not a line in a test.
  restrict(
    'axe-import',
    CODE,
    ['e2e/support/axe.ts'],
    'Scan with scanAxe from e2e/support/axe.ts (framework §7); an own AxeBuilder can skip rules or elements.',
    [fromModule('/^@axe-core\\//')],
  ),
  restrict(
    'axe-uitzondering',
    ['e2e/**/*.ts'],
    [],
    'No exceptions in scanAxe (framework §7): fix the accessibility error; an exception needs an ADR from the owner.',
    [
      `MemberExpression[property.name=${AXE_UITZONDERING}]`,
      `MemberExpression[property.value=${AXE_UITZONDERING}]`,
      `Property[key.name=${AXE_UITZONDERING}]`,
      "Property[key.name='axeSource']",
    ],
  ),
  // File chooser (lesson from PR #1054): that intercepting the file chooser is active before the action is not
  // guaranteed after a bare waitForEvent; an action that opens the chooser earlier makes the event never come. Only
  // armFileChooser waits with a round trip until the intercepting is active.
  restrict(
    'bestandskiezer',
    TESTS,
    ['e2e/support/file-chooser.ts'],
    'Wait for the file chooser with armFileChooser(page) from e2e/support/file-chooser.ts, before the action: a bare ' +
      "waitForEvent('filechooser') or on('filechooser') races with switching on the interception (PR #1054).",
    ["Literal[value='filechooser']", "TemplateElement[value.raw='filechooser']"],
  ),
  // In scanAxe itself also no computed property access (a way around the names above) and no re-export of axe.
  restrict(
    'axe-scan',
    ['e2e/support/axe.ts'],
    [],
    'scanAxe stays one fixed scan (framework §7): no computed property access and no re-export of axe.',
    [
      "MemberExpression[computed=true][property.type!='Literal']",
      ':matches(ExportNamedDeclaration, ExportAllDeclaration)[source.value=/^@axe-core\\//]',
    ],
  ),
];

export default defineConfig(
  globalIgnores([
    'dist/',
    'coverage/',
    'playwright-report/',
    'test-results/',
    '.runner-output/',
    // Worktrees of subagents: own copies of the repo, with their own lint (ADR 0047).
    '.claude/worktrees/',
    // Local copy of the hooks of main (anchor, R-ROLE-09); the source rails/hooks/ is linted.
    '.claude/hooks/.cache/',
    'test/rails/fixtures/',
    // Generated by @tanstack/router-plugin (vite.config.ts); do not edit.
    'src/web/routeTree.gen.ts',
  ]),
  {
    // No eslint-disable in the code: an exception goes via the ratchet (eslint-suppressions.json, framework §4).
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
    },
  },
  {
    files: ['**/*.{js,mjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly' } },
  },
  railConfigs,
  // Rail klassen-kit (spec app-thema, part B): the kit itself only with token classes; the rule klassen stays for features/ and
  // routes/. Existing violations go via the ratchet (eslint-suppressions.json), never via a list here.
  {
    files: ['src/core/web/ui/**/*.{ts,tsx}', 'src/web/ui/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    plugins: { rails },
    rules: { 'rails/klassen-kit': 'error' },
  },
  // Rail file-system-race (spec file-system-race): what CodeQL reports as js/file-system-race, before the first CI run.
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    plugins: { rails },
    rules: { 'rails/file-system-race': 'error' },
  },
  // Rules of hooks (lesson #1031): a hook after an early return or in a condition changes the number of hooks per
  // render, and then React only throws in the browser. Only rules-of-hooks, not the React Compiler rules of the
  // recommended set; exhaustive-deps hits a deliberate effect without dependencies in src/core/web/ui/tabs.tsx and is a
  // separate choice.
  {
    files: ['src/web/**/*.{ts,tsx}', 'src/core/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error' },
  },
  // R-LAYER-06 (spec create-server, AC-11; spec achtergrondtaken): pingDatabase, closeDatabase, withJob, checkJobsDatabase and
  // purgeAppTables only in the server entry of core and in the database module itself. By name within the database module (every
  // path that ends in db/index.ts, alias or relative): the rest of src/core/api/db/index.ts stays freely importable. Not on every path: `import * as x from '<iets>'` counts for
  // ESLint as an import of every name and would then fail everywhere.
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['src/core/api/server.ts', 'src/core/api/db/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)db/index\\.ts$',
              importNames: ['pingDatabase', 'closeDatabase', 'withJob', 'checkJobsDatabase', 'purgeAppTables'],
              message:
                'pingDatabase, closeDatabase, withJob, checkJobsDatabase and purgeAppTables only in src/core/api/server.ts (runServer) and src/core/api/db (R-LAYER-06); elsewhere they come in as an argument (parts of composeServer).',
            },
          ],
        },
      ],
    },
  },
  // Small functions (AGENTS.md, framework §4): ≤ 60 lines in .ts/.mjs, ≤ 120 in .tsx, max 3 parameters, max depth 3,
  // cyclomatic complexity ≤ 15 (R-CODE-02, ADR 0068). In tests the length does not apply (a describe block is a list of
  // cases); parameters, depth and complexity do.
  // Existing violations are in eslint-suppressions.json (ratchet).
  {
    files: CODE,
    rules: {
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      'max-params': ['error', 3],
      'max-depth': ['error', 3],
      complexity: ['error', 15],
    },
  },
  {
    files: ['**/*.tsx'],
    rules: { 'max-lines-per-function': ['error', { max: 120, skipBlankLines: true, skipComments: true }] },
  },
  { files: TESTS, rules: { 'max-lines-per-function': 'off' } },
);
