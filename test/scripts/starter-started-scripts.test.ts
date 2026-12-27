import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Ticket 41 (docs/plans/backlog/framework-refactor-tickets/41-starter-proof.md): `pnpm dev` in an assembled app started
// scripts/db-migrate.sh, which did not ship. Every script path that a shipped script, workflow, git hook, compose service
// or package script names outside a comment must be in the assembled starter; a message counts too, because a person runs it.
const REPO = path.join(import.meta.dirname, '../..');
const STARTS = /^(scripts\/.+\.(sh|mjs)|\.github\/workflows\/.+|package\.json|lefthook\.yml|compose\.yaml|Dockerfile)$/;
const COMMENT = /^\s*(\/\/|\/?\*|#)/;
const SCRIPT = /(?<![\w-]|\.\.\/|test\/)scripts\/[\w./-]+\.(?:sh|mjs|js|ts)\b/g;

/** The files of the assembled starter by their path in the app, each with the file it comes from; an overlay wins. */
function listFiles(): Map<string, string> {
  const { copy, overlay } = plan(REPO);
  return new Map([
    ...copy.map((rel) => [rel, path.join(REPO, rel)] as const),
    ...overlay.map(({ from, to }) => [to, path.join(REPO, from)] as const),
  ]);
}

/** The script paths that `source` names outside a comment line, when `rel` is a file that starts something. */
function startedScripts(rel: string, source: string): string[] {
  if (!STARTS.test(rel)) return [];
  const lines = source.split('\n').filter((line) => !COMMENT.test(line));
  return [...new Set(lines.flatMap((line) => line.match(SCRIPT) ?? []))];
}

const EXCEPTIONS = new Map([
  ['compose.yaml: scripts/kit/early-tests.mjs', 'the service early-runner starts only from the kit CI job early-tests'],
  [
    'scripts/kit/check-kit.mjs: scripts/kit/starter-assemble.mjs',
    'run from the fetched kit tag, only in the starter repository itself (spec check-kit-starter)',
  ],
]);

describe('the scripts that the starter starts', () => {
  const files = inTemplate(REPO) ? listFiles() : new Map<string, string>();
  const missing = [...files].flatMap(([rel, source]) =>
    startedScripts(rel, readFileSync(source, 'utf8'))
      .filter((script) => !files.has(script))
      .map((script) => `${rel}: ${script}`),
  );

  test('every script path exists in the assembled starter', () => {
    if (!inTemplate(REPO)) return;

    expect(missing.filter((line) => !EXCEPTIONS.has(line))).toEqual([]);
  });

  test('every exception is still needed', () => {
    if (!inTemplate(REPO)) return;

    expect([...EXCEPTIONS.keys()].filter((line) => !missing.includes(line))).toEqual([]);
  });

  test('pnpm dev, the git hooks and the image check find what they start', () => {
    if (!inTemplate(REPO)) return;

    const scripts = [
      'scripts/db-migrate.sh',
      'scripts/db/migrate.mjs',
      'scripts/bootstrap.sh',
      'scripts/check-image.sh',
    ];
    for (const script of scripts) expect(files.has(script), script).toBe(true);
    expect(files.has('docs/app.md'), 'CLAUDE.md imports it').toBe(true);
  });
});

describe('the check itself', () => {
  test('it reads package scripts, spawn arguments, shell lines and messages, and skips comments', () => {
    const source = [
      '// see scripts/a.sh',
      ' * scripts/b.mjs',
      '# scripts/c.sh',
      "step('scripts/d.sh', [x]);",
      '  "dev": "node scripts/e.mjs",',
      '  exec node scripts/kit/f.mjs "$@"',
      "'→ run scripts/g.sh'",
      "import x from '../../scripts/h.mjs';",
      './scripts/i.sh && "$repo/scripts/j.sh"',
      "expect('test/scripts/k.mjs')",
    ].join('\n');

    expect(startedScripts('scripts/x.mjs', source)).toEqual([
      'scripts/d.sh',
      'scripts/e.mjs',
      'scripts/kit/f.mjs',
      'scripts/g.sh',
      'scripts/i.sh',
      'scripts/j.sh',
    ]);
  });

  test('it reads only files that start something, not tests or documents', () => {
    expect(startedScripts('docs/gouden-pad.md', 'scripts/a.sh')).toEqual([]);
    expect(startedScripts('test/scripts/a.test.ts', "'scripts/a.sh'")).toEqual([]);
  });
});

// Spec starter-hollow-scripts: `check:policies` started a file that only has exports, so it was green whatever it checked.
// Limit: the check sees that a statement stands there, not that it does the right thing.
const PACKAGE = z.object({ scripts: z.record(z.string(), z.string()) });

const ACTING = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.IfStatement,
  ts.SyntaxKind.TryStatement,
  ts.SyntaxKind.ThrowStatement,
  ts.SyntaxKind.SwitchStatement,
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
  ts.SyntaxKind.Block,
]);

