import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';

// check:roadmap (spec docs/specs/roadmap-vinkjes.md): proves that a new or changed `[x]` in docs/roadmap.md without
// evidence and a spec that goes to `gebouwd` without evidence are reported, that existing ticks are left alone, and
// that the CLI gives the right exit code and output. The fixtures are data in
// test/rails/fixtures/roadmap/<geval>/{basis,head}/ (no *.test.* or *.spec.* names: those match `testpaden`).
//
// Import shape: the script does not exist yet. A static `import { roadmapMeldingen } from '…check-roadmap.mjs'` makes
// the whole file and `tsc` fail on the import. So `roep()` loads the module only in the test, with a non-literal path,
// and validates the result with type guards (no casts). If the module or an export is missing, every test fails with a
// clear message.
const REPO = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(import.meta.dirname, 'fixtures/roadmap');
const ROADMAP_MODULE = ['../../scripts/kit', 'check-roadmap.mjs'].join('/');
const DOCS_MODULE = ['../../scripts/kit', 'check-docs.mjs'].join('/');
const SCRIPT = path.join(REPO, 'scripts/kit/check-roadmap.mjs');

interface Melding {
  key: string;
  message: string;
}

async function exportVan(module: string, naam: string): Promise<unknown> {
  const geladen: unknown = await import(/* @vite-ignore */ module);
  if (typeof geladen !== 'object' || geladen === null) throw new Error(`${module} yields no module`);
  if (!(naam in geladen)) throw new Error(`${module} does not export ${naam}`);
  const waarde: unknown = Reflect.get(geladen, naam);
  return waarde;
}

async function roep(module: string, naam: string, ...args: unknown[]): Promise<unknown> {
  const functie = await exportVan(module, naam);
  if (typeof functie !== 'function') throw new Error(`${module} does not export ${naam} as a function`);
  const resultaat: unknown = await Reflect.apply(functie, undefined, args);
  return resultaat;
}

function alsMelding(item: unknown): Melding {
  if (
    typeof item === 'object' &&
    item !== null &&
    'key' in item &&
    typeof item.key === 'string' &&
    'message' in item &&
    typeof item.message === 'string'
  )
    return { key: item.key, message: item.message };
  throw new Error('not a { key, message }');
}

function alsMeldingen(resultaat: unknown): Melding[] {
  if (!Array.isArray(resultaat)) throw new Error('not a list of messages');
  const lijst: unknown[] = resultaat;
  return lijst.map(alsMelding);
}

// --- reading fixtures as `basis` and `head` for roadmapMeldingen -----------------------------------------------------

function leesMap(dir: string): { lees: (pad: string) => string | null; bestanden: string[] } {
  const bestanden = existsSync(dir)
    ? readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
        .sort()
    : [];
  return {
    bestanden,
    lees: (pad) => (bestanden.includes(pad) ? readFileSync(path.join(dir, pad), 'utf8') : null),
  };
}

function leesHernoemd(geval: string): Record<string, string> {
  const bestand = path.join(FIXTURES, geval, 'hernoemd.json');
  if (!existsSync(bestand)) return {};
  const json: unknown = JSON.parse(readFileSync(bestand, 'utf8'));
  if (typeof json !== 'object' || json === null) throw new Error('hernoemd.json is not an object');
  return Object.fromEntries(Object.entries(json).map(([nieuw, oud]) => [nieuw, String(oud)]));
}

function leesTestpaden(): string[] {
  const json: unknown = JSON.parse(readFileSync(path.join(REPO, '.claude/gates.json'), 'utf8'));
  if (typeof json !== 'object' || json === null || !('testpaden' in json))
    throw new Error('gates.json without testpaden');
  const testpaden: unknown = json.testpaden;
  if (!Array.isArray(testpaden)) throw new Error('testpaden is not a list');
  const lijst: unknown[] = testpaden;
  return lijst.map(String);
}

