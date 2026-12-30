import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { assemble, plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence.ts';
import {
  commitAll,
  CORE,
  createApp,
  dump,
  GENERATED_NEW,
  git,
  inputIds,
  NEW,
  OLD,
  ROOT,
  runShell,
  SCHEMA,
  SNAPSHOT,
  setRunnerOutput,
  tempDir,
  write,
  writeExec,
  type Generated,
} from '../support/schema-from-ci.ts';

// Spec kit-schema-from-ci: the shell scripts of the starter and what ships. The scripts run for real, with a simulated
// runner and docker; the lines of the job log are written here by hand from "What check:snapshot prints".

const DIFFERS =
  "✗ check:snapshot: generated files differ from the migrations → run pnpm db:generate and commit the result, except src/core/api/db/schema.ts: that file is the kit's. When it differs, a migration of this app changed a table of the kit: undo that with a new migration.";
const WITHOUT_DOCKER =
  '  Without docker: commit and push, open the PR, and when this check is red there run pnpm schema:from-ci. It takes the files from the log.';
const NO_DOCKER =
  '✗ db:generate: docker is not reachable here (the runner needs it). Start docker and run pnpm db:generate again. Without docker: commit and push the migration, open the PR, wait until check:snapshot is red and run pnpm schema:from-ci.';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface App {
  gen?: Generated;
  withoutIds?: boolean;
}

function app({ gen = GENERATED_NEW, withoutIds = false }: App = {}): string {
  const repo = tempDir('starter-schema-blocks-');
  dirs.push(repo);
  createApp(repo);
  setRunnerOutput(repo, 'gen', gen);
  if (withoutIds) rmSync(path.join(repo, 'db/ids.json'));
  commitAll_(repo);
  return repo;
}

/** Commits only when something changed. */
function commitAll_(repo: string): void {
  if (git(repo, 'status', '--porcelain').trim() !== '') commitAll(repo);
}

const check = (repo: string, env: Record<string, string> = {}) =>
  runShell({ repo, script: 'scripts/check-snapshot.sh', env });
const inCi = { GITHUB_ACTIONS: 'true' };

function block(file: string, content: string): string[] {
  const chunks =
    Buffer.from(content)
      .toString('base64')
      .match(/.{1,76}/g) ?? [];
  return [
    `>>> schema-from-ci begin ${file} sha256=${createHash('sha256').update(content).digest('hex')}`,
    ...chunks.map((chunk, index) => `schema-from-ci b64 ${file} ${String(index)} ${chunk}`),
    `<<< schema-from-ci end ${file}`,
  ];
}

const blocks = (files: Record<string, string>): string[] =>
  [SNAPSHOT, SCHEMA, CORE].flatMap((file) => block(file, files[file] ?? ''));

/** The output of a red run in CI, cut at the `stop-commands` line. */
function printed(stdout: string): { before: string[]; from: string[]; token: string } {
  const lines = stdout.split('\n');
  const start = lines.findIndex((line) => line.startsWith('::stop-commands::'));
  const token = lines[start]?.slice('::stop-commands::'.length) ?? '';
  return { before: lines.slice(0, Math.max(start, 0)), from: lines.slice(Math.max(start, 0)), token };
}

// Every line that only a block has.
const BLOCK_LINE = /schema-from-ci (begin |b64 |end |inputs )|::stop-commands::/;
const BLOCK_FORMS: [string, ...string[]] = [
  '>>> schema-from-ci begin db/schema.snapshot.sql sha256=0',
  'schema-from-ci b64 db/schema.snapshot.sql 0 AAAA',
  '<<< schema-from-ci end db/schema.snapshot.sql',
  'schema-from-ci inputs a b c d e',
  '::stop-commands::token',
];

describe('check-snapshot.sh of the starter', () => {
  const CHANGED: { name: string; gen: Generated; expected: Record<string, string> }[] = [
    { name: 'in the snapshot and schema.ts', gen: GENERATED_NEW, expected: NEW },
    {
      name: 'only in schema.ts',
      gen: { snapshot: dump('red'), schema: NEW[SCHEMA], core: OLD[CORE] },
      expected: { ...OLD, [SCHEMA]: NEW[SCHEMA] },
    },
    {
      name: 'only in the core schema',
      gen: { snapshot: dump('red'), schema: OLD[SCHEMA], core: 'export const other = 1;\n' },
      expected: { ...OLD, [CORE]: 'export const other = 1;\n' },
    },
  ];
  test.each(CHANGED)(
    'kit-schema-from-ci/AC-30: in CI with a difference $name the inputs and the three blocks are printed once, then the message',
    ({ gen, expected }) => {
      const repo = app({ gen });

      const result = check(repo, inCi);

      expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 1, stderr: '' });
      const { before, from, token } = printed(result.stdout);
      expect(token).not.toBe('');
      expect(from).toStrictEqual([
        `::stop-commands::${token}`,
        `schema-from-ci inputs ${inputIds(repo).join(' ')}`,
        ...blocks(expected),
        `::${token}::`,
        DIFFERS,
        WITHOUT_DOCKER,
        '',
      ]);
      expect(before.filter((line) => line.startsWith('--- '))).not.toStrictEqual([]);
      expect(before.filter((line) => /^(>>>|<<<)? ?schema-from-ci /.test(line))).toStrictEqual([]);
    },
  );

  test('kit-schema-from-ci/AC-30: when git cannot give the ids, the line with the inputs is left out', () => {
    const repo = app({ withoutIds: true });

    const result = check(repo, inCi);

    expect(result.status).toBe(1);
    const { from, token } = printed(result.stdout);
    expect(from).toStrictEqual([
      `::stop-commands::${token}`,
      ...blocks(NEW),
      `::${token}::`,
      DIFFERS,
      WITHOUT_DOCKER,
      '',
    ]);
  });

  test('kit-schema-from-ci/AC-31: outside CI the message and its second line are on stderr and there is no block', () => {
    const result = check(app());

    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({
      status: 1,
      stderr: `${DIFFERS}\n${WITHOUT_DOCKER}\n`,
    });
    expect(result.stdout).toContain('--- ');
    expectAbsent(result.stdout, BLOCK_LINE, { recognizes: BLOCK_FORMS });
  });

  const arrival = (repo: string): void => {
    write(repo, 'fixture/renames.txt', '20260101000000_init.sql 20260301000001_init.sql\n');
  };
  const NOTHING_TO_TAKE: {
    name: string;
    gen: Generated;
    env: Record<string, string>;
    spoil?: (repo: string) => void;
    status: number;
    says: string;
  }[] = [
    {
      name: 'green',
      gen: { snapshot: dump('red'), schema: OLD[SCHEMA], core: OLD[CORE] },
      env: {},
      status: 0,
      says: '✓ check:snapshot',
    },
    {
      name: 'the first build fails',
      gen: GENERATED_NEW,
      env: { STUB_FAILS: 'gen' },
      status: 1,
      says: 'the build in version order fails',
    },
    {
      name: 'the second build fails',
      gen: { snapshot: dump('red'), schema: OLD[SCHEMA], core: OLD[CORE] },
      env: { STUB_FAILS: 'gen-order' },
      spoil: arrival,
      status: 1,
      says: 'the build in order of arrival fails',
    },
    {
      name: 'only the order of arrival differs',
      gen: { snapshot: dump('red'), schema: OLD[SCHEMA], core: OLD[CORE] },
      env: {},
      spoil: arrival,
      status: 1,
      says: 'the schema differs from the one in version order',
    },
  ];
  test.each(NOTHING_TO_TAKE)(
    'kit-schema-from-ci/AC-32: in CI, $name prints no line of a block',
    ({ gen, env, spoil, status, says }) => {
      const repo = app({ gen });
      spoil?.(repo);

      const result = check(repo, { ...inCi, ...env });

      expect(result.status).toBe(status);
      expect(`${result.stdout}${result.stderr}`).toContain(says);
      expectAbsent(`${result.stdout}${result.stderr}`, BLOCK_LINE, { recognizes: BLOCK_FORMS });
    },
  );
});

