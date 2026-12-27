// Spec kit-update, "What ships": the command in the real assembly, the path table, the guard of an app and its document.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { padNiveau } from '../../rails/hooks/lib/padtabel.mjs';
import { isPlain } from '../../scripts/kit/kit-plan.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { decide } from '../../starter/hooks/guard.mjs';
import { expectAbsent } from '../support/absence.ts';

const ROOT = path.join(import.meta.dirname, '../..');
const APPLY_MODULES = ['kit-plan-read', 'kit-plan-apply'].map((name) => `scripts/kit/${name}.mjs`);
const TEXT_MODULE = 'scripts/kit/kit-pr-text.mjs';
const NEW_MODULES = [
  ...['kit-update', 'kit-release', 'kit-plan-show', 'kit-plan', 'kit-plan-shared'].map(
    (name) => `scripts/kit/${name}.mjs`,
  ),
  ...APPLY_MODULES,
];
const KNOWN = [
  ...NEW_MODULES,
  TEXT_MODULE,
  ...['kit-card', 'kit-compare', 'kit-merged'].map((n) => `scripts/kit/${n}.mjs`),
];

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

/** The files of the assembled starter by their path in the app, each with the file it comes from. */
function assembled(): Map<string, string> {
  const { copy, overlay } = plan(ROOT);
  return new Map([...copy.map((rel) => [rel, rel] as const), ...overlay.map(({ from, to }) => [to, from] as const)]);
}

/** Every module that a file imports, with `import` or `import()`; a type in a comment is none. */
function importsOf(file: string): string[] {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) found.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      found.push(node.arguments[0]?.getText(source) ?? '');
    }
    node.forEachChild(visit);
  };
  visit(source);
  return found;
}

const allowed = (specifier: string): boolean =>
  specifier.startsWith('node:') || KNOWN.some((file) => specifier === `./${path.basename(file)}`);

describe('the command in the real assembly', () => {
  test.each(NEW_MODULES)('kit-update/AC-72 %s ships as a file of the kit', (file) => {
    if (!inTemplate(ROOT)) return;
    const { copy, classes } = plan(ROOT);

    expect(copy).toContain(file);
    expect(classes.get(file)).toBe('kit');
  });

  test.each(NEW_MODULES)('kit-update/AC-72 %s imports only node: and the kit modules of the spec', (file) => {
    if (!inTemplate(ROOT)) return;

    expect(importsOf(file).filter((specifier) => !allowed(specifier))).toEqual([]);
  });

  test.each(NEW_MODULES)('kit-update/AC-72 %s holds no name of the kit and no document that does not ship', (file) => {
    if (!inTemplate(ROOT)) return;
    const gates = z
      .looseObject({ template: z.looseObject({ repository: z.string() }) })
      .parse(JSON.parse(read('.claude/gates.json')));
    const files = assembled();
    const documents = read(file).match(/(?<![\w/.-])docs\/[\w./-]+\.md/g) ?? [];

    expect(read(file)).not.toContain(gates.template.repository);
    expect(documents.filter((one) => !files.has(one))).toEqual([]);
  });

  test('kit-update/AC-72 the app has the script kit:update', () => {
    if (!inTemplate(ROOT)) return;
    const shape = z.looseObject({ scripts: z.record(z.string(), z.string()) });
    const from = assembled().get('package.json') ?? '';

    expect(shape.parse(JSON.parse(read(from))).scripts['kit:update']).toBe('node scripts/kit/kit-update.mjs');
  });
});

const COMMAND = ['kit-update', 'kit-release', 'kit-plan-show'].map((name) => `scripts/kit/${name}.mjs`);

test.each(COMMAND)('kit-update/AC-73 %s is besluit-pr by its own entry, and CODEOWNERS names it', (file) => {
  if (!inTemplate(ROOT)) return;
  const gates: unknown = JSON.parse(read('.claude/gates.json'));
  const level = padNiveau(file, gates);
  expect(level.besluit).toBe('besluit-pr');
  expect(level.bronnen.besluit).toContain(file);
  const owned = read('.github/CODEOWNERS')
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .map((line) => line.split(/\s+/)[0]);
  expect(owned).toContain(`/${file}`);
});

const guardEnv = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => [],
  branch: () => 'feat/x',
  ownRoot: () => true,
};