// Like the caller in the script: `packageScripts` in a try/catch; if it is missing or broken, `scripts` is empty.
function scriptsVan(tekst: string | null): Record<string, string> {
  if (tekst === null) return {};
  try {
    const pkg: unknown = JSON.parse(tekst);
    if (typeof pkg !== 'object' || pkg === null || !('scripts' in pkg)) return {};
    const scripts: unknown = pkg.scripts;
    if (typeof scripts !== 'object' || scripts === null) return {};
    return Object.fromEntries(Object.entries(scripts).map(([naam, opdracht]) => [naam, String(opdracht)]));
  } catch {
    return {};
  }
}

// A package.json that is not JSON cannot be a file in git: Prettier (format:check) refuses to parse it. So the test
// supplies it itself; the file exists in `head` (git ls-files) and its content is invalid.
const ONGELDIG_PACKAGE_JSON = 'this is not json\n';

function leesHead(geval: string): {
  lees: (pad: string) => string | null;
  bestanden: string[];
  hernoemd: Record<string, string>;
} {
  const head = leesMap(path.join(FIXTURES, geval, 'head'));
  const ongeldig = geval === 'package-json-ongeldig';
  return {
    hernoemd: leesHernoemd(geval),
    bestanden: ongeldig
      ? [...head.bestanden.filter((pad) => pad !== 'package.json'), 'package.json'].sort()
      : head.bestanden,
    lees: (pad) => (ongeldig && pad === 'package.json' ? ONGELDIG_PACKAGE_JSON : head.lees(pad)),
  };
}

async function meldingenVoor(geval: string): Promise<Melding[]> {
  const basis = leesMap(path.join(FIXTURES, geval, 'basis'));
  const head = leesHead(geval);
  const resultaat = await roep(ROADMAP_MODULE, 'roadmapMeldingen', {
    basis,
    head,
    scripts: scriptsVan(head.lees('package.json')),
    testpaden: leesTestpaden(),
  });
  return alsMeldingen(resultaat);
}

// --- evidence matrix: one test per row of the test plan (the first line of the item is in `head`) --------------------