describe('db-generate.sh of the starter', () => {
  test('kit-schema-from-ci/AC-33: without a docker that answers it names the route without docker', () => {
    const repo = app();
    writeExec(repo, 'bin/docker', '#!/bin/bash\necho "Cannot connect to the Docker daemon" >&2\nexit 1\n');

    const result = runShell({ repo, script: 'scripts/db-generate.sh', bin: path.join(repo, 'bin') });

    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 1, stderr: `${NO_DOCKER}\n` });
    expect(existsSync(path.join(repo, 'logs/runner-calls'))).toBe(false);
  });
});

/** Every module a source names: imports, re-exports, `import()` and `require()`; '<computed>' for one not written out. */
function modules(source: string): string[] {
  const found: string[] = [];
  const name = (node: ts.Node | undefined): string =>
    node !== undefined && ts.isStringLiteralLike(node) ? node.text : '<computed>';
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier !== undefined)
      found.push(name(node.moduleSpecifier));
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const loads =
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && ['require', 'createRequire'].includes(callee.text));
      if (loads) found.push(name(node.arguments[0]));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('x.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS));
  return found;
}

const SCRIPT = 'scripts/kit/schema-from-ci.mjs';
const docPaths = (text: string): string[] => [...new Set(text.match(/(?:\.claude|docs)\/[\w./-]*\.md/g) ?? [])];

