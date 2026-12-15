import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { docsKrimp, docsViolations } from '../../scripts/kit/check-docs.mjs';

// compacte-kennisbasis-rails PR 2 (docs/specs/compacte-kennisbasis-rails.md, ADR 0063 point 1 to 4, ADR 0053 point 3
// and 4): `check-docs` (docsViolations) on real, temporary git repositories. What is measured is what a change ADDS to
// the reports of a clean base, so that the exact key shape does not pin the test. A new report names the file, and
// where it concerns a line the line number, and refers to a framework § or R-id, never to an ADR.
interface Melding {
  key: string;
  message: string;
}

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'archief-check-docs-'));
  const all = { 'package.json': JSON.stringify({ scripts: {} }), ...files };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function meldingen(files: Record<string, string>): Promise<Melding[]> {
  return (await docsViolations(repo(files))).map(({ key, message }) => ({ key, message }));
}

/** The reports that `files` has on top of those of `basis`. */
async function toegevoegd(basis: Record<string, string>, files: Record<string, string>): Promise<Melding[]> {
  const voor = new Set((await meldingen(basis)).map(({ key }) => key));
  return (await meldingen({ ...basis, ...files })).filter(({ key }) => !voor.has(key));
}

const adr = (nr: string, status: string, extra = ''): string => `# ${nr} — Demo\n\nStatus: ${status}\n${extra}`;
const noemtBestandEnRegel = (melding: Melding, file: string, regel: number): boolean =>
  melding.message.includes(file) && new RegExp(`(?<!\\d)${String(regel)}(?!\\d)`).test(melding.message);

describe('compacte-kennisbasis-rails/AC-3: a number in both directories is red', () => {
  test('compacte-kennisbasis-rails/AC-3 the same number in docs/adr/ and archief/', async () => {
    const nieuw = await toegevoegd(
      { 'docs/adr/0060-doel.md': adr('0060', 'geaccepteerd') },
      { 'docs/adr/archief/0060-oud.md': adr('0060', 'vervallen') },
    );
    expect(nieuw.map(({ key }) => key).join(' ')).toMatch(/0060/);
  });

  test('compacte-kennisbasis-rails/AC-3 different numbers in both directories: green', async () => {
    const nieuw = await toegevoegd(
      { 'docs/adr/0060-doel.md': adr('0060', 'geaccepteerd') },
      { 'docs/adr/archief/0059-oud.md': adr('0059', 'vervallen') },
    );
    expect(nieuw).toStrictEqual([]);
  });
});

