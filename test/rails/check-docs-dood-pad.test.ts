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
const GEBOUWD_AC = '- **demo/AC-9** — Gegeven iets, dan dit.';

function spec(status: string, regels: string[], metGebouwdAc = true): string {
  const ac = metGebouwdAc ? [GEBOUWD_AC, ''] : [];
  return ['---', `status: ${status}`, 'namespace: demo', '---', '', '# Demo', '', ...ac, ...regels, ''].join('\n');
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
async function doodPad(tekst: string, bestand = SPEC, gebouwd: string[] = ['AC-9']): Promise<string[]> {
  const test = gebouwd.map((ac) => `test('demo/${ac}: doet iets', () => {});\n`).join('');
  const violations = await docsViolations(repo({ [bestand]: tekst, 'test/demo.test.ts': test }));
  return violations.map(({ key }) => key).filter((key) => key.includes(':dood-pad:'));
}

test('een spec met een gebouwd AC en een pad dat niet bestaat: overtreding met het pad in de sleutel', async () => {
  expect(await doodPad(spec('goedgekeurd', ['Zie `scripts/kit/weg.mjs`.']))).toStrictEqual([
    `docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`,
  ]);
});

test('elk dood pad een eigen sleutel, elk pad één keer', async () => {
  const tekst = spec('goedgekeurd', [
    '`scripts/kit/weg.mjs` en `test/weg.test.ts`.',
    'Nog eens `scripts/kit/weg.mjs`.',
  ]);
  expect(await doodPad(tekst)).toStrictEqual([
    `docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`,
    `docs:${SPEC}:dood-pad:test/weg.test.ts`,
  ]);
});

test('ook in docs/specs/ (app-specs)', async () => {
  const bestand = 'docs/specs/demo.md';
  expect(await doodPad(spec('goedgekeurd', ['`src/api/weg.ts`']), bestand)).toStrictEqual([
    `docs:${bestand}:dood-pad:src/api/weg.ts`,
  ]);
});

test('een bestaand pad, ook met regelnummer of regelbereik: geen overtreding', async () => {
  const tekst = spec('goedgekeurd', [
    '`scripts/kit/bestaat.mjs`, `scripts/kit/bestaat.mjs:12` en `scripts/kit/bestaat.mjs:3-9`.',
  ]);
  expect(await doodPad(tekst)).toStrictEqual([]);
});

test('het optionele app-bestand .claude/gates.app.json is geen dood pad, ook als het ontbreekt', async () => {
  // It exists only in an app with its own path rows (spec app-padtabel), never in the template.
  const tekst = spec('goedgekeurd', ['Eigen rijen in `.claude/gates.app.json`; dood is `.claude/weg.json`.']);
  expect(await doodPad(tekst)).toStrictEqual([`docs:${SPEC}:dood-pad:.claude/weg.json`]);
});

test('een dood pad met regelnummer: de sleutel noemt het pad zonder regelnummer', async () => {
  expect(await doodPad(spec('goedgekeurd', ['`scripts/kit/weg.mjs:40`']))).toStrictEqual([
    `docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`,
  ]);
});

test.each(['(vervallen)', '(nieuw)', '(voorbeeld)'])('direct gevolgd door %s: geen overtreding', async (markering) => {
  expect(await doodPad(spec('goedgekeurd', [`Zie \`scripts/kit/weg.mjs\` ${markering}.`]))).toStrictEqual([]);
});

// ADR 0104: an own AC without a test is not built; its list item (also continuation lines and sub-bullets) may name a
// new path, without a marker. As soon as a test names the AC, the item counts again. The next AC item counts
// separately.
test('het lijstitem van een eigen AC zonder test mag een nieuw pad noemen, ook op een vervolgregel', async () => {
  const tekst = spec('goedgekeurd', [
    '## Acceptatiecriteria',
    '',
    '- **demo/AC-2** — `scripts/kit/nieuw.mjs` geeft exit 1 bij een fout en',
    '  `test/scripts/nieuw.test.ts` bewijst het.',
    '- **demo/AC-1** — `scripts/kit/weg.mjs` bestaat.',
  ]);
  expect(await doodPad(tekst, SPEC, ['AC-9', 'AC-1'])).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`]);
});

test('het lijstitem van een AC zonder test mag een nieuw pad noemen in een sub-bullet; het volgende gebouwde AC-item telt weer', async () => {
  const tekst = spec('goedgekeurd', [
    '## Acceptatiecriteria',
    '',
    '- **demo/AC-2** — De check meldt:',
    '  - `scripts/kit/nieuw.mjs` geeft exit 1;',
    '  - `test/scripts/nieuw.test.ts` bewijst het.',
    '- **demo/AC-1** — `scripts/kit/weg.mjs` bestaat.',
  ]);
  expect(await doodPad(tekst, SPEC, ['AC-9', 'AC-1'])).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`]);
});