const GEEN: string[] = [];
const matrix: [geval: string, ac: string, verwacht: string[]][] = [
  ['schoon', 'roadmap/AC-6', GEEN],
  ['oud-vinkje-zonder-bewijs', 'roadmap/AC-6', GEEN],
  ['alleen-herafgebroken', 'roadmap/AC-6', GEEN],
  ['vinkje-zonder-bewijs', 'roadmap/AC-1', ['roadmap:bewijs:5']],
  ['vinkje-met-pr', 'roadmap/AC-2', GEEN],
  ['vinkje-met-testpad', 'roadmap/AC-2', GEEN],
  ['vinkje-met-testmap', 'roadmap/AC-2', GEEN],
  ['vinkje-met-checknaam', 'roadmap/AC-2', GEEN],
  ['vinkje-testpad-bestaat-niet', 'roadmap/AC-3', ['roadmap:bewijs:5', 'roadmap:pad:5:db/tests/weg.sql']],
  ['testpad-alleen-als-achtervoegsel', 'roadmap/AC-3', ['roadmap:bewijs:5', 'roadmap:pad:5:db/tests/weg.sql']],
  ['vinkje-onbekend-script', 'roadmap/AC-4', ['roadmap:bewijs:5']],
  ['vinkje-geen-check', 'roadmap/AC-4', ['roadmap:bewijs:5']],
  ['vinkje-pad-bestaat-niet', 'roadmap/AC-5', ['roadmap:pad:5:src/api/weg.ts']],
  ['vinkje-glob-url-kale-naam', 'roadmap/AC-5', GEEN],
  ['vinkje-map-met-slash', 'roadmap/AC-5', GEEN],
  ['nieuw-item-afgevinkt', 'roadmap/AC-1', ['roadmap:bewijs:6']],
  ['vinkje-tekst-gewijzigd', 'roadmap/AC-7', ['roadmap:bewijs:5']],
  ['bewijs-op-vervolgregel', 'roadmap/AC-8', GEEN],
  ['bewijs-na-lege-regel', 'roadmap/AC-8', ['roadmap:bewijs:5']],
  ['bewijs-na-kop-in-kolom-0', 'roadmap/AC-8', ['roadmap:bewijs:5']],
  ['st-item', 'roadmap/AC-8 and roadmap/AC-16', GEEN],
  ['anker-is-geen-pr', 'roadmap/AC-1', ['roadmap:bewijs:5']],
  ['anker-genummerde-kop', 'roadmap/AC-17', ['roadmap:bewijs:5']],
  ['vervallen-met-adr', 'roadmap/AC-9', GEEN],
  ['vervallen-adr-bestaat-niet', 'roadmap/AC-9', ['roadmap:bewijs:5']],
  ['vervallen-met-pr', 'roadmap/AC-9', GEEN],
  ['verplaatst', 'edge case', GEEN],
  ['heropend', 'edge case', GEEN],
  ['identiek-dubbel', 'edge case', GEEN],
  ['pr-bestaat-niet', 'edge case (OV-7: only the shape)', GEEN],
  ['package-json-ongeldig', 'edge case', ['roadmap:bewijs:5']],
  // CHANGED (gebouwd-zonder-nummer/AC-1, ADR 0095): the fixture without a number is green.
  ['spec-gebouwd-zonder-bewijs', 'gebouwd-zonder-nummer/AC-1', GEEN],
  // CHANGED (gebouwd-zonder-nummer/AC-1, ADR 0095): the report spec:bewijs no longer exists; these fixtures are green.
  ['spec-gebouwd-bewijs-in-status', 'gebouwd-zonder-nummer/AC-1', GEEN],
  ['spec-gebouwd-met-vinkje-zonder-verwijzing', 'gebouwd-zonder-nummer/AC-1', GEEN],
  ['spec-gebouwd-met-roadmapvinkje', 'gebouwd-zonder-nummer/AC-1', GEEN],
  ['spec-roadmapverwijzing-roadmap-ongewijzigd', 'roadmap/AC-11', ['spec:roadmap:docs/specs/a.md']],
  [
    'spec-st-verwijzing-roadmap-ongewijzigd',
    'roadmap/AC-11 (ST-<nn>, case-insensitive)',
    ['spec:roadmap:docs/specs/a.md'],
  ],
  ['spec-al-gebouwd', 'roadmap/AC-12', GEEN],
  ['spec-nieuw-voorstel', 'roadmap/AC-12', GEEN],
  ['template', 'roadmap/AC-12', GEEN],
  ['spec-vervallen', 'edge case', GEEN],
  ['spec-gebouwd-hernoemd', 'roadmap/AC-12', GEEN],
  // CHANGED (gebouwd-zonder-nummer/AC-1, ADR 0095): no spec:bewijs here any more either.
  ['spec-hernoemd-en-gebouwd', 'edge case', GEEN],
  ['spec-nieuw-gebouwd', 'roadmap/AC-13', GEEN],
];

describe('roadmapMeldingen: evidence matrix', () => {
  test.each(matrix)('%s (%s)', async (geval, _ac, verwacht) => {
    expect((await meldingenVoor(geval)).map((melding) => melding.key)).toStrictEqual(verwacht);
  });
});

describe('roadmapMeldingen: message texts (literally from the spec)', () => {
  test('checkmark without evidence', async () => {
    expect(await meldingenVoor('vinkje-zonder-bewijs')).toStrictEqual([
      {
        key: 'roadmap:bewijs:5',
        message:
          'docs/roadmap.md:5: checkmark without evidence; put a test path, check name (pnpm …) or PR number (#…) after it',
      },
    ]);
  });

  test('checkmark names a path that does not exist', async () => {
    expect(await meldingenVoor('vinkje-pad-bestaat-niet')).toStrictEqual([
      {
        key: 'roadmap:pad:5:src/api/weg.ts',
        message: 'docs/roadmap.md:5: checkmark names `src/api/weg.ts`, which does not exist',
      },
    ]);
  });

  // CHANGED (gebouwd-zonder-nummer/AC-1, ADR 0095): `status: gebouwd` is the evidence itself; the report spec:bewijs no
  // longer exists.
  test('spec to built without a number gives no message', async () => {
    expect(await meldingenVoor('spec-gebouwd-zonder-bewijs')).toStrictEqual([]);
  });

  // The spec leaves open what `<verwijzing>` becomes in the text (the text found, e.g. "roadmap stuk 3f"); hence only
  // the fixed parts.
  test('spec names a roadmap item but the roadmap does not change', async () => {
    const [melding] = await meldingenVoor('spec-roadmapverwijzing-roadmap-ongewijzigd');
    expect(melding?.message).toMatch(
      /^docs\/specs\/a\.md: is fully built in this PR and names .+, but docs\/roadmap\.md does not change in this PR$/,
    );
  });
});