describe('compacte-kennisbasis-rails/AC-4: links resolve to archief/', () => {
  const DOEL = adr('0060', 'vervallen');
  const ADR_ACTIEF = adr('0061', 'geaccepteerd');
  const spec = 'status: voorstel\n';

  test('compacte-kennisbasis-rails/AC-4 a link between ADRs in docs/adr/ to an ADR that is in archief/: green', async () => {
    const nieuw = await toegevoegd(
      { 'docs/adr/archief/0060-doel.md': DOEL },
      { 'docs/adr/0061-actief.md': `${ADR_ACTIEF}\nSee [0060](0060-doel.md).\n` },
    );
    expect(nieuw).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-4 a link with an anchor to an ADR in archief/: green', async () => {
    const nieuw = await toegevoegd(
      { 'docs/adr/archief/0060-doel.md': DOEL },
      { 'docs/adr/0061-actief.md': `${ADR_ACTIEF}\nSee [0060](0060-doel.md#besluit).\n` },
    );
    expect(nieuw).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-4 a link from archief/ to an ADR in docs/adr/ (as if the file were still there): green', async () => {
    const nieuw = await toegevoegd(
      { 'docs/adr/0061-actief.md': ADR_ACTIEF },
      { 'docs/adr/archief/0060-oud.md': `${DOEL}\nSee [0061](0061-actief.md).\n` },
    );
    expect(nieuw).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-4 a link from archief/ to an ADR in archief/: green', async () => {
    const nieuw = await toegevoegd(
      { 'docs/adr/archief/0061-oud.md': adr('0061', 'vervallen') },
      { 'docs/adr/archief/0060-oud.md': `${DOEL}\nSee [0061](0061-oud.md).\n` },
    );
    expect(nieuw).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-4 a relative link from archief/ to a spec (../specs/..): green', async () => {
    const nieuw = await toegevoegd(
      { 'docs/specs/demo.md': spec },
      { 'docs/adr/archief/0060-oud.md': `${DOEL}\nSee [spec](../specs/demo.md).\n` },
    );
    expect(nieuw).toStrictEqual([]);
  });

  // changed: spec exception (PR archief-links-specs)
  // ADR 0053 point 4, with the spec exception from this PR: links outside docs/adr/ and docs/specs/ stay strict, no
  // fallback; they move to the new path in the same PR.
  // Specs with an owner status may not change, so their ADR links also resolve to archief/.
  test('compacte-kennisbasis-rails/AC-4 a link outside docs/adr/ and docs/specs/ to docs/adr/NNNN-*.md that is in archief/: red', async () => {
    const nieuw = await toegevoegd(
      { 'docs/adr/archief/0060-doel.md': DOEL },
      { 'docs/operations/demo.md': '# Demo\n\nSee [0060](../adr/0060-doel.md).\n' },
    );
    expect(nieuw.some(({ message }) => message.includes('docs/operations/demo.md'))).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-4 a link outside docs/adr/ straight to the archive path: green', async () => {
    const nieuw = await toegevoegd(
      { 'docs/adr/archief/0060-doel.md': DOEL },
      { 'docs/specs/demo.md': `${spec}\nSee [0060](../adr/archief/0060-doel.md).\n` },
    );
    expect(nieuw).toStrictEqual([]);
  });

  test.each([
    { naam: 'from docs/adr/', file: 'docs/adr/0061-actief.md', link: '[x](0099-weg.md)', kop: ADR_ACTIEF },
    {
      naam: 'from archief/',
      file: 'docs/adr/archief/0061-oud.md',
      link: '[x](0099-weg.md)',
      kop: adr('0061', 'vervallen'),
    },
    {
      naam: 'from archief/ to a spec that does not exist',
      file: 'docs/adr/archief/0061-oud.md',
      link: '[x](../specs/weg.md)',
      kop: adr('0061', 'vervallen'),
    },
    {
      naam: 'to a path in archief/ that does not exist',
      file: 'docs/adr/0061-actief.md',
      link: '[x](archief/0099-weg.md)',
      kop: ADR_ACTIEF,
    },
  ])('compacte-kennisbasis-rails/AC-4 a non-existing path $naam: red', async ({ file, link, kop }) => {
    const nieuw = await toegevoegd({ 'docs/adr/archief/0060-doel.md': DOEL }, { [file]: `${kop}\n${link}\n` });
    expect(nieuw.some(({ message }) => message.includes(file))).toBe(true);
  });
});

