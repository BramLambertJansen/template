import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { APP_STUB, AppInitError, planAppInit } from '../../scripts/kit/app-init.mjs';
import { codeownersTekst } from '../../scripts/kit/codeowners.mjs';

// pnpm app:init (roadmap part 6): fixed template input, also after the checkout itself has already become an app.
const ROOT = path.join(import.meta.dirname, '../..');
const FILES: Readonly<Record<string, string>> = {
  'package.json': '{\n  "name": "app-template",\n  "type": "module"\n}\n',
  'README.md':
    '# App-template\n\nFundering voor apps.\n\n## Nieuwe app starten\n\nSetup.\n\n## Lokaal draaien\n\nStart.\n',
  'CHANGELOG.md': '# Changelog\n\n## [Unreleased]\n\n- Template.\n\n## [0.1.0]\n\n- Basis.\n',
  // CHANGED (spec app-agentregels, R-TEST-02): the template delivers `docs/app.md` as a stub and `app:init` rewrites it.
  'docs/app.md': APP_STUB,
  'src/shared/app.ts': "export const APP_NAME = 'App-template';\n",
  'src/web/index.html': '<!doctype html><html lang="nl"><head><title>App-template</title></head></html>\n',
  '.github/CODEOWNERS': '/AGENTS.md                @bramlambertjansen\n',
};
// CHANGED (spec template-repo, AC-9): `app:init` reads `template.repository` from gates.json and stops without it; every
// fixture has it, on a line of its own that does not border the onderhoud line.
const TEMPLATE_REGEL = '"template": { "repository": "BramLambertJansen/template" }';
const ALLEEN_TEMPLATE = `{\n  ${TEMPLATE_REGEL}\n}\n`;
const TEMPLATE_GATES = `{\n  "onderhoud": { "repository": "BramLambertJansen/template" },\n  "altijdVragen": [],\n  ${TEMPLATE_REGEL}\n}\n`;
// New (templateregime, ADR 0089 point 3): gates.json with path table and `goedkeurders`, the input of `--owner`.
const GATES_MET_PADEN = `{\n  "paden": {\n    "AGENTS.md": { "besluit": "eigenaar" },\n    "src/**": { "besluit": "agent" }\n  },\n  ${TEMPLATE_REGEL},\n  "goedkeurders": ["bramlambertjansen"]\n}\n`;
const dirs: string[] = [];

function copyMetPaden(gates = GATES_MET_PADEN): string {
  return copy(gates);
}

// `gates` is the text of .claude/gates.json of the copy; `null` leaves the file out.
function copy(gates: string | null = ALLEEN_TEMPLATE): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'app-init-'));
  dirs.push(dir);
  for (const [file, content] of Object.entries(FILES)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  if (gates !== null) {
    mkdirSync(path.join(dir, '.claude'), { recursive: true });
    writeFileSync(path.join(dir, '.claude/gates.json'), gates);
  }
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const options = { slug: 'urenregistratie', name: 'Urenregistratie', sha: 'abc1234' };

test('the initialization tests keep passing in a renamed app', () => {
  const dir = copy();
  for (const change of planAppInit(dir, options)) writeFileSync(path.join(dir, change.pad), change.inhoud);
  // CHANGED (templateregime, ADR 0089 point 3): app-init imports codeowners.mjs and padtabel.mjs; they go along in the copy.
  const bestanden = [
    'scripts/kit/app-init.mjs',
    'scripts/kit/codeowners.mjs',
    'rails/hooks/lib/padtabel.mjs',
    // CHANGED (english-conversion-expand/AC-26): app-init imports bilingual.mjs, which reads the README headings in English too.
    'rails/hooks/lib/bilingual.mjs',
    'src/core/shared/template-version.ts',
    'test/scripts/app-init.test.ts',
  ];
  for (const file of bestanden) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    cpSync(path.join(ROOT, file), path.join(dir, file));
  }
  writeFileSync(path.join(dir, 'vitest.config.mjs'), 'export default { test: { maxWorkers: 1 } };\n');
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  const result = spawnSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules/vitest/vitest.mjs'),
      'run',
      'test/scripts/app-init.test.ts',
      '--config',
      'vitest.config.mjs',
      '--testNamePattern',
      '^planAppInit',
    ],
    { cwd: dir, encoding: 'utf8' },
  );
  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
});

function changed(plan: { pad: string; inhoud: string }[], file: string): string {
  const found = plan.find((change) => change.pad === file);
  if (found === undefined) throw new Error(`${file} not in the plan`);
  return found.inhoud;
}