describe('what ships', () => {
  let target = '';
  beforeAll(() => {
    if (!inTemplate(ROOT)) return;
    target = path.join(tempDir('starter-schema-assembly-'), 'out');
    assemble(target, { repo: ROOT, trial: true });
  });
  afterAll(() => {
    if (target !== '') rmSync(path.dirname(target), { recursive: true, force: true });
  });
  const read = (file: string): string =>
    existsSync(path.join(target, file)) ? readFileSync(path.join(target, file), 'utf8') : '';

  test('kit-schema-from-ci/AC-34: the script ships as a kit file, imports only node: and has its package script', () => {
    if (!inTemplate(ROOT)) return;
    const forms = "import a from 'x';\nexport * from 'y';\nawait import('z');\nrequire('w');\nawait import(v);";
    expect(modules(forms)).toStrictEqual(['x', 'y', 'z', 'w', '<computed>']);

    expect(existsSync(path.join(target, SCRIPT))).toBe(true);
    expect(plan(ROOT).classes.get(SCRIPT)).toBe('kit');
    const imported = modules(read(SCRIPT));
    expect(imported).toContain('node:child_process');
    expect(imported.filter((name) => !name.startsWith('node:'))).toStrictEqual([]);
    const pkg = z.looseObject({ scripts: z.record(z.string(), z.string()) }).parse(JSON.parse(read('package.json')));
    expect(pkg.scripts['schema:from-ci']).toBe('node scripts/kit/schema-from-ci.mjs');
  });

  // What each of the three must say, so that the absence below is measured on the text that has the new route.
  test.each([
    { file: SCRIPT, holds: ['docs/golden-path.md', '.claude/repo.md'] },
    { file: 'scripts/check-snapshot.sh', holds: [SCRIPT] },
    { file: 'scripts/db-generate.sh', holds: [SCRIPT] },
  ])('kit-schema-from-ci/AC-35: $file names no kit-only route and no doc that does not ship', ({ file, holds }) => {
    if (!inTemplate(ROOT)) return;
    expect(docPaths('see docs/a-b.md, "x" (.claude/repo.md) and docs/x/y.md.')).toStrictEqual([
      'docs/a-b.md',
      '.claude/repo.md',
      'docs/x/y.md',
    ]);
    const text = read(file);

    for (const needle of holds) expect(text).toContain(needle);
    for (const name of ['BramLambertJansen/template', 'snapshot-van-ci', 'snapshot-from-ci', 'pr:snapshot'])
      expect(text).not.toContain(name);
    expect(docPaths(text).filter((doc) => !existsSync(path.join(target, doc)))).toStrictEqual([]);
  });
});

test('in CI, a failing schema generator prints no line of a block', () => {
  const repo = app();
  writeExec(
    repo,
    'scripts/runner.sh',
    `#!/bin/bash
set -euo pipefail
mkdir -p .runner-output/gen
cp fixture/gen/schema.snapshot.sql .runner-output/gen/schema.snapshot.sql
printf '%s\n' 'Columns without a branded ID: public.notes.id' > .runner-output/gen/schema-error.txt
exit 1
`,
  );

  const result = check(repo, inCi);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('  | Columns without a branded ID: public.notes.id');
  expectAbsent(`${result.stdout}${result.stderr}`, BLOCK_LINE, { recognizes: BLOCK_FORMS });
});