test('hetzelfde pad in een AC dat wel gebouwd is, is dood', async () => {
  const tekst = spec('goedgekeurd', ['- **demo/AC-2** — `scripts/kit/nieuw.mjs` geeft exit 1.']);
  expect(await doodPad(tekst, SPEC, ['AC-9', 'AC-2'])).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/nieuw.mjs`]);
});

test('een markering die niet direct volgt, telt niet', async () => {
  expect(await doodPad(spec('goedgekeurd', ['`scripts/kit/weg.mjs` is (vervallen).']))).toStrictEqual([
    `docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`,
  ]);
});

// Only a `goedgekeurde` spec with a built AC is tested; `voorstel` and `vervallen` are not, not even with a test.
test.each(['voorstel', 'vervallen'])('status %s met een gebouwd AC: geen overtreding', async (status) => {
  expect(await doodPad(spec(status, ['`scripts/kit/weg.mjs`']))).toStrictEqual([]);
});

test('goedgekeurd zonder enig gebouwd AC (niemand noemt een id): geen overtreding', async () => {
  expect(await doodPad(spec('goedgekeurd', ['`scripts/kit/weg.mjs`']), SPEC, [])).toStrictEqual([]);
});

test('goedgekeurd zonder AC-regels: geen overtreding', async () => {
  expect(await doodPad(spec('goedgekeurd', ['`scripts/kit/weg.mjs`'], false), SPEC, [])).toStrictEqual([]);
});

test('een oude status: gebouwd leest als goedgekeurd: met een gebouwd AC geldt de check, zonder niet', async () => {
  const tekst = spec('gebouwd', ['`scripts/kit/weg.mjs`']);
  expect(await doodPad(tekst)).toStrictEqual([`docs:${SPEC}:dood-pad:scripts/kit/weg.mjs`]);
  expect(await doodPad(tekst, SPEC, [])).toStrictEqual([]);
});

test.each([
  ['een branchnaam', '`feat/iets`'],
  ['een ref', '`origin/main`'],
  ['een kale bestandsnaam', '`weg.mjs`'],
  ['een map zonder extensie', '`src/web/ui/weg/`'],
  ['een glob', '`src/**/*.ts`'],
  ['een placeholder', '`src/api/routes/<naam>.ts`'],
  ['een pad buiten de codemappen', '`docs/specs/archief/weg.md`'],
  ['een AC-verwijzing', '`samenhang-checks-rollen/AC-1`'],
])('%s is geen repopad: geen overtreding', async (_naam, token) => {
  expect(await doodPad(spec('goedgekeurd', [`Zie ${token}.`]))).toStrictEqual([]);
});

test.each(['src/', 'scripts/', 'rails/', 'test/', 'e2e/', 'db/', 'deploy/', '.claude/', '.github/'])(
  'een dood pad onder %s telt',
  async (map) => {
    expect(await doodPad(spec('goedgekeurd', [`\`${map}weg.ts\``]))).toStrictEqual([
      `docs:${SPEC}:dood-pad:${map}weg.ts`,
    ]);
  },
);

test('een sjabloonbestand met underscore wordt niet getoetst', async () => {
  expect(await doodPad(spec('goedgekeurd', ['`scripts/kit/weg.mjs`']), 'docs/specs/_demo.md')).toStrictEqual([]);
});