describe('planAppInit', () => {
  test('renames package.json, README, CHANGELOG, app name and page title', () => {
    const plan = planAppInit(copy(), options);
    expect(plan.map((change) => change.pad)).toEqual([
      'package.json',
      'README.md',
      'CHANGELOG.md',
      'docs/app.md',
      'src/shared/app.ts',
      'src/web/index.html',
    ]);
    expect(JSON.parse(changed(plan, 'package.json'))).toMatchObject({ name: 'urenregistratie' });
    const readme = changed(plan, 'README.md');
    expect(readme.split('\n').slice(0, 3)).toEqual([
      '# Urenregistratie',
      '',
      // CHANGED (english-conversion-docs/AC-24): app:init writes the English origin sentence; was 'Gebouwd op […]'.
      'Built on [BramLambertJansen/template](https://github.com/BramLambertJansen/template).',
    ]);
    expect(readme).not.toContain('## Nieuwe app starten');
    expect(readme).toContain('## Lokaal draaien');
    expect(changed(plan, 'CHANGELOG.md')).toMatch(
      /^# Changelog\n\n## \[Unreleased\]\n\n- Started from template v\d+\.\d+\.\d+ \(abc1234\)\.\n$/,
    );
    expect(changed(plan, 'src/shared/app.ts')).toContain("export const APP_NAME = 'Urenregistratie';");
    expect(changed(plan, 'src/web/index.html')).toContain('<title>Urenregistratie</title>');
  });

  test('writes nothing: only a plan', () => {
    const dir = copy();
    planAppInit(dir, options);
    expect(readFileSync(path.join(dir, 'package.json'), 'utf8')).toContain('"name": "app-template"');
  });

  test('removes the maintenance mode from .claude/gates.json: it belongs to the template repo (ADR 0045 point 8)', () => {
    const dir = copy(TEMPLATE_GATES);
    const gates: unknown = JSON.parse(changed(planAppInit(dir, options), '.claude/gates.json'));
    expect(typeof gates === 'object' && gates !== null && 'onderhoud' in gates).toBe(false);
    expect(typeof gates === 'object' && gates !== null && 'altijdVragen' in gates).toBe(true);
  });

  test('refuses loudly when the maintenance line in .claude/gates.json can no longer be found', () => {
    const dir = copy(TEMPLATE_GATES.replace('"onderhoud": {', '"onderhoud":{'));
    expect(() => planAppInit(dir, options)).toThrow(/maintenance line/);
  });

  // CHANGED (templateregime, ADR 0089 point 3): the handle goes into `goedkeurders` in gates.json and CODEOWNERS is
  // generated from the path table; formerly a text replacement in a CODEOWNERS fixture without gates.json.
  test('--owner may also be a team', () => {
    const plan = planAppInit(copyMetPaden(), { ...options, owner: 'acme/beheer' });
    const gates = changed(plan, '.claude/gates.json');
    expect(JSON.parse(gates)).toMatchObject({ goedkeurders: ['acme/beheer'] });
    expect(changed(plan, '.github/CODEOWNERS')).toBe(codeownersTekst(JSON.parse(gates), 'acme/beheer'));
  });

  test('a README that starts differently is refused instead of blindly overwritten', () => {
    const dir = copy();
    writeFileSync(path.join(dir, 'README.md'), '# App-template\n[![badge](x)](y)\nFundering\n');
    expect(() => planAppInit(dir, options)).toThrow(/README\.md: does not start with/);
  });

  // CHANGED (templateregime, ADR 0089 point 3): CODEOWNERS is no longer an input; "fout in plaats van stil niets" now
  // applies to a gates.json without `goedkeurders` (the message CODEOWNERS: @bramlambertjansen niet gevonden no longer
  // exists).
  test('--owner without goedkeurders in gates.json: error instead of silently nothing', () => {
    const dir = copyMetPaden(GATES_MET_PADEN.replace('"goedkeurders"', '"beslissers"'));
    expect(() => planAppInit(dir, { ...options, owner: 'acme' })).toThrow(/no approvers key found/);
  });

  // New (templateregime, ADR 0089 point 3): the two other refusals of --owner.
  // CHANGED (spec template-repo, AC-9): without gates.json app:init now already stops when reading `template.repository`;
  // the message still names that the file is missing.
  test('--owner without .claude/gates.json: error, no CODEOWNERS out of nothing', () => {
    expect(() => planAppInit(copy(null), { ...options, owner: 'acme' })).toThrow(/gates\.json is missing/);
  });

  test('--owner without a path table in gates.json: error, CODEOWNERS cannot be derived', () => {
    const oud = `{\n  "goedkeurders": ["bramlambertjansen"],\n  ${TEMPLATE_REGEL},\n  "altijdVragen": []\n}\n`;
    expect(() => planAppInit(copyMetPaden(oud), { ...options, owner: 'acme' })).toThrow(/cannot be derived/);
  });

  // CHANGED (templateregime, ADR 0089 point 3): formerly the handle was replaced in the existing CODEOWNERS line; now the
  // handle is in `goedkeurders` and CODEOWNERS is the derivation (`* @<handle>` and every path with a decision other than
  // agent).
  test('--owner generates CODEOWNERS from the path table for that handle', () => {
    const plan = planAppInit(copyMetPaden(), { ...options, owner: 'acme-team' });
    const codeowners = changed(plan, '.github/CODEOWNERS');
    expect(codeowners).toBe(codeownersTekst(JSON.parse(changed(plan, '.claude/gates.json')), 'acme-team'));
    expect(codeowners).toContain('@acme-team');
    expect(codeowners).not.toContain('@bramlambertjansen');
  });

  test('a name with a quote does not break app.ts', () => {
    const plan = planAppInit(copy(), { ...options, name: "Jan's Uren" });
    expect(changed(plan, 'src/shared/app.ts')).toContain("export const APP_NAME = 'Jan\\'s Uren';");
  });

  test.each([
    ['slug with capitals', { slug: 'Uren' }],
    ['slug with a space', { slug: 'uren registratie' }],
    ['empty name', { name: ' ' }],
    ['name with <', { name: '<b>Uren</b>' }],
    ['no git hash', { sha: 'main' }],
    ['invalid owner', { owner: 'a b' }],
    ['name with backslash', { name: 'Uren\\' }],
  ])('refuses: %s', (_case, override) => {
    expect(() => planAppInit(copy(), { ...options, ...override })).toThrow(AppInitError);
  });

  test('runs only once: a renamed app refuses', () => {
    const dir = copy();
    writeFileSync(path.join(dir, 'package.json'), changed(planAppInit(dir, options), 'package.json'));
    expect(() => planAppInit(dir, options)).toThrow(/only once/);
  });
});
import { spawnSync } from 'node:child_process';
