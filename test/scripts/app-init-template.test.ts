import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { planAppInit } from '../../scripts/kit/app-init.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

const root = path.join(import.meta.dirname, '../..');
const files = [
  'package.json',
  'README.md',
  'CHANGELOG.md',
  // CHANGED (spec app-agentregels, R-TEST-02): `app:init` rewrites the stub `docs/app.md`.
  'docs/app.md',
  'src/shared/app.ts',
  'src/web/index.html',
  '.github/CODEOWNERS',
  '.claude/gates.json',
];
const dirs: string[] = [];
const options = { slug: 'compatibility-app', name: 'Compatibiliteitsapp', owner: 'example/beheer', sha: 'abc1234' };
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, args: string[]) {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd,
    encoding: 'utf8',
  }).trim();
}

function templateInputs(cwd: string): Record<string, string> {
  const local = Object.fromEntries(files.map((file) => [file, readFileSync(path.join(cwd, file), 'utf8')]));
  if (!local['CHANGELOG.md']?.includes('- Gestart vanaf template ')) return local;
  // After app:init the real template input stays in the linked Git history, also in CI (fetch-depth: 0).
  // CHANGED (spec template-repo, R-TEST-02): every commit, not only those that changed package.json; otherwise the input
  // is the template from before a later change to gates.json (such as template.repository) and app:init fails on
  // outdated input.
  const commits = git(cwd, ['log', 'HEAD', '--format=%H']).split('\n');
  for (const sha of commits) {
    const pkg = git(cwd, ['show', `${sha}:package.json`]);
    if (!pkg.includes('"name": "app-template"')) continue;
    return Object.fromEntries(files.map((file) => [file, git(cwd, ['show', `${sha}:${file}`]) + '\n']));
  }
  throw new Error('Geen template-invoer gevonden: haal de volledige gekoppelde Git-geschiedenis op');
}

function copy(inputs = templateInputs(root)) {
  const dir = mkdtempSync(path.join(tmpdir(), 'app-init-template-'));
  dirs.push(dir);
  for (const [file, text] of Object.entries(inputs)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), text);
  }
  return dir;
}

function initialize(dir: string) {
  const plan = planAppInit(dir, options);
  for (const change of plan) writeFileSync(path.join(dir, change.pad), change.inhoud);
  return plan;
}

test('app:init verwerkt alle actuele templatebestanden en bewaart de overige configuratie', () => {
  const inputs = templateInputs(root);
  const dir = copy(inputs);
  const plan = initialize(dir);
  expect(plan.map(({ pad }) => pad).toSorted()).toStrictEqual(files.toSorted());
  expect(readFileSync(path.join(dir, 'package.json'), 'utf8')).toBe(
    inputs['package.json']?.replace('"name": "app-template"', '"name": "compatibility-app"'),
  );
  expect(readFileSync(path.join(dir, 'README.md'), 'utf8')).toContain('# Compatibiliteitsapp');
  expect(readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8')).toMatch(
    /- Gestart vanaf template v\d+\.\d+\.\d+ \(abc1234\)\./,
  );
  const owners = readFileSync(path.join(dir, '.github/CODEOWNERS'), 'utf8');
  expect(owners).not.toContain('@bramlambertjansen');
  expect(owners).toContain('@example/beheer');
  const gates: unknown = JSON.parse(readFileSync(path.join(dir, '.claude/gates.json'), 'utf8'));
  expect(gates).not.toHaveProperty('onderhoud');
  // In the app copy of check:new-resource the input comes from the last template commit that changed package.json; it
  // may still have the old form (ADR 0079 point 5: both forms stay readable). app:init keeps the form of the input.
  const vorm = /"paden"\s*:/.test(inputs['.claude/gates.json'] ?? '') ? 'paden' : 'gates';
  expect(gates).toHaveProperty(vorm);
  expect(gates).toHaveProperty('schrijfrecht');
});

// New (templateregime, ADR 0089 point 3): the CODEOWNERS that app:init --owner generates equals the derivation that
// check-docs demands, so no `docs:spiegel:codeowners` on the copy.
test('na app:init --owner geeft check-docs geen docs:spiegel:codeowners', async () => {
  const dir = copy();
  initialize(dir);
  writeFileSync(path.join(dir, '.claude/settings.json'), JSON.stringify({ permissions: { ask: [] } }));
  git(dir, ['init', '-q']);
  git(dir, ['add', '-A']);
  const sleutels = (await docsViolations(dir)).map((violation) => violation.key);
  expect(sleutels).not.toContain('docs:spiegel:codeowners');
});

test('dezelfde compatibiliteitscontrole blijft bruikbaar nadat deze checkout al een app is geworden', () => {
  const inputs = templateInputs(root);
  const app = copy(inputs);
  git(app, ['init', '-q']);
  git(app, ['add', '.']);
  git(app, ['commit', '-qm', 'chore: template snapshot']);
  initialize(app);
  const recovered = templateInputs(app);
  const second = copy(recovered);
  expect(() => planAppInit(second, options)).not.toThrow();
  expect(recovered).toStrictEqual(inputs);
});

// CHANGED (templateregime, ADR 0089 point 3): CODEOWNERS is no longer an input of planAppInit (generated from the path
// table and `goedkeurders`); the row with a mutated handle in CODEOWNERS is a mutation of `goedkeurders` in gates.json,
// which now does make the check throw (`"goedkeurders"` no longer found).
test.each([
  ['README.md', '# App-template', '# Gewijzigde template'],
  ['.claude/gates.json', '"goedkeurders":', '"beslissers":'],
  ['.claude/gates.json', '"onderhoud": {', '"onderhoud":{'],
])('de echte invoercontrole detecteert incompatibele templatewijzigingen in %s', (file, before, after) => {
  const inputs = templateInputs(root);
  const original = inputs[file];
  if (original === undefined || !original.includes(before)) throw new Error(`Mutatie past niet op ${file}`);
  const dir = copy({ ...inputs, [file]: original.replaceAll(before, after) });
  expect(() => planAppInit(dir, options)).toThrow();
});