/** The file that a `node` script starts; nothing for another command, a chain or a dependency. */
function startedFile(command: string): string | undefined {
  if (/[&;|]/.test(command)) return undefined;
  const [program, ...words] = command.trim().split(/\s+/);
  if (program !== 'node') return undefined;
  const file = words.find((word) => !word.startsWith('-'));
  return file?.startsWith('node_modules/') ? undefined : file;
}

/** Whether a top-level statement does something; a declaration does not, also not with a call or `await`. */
function acts(rel: string, source: string): boolean {
  const { statements } = ts.createSourceFile(rel, source, ts.ScriptTarget.Latest, true);
  return statements.some((statement) =>
    ts.isExpressionStatement(statement) ? !ts.isStringLiteralLike(statement.expression) : ACTING.has(statement.kind),
  );
}

/** `name: file` for every script whose file is not there or does nothing. */
function hollowScripts(scripts: Record<string, string>, read: (rel: string) => string | undefined): string[] {
  return Object.entries(scripts).flatMap(([name, command]) => {
    const file = startedFile(command);
    if (file === undefined) return [];
    const source = read(file);
    return source !== undefined && acts(file, source) ? [] : [`${name}: ${file}`];
  });
}

/** The scripts of the app's `package.json`, and a reader of the assembled starter. */
function assembledApp(): { scripts: Record<string, string>; read: (rel: string) => string | undefined } {
  const files = inTemplate(REPO) ? listFiles() : new Map<string, string>();
  const read = (rel: string): string | undefined => {
    const from = files.get(rel);
    return from === undefined ? undefined : readFileSync(from, 'utf8');
  };
  return { scripts: PACKAGE.parse(JSON.parse(read('package.json') ?? '{}')).scripts, read };
}

describe('the package scripts of the starter', () => {
  test('starter-hollow-scripts/AC-1: every file a script starts is there and acts', () => {
    if (!inTemplate(REPO)) return;
    const { scripts, read } = assembledApp();

    expect(hollowScripts(scripts, read)).toStrictEqual([]);
  });

  test('starter-hollow-scripts/AC-5: the scripts with a checked file are exactly these, with their whole command', () => {
    if (!inTemplate(REPO)) return;
    const checked = Object.entries(assembledApp().scripts).filter(([, command]) => startedFile(command) !== undefined);

    expect(Object.fromEntries(checked)).toStrictEqual({
      dev: 'node scripts/dev.mjs',
      start: 'node src/api/server.ts',
      'check:catalogus': 'node scripts/kit/catalogus.mjs',
      'check:secdef': 'node scripts/kit/check-secdef.mjs',
      'check:migrations': 'node scripts/kit/check-migrations.mjs',
      'db:seed': 'node --env-file=.env.local scripts/seed.mjs',
      'admin:create': 'node --env-file-if-exists=.env.local scripts/admin-create.mjs',
      'account:recover': 'node --env-file-if-exists=.env.local scripts/account-recover.mjs',
      'integration:switch': 'node --env-file-if-exists=.env.local scripts/integration-switch.mjs',
      'new:resource': 'node scripts/kit/new-resource.mjs',
      'github:ruleset': 'node scripts/github-ruleset.mjs',
      'pr:merge': 'node scripts/kit/pr-merge.mjs',
      'issue:leerpunt': 'node scripts/kit/app-lesson.mjs',
      'schema:from-ci': 'node scripts/kit/schema-from-ci.mjs',
      'kit:update': 'node scripts/kit/kit-update.mjs',
    });
  });

  test('starter-hollow-scripts/AC-6: the other scripts are exactly these, with their whole command', () => {
    if (!inTemplate(REPO)) return;
    const others = Object.entries(assembledApp().scripts).filter(([, command]) => startedFile(command) === undefined);

    expect(Object.fromEntries(others)).toStrictEqual({
      build: 'node node_modules/typescript/bin/tsc -b && vite build',
      preview: 'vite preview',
      lint: 'node scripts/kit/lesson-marker.mjs && node --max-old-space-size=4096 node_modules/eslint/bin/eslint.js . --max-warnings 0',
      'format:check': 'prettier --check .',
      typecheck: 'node node_modules/typescript/bin/tsc -b',
      'check:layers':
        'node node_modules/dependency-cruiser/bin/dependency-cruiser.mjs src --config .dependency-cruiser.mjs',
      'check:snapshot': 'scripts/check-snapshot.sh',
      'test:unit': 'vitest run --project unit --project web',
      'test:db': 'scripts/runner.sh db',
      'test:e2e': 'playwright test',
      'ui:check': 'scripts/runner.sh ui',
      'db:generate': 'scripts/db-generate.sh',
    });
  });
});