describe('compacte-kennisbasis-rails/AC-5: a spec under docs/template/specs/ falls under AC traceability', () => {
  const spec = (status: string): string =>
    [
      '---',
      `status: ${status}`,
      'namespace: mijn',
      '---',
      '',
      '# My spec',
      '',
      '## Hergebruik en UX',
      '',
      'No new UI.',
      '',
      '## Acceptatiecriteria',
      '',
      '- **mijn/AC-1** — Given something, then this.',
      '',
    ].join('\n');
  const SPEC = 'docs/template/specs/mijn-spec.md';

  // ADR 0104: rule 6 is a ratchet against the merge base (`docsKrimp`); an approved spec whose test disappears is red.
  test('compacte-kennisbasis-rails/AC-5 a built spec that loses its test for AC-1: docs:ac:mijn-spec:AC-1', async () => {
    const test = 'test/rails/mijn.test.ts';
    const root = repo({ [SPEC]: spec('goedgekeurd'), [test]: "test('mijn/AC-1: something', () => {});\n" });
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base'], { cwd: root });
    execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: root });
    rmSync(path.join(root, test));
    execFileSync('git', ['add', '-A'], { cwd: root });
    vi.stubEnv('GITHUB_ACTIONS', 'false');
    try {
      const keys = (await docsKrimp(root)).map(({ key }) => key);
      expect(keys).toContain('docs:ac:mijn-spec:AC-1');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test('compacte-kennisbasis-rails/AC-5 with a test that names mijn/AC-1: no violation', async () => {
    const keys = (
      await meldingen({
        [SPEC]: spec('goedgekeurd'),
        'test/rails/mijn.test.ts': "test('mijn/AC-1: something', () => {});\n",
      })
    ).map(({ key }) => key);
    expect(keys.filter((key) => key.startsWith('docs:ac:'))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-5 an approved spec without a test (never built) has no AC duty', async () => {
    const keys = (await meldingen({ [SPEC]: spec('goedgekeurd') })).map(({ key }) => key);
    expect(keys.filter((key) => key.startsWith('docs:ac:'))).toStrictEqual([]);
  });
});

describe('compacte-kennisbasis-rails/AC-6: framework §N outside §1 to §12 and §11a is red', () => {
  const bestanden = [
    ['docs/dod.md', 'docs/dod.md'],
    ['AGENTS.md', 'AGENTS.md'],
    ['a skill', '.claude/skills/demo/SKILL.md'],
    ['a spec', 'docs/specs/demo.md'],
  ] as const;

  test.each([
    'framework §13',
    'framework.md §13',
    'framework §0',
    'framework.md §99',
    'framework §11b',
    'framework §12a',
    'docs/framework.md §14',
  ])('compacte-kennisbasis-rails/AC-6 %s in docs/dod.md: red with file and line', async (verwijzing) => {
    const nieuw = await toegevoegd({}, { 'docs/dod.md': `# Dod\n\nSee (${verwijzing}) for the rule.\n` });
    const melding = nieuw.find(({ message }) => message.includes('docs/dod.md'));
    expect(melding, JSON.stringify(nieuw)).toBeDefined();
    expect(noemtBestandEnRegel(melding ?? { key: '', message: '' }, 'docs/dod.md', 3)).toBe(true);
    expect(melding?.message).not.toMatch(/ADR \d{4}/);
  });

  test.each(bestanden)('compacte-kennisbasis-rails/AC-6 framework §13 in %s: red', async (_naam, file) => {
    const nieuw = await toegevoegd({}, { [file]: 'status: voorstel\n\nSee framework §13.\n' });
    expect(nieuw.some(({ message }) => message.includes(file))).toBe(true);
  });

  test.each([
    'framework §1',
    'framework §8',
    'framework §10',
    'framework §12',
    'framework §11a',
    'framework.md §1',
    'framework.md §11a',
    'docs/framework.md §6',
  ])('compacte-kennisbasis-rails/AC-6 %s: green', async (verwijzing) => {
    const nieuw = await toegevoegd({}, { 'docs/dod.md': `# Dod\n\nSee (${verwijzing}) for the rule.\n` });
    expect(nieuw).toStrictEqual([]);
  });

  test.each([
    ['docs/adr/0061-actief.md', adr('0061', 'geaccepteerd', '\nThis follows framework §13 and framework.md §99.\n')],
    ['docs/adr/archief/0061-oud.md', adr('0061', 'vervallen', '\nThis follows framework §13 and framework.md §99.\n')],
  ])('compacte-kennisbasis-rails/AC-6 an ADR is immutable, exception for %s', async (file, tekst) => {
    const nieuw = await toegevoegd({}, { [file]: tekst });
    expect(nieuw).toStrictEqual([]);
  });
});

describe('compacte-kennisbasis-rails/AC-7: a backtick path in docs/framework.md exists or is marked', () => {
  const BASIS = { 'scripts/kit/echt.mjs': 'export {};\n' };
  const framework = (regel: string): Record<string, string> => ({ 'docs/framework.md': `# Framework\n\n${regel}\n` });

  test('compacte-kennisbasis-rails/AC-7 a path that does not exist and is not marked: red with file and line', async () => {
    const nieuw = await toegevoegd(BASIS, framework('See `scripts/kit/weg.mjs` for details.'));
    const melding = nieuw.find(({ message }) => message.includes('docs/framework.md'));
    expect(melding, JSON.stringify(nieuw)).toBeDefined();
    expect(noemtBestandEnRegel(melding ?? { key: '', message: '' }, 'docs/framework.md', 3)).toBe(true);
    expect(melding?.message).toContain('scripts/kit/weg.mjs');
  });

  test('compacte-kennisbasis-rails/AC-7 a path that does not exist with (not yet built) right after it: green', async () => {
    expect(
      await toegevoegd(BASIS, framework('See `scripts/kit/weg.mjs` (nog niet gebouwd) for details.')),
    ).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 an existing path without a marker: green', async () => {
    expect(await toegevoegd(BASIS, framework('See `scripts/kit/echt.mjs` for details.'))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 the marker on an existing path: red', async () => {
    const nieuw = await toegevoegd(BASIS, framework('See `scripts/kit/echt.mjs` (nog niet gebouwd) for details.'));
    const melding = nieuw.find(({ message }) => message.includes('docs/framework.md'));
    expect(melding, JSON.stringify(nieuw)).toBeDefined();
    expect(noemtBestandEnRegel(melding ?? { key: '', message: '' }, 'docs/framework.md', 3)).toBe(true);
  });

  test.each([
    ['the marker is not right after it', 'See `scripts/kit/weg.mjs`, later (nog niet gebouwd).'],
    ['another marker', 'See `scripts/kit/weg.mjs` (not built).'],
    [
      'the marker belongs to another path',
      'See `scripts/kit/weg.mjs` and `scripts/kit/ook-weg.mjs` (nog niet gebouwd).',
    ],
  ])('compacte-kennisbasis-rails/AC-7 %s: red', async (_naam, regel) => {
    const nieuw = await toegevoegd(BASIS, framework(regel));
    expect(nieuw.some(({ message }) => message.includes('docs/framework.md'))).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-7 a non-existing path in a document other than framework.md falls outside this rule', async () => {
    const nieuw = await toegevoegd(BASIS, { 'docs/dod.md': '# Dod\n\nSee `scripts/kit/weg.mjs`.\n' });
    expect(nieuw).toStrictEqual([]);
  });

  // A runtime artifact (ignored by .gitignore) does not exist in a fresh copy or CI; it is not tested.
  const NEGEER = { ...BASIS, '.gitignore': 'scripts/kit/.cache/\n*.log\n' };

  test.each(['scripts/kit/.cache/', 'scripts/kit/.cache/x.json', 'scripts/kit/run.log'])(
    'compacte-kennisbasis-rails/AC-7 an ignored path that does not exist (%s): green',
    async (pad) => {
      expect(await toegevoegd(NEGEER, framework(`See \`${pad}\` for details.`))).toStrictEqual([]);
    },
  );

  test('compacte-kennisbasis-rails/AC-7 a non-ignored path that does not exist, next to a .gitignore: red', async () => {
    const nieuw = await toegevoegd(NEGEER, framework('See `scripts/kit/weg.mjs` for details.'));
    expect(nieuw.some(({ message }) => message.includes('scripts/kit/weg.mjs'))).toBe(true);
  });

  // Only .gitignore files in the repo count; .git/info/exclude and the global excludesFile differ per machine.
  const LOKAAL_PAD = 'scripts/kit/.cache/x.json';

  /** The reports about docs/framework.md; `exclude` goes into .git/info/exclude after `git init`. */
  async function metExclude(files: Record<string, string>, exclude: string): Promise<Melding[]> {
    const root = repo({ ...BASIS, ...files });
    mkdirSync(path.join(root, '.git', 'info'), { recursive: true });
    writeFileSync(path.join(root, '.git', 'info', 'exclude'), exclude);
    return (await docsViolations(root)).filter(({ message }) => message.includes('docs/framework.md'));
  }

  test('compacte-kennisbasis-rails/AC-7 a path only in .git/info/exclude, not existing: red', async () => {
    const meldingen = await metExclude(framework(`See \`${LOKAAL_PAD}\` for details.`), 'scripts/kit/.cache/\n');
    expect(meldingen.map(({ message }) => message).join('\n')).toContain(LOKAAL_PAD);
  });

  test('compacte-kennisbasis-rails/AC-7 a path only in .git/info/exclude with (not yet built): green', async () => {
    const regel = `See \`${LOKAAL_PAD}\` (nog niet gebouwd) for details.`;
    expect(await metExclude(framework(regel), 'scripts/kit/.cache/\n')).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 a path only through a global excludesFile, not existing: red', async () => {
    const map = mkdtempSync(path.join(tmpdir(), 'archief-check-docs-global-'));
    writeFileSync(path.join(map, 'ignore'), 'scripts/kit/.cache/\n');
    writeFileSync(path.join(map, 'gitconfig'), `[core]\n\texcludesFile = ${path.join(map, 'ignore')}\n`);
    const voor = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = path.join(map, 'gitconfig');
    try {
      const root = repo({ ...BASIS, ...framework(`See \`${LOKAAL_PAD}\` for details.`) });
      const meldingen = (await docsViolations(root)).map(({ message }) => message).join('\n');
      expect(meldingen).toContain(LOKAAL_PAD);
    } finally {
      if (voor === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = voor;
    }
  });

  test('compacte-kennisbasis-rails/AC-7 a path in .gitignore and in .git/info/exclude, not existing: green', async () => {
    const meldingen = await metExclude(
      { ...framework(`See \`${LOKAAL_PAD}\` for details.`), '.gitignore': 'scripts/kit/.cache/\n' },
      'scripts/kit/.cache/\n',
    );
    expect(meldingen).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 a path with a negation in .gitignore, not existing: red', async () => {
    const pad = 'scripts/kit/.cache/keep.json';
    const nieuw = await toegevoegd(
      { ...BASIS, '.gitignore': 'scripts/kit/.cache/*\n!scripts/kit/.cache/keep.json\n' },
      framework(`See \`${pad}\` for details.`),
    );
    expect(nieuw.some(({ message }) => message.includes(pad))).toBe(true);
  });

  const melden = (meldingen: Melding[]): string => meldingen.map(({ message }) => message).join('\n');

  test('compacte-kennisbasis-rails/AC-7 a global excludesFile named .gitignore outside the repo: red', async () => {
    const map = mkdtempSync(path.join(tmpdir(), 'archief-check-docs-global-'));
    writeFileSync(path.join(map, '.gitignore'), 'scripts/kit/.cache/\n');
    writeFileSync(path.join(map, 'gitconfig'), `[core]\n\texcludesFile = ${path.join(map, '.gitignore')}\n`);
    const voor = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = path.join(map, 'gitconfig');
    try {
      const root = repo({ ...BASIS, ...framework(`See \`${LOKAAL_PAD}\` for details.`) });
      expect(melden(await docsViolations(root))).toContain(LOKAAL_PAD);
    } finally {
      if (voor === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = voor;
    }
  });

  test('compacte-kennisbasis-rails/AC-7 a relative core.excludesFile conf/.gitignore in the repo, not tracked: red', async () => {
    const root = repo({ ...BASIS, ...framework(`See \`${LOKAAL_PAD}\` for details.`) });
    execFileSync('git', ['config', 'core.excludesFile', 'conf/.gitignore'], { cwd: root });
    mkdirSync(path.join(root, 'conf'), { recursive: true });
    writeFileSync(path.join(root, 'conf', '.gitignore'), 'scripts/kit/.cache/\n');
    expect(melden(await docsViolations(root))).toContain(LOKAAL_PAD);
  });

  test('compacte-kennisbasis-rails/AC-7 a nested tracked scripts/kit/.gitignore with .cache/, not existing: green', async () => {
    const pad = 'scripts/kit/.cache/y.json';
    const nieuw = await toegevoegd(
      { ...BASIS, 'scripts/kit/.gitignore': '.cache/\n' },
      framework(`See \`${pad}\` for details.`),
    );
    expect(nieuw).toStrictEqual([]);
  });

  // Git cannot track a path behind a symlink (such as `node_modules/.bin` in the trial copy); not in .gitignore.
  /** The reports about docs/framework.md in a repo with `vendorlink` as a symlink to a directory outside the repo. */
  async function metSymlink(regel: string): Promise<Melding[]> {
    const { symlinkSync } = await import('node:fs');
    const root = repo({ ...BASIS, ...framework(regel) });
    const ergens = mkdtempSync(path.join(tmpdir(), 'archief-check-docs-ergens-'));
    symlinkSync(ergens, path.join(root, 'vendorlink'), 'dir');
    execFileSync('git', ['add', '-A'], { cwd: root });
    return (await docsViolations(root)).filter(({ message }) => message.includes('docs/framework.md'));
  }

  test('compacte-kennisbasis-rails/AC-7 a path behind a symlink (vendorlink/x.json): green', async () => {
    expect(await metSymlink('See `vendorlink/x.json` for details.')).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 a non-existing path next to a symlink: red', async () => {
    const meldingen = await metSymlink('See `vendorlink/x.json` and `scripts/kit/weg2.mjs` for details.');
    expect(meldingen.map(({ message }) => message).join('\n')).toContain('scripts/kit/weg2.mjs');
    expect(meldingen.some(({ message }) => message.includes('vendorlink/x.json'))).toBe(false);
  });

  // Every backtick word with an extension or a trailing `/` is a path, also in the root or under an unknown directory.
  test.each(['missing.json', 'unknown-dir/file.md', 'unknown-dir/'])(
    'compacte-kennisbasis-rails/AC-7 a non-existing path outside a tracked directory (%s): red',
    async (pad) => {
      const nieuw = await toegevoegd(BASIS, framework(`See \`${pad}\` for details.`));
      expect(nieuw.some(({ message }) => message.includes(pad))).toBe(true);
    },
  );

  test('compacte-kennisbasis-rails/AC-7 a path from a tracked top directory does not match a deeper path: red', async () => {
    const basis = { ...BASIS, 'docs/dod.md': '# Dod\n', 'x/docs/operations/weg.md': '# Elsewhere\n' };
    const nieuw = await toegevoegd(basis, framework('See `docs/operations/weg.md` for details.'));
    expect(nieuw.some(({ message }) => message.includes('docs/operations/weg.md'))).toBe(true);
  });

  test.each(['package.json', 'echt.mjs', 'kit/'])(
    'compacte-kennisbasis-rails/AC-7 an existing file or a bare name that ends a tracked path (%s): green',
    async (pad) => {
      expect(await toegevoegd(BASIS, framework(`See \`${pad}\` for details.`))).toStrictEqual([]);
    },
  );
});

describe('compacte-kennisbasis-rails/AC-8: R-ids in .claude/rules/* and the rulebook', () => {
  const REGEL = 'R-DB-03 Every table has RLS enabled and forced (0042)';
  const boek = (...regels: string[]): Record<string, string> => ({
    'docs/framework.md': `# Framework\n\nThese rules always apply.\n\n${regels.join('\n')}\n`,
  });
  const padregel = (...regels: string[]): Record<string, string> => ({
    '.claude/rules/database.md': `# Database\n\n${regels.join('\n')}\n`,
  });

  test('compacte-kennisbasis-rails/AC-8 an R-id in .claude/rules/* that is not in the rulebook: red', async () => {
    const nieuw = await toegevoegd(boek('R-DB-01 Something else (0042)'), padregel(REGEL));
    const melding = nieuw.find(({ message }) => message.includes('R-DB-03'));
    expect(melding, JSON.stringify(nieuw)).toBeDefined();
    expect(melding?.message).toContain('.claude/rules/database.md');
  });

  test('compacte-kennisbasis-rails/AC-8 an R-id in .claude/rules/* without a rulebook: red', async () => {
    const nieuw = await toegevoegd({}, padregel(REGEL));
    expect(nieuw.some(({ message }) => message.includes('R-DB-03'))).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-8 an R-id that is literally in the rulebook: green', async () => {
    expect(await toegevoegd({}, { ...boek(REGEL), ...padregel(REGEL) })).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-8 several R-ids: only the missing id is red', async () => {
    const nieuw = await toegevoegd(
      {},
      { ...boek(REGEL), ...padregel(REGEL, 'R-DB-04 Every policy has a test (0042)') },
    );
    expect(nieuw.some(({ message }) => message.includes('R-DB-04'))).toBe(true);
    expect(nieuw.some(({ message }) => message.includes('R-DB-03'))).toBe(false);
  });

  test('compacte-kennisbasis-rails/AC-8 an id with another number does not count as literally equal (R-DB-03 versus R-DB-030): red', async () => {
    const nieuw = await toegevoegd(boek('R-DB-030 Something else (0042)'), padregel(REGEL));
    expect(nieuw.some(({ message }) => message.includes('R-DB-03'))).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-8 a duplicate R-id in the rulebook: red and the id is named', async () => {
    const nieuw = await toegevoegd({}, boek(REGEL, 'R-DB-04 Another rule (0042)', 'R-DB-03 One more rule (0048)'));
    const melding = nieuw.find(({ message }) => message.includes('R-DB-03'));
    expect(melding, JSON.stringify(nieuw)).toBeDefined();
    expect(melding?.message).toContain('docs/framework.md');
  });

  test('compacte-kennisbasis-rails/AC-8 unique R-ids in the rulebook: green', async () => {
    expect(await toegevoegd({}, boek(REGEL, 'R-DB-04 Another rule (0042)', 'R-API-01 A route (0045)'))).toStrictEqual(
      [],
    );
  });

  test('compacte-kennisbasis-rails/AC-8 R-ids with a letter suffix are not duplicates', async () => {
    // krimp-op-normen/AC-1 allows `R-DOC-03a` and `R-DOC-03b`; they are different norms.
    expect(
      await toegevoegd({}, boek('- **R-DB-03a** A rule (0042)', '- **R-DB-03b** Another rule (0042)')),
    ).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-8 without R-ids: green', async () => {
    expect(
      await toegevoegd({}, { ...boek('An ordinary line without an id.'), ...padregel('A path rule without an id.') }),
    ).toStrictEqual([]);
  });
});
