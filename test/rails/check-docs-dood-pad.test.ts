import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// Lesson #738, ADR 0104: a spec with at least one built AC (a test file names the full id) names no repo path that does
// not exist, unless `(vervallen)`, `(nieuw)` or `(voorbeeld)` follows it directly or it is in the list item of an own
// AC that is not built (key `docs:<spec>:dood-pad:<pad>`, per path, so that the ratchet keeps existing hits in the
// baseline and turns a new one red). Each fixture therefore has `demo/AC-9` as a built AC (with a test that names it),
// unless the case asks for something else.
const SPEC = 'docs/template/specs/demo.md';
const BUILT_AC = '- **demo/AC-9** — Given something, then this.';

function spec(status: string, lines: string[], withBuiltAc = true): string {
  const ac = withBuiltAc ? [BUILT_AC, ''] : [];
  return ['---', `status: ${status}`, 'namespace: demo', '---', '', '# Demo', '', ...ac, ...lines, ''].join('\n');
}

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-dood-pad-'));
  const all = { 'package.json': JSON.stringify({ scripts: {} }), 'scripts/kit/bestaat.mjs': '', ...files };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

/** `gebouwd`: the AC ids that a test file names; by default only `AC-9`. */
async function deadPath(text: string, file = SPEC, built: string[] = ['AC-9']): Promise<string[]> {
  const test = built.map((ac) => `test('demo/${ac}: does something', () => {});\n`).join('');
  const violations = await docsViolations(repo({ [file]: text, 'test/demo.test.ts': test }));
  return violations.map(({ key }) => key).filter((key) => key.includes(':dood-pad:'));
}

test('a spec with a built AC and a path that does not exist: violation with the path in the key', async () => {
  expect(await deadPath(spec('goedgekeurd', ['See `scripts/kit/weg.mjs`.']))).toStrictEqual([
    `docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`,
  ]);
});

test('each dead path its own key, each path once', async () => {
  const text = spec('goedgekeurd', [
    '`scripts/kit/weg.mjs` and `test/weg.test.ts`.',
    'Once more `scripts/kit/weg.mjs`.',
  ]);
  expect(await deadPath(text)).toStrictEqual([
    `docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`,
    `docs:${SPEC}:dood-pad:test/weg.test.ts`,
  ]);
});

test('also in docs/specs/ (app specs)', async () => {
  const file = 'docs/specs/demo.md';
  expect(await deadPath(spec('goedgekeurd', ['`src/api/weg.ts`']), file)).toStrictEqual([
    `docs:${file}:dood-pad:src/api/weg.ts`,
  ]);
});

test('an existing path, also with a line number or line range: no violation', async () => {
  const text = spec('goedgekeurd', [
    '`scripts/kit/bestaat.mjs`, `scripts/kit/bestaat.mjs:12` and `scripts/kit/bestaat.mjs:3-9`.',
  ]);
  expect(await deadPath(text)).toStrictEqual([]);
});

test('the optional app file .claude/gates.app.json is no dead path, even when it is missing', async () => {
  // It exists only in an app with its own path rows (spec app-padtabel), never in the template.
  const text = spec('goedgekeurd', ['Own rows in `.claude/gates.app.json`; dead is `.claude/weg.json`.']);
  expect(await deadPath(text)).toStrictEqual([`docs:${SPEC}:dood-pad:.claude/weg.json`]);
});

test('a dead path with a line number: the key names the path without the line number', async () => {
  expect(await deadPath(spec('goedgekeurd', ['`scripts/kit/weg.mjs:40`']))).toStrictEqual([
    `docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`,
  ]);
});

test.each(['(vervallen)', '(nieuw)', '(voorbeeld)'])('directly followed by %s: no violation', async (marking) => {
  expect(await deadPath(spec('goedgekeurd', [`See \`scripts/kit/weg.mjs\` ${marking}.`]))).toStrictEqual([]);
});