// Spec check-kit-shared: an own package can bring a command with any name, so a tied script starts no command that only
// happens to come from a package of the kit. A command with the name of its own package always wins.
const TIED = [
  'build',
  'check:catalogus',
  'check:layers',
  'check:migrations',
  'check:secdef',
  'check:snapshot',
  'format:check',
  'issue:leerpunt',
  'kit:update',
  'lint',
  'new:resource',
  'pr:merge',
  'schema:from-ci',
  'test:db',
  'test:unit',
  'typecheck',
  'ui:check',
];

describe('the commands of the tied scripts of the starter', () => {
  test.each(TIED)('check-kit-shared/AC-43: %s starts only node, a file of the kit or a package of the kit', (name) => {
    if (!inTemplate(REPO)) return;
    const { classes } = plan(REPO);
    const dependencies = z.record(z.string(), z.string());
    const shape = PACKAGE.extend({ dependencies, devDependencies: dependencies });
    const pkg = shape.parse(JSON.parse(assembledApp().read('package.json') ?? '{}'));
    const packages = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }));
    const commands = (pkg.scripts[name] ?? '').split(/&&|\|\|?|;|&/).map((part) => part.trim().split(/\s+/)[0] ?? '');

    expect(commands.filter(Boolean).length, name).toBeGreaterThan(0);
    const other = commands.filter((command) => {
      return command !== 'node' && classes.get(command) !== 'kit' && !packages.has(command);
    });
    expect(other).toEqual([]);
  });
});

describe('the check of hollow scripts itself', () => {
  test('starter-hollow-scripts/AC-2: declarations, a directive and an empty file are hollow', () => {
    const samples = [
      [
        "import { readFileSync } from 'node:fs';",
        'export const RULE = 1;',
        "const NAME = new RegExp('a');",
        'const list = readFileSync(NAME);',
        'const later = await list;',
        'export function check() { return later; }',
        'function own() { check(); }',
        'export default check();',
      ].join('\n'),
      'type A = string;\ninterface B { a: A }\nclass C { run() { main(); } }',
      "'use strict';",
      '',
    ];

    for (const sample of samples) expect(acts('a.mjs', sample), sample).toBe(false);
  });

  test('starter-hollow-scripts/AC-3: each acting statement counts on its own', () => {
    const forms = [
      'if (import.meta.main) main();',
      "if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) { main(); }",
      'await main();',
      'main();',
      'try { main(); } catch {}',
      'for (let i = 0; i < 1; i++) main();',
      'for (const a of list) main();',
      'for (const a in list) main();',
      'while (more) main();',
      'do main(); while (more);',
      'switch (mode) { default: main(); }',
      "throw new Error('no');",
      '{ main(); }',
    ];

    for (const form of forms) {
      const sample = `import { a } from './a.mjs';\nfunction main() {}\n${form}`;
      expect(acts('a.mjs', sample), form).toBe(true);
    }
  });

  test('starter-hollow-scripts/AC-4: the file is the first word after node that is no flag', () => {
    const commands: [string, string | undefined][] = [
      ['node a.mjs', 'a.mjs'],
      ['node --env-file=.env.local a.mjs', 'a.mjs'],
      ['node --env-file-if-exists=.env.local a.mjs --flag', 'a.mjs'],
      ['node src/a.ts', 'src/a.ts'],
      ['tsc -b', undefined],
      ['vite preview', undefined],
      ['scripts/a.sh db', undefined],
      ['node --max-old-space-size=4096 node_modules/x/bin/x.js .', undefined],
      ['node a.mjs && node b.mjs', undefined],
      ['node a.mjs & node b.mjs', undefined],
      ['node a.mjs || true', undefined],
      ['node a.mjs; node b.mjs', undefined],
      ['node a.mjs | tee log', undefined],
    ];

    for (const [command, file] of commands) expect(startedFile(command), command).toBe(file);
  });

  test('starter-hollow-scripts/AC-7: a hollow file is reported with script and path', () => {
    const files = new Map([['scripts/a.mjs', 'export function a() {}']]);

    expect(hollowScripts({ 'check:a': 'node scripts/a.mjs' }, (rel) => files.get(rel))).toStrictEqual([
      'check:a: scripts/a.mjs',
    ]);
  });

  test('starter-hollow-scripts/AC-8: a missing file is reported, an acting one is not', () => {
    const files = new Map([['scripts/b.mjs', 'main();']]);
    const scripts = { gone: 'node scripts/a.mjs', works: 'node scripts/b.mjs' };

    expect(hollowScripts(scripts, (rel) => files.get(rel))).toStrictEqual(['gone: scripts/a.mjs']);
  });
});