const verdict = (command: string) => decide({ tool_name: 'Bash', tool_input: { command } }, guardEnv);

const appSettings = () =>
  z
    .looseObject({
      permissions: z.looseObject({ allow: z.array(z.string()), ask: z.array(z.string()) }),
      sandbox: z.looseObject({ excludedCommands: z.array(z.string()) }),
    })
    .parse(JSON.parse(read('starter/.claude/settings.json')));

test('kit-update/AC-74 no setting of the app lets kit:update through, and its guard lets the plan be shown and asks for the rest', () => {
  if (!inTemplate(ROOT)) return;
  const settings = appSettings();
  const entries = [...settings.permissions.allow, ...settings.sandbox.excludedCommands];
  expect(entries).toContain('pnpm schema:from-ci');

  expect(entries.filter((entry) => entry.includes('kit:update'))).toEqual([]);
  expect(verdict('pnpm kit:update template-v9.9.9')).toEqual({ deny: [], ask: [] });
  const asked = verdict('pnpm kit:update template-v9.9.9 --apply');
  expect(asked.deny).toEqual([]);
  expect(asked.ask.length).toBeGreaterThan(0);
});

test('kit-update-apply/AC-30 the settings of an app ask before --apply, and nothing lets the command through', () => {
  if (!inTemplate(ROOT)) return;
  const { permissions, sandbox } = appSettings();

  expect(permissions.ask).toContain('Bash(pnpm kit:update * --apply*)');
  expect(permissions.ask).toContain('Bash(node scripts/kit/kit-update.mjs * --apply*)');
  const through = [...permissions.allow, ...sandbox.excludedCommands];
  expect(through).toContain('pnpm schema:from-ci');
  expect(through.filter((entry) => entry.includes('kit:update') || entry.includes('kit-update'))).toEqual([]);
});

test.each(APPLY_MODULES)('kit-update-apply/AC-31 %s ships as a file of the kit, with kit imports only', (file) => {
  if (!inTemplate(ROOT)) return;
  const { copy, classes } = plan(ROOT);

  expect(copy).toContain(file);
  expect(classes.get(file)).toBe('kit');
  expect(importsOf(file).filter((specifier) => !allowed(specifier))).toEqual([]);
  const gates = z
    .looseObject({ template: z.looseObject({ repository: z.string() }) })
    .parse(JSON.parse(read('.claude/gates.json')));
  expect(read(file)).not.toContain(gates.template.repository);
});

test.each(APPLY_MODULES)(
  'kit-update-apply/AC-31 %s is besluit-pr by its own entry, and CODEOWNERS names it',
  (file) => {
    if (!inTemplate(ROOT)) return;
    const gates: unknown = JSON.parse(read('.claude/gates.json'));
    const level = padNiveau(file, gates);
    expect(level.besluit).toBe('besluit-pr');
    expect(level.bronnen.besluit).toContain(file);
    const owned = read('.github/CODEOWNERS')
      .split('\n')
      .filter((line) => !line.startsWith('#'))
      .map((line) => line.split(/\s+/)[0]);
    expect(owned).toContain(`/${file}`);
  },
);

test('kit-update-apply/AC-19 every path of the real assembly is plain', () => {
  if (!inTemplate(ROOT)) return;
  const paths = [...assembled().keys()];

  expect(paths).toContain('.github/CODEOWNERS');
  expect(paths.filter((file) => !isPlain(file))).toEqual([]);
});

const SECTION = `## Updating the kit

\`pnpm kit:update <tag>\` shows what an update to a newer kit release would do, and everything that stands in its way. It writes nothing. With \`--apply\` behind it, the update becomes one commit on the new branch \`kit-update/<tag>\`, or nothing changes. Your own branch and files stay as they are.

1. \`git fetch origin main\`, and a new branch from it.
2. \`pnpm kit:update template-v<x.y.z>\`, with a tag of the starter repository.
3. Solve each block on that branch, commit, and run it again. A block that only the kit can solve says so: wait for a newer release.
4. \`pnpm kit:update template-v<x.y.z> --apply\`. An agent asks the owner first, every time.
5. \`git switch kit-update/template-v<x.y.z>\`. It changes \`.claude/\`, which a sandbox refuses: then the owner does it in a terminal of their own. Start a new session after it.
6. Run the commands under "Make again after the update", from top to bottom, and commit what they change.
7. Open a PR. Its body has your own words first, then the text of \`git show refs/kit-update-text/template-v<x.y.z>:pr.md\`, with \`<owner>/<repo>\` filled in. When a check is red, that text and \`git show refs/kit-update-text/template-v<x.y.z>:seed-files.diff\` say what the kit changed: solve it in a commit of its own on this branch.
8. The owner does the steps under "Before landing", lands it, and does those under "After landing". The update is complete when all required checks are green and it is on \`main\`.

The command fetches both releases from the starter repository and runs the script of the new one. It first checks that the release you have is still the same, and that the new one fits its own birth card. It cannot prove who made the new one.

When the update changes a file that the git hooks start, such as \`lefthook.yml\`, the guard asks at each commit and push of an agent on that branch. That is meant so, and it ends once the update is on \`main\` and fetched.`;

