import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { applyIt, plan as resourcePlan, write } from '../../scripts/kit/new-resource.mjs';
import { assemble, classRules, globToRegExp } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// kit-app-parts/AC-19: a new resource in an app touches no file that a kit update replaces.

const REPO = path.join(import.meta.dirname, '../..');
// The generator prints these for the tester: the app part of the security suite.
const SECURITY_FILES = ['test/security/app/oracle.ts', 'test/security/app/resources.ts'];

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const rules = classRules(JSON.parse(readFileSync(path.join(REPO, '.kit/starter.json'), 'utf8')));

function classOf(file: string): string | undefined {
  const matches = (glob: string) => globToRegExp(glob).test(file);
  return rules.patterns.find(({ glob, except }) => matches(glob) && !except.some(matches))?.cls;
}

const isKit = (file: string) => ['kit', 'merged'].includes(classOf(file) ?? '');

function hashes(root: string): Map<string, string> {
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) =>
    statSync(path.join(root, file)).isFile(),
  );
  return new Map(
    files.map((file) => [
      file,
      createHash('sha256')
        .update(readFileSync(path.join(root, file)))
        .digest('hex'),
    ]),
  );
}

describe('pnpm new:resource in an assembled starter', () => {
  test('kit-app-parts/AC-19: changes no file of class kit or merged, its changes to existing tests included', async () => {
    if (!inTemplate(REPO)) return;

    const root = mkdtempSync(path.join(tmpdir(), 'starter-generator-'));
    dirs.push(root);
    assemble(root, { trial: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    writeFileSync(path.join(root, 'docs/specs/invoices.md'), '---\nstatus: approved\nnamespace: invoices\n---\n');
    const before = hashes(root);

    const planned = await resourcePlan(root, 'invoices', { roles: ['user'] });
    await write(root, planned);
    for (const change of [...planned.gates, ...planned.declaration]) {
      const file = path.join(root, change.filePath);
      writeFileSync(file, applyIt(readFileSync(file, 'utf8'), change));
    }

    const after = hashes(root);
    const changed = [...before].filter(([file, hash]) => after.get(file) !== hash).map(([file]) => file);
    const added = [...after.keys()].filter((file) => !before.has(file));
    expect(changed).toContain('src/shared/permissions.ts');
    expect(changed).toContain('src/shared/permissions.test.ts');
    expect(changed.filter(isKit)).toStrictEqual([]);
    // The migration of the app is a new file under the kit pattern db/migrations/**; it replaces no kit file.
    expect(added.filter((file) => isKit(file) && !file.startsWith('db/migrations/'))).toStrictEqual([]);
    expect([...new Set(planned.declaration.map((change) => change.filePath))].sort()).toStrictEqual(SECURITY_FILES);
  });
});

// kit-app-parts/AC-35: the security rows of a new resource go to the app part, so AC-19 needs no exception.
const APP_SECURITY_FILES = ['test/security/app/oracle.ts', 'test/security/app/resources.ts'];

describe('pnpm new:resource and the security suite in an assembled starter', () => {
  test('kit-app-parts/AC-35: the printed security changes are only in the app part and touch no kit file', async () => {
    if (!inTemplate(REPO)) return;

    const root = mkdtempSync(path.join(tmpdir(), 'starter-generator-'));
    dirs.push(root);
    assemble(root, { trial: true });
    mkdirSync(path.join(root, 'docs/specs'), { recursive: true });
    writeFileSync(path.join(root, 'docs/specs/invoices.md'), '---\nstatus: approved\nnamespace: invoices\n---\n');
    const before = hashes(root);

    const planned = await resourcePlan(root, 'invoices', { roles: ['user'] });
    expect([...new Set(planned.declaration.map((change) => change.filePath))].sort()).toStrictEqual(APP_SECURITY_FILES);
    await write(root, planned);
    for (const change of [...planned.gates, ...planned.declaration]) {
      const file = path.join(root, change.filePath);
      writeFileSync(file, applyIt(readFileSync(file, 'utf8'), change));
    }

    const after = hashes(root);
    const changed = [...before].filter(([file, hash]) => after.get(file) !== hash).map(([file]) => file);
    expect(changed).toEqual(expect.arrayContaining(APP_SECURITY_FILES));
    expect(changed.filter(isKit)).toStrictEqual([]);
  });
});
