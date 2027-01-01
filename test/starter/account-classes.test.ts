import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { accountTextSets } from '#core/web/copy/account.ts';
import { defineAccountPaths } from '#core/shared/account/paths.ts';
import { appUiTextsEn } from '#web/copy/ui.en.ts';
import { appUiTextsNl } from '#web/copy/ui.nl.ts';
import { roleLabels } from '#web/copy/ui.ts';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { assembleApp, removeApps } from '../scripts/helpers/assembled-app.ts';
import { accountContent, textFragments, textValues } from '../scripts/helpers/e2e-app-content.ts';
import frozen from './fixtures/account-tests.json' with { type: 'json' };

// Spec account-module, "Closing (PR 7)": the tests of the account module are kit, the tests of the app are seed, and a
// kit test writes out nothing that an app can change.

const REPO = path.join(import.meta.dirname, '../..');
const TEST_FILE = /\.(test|spec)\.tsx?$/;

// The seed tests that the scan recognises as account tests, each with the app screen or app register that it tests.
const SEED_ACCOUNT_TESTS: Record<string, string> = {
  'e2e/login-user-switch.spec.ts': 'the layout: another user in a second tab',
  'e2e/shell.spec.ts': 'the layout and its menu',
  'e2e/start-screens.spec.ts': 'the start screens, the menu and the layout',
  'src/api/domain/mail-language.test.ts': 'the app mail language, including the invitation texts',
  'src/shared/email-length.test.ts': 'the limits of the app, passed to the module',
  'src/web/copy/app-language.test.ts': 'the texts of the app, in its language',
  'src/web/copy/row-actions-names.test.ts': 'the names of the row menus of the app and the module',
  'src/web/copy/word-list-en.test.ts': 'the English texts of the app',
  'src/web/copy/word-list.test.ts': 'the Dutch texts of the app',
  'src/web/features/files/files-page.test.tsx': 'the files screen',
  'src/web/features/files/upload-close.test.tsx': 'the files screen',
  'src/web/features/files/upload-user-switch.test.tsx': 'the files screen',
  'src/web/files-refresh-failure.test.tsx': 'the files screen in the layout',
  'src/web/lib/session.test.ts': 'the session of the app',
  'src/web/logout-failure.test.tsx': 'the layout: signing out',
  'src/web/profile-menu.test.tsx': 'the profile menu of the layout',
  'src/web/routes.test.tsx': 'the routes and start screens of the app',
  'src/web/session-expiry-unsaved.test.tsx': 'leaveExpiredSession of the router of the app',
  'src/web/session-switch-messages.test.tsx': 'the files screen after another user',
  'src/web/session-switch-unfinished.test.tsx': 'the layout after another user',
  'src/web/session-user-switch.test.tsx': 'the layout after another user',
  'test/api/files-export.int.test.ts': 'the exporter of the files feature',
  'test/api/files.int.test.ts': 'the files routes of the app',
};

// The app files that hold the account module ("What the app holds").
const APP_FILES = [
  'e2e/screens.ts',
  'src/api/app.ts',
  'src/api/domain/mail-language.ts',
  'src/api/server.ts',
  'src/api/services.ts',
  'src/shared/account.ts',
  'src/shared/contracts/index.ts',
  'src/web/copy/ui.ts',
  'src/web/features/dashboard/dashboard-page.tsx',
  'src/web/features/files/files-page.tsx',
  'src/web/features/files/upload-dialog.tsx',
  'src/web/features/layout/app-layout.tsx',
  'src/web/lib/account.ts',
  'src/web/lib/session.ts',
  'src/web/routes/__root.tsx',
  'src/web/routes/_app.tsx',
  'src/web/routes/_app/account.tsx',
  'src/web/routes/_app/admin/accounts.tsx',
  'src/web/routes/_app/email-bevestigen.tsx',
  'src/web/routes/login.tsx',
  'src/web/routes/uitnodiging.tsx',
];