// --- git layer: a temporary repo, with origin/main through update-ref (like check-migrations.test.ts) ----------------

const tijdelijk: string[] = [];
afterAll(() => {
  for (const dir of tijdelijk) rmSync(dir, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', ...args], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function schrijf(root: string, pad: string, tekst: string): void {
  mkdirSync(path.dirname(path.join(root, pad)), { recursive: true });
  writeFileSync(path.join(root, pad), tekst);
}

function commit(root: string, bericht: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', bericht);
}

const KOP = '# Roadmap\n\n## Part\n\n';

// A repo with `main` (= origin/main) and a branch `werk` that branches off from it; `bestanden` are on main.
function repo(bestanden: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-roadmap-'));
  tijdelijk.push(root);
  git(root, 'init', '-q', '-b', 'main');
  for (const [pad, tekst] of Object.entries(bestanden)) schrijf(root, pad, tekst);
  commit(root, 'baseline');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  git(root, 'switch', '-q', '-c', 'work');
  return root;
}

function spec(status: string): string {
  return `---\nstatus: ${status}\n---\n\n# Spec A\n\nA spec without a reference.\n`;
}

async function vanRepo(root: string, basisRef: string): Promise<Melding[]> {
  return alsMeldingen(await roep(ROADMAP_MODULE, 'roadmapVanRepo', root, basisRef));
}

describe('roadmapVanRepo (git layer)', () => {
  test('roadmap/AC-14: a branch that is behind main does not report what main did afterwards (compares with the branch point)', async () => {
    const root = repo({ 'docs/roadmap.md': `${KOP}- [x] Old item without a reference\n- [ ] Open task\n` });
    git(root, 'switch', '-q', 'main');
    schrijf(root, 'docs/roadmap.md', `${KOP}- [x] Old item without a reference, edited\n- [x] Open task\n`);
    commit(root, 'main moves on');
    git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(root, 'switch', '-q', 'work');

    expect((await vanRepo(root, 'origin/main')).map((melding) => melding.key)).toStrictEqual([]);
  });

  test('an unreadable base fails with "cannot be read"', async () => {
    const meldingen = await vanRepo(REPO, 'missing-ref');
    expect(meldingen.length).toBeGreaterThan(0);
    expect(meldingen.map((melding) => melding.message).join('\n')).toContain('cannot be read');
  });

  test('[ ] to [x] in a commit on the branch without evidence gives roadmap:bewijs, with evidence nothing', async () => {
    const root = repo({ 'docs/roadmap.md': `${KOP}- [ ] Task A\n` });
    schrijf(root, 'docs/roadmap.md', `${KOP}- [x] Task A\n`);
    commit(root, 'tick off');
    expect((await vanRepo(root, 'origin/main')).map((melding) => melding.key)).toStrictEqual(['roadmap:bewijs:5']);

    schrijf(root, 'docs/roadmap.md', `${KOP}- [x] Task A (#12)\n`);
    commit(root, 'evidence');
    expect((await vanRepo(root, 'origin/main')).map((melding) => melding.key)).toStrictEqual([]);
  });

  // CHANGED (gebouwd-zonder-nummer/AC-1, ADR 0095): `status: gebouwd` without a number gives no report any more.
  test('a spec that goes to built in a commit without a number gives no message', async () => {
    const root = repo({ 'docs/specs/a.md': spec('goedgekeurd') });
    schrijf(root, 'docs/specs/a.md', spec('gebouwd'));
    commit(root, 'built');

    expect((await vanRepo(root, 'origin/main')).map((melding) => melding.key)).toStrictEqual([]);
  });

  test('git mv of a built spec gives no message (rename detection through git)', async () => {
    const root = repo({ 'docs/specs/a.md': spec('gebouwd') });
    git(root, 'mv', 'docs/specs/a.md', 'docs/specs/b.md');
    commit(root, 'rename');

    expect((await vanRepo(root, 'origin/main')).map((melding) => melding.key)).toStrictEqual([]);
  });
});

// --- CLI (roadmap/AC-15): node scripts/kit/check-roadmap.mjs in a temporary repo -------------------------------------

const ZONDER_BEWIJS = 'checkmark without evidence; ';
const GROEN = '✓ check:roadmap: every new checkmark and every built spec points to evidence';

function cli(root: string, ci: boolean): { status: number | null; stdout: string; stderr: string } {
  const env = Object.fromEntries(Object.entries(process.env).filter(([naam]) => naam !== 'GITHUB_ACTIONS'));
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT], {
    cwd: root,
    encoding: 'utf8',
    env: ci ? { ...env, GITHUB_ACTIONS: 'true' } : env,
  });
  return { status, stdout, stderr };
}