test('kit-update/AC-75 the landing document of an app has the section on updating, after the kit check', () => {
  if (!inTemplate(ROOT)) return;
  const sections = read('starter/docs/landing-boundary.md').split(/^(?=## )/m);
  const at = sections.findIndex((section) => section.startsWith('## The kit check\n'));
  expect(at).toBeGreaterThan(-1);

  expect(sections[at + 1]?.trimEnd()).toBe(SECTION);
});

test('kit-update-apply/AC-32 the landing document of an app says how --apply updates the kit', () => {
  if (!inTemplate(ROOT)) return;
  const sections = read('starter/docs/landing-boundary.md').split(/^(?=## )/m);

  expect(sections.filter((section) => section.startsWith('## Updating the kit\n')).map((s) => s.trimEnd())).toEqual([
    SECTION,
  ]);
});

test('kit-update-text/AC-14 "Updating the kit" opens the PR with the stored text, and the owner does its steps', () => {
  if (!inTemplate(ROOT)) return;
  const section = read('starter/docs/landing-boundary.md')
    .split(/^(?=## )/m)
    .find((one) => one.startsWith('## Updating the kit\n'));
  const steps = SECTION.split('\n').filter((line) => /^[78]\. /.test(line));

  expect(steps).toHaveLength(2);
  expect(section?.split('\n').filter((line) => /^[78]\. /.test(line))).toEqual(steps);
});

test('kit-update-text/AC-12 kit-pr-text.mjs ships as a file of the kit, with kit imports and no name of the kit', () => {
  if (!inTemplate(ROOT)) return;
  const { copy, classes } = plan(ROOT);
  const gates = z
    .looseObject({ template: z.looseObject({ repository: z.string() }) })
    .parse(JSON.parse(read('.claude/gates.json')));
  const documents = read(TEXT_MODULE).match(/(?<![\w/.-])docs\/[\w./-]+\.md/g) ?? [];
  const files = assembled();

  expect(copy).toContain(TEXT_MODULE);
  expect(classes.get(TEXT_MODULE)).toBe('kit');
  expect(importsOf(TEXT_MODULE).filter((specifier) => !allowed(specifier))).toEqual([]);
  expect(read(TEXT_MODULE)).not.toContain(gates.template.repository);
  expect(documents.filter((one) => !files.has(one))).toEqual([]);
});

test('kit-update-text/AC-12 kit-pr-text.mjs is besluit-pr by its own entry, and CODEOWNERS names it', () => {
  if (!inTemplate(ROOT)) return;
  const gates: unknown = JSON.parse(read('.claude/gates.json'));
  const level = padNiveau(TEXT_MODULE, gates);
  const owned = read('.github/CODEOWNERS')
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .map((line) => line.split(/\s+/)[0]);

  expect(level.besluit).toBe('besluit-pr');
  expect(level.bronnen.besluit).toContain(TEXT_MODULE);
  expect(owned).toContain(`/${TEXT_MODULE}`);
});

test('kit-update-text/AC-12 the release of the starter takes the fence and the list from that module', () => {
  if (!inTemplate(ROOT)) return;
  const script = 'scripts/kit/starter-release.mjs';

  expect(importsOf(script)).toContain('./kit-pr-text.mjs');
  expectAbsent(read(script), /^function (fenced|list)\(/m, {
    recognizes: ['function fenced(text) {', 'function list(paths) {'],
    allows: ["import { fenced, list } from './kit-pr-text.mjs';"],
  });
});