const MODULE_DIRS = /^src\/core\/(api|web|shared)\/account\//;
const MODULE_FILES = [
  'src/core/web/copy/account',
  'src/core/web/copy/account.en',
  'src/core/web/copy/account.nl',
  'src/shared/account',
  'src/web/lib/account',
  'test/api/account-harness',
];
const ACCOUNT_API = /\/api\/(me|accounts)(?=$|[/?#$])/;
const ACCOUNT_SOURCE = /src\/core\/(api|web|shared)\/account\//;
const ACCOUNT_ROUTE = /^\/(me|accounts)(?=$|[/?#])/;
const ALIASES: Record<string, string> = { '#core/': 'src/core/', '#shared/': 'src/shared/', '#web/': 'src/web/' };

interface Source {
  readonly imports: readonly string[];
  readonly literals: readonly string[];
}

function moduleOf(file: string, specifier: string): string {
  const alias = Object.entries(ALIASES).find(([prefix]) => specifier.startsWith(prefix));
  if (alias !== undefined) return specifier.replace(alias[0], alias[1]).replace(/\.tsx?$/, '');
  if (!specifier.startsWith('.')) return specifier;
  return path.posix.join(path.posix.dirname(file), specifier).replace(/\.tsx?$/, '');
}

/** The imported modules and the literals of a source; a comment is neither. */
function sourceOf(file: string, text: string): Source {
  const imports: string[] = [];
  const literals: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      const parent = node.parent;
      const isImport =
        ts.isImportDeclaration(parent) ||
        ts.isExportDeclaration(parent) ||
        (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword) ||
        (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent));
      (isImport ? imports : literals).push(isImport ? moduleOf(file, node.text) : node.text);
    }
    if (ts.isRegularExpressionLiteral(node)) literals.push(node.text.replaceAll('\\', ''));
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return { imports, literals };
}

const importsModule = ({ imports }: Source): boolean =>
  imports.some((target) => MODULE_DIRS.test(target) || MODULE_FILES.includes(target));

function isAccountTest(file: string, text: string): boolean {
  const source = sourceOf(file, text);
  if (importsModule(source)) return true;
  return source.literals.some((literal) => ACCOUNT_API.test(literal) || ACCOUNT_SOURCE.test(literal));
}

function isAccountAppFile(file: string, text: string): boolean {
  const source = sourceOf(file, text);
  return importsModule(source) || source.literals.some((literal) => ACCOUNT_ROUTE.test(literal));
}

let app = '';
let classes = new Map<string, string>();

// The assembly stops while a file has no class, so only the tests that read the starter assemble it.
function useStarter(): void {
  beforeAll(() => {
    if (!inTemplate(REPO)) return;
    app = assembleApp();
    classes = plan(REPO).classes;
  }, 60_000);
}

afterAll(removeApps);

const read = (file: string): string => readFileSync(path.join(app, file), 'utf8');

const seedSources = (): string[] =>
  [...classes]
    .filter(([file, cls]) => cls === 'seed' && /\.tsx?$/.test(file) && !file.startsWith('src/core/'))
    .map(([file]) => file)
    .filter((file) => existsSync(path.join(app, file)));

const PATHS = Object.entries(defineAccountPaths({}))
  .filter(([key]) => key !== 'home')
  .map(([, value]) => String(value));
const PATH_RULES = { paths: PATHS, texts: new Set<string>(), fragments: [] };
// The texts of both sets: a browser test that writes one out in either language breaks an app that picks the other.
const ACCOUNT_SETS = Object.values(accountTextSets);
const TEXT_RULES = {
  paths: PATHS,
  texts: new Set([
    ...textValues(ACCOUNT_SETS),
    ...textValues(roleLabels),
    ...textValues([appUiTextsEn.roleLabels, appUiTextsNl.roleLabels]),
  ]),
  fragments: ACCOUNT_SETS.flatMap(textFragments),
};

const findingsOf = (file: string, text: string) =>
  accountContent(file, text, file.startsWith('e2e/') ? TEXT_RULES : PATH_RULES);

const line = (finding: { file: string; line: number; kind: string; text: string }): string =>
  `${finding.file}:${String(finding.line)}: ${finding.kind} '${finding.text}'`;

describe('the classes of the account tests in the assembled starter', () => {
  useStarter();

  test('account-module/AC-29: the seed account tests are exactly the listed tests of app screens and registers', () => {
    if (!inTemplate(REPO)) return;

    const found = seedSources().filter((file) => TEST_FILE.test(file) && isAccountTest(file, read(file)));

    expect({
      unlisted: found.filter((file) => !Object.hasOwn(SEED_ACCOUNT_TESTS, file)),
      stale: Object.keys(SEED_ACCOUNT_TESTS).filter((file) => !classes.has(file)),
      listed: found.toSorted(),
    }).toEqual({ unlisted: [], stale: [], listed: Object.keys(SEED_ACCOUNT_TESTS).toSorted() });
  });

  test('account-module/AC-94: each of the 49 frozen tests is kit and recognised by the scan', () => {
    if (!inTemplate(REPO)) return;

    expect(new Set(frozen.tests).size).toBe(49);
    const wrong = frozen.tests.flatMap((file) => {
      if (!existsSync(path.join(app, file))) return [`${file}: not in the starter`];
      const problems = classes.get(file) === 'kit' ? [] : [`${file}: class ${String(classes.get(file))}`];
      return isAccountTest(file, read(file)) ? problems : [...problems, `${file}: not recognised`];
    });

    expect(wrong).toEqual([]);
  });

  test('account-module/AC-95: the seed files that hold the account module are exactly the frozen list', () => {
    if (!inTemplate(REPO)) return;

    const found = seedSources().filter((file) => !TEST_FILE.test(file) && isAccountAppFile(file, read(file)));

    expect(found.toSorted()).toEqual(APP_FILES.toSorted());
  });
});

// Text that a kit test may still write out, each with why.
const EXCEPTIONS: readonly { file: string; text: string; count: number; reason: string }[] = [
  {
    file: 'e2e/login-idle-sign-out.spec.ts',
    text: 'Name',
    count: 1,
    reason:
      'the label of the example form on /design-system, which the catalog writes out itself: English in every app (ui-language point 9), and no key of a set',
  },
];

describe('what an account test writes out', () => {
  useStarter();

  test('account-module/AC-96: none of the 49 writes a default path, and no browser test a text of the module', () => {
    if (!inTemplate(REPO)) return;

    const found = frozen.tests
      .flatMap((file) => findingsOf(file, read(file)))
      .filter((finding) => finding.kind === 'path' || finding.kind === 'text');
    const excepted = (finding: { file: string; text: string }) =>
      EXCEPTIONS.find((row) => row.file === finding.file && row.text === finding.text);

    expect(found.filter((finding) => excepted(finding) === undefined).map(line)).toEqual([]);
    for (const row of EXCEPTIONS) {
      expect(found.filter((finding) => excepted(finding) === row)).toHaveLength(row.count);
    }
  });

  test('account-module/AC-97: no account test or e2e helper reads a group of the app or opens a route of the app', () => {
    if (!inTemplate(REPO)) return;

    const helpers = readdirSync(path.join(app, 'e2e/support'), { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => `e2e/support/${name}`);
    expect(helpers).toContain('e2e/support/own-account.ts');
    const found = [...frozen.tests, ...helpers]
      .flatMap((file) => accountContent(file, read(file), PATH_RULES))
      .filter((finding) => finding.kind === 'group' || finding.kind === 'route');

    expect(found.map(line)).toEqual([]);
  });

  test('account-module/AC-103: no kit file of src/web but a test writes a default path, so its links follow the app', () => {
    if (!inTemplate(REPO)) return;

    const kitCode = [...classes]
      .filter(([file, cls]) => cls === 'kit' && /^src\/web\/.*\.tsx?$/.test(file) && !TEST_FILE.test(file))
      .map(([file]) => file);
    expect(kitCode).toContain('src/web/features/design-system/text-link-example.tsx');
    const found = kitCode.flatMap((file) => accountContent(file, read(file), PATH_RULES));

    expect(found.filter((finding) => finding.kind === 'path').map(line)).toEqual([]);
  });

  test.each([
    ['a literal', "await page.goto('/login');", { kind: 'path', text: '/login' }],
    [
      'a path with a query',
      "const to = '/admin/accounts?sort=name-asc';",
      { kind: 'path', text: '/admin/accounts?sort=name-asc' },
    ],
    [
      'a row of test.each',
      "test.each([['/uitnodiging']])('opens %s', () => {});",
      { kind: 'path', text: '/uitnodiging' },
    ],
    [
      'a template that begins with a path',
      'const to = `/email-bevestigen?token=${token}`;',
      { kind: 'path', text: '/email-bevestigen?token=' },
    ],
    ['a pattern', 'await page.waitForURL(/\\/account$/);', { kind: 'path', text: '/account' }],
    ['a part of a text', "await expect(status).toHaveText('mail mislukt');", { kind: 'text', text: 'mail mislukt' }],
    [
      'a fixed part of a text function',
      "page.getByRole('button', { name: 'Acties voor Bea Blokkade' });",
      { kind: 'text', text: 'Acties voor Bea Blokkade' },
    ],
    [
      'a group of the app',
      'page.getByRole("menuitem", { name: copy.menu.logout });',
      { kind: 'group', text: 'copy.menu' },
    ],
    [
      'the fixed end of a text function',
      "await expect(status).toContainText('is ingetrokken');",
      { kind: 'text', text: 'is ingetrokken' },
    ],
    [
      'a pattern on the start of a text function',
      "page.getByRole('button', { name: /^Acties voor/ });",
      { kind: 'text', text: 'Acties voor' },
    ],
    [
      'a part of an English text',
      "await expect(status).toHaveText('email failed');",
      { kind: 'text', text: 'email failed' },
    ],
    [
      'a fixed part of an English text function',
      "page.getByRole('button', { name: 'Actions for Bea Blocked' });",
      { kind: 'text', text: 'Actions for Bea Blocked' },
    ],
    [
      'the fixed end of an English text function',
      "await expect(status).toContainText('has been revoked.');",
      { kind: 'text', text: 'has been revoked.' },
    ],
    [
      'a pattern on the start of an English text function',
      "page.getByRole('button', { name: /^Actions for/ });",
      { kind: 'text', text: 'Actions for' },
    ],
    ['a pattern with a word boundary', 'await page.waitForURL(/\\/login\\b/);', { kind: 'path', text: '/login\\b' }],
    [
      'a pattern with a group after the path',
      'await page.waitForURL(/\\/account(\\?|$)/);',
      { kind: 'path', text: '/account(?|$)' },
    ],
    ['a pattern with a choice', 'await page.waitForURL(/\\/login$|x/);', { kind: 'path', text: '/login$|x' }],
    [
      'the source of a RegExp with an escape',
      "const to = new RegExp('/login\\\\?x');",
      { kind: 'path', text: '/login\\?x' },
    ],
    ['the source of a RegExp with an anchor', "const to = new RegExp('/login$');", { kind: 'path', text: '/login$' }],
    ['the start of the app', "await page.goto('/');", { kind: 'route', text: '/' }],
  ])('account-module/AC-98: the scans name file, line and text of %s', (_what, code, expected) => {
    const found = accountContent('e2e/made-up.spec.ts', `// first line\n${code}\n`, TEXT_RULES);

    expect(found).toEqual([{ file: 'e2e/made-up.spec.ts', line: 2, ...expected }]);
  });

  test.each([
    ['a test title', "test('the screen at /login says Acties voor Bea', () => {});"],
    ['a comment', "// goto('/login') shows 'mail mislukt'\nconst a = 1;"],
    ['the path of the app', 'await page.goto(accountPaths.login);'],
    ['a text of the module', 'page.getByRole("heading", { name: copy.login.title });'],
    ['the API of the accounts', "await request.get('/api/accounts');"],
    ['a route of the API', "const route = '/accounts/invite';"],
    ['longer paths in patterns', 'const to = [/\\/accounts(\\?|$)/, /\\/login-x\\b/, /\\/login\\-x/];'],
    ['longer paths in the source of a RegExp', "const to = ['/accounts$', '/login-x$', '/loginx\\\\b'];"],
    ['the design system', "await page.goto('/design-system');"],
    ['a name', "await page.getByLabel(label).fill('Gert Gebruiker');"],
    ['a fixed text of core', 'page.getByRole("button", { name: uiTexts.cancel });'],
  ])('account-module/AC-98: the scans pass %s', (_what, code) => {
    expect(accountContent('e2e/made-up.spec.ts', code, TEXT_RULES)).toEqual([]);
  });
});

describe('how the scan recognises an account test', () => {
  test('account-module/AC-29: a pattern that ends at /api/me is recognised', () => {
    const code = 'await page.waitForResponse(/\\/api\\/me$/);';

    expect(isAccountTest('e2e/made-up.spec.ts', code)).toBe(true);
  });
});

const EXAMPLE_DOCS = ['docs/golden-path.md', 'starter/docs/golden-path.md', '.claude/skills/new-screen/SKILL.md'];
const ACCOUNT_EXAMPLES = [
  /e2e\/accounts\.spec\.ts/,
  /accounts\/queries\.ts/,
  /accounts-page\.tsx/,
  /invite-dialog\.tsx/,
];

describe('the web examples of the docs', () => {
  test.each(EXAMPLE_DOCS)('account-module/AC-102: %s points to the files feature, not the accounts screen', (doc) => {
    const text = readFileSync(path.join(REPO, doc), 'utf8');

    expect(ACCOUNT_EXAMPLES.filter((example) => example.test(text)).map((example) => example.source)).toEqual([]);
    expect(text).toContain('e2e/files.spec.ts');
  });
});