// A repo in which the branch ticks off an item without evidence (first line 5).
function repoMetVinkje(): string {
  const root = repo({ 'docs/roadmap.md': `${KOP}- [ ] Task A\n` });
  schrijf(root, 'docs/roadmap.md', `${KOP}- [x] Task A\n`);
  commit(root, 'tick off');
  return root;
}

describe('CLI node scripts/kit/check-roadmap.mjs', () => {
  test('no messages: exit 0 and the ✓ text on stdout', () => {
    const resultaat = cli(repo({ 'docs/roadmap.md': `${KOP}- [x] Old item without a reference\n` }), false);
    expect(resultaat).toStrictEqual({ status: 0, stdout: `${GROEN}\n`, stderr: '' });
  });

  test('checkmark without evidence, local: exit 1 and a ✗ line on stderr', () => {
    const resultaat = cli(repoMetVinkje(), false);
    expect(resultaat.status).toBe(1);
    expect(resultaat.stderr).toContain(`✗ check:roadmap: docs/roadmap.md:5: ${ZONDER_BEWIJS}`);
    expect(resultaat.stdout).not.toContain('✓');
  });

  test('checkmark without evidence, in CI: exit 1 and ::error:: instead of ✗', () => {
    const resultaat = cli(repoMetVinkje(), true);
    expect(resultaat.status).toBe(1);
    expect(resultaat.stderr).toContain(`::error::docs/roadmap.md:5: ${ZONDER_BEWIJS}`);
    expect(resultaat.stderr).not.toContain('✗');
  });

  // Without update-ref, refs/remotes/origin/main does not exist.
  function repoZonderOrigin(): string {
    const root = mkdtempSync(path.join(tmpdir(), 'check-roadmap-'));
    tijdelijk.push(root);
    git(root, 'init', '-q', '-b', 'main');
    schrijf(root, 'docs/roadmap.md', `${KOP}- [ ] Task A\n`);
    commit(root, 'baseline');
    return root;
  }

  test('no origin/main, local: exit 1 and "cannot be read" with ✗', () => {
    const resultaat = cli(repoZonderOrigin(), false);
    expect(resultaat.status).toBe(1);
    expect(resultaat.stderr).toContain('✗ check:roadmap: origin/main cannot be read; ');
  });

  test('no origin/main, in CI: exit 1 and "cannot be read" with ::error::', () => {
    const resultaat = cli(repoZonderOrigin(), true);
    expect(resultaat.status).toBe(1);
    expect(resultaat.stderr).toContain('::error::origin/main cannot be read; ');
    expect(resultaat.stderr).not.toContain('✗');
  });
});

// --- real repo (roadmap/AC-16) ---------------------------------------------------------------------------------------

function echteRoadmap(): string {
  return readFileSync(path.join(REPO, 'docs/roadmap.md'), 'utf8');
}

function echteHead(): { lees: (pad: string) => string | null; bestanden: string[]; hernoemd: Record<string, string> } {
  const bestanden = git(REPO, 'ls-files').split('\n').filter(Boolean);
  return {
    bestanden,
    hernoemd: {},
    lees: (pad) => (existsSync(path.join(REPO, pad)) ? readFileSync(path.join(REPO, pad), 'utf8') : null),
  };
}

function lege(): { lees: (pad: string) => null; bestanden: string[] } {
  return { lees: () => null, bestanden: [] };
}