// ADR 0104: an own AC without a test is not built; its list item (also continuation lines and sub-bullets) may name a
// new path, without a marker. As soon as a test names the AC, the item counts again. The next AC item counts
// separately.
test('the list item of an own AC without a test may name a new path, also on a continuation line', async () => {
  const text = spec('goedgekeurd', [
    '## Acceptatiecriteria',
    '',
    '- **demo/AC-2** — `scripts/kit/nieuw.mjs` gives exit 1 on an error and',
    '  `test/scripts/nieuw.test.ts` proves it.',
    '- **demo/AC-1** — `scripts/kit/weg.mjs` exists.',
  ]);
  expect(await deadPath(text, SPEC, ['AC-9', 'AC-1'])).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`]);
});

test('the list item of an AC without a test may name a new path in a sub-bullet; the next built AC item counts again', async () => {
  const text = spec('goedgekeurd', [
    '## Acceptatiecriteria',
    '',
    '- **demo/AC-2** — The check reports:',
    '  - `scripts/kit/nieuw.mjs` gives exit 1;',
    '  - `test/scripts/nieuw.test.ts` proves it.',
    '- **demo/AC-1** — `scripts/kit/weg.mjs` exists.',
  ]);
  expect(await deadPath(text, SPEC, ['AC-9', 'AC-1'])).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`]);
});

test('the same path in an AC that is built is dead', async () => {
  const text = spec('goedgekeurd', ['- **demo/AC-2** — `scripts/kit/nieuw.mjs` gives exit 1.']);
  expect(await deadPath(text, SPEC, ['AC-9', 'AC-2'])).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/nieuw.mjs`]);
});

test('a marker that does not follow directly does not count', async () => {
  expect(await deadPath(spec('goedgekeurd', ['`scripts/kit/weg.mjs` is (vervallen).']))).toStrictEqual([
    `docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`,
  ]);
});

// Only a `goedgekeurde` spec with a built AC is tested; `voorstel` and `vervallen` are not, not even with a test.
test.each(['voorstel', 'vervallen'])('status %s with a built AC: no violation', async (status) => {
  expect(await deadPath(spec(status, ['`scripts/kit/weg.mjs`']))).toStrictEqual([]);
});

test('goedgekeurd without any built AC (nobody names an id): no violation', async () => {
  expect(await deadPath(spec('goedgekeurd', ['`scripts/kit/weg.mjs`']), SPEC, [])).toStrictEqual([]);
});

test('goedgekeurd without AC lines: no violation', async () => {
  expect(await deadPath(spec('goedgekeurd', ['`scripts/kit/weg.mjs`'], false), SPEC, [])).toStrictEqual([]);
});

test('an old status: gebouwd reads as goedgekeurd: with a built AC the check applies, without one not', async () => {
  const text = spec('gebouwd', ['`scripts/kit/weg.mjs`']);
  expect(await deadPath(text)).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`]);
  expect(await deadPath(text, SPEC, [])).toStrictEqual([]);
});

test.each([
  ['a branch name', '`feat/iets`'],
  ['a ref', '`origin/main`'],
  ['a bare file name', '`weg.mjs`'],
  ['a directory without an extension', '`src/web/ui/weg/`'],
  ['a glob', '`src/**/*.ts`'],
  ['a placeholder', '`src/api/routes/<naam>.ts`'],
  ['a path outside the code directories', '`docs/specs/archief/weg.md`'],
  ['an AC reference', '`samenhang-checks-rollen/AC-1`'],
])('%s is no repo path: no violation', async (_name, token) => {
  expect(await deadPath(spec('goedgekeurd', [`See ${token}.`]))).toStrictEqual([]);
});

test.each(['src/', 'scripts/', 'rails/', 'test/', 'e2e/', 'db/', 'deploy/', '.claude/', '.github/'])(
  'a dead path under %s counts',
  async (map) => {
    expect(await deadPath(spec('goedgekeurd', [`\`${map}weg.ts\``]))).toStrictEqual([
      `docs:${SPEC}:dood-pad:${map}weg.ts`,
    ]);
  },
);

test('a template file with an underscore is not checked', async () => {
  expect(await deadPath(spec('goedgekeurd', ['`scripts/kit/weg.mjs`']), 'docs/specs/_demo.md')).toStrictEqual([]);
});
