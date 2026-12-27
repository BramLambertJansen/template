// Spec kit-update, "What ships": the command in the real assembly, the path table, the guard of an app and its document.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { padNiveau } from '../../rails/hooks/lib/padtabel.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { decide } from '../../starter/hooks/guard.mjs';

const ROOT = path.join(import.meta.dirname, '../..');
const NEW_MODULES = ['kit-update', 'kit-release', 'kit-plan-show', 'kit-plan', 'kit-plan-shared'].map(
  (name) => `scripts/kit/${name}.mjs`,
);
const KNOWN = [...NEW_MODULES, ...['kit-card', 'kit-compare', 'kit-merged'].map((n) => `scripts/kit/${n}.mjs`)];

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
};

const verdict = (command: string) => decide({ tool_name: 'Bash', tool_input: { command } }, guardEnv);

test('kit-update/AC-74 no setting of the app lets kit:update through, and its guard asks', () => {
  if (!inTemplate(ROOT)) return;
  const settings = z
    .looseObject({
      permissions: z.looseObject({ allow: z.array(z.string()) }),
      sandbox: z.looseObject({ excludedCommands: z.array(z.string()) }),
    })
    .parse(JSON.parse(read('starter/.claude/settings.json')));
  const entries = [...settings.permissions.allow, ...settings.sandbox.excludedCommands];
  expect(entries).toContain('pnpm schema:from-ci');

  expect(entries.filter((entry) => entry.includes('kit:update'))).toEqual([]);
  const asked = verdict('pnpm kit:update template-v9.9.9');
  expect(asked.deny).toEqual([]);
  expect(asked.ask.length).toBeGreaterThan(0);
  // Control: a script that the guard knows is not asked about.
  expect(verdict('pnpm typecheck').ask).toEqual([]);
});

const SECTION = `## Updating the kit

\`pnpm kit:update <tag>\` shows what an update to a newer kit release would do, and everything that stands in its way. It writes nothing and does not carry out the update yet.

1. \`git fetch origin main\`, and a new branch from it.
2. \`pnpm kit:update template-v<x.y.z>\`, with a tag of the starter repository.
3. Solve each block on that branch, commit, and run it again. A block that only the kit can solve says so: wait for a newer release.

The command fetches both releases from the starter repository and runs the script of the new one. It first checks that the release you have is still the same, and that the new one fits its own birth card. It cannot prove who made the new one.`;

test('kit-update/AC-75 the landing document of an app has the section on updating, after the kit check', () => {
  if (!inTemplate(ROOT)) return;
  const sections = read('starter/docs/landing-boundary.md').split(/^(?=## )/m);
  const at = sections.findIndex((section) => section.startsWith('## The kit check\n'));
  expect(at).toBeGreaterThan(-1);

  expect(sections[at + 1]?.trimEnd()).toBe(SECTION);
});