async function echteMeldingen(basis: { lees: (pad: string) => string | null; bestanden: string[] }) {
  const head = echteHead();
  return alsMeldingen(
    await roep(ROADMAP_MODULE, 'roadmapMeldingen', {
      basis,
      head,
      scripts: scriptsVan(head.lees('package.json')),
      testpaden: leesTestpaden(),
    }),
  );
}

describe('the real docs/roadmap.md (roadmap/AC-16)', () => {
  test('base equal to head: not a single message, not even for the 91+ existing checkmarks without evidence', async () => {
    const roadmap = echteRoadmap();
    // The real head is read once and reused: calling echteHead() per file read ran one `git ls-files` each time (lesson #1223).
    const head = echteHead();
    const basis = {
      ...head,
      lees: (pad: string) => (pad === 'docs/roadmap.md' ? roadmap : head.lees(pad)),
    };
    expect(await echteMeldingen(basis)).toStrictEqual([]);
  });

  // The spec names no export of the parser. Indirectly: with an empty base every `[x]` item is new, and a report then
  // belongs to the first line of a ticked item (so no continuation line, `**Klaar als:**` line or heading as an item).
  test('with an empty base all messages belong to the first line of an [x] item', async () => {
    const regels = echteRoadmap().split('\n');
    // Only the roadmap reports: with an empty base every existing built spec goes "to built", and since
    // taakmandaat-vervolg (B2) that old status shape is no valid evidence any more (spec:bewijs, see AC-13 there: only
    // a transition is checked).
    const meldingen = (await echteMeldingen(lege())).filter(({ key }) => key.startsWith('roadmap:'));
    for (const { key } of meldingen) {
      const regel = Number(/^roadmap:(?:bewijs|pad):(\d+)/.exec(key)?.[1]);
      expect(regels[regel - 1], key).toMatch(/^\s*- \[[xX]\] /);
    }
  });

  test('pnpm check:roadmap is green on main: no message against the branch point with origin/main', async () => {
    const meldingen = await vanRepo(REPO, 'origin/main');
    expect(meldingen.map((melding) => melding.message)).toStrictEqual([]);
  });
});

// --- reuse from check-docs.mjs (the PR exports them without a behaviour change) --------------------------------------

describe('check-docs.mjs exports the helper functions for check:roadmap', () => {
  test.each([
    ['#core/api/db/', 'src/core/api/db'],
    ['#shared/limits.ts', 'src/shared/limits.ts'],
    ['scripts/kit/templates/', 'scripts/kit/templates'],
    ['mise.toml', 'mise.toml'],
  ])('doelPad(%s) is %s', async (invoer, verwacht) => {
    expect(await roep(DOCS_MODULE, 'doelPad', invoer)).toBe(verwacht);
  });

  test('looksLikePath and pathExists work as in check-docs', async () => {
    expect(await roep(DOCS_MODULE, 'looksLikePath', 'db/tests/rls.sql')).toBe(true);
    expect(await roep(DOCS_MODULE, 'looksLikePath', '/design-system')).toBe(false);
    expect(await roep(DOCS_MODULE, 'looksLikePath', 'eslint.config.*')).toBe(false);
    expect(await roep(DOCS_MODULE, 'pathExists', 'mise.toml', ['mise.toml'])).toBe(true);
    expect(await roep(DOCS_MODULE, 'pathExists', 'weg.ts', ['src/a.ts'])).toBe(false);
  });

  test('packageScripts yields the scripts and throws on invalid JSON', async () => {
    expect(await roep(DOCS_MODULE, 'packageScripts', '{"scripts":{"a":"b"}}')).toStrictEqual({ a: 'b' });
    await expect(roep(DOCS_MODULE, 'packageScripts', 'not json')).rejects.toThrow();
  });

  test('SPEC_STATUS reads the status and ignores the comment after it', async () => {
    const regex = await exportVan(DOCS_MODULE, 'SPEC_STATUS');
    expect(regex).toBeInstanceOf(RegExp);
    if (!(regex instanceof RegExp)) return;
    expect(regex.exec('---\nstatus: gebouwd # gebouwd in PR #51\n---\n')?.[1]).toBe('gebouwd');
  });
});
