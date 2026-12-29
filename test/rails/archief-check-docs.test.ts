import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { docsShrink, docsViolations } from '../../scripts/kit/check-docs.mjs';

// compacte-kennisbasis-rails PR 2 (docs/specs/compacte-kennisbasis-rails.md, ADR 0063 point 1 to 4, ADR 0053 point 3
// and 4): `check-docs` (docsViolations) on real, temporary git repositories. What is measured is what a change ADDS to
// the reports of a clean base, so that the exact key shape does not pin the test. A new report names the file, and
// where it concerns a line the line number, and refers to a framework § or R-id, never to an ADR.
interface Message {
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

async function messages(files: Record<string, string>): Promise<Message[]> {
  return (await docsViolations(repo(files))).map(({ key, message }) => ({ key, message }));
}

/** The reports that `files` has on top of those of `basis`. */
async function added(base: Record<string, string>, files: Record<string, string>): Promise<Message[]> {
  const before = new Set((await messages(base)).map(({ key }) => key));
  return (await messages({ ...base, ...files })).filter(({ key }) => !before.has(key));
}

const adr = (nr: string, status: string, extra = ''): string => `# ${nr} — Demo\n\nStatus: ${status}\n${extra}`;
const namesFileAndLine = (message: Message, file: string, line: number): boolean =>
  message.message.includes(file) && new RegExp(`(?<!\\d)${String(line)}(?!\\d)`).test(message.message);

describe('compacte-kennisbasis-rails/AC-3: a number in both directories is red', () => {
  test('compacte-kennisbasis-rails/AC-3 the same number in docs/adr/ and archief/', async () => {
    const fresh = await added(
      { 'docs/adr/0060-doel.md': adr('0060', 'geaccepteerd') },
      { 'docs/adr/archief/0060-oud.md': adr('0060', 'vervallen') },
    );
    expect(fresh.map(({ key }) => key).join(' ')).toMatch(/0060/);
  });

  test('compacte-kennisbasis-rails/AC-3 different numbers in both directories: green', async () => {
    const fresh = await added(
      { 'docs/adr/0060-doel.md': adr('0060', 'geaccepteerd') },
      { 'docs/adr/archief/0059-oud.md': adr('0059', 'vervallen') },
    );
    expect(fresh).toStrictEqual([]);
  });
});

describe('compacte-kennisbasis-rails/AC-4: links resolve to archief/', () => {
  const TARGET = adr('0060', 'vervallen');
  const ADR_ACTIVE = adr('0061', 'geaccepteerd');
  const spec = 'status: voorstel\n';

  test('compacte-kennisbasis-rails/AC-4 a link between ADRs in docs/adr/ to an ADR that is in archief/: green', async () => {
    const fresh = await added(
      { 'docs/adr/archief/0060-doel.md': TARGET },
      { 'docs/adr/0061-actief.md': `${ADR_ACTIVE}\nSee [0060](0060-doel.md).\n` },
    );
    expect(fresh).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-4 a link with an anchor to an ADR in archief/: green', async () => {
    const fresh = await added(
      { 'docs/adr/archief/0060-doel.md': TARGET },
      { 'docs/adr/0061-actief.md': `${ADR_ACTIVE}\nSee [0060](0060-doel.md#besluit).\n` },
    );
    expect(fresh).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-4 a link from archief/ to an ADR in docs/adr/ (as if the file were still there): green', async () => {
    const fresh = await added(
      { 'docs/adr/0061-actief.md': ADR_ACTIVE },
      { 'docs/adr/archief/0060-oud.md': `${TARGET}\nSee [0061](0061-actief.md).\n` },
    );
    expect(fresh).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-4 a link from archief/ to an ADR in archief/: green', async () => {
    const fresh = await added(
      { 'docs/adr/archief/0061-oud.md': adr('0061', 'vervallen') },
      { 'docs/adr/archief/0060-oud.md': `${TARGET}\nSee [0061](0061-oud.md).\n` },
    );
    expect(fresh).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-4 a relative link from archief/ to a spec (../specs/..): green', async () => {
    const fresh = await added(
      { 'docs/specs/demo.md': spec },
      { 'docs/adr/archief/0060-oud.md': `${TARGET}\nSee [spec](../specs/demo.md).\n` },
    );
    expect(fresh).toStrictEqual([]);
  });

  // changed: spec exception (PR archief-links-specs)
  // ADR 0053 point 4, with the spec exception from this PR: links outside docs/adr/ and docs/specs/ stay strict, no
  // fallback; they move to the new path in the same PR.
  // Specs with an owner status may not change, so their ADR links also resolve to archief/.
  test('compacte-kennisbasis-rails/AC-4 a link outside docs/adr/ and docs/specs/ to docs/adr/NNNN-*.md that is in archief/: red', async () => {
    const fresh = await added(
      { 'docs/adr/archief/0060-doel.md': TARGET },
      { 'docs/operations/demo.md': '# Demo\n\nSee [0060](../adr/0060-doel.md).\n' },
    );
    expect(fresh.some(({ message }) => message.includes('docs/operations/demo.md'))).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-4 a link outside docs/adr/ straight to the archive path: green', async () => {
    const fresh = await added(
      { 'docs/adr/archief/0060-doel.md': TARGET },
      { 'docs/specs/demo.md': `${spec}\nSee [0060](../adr/archief/0060-doel.md).\n` },
    );
    expect(fresh).toStrictEqual([]);
  });

  test.each([
    { name: 'from docs/adr/', file: 'docs/adr/0061-actief.md', link: '[x](0099-weg.md)', heading: ADR_ACTIVE },
    {
      name: 'from archief/',
      file: 'docs/adr/archief/0061-oud.md',
      link: '[x](0099-weg.md)',
      heading: adr('0061', 'vervallen'),
    },
    {
      name: 'from archief/ to a spec that does not exist',
      file: 'docs/adr/archief/0061-oud.md',
      link: '[x](../specs/weg.md)',
      heading: adr('0061', 'vervallen'),
    },
    {
      name: 'to a path in archief/ that does not exist',
      file: 'docs/adr/0061-actief.md',
      link: '[x](archief/0099-weg.md)',
      heading: ADR_ACTIVE,
    },
  ])('compacte-kennisbasis-rails/AC-4 a non-existing path $naam: red', async ({ file, link, heading }) => {
    const fresh = await added({ 'docs/adr/archief/0060-doel.md': TARGET }, { [file]: `${heading}\n${link}\n` });
    expect(fresh.some(({ message }) => message.includes(file))).toBe(true);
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
      const keys = (await docsShrink(root)).map(({ key }) => key);
      expect(keys).toContain('docs:ac:mijn-spec:AC-1');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  test('compacte-kennisbasis-rails/AC-5 with a test that names mijn/AC-1: no violation', async () => {
    const keys = (
      await messages({
        [SPEC]: spec('goedgekeurd'),
        'test/rails/mijn.test.ts': "test('mijn/AC-1: something', () => {});\n",
      })
    ).map(({ key }) => key);
    expect(keys.filter((key) => key.startsWith('docs:ac:'))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-5 an approved spec without a test (never built) has no AC duty', async () => {
    const keys = (await messages({ [SPEC]: spec('goedgekeurd') })).map(({ key }) => key);
    expect(keys.filter((key) => key.startsWith('docs:ac:'))).toStrictEqual([]);
  });
});

describe('compacte-kennisbasis-rails/AC-6: framework §N outside §1 to §12 and §11a is red', () => {
  const files = [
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
  ])('compacte-kennisbasis-rails/AC-6 %s in docs/dod.md: red with file and line', async (reference) => {
    const fresh = await added({}, { 'docs/dod.md': `# Dod\n\nSee (${reference}) for the rule.\n` });
    const message = fresh.find(({ message }) => message.includes('docs/dod.md'));
    expect(message, JSON.stringify(fresh)).toBeDefined();
    expect(namesFileAndLine(message ?? { key: '', message: '' }, 'docs/dod.md', 3)).toBe(true);
    expect(message?.message).not.toMatch(/ADR \d{4}/);
  });

  test.each(files)('compacte-kennisbasis-rails/AC-6 framework §13 in %s: red', async (_name, file) => {
    const fresh = await added({}, { [file]: 'status: voorstel\n\nSee framework §13.\n' });
    expect(fresh.some(({ message }) => message.includes(file))).toBe(true);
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
  ])('compacte-kennisbasis-rails/AC-6 %s: green', async (reference) => {
    const fresh = await added({}, { 'docs/dod.md': `# Dod\n\nSee (${reference}) for the rule.\n` });
    expect(fresh).toStrictEqual([]);
  });

  test.each([
    ['docs/adr/0061-actief.md', adr('0061', 'geaccepteerd', '\nThis follows framework §13 and framework.md §99.\n')],
    ['docs/adr/archief/0061-oud.md', adr('0061', 'vervallen', '\nThis follows framework §13 and framework.md §99.\n')],
  ])('compacte-kennisbasis-rails/AC-6 an ADR is immutable, exception for %s', async (file, text) => {
    const fresh = await added({}, { [file]: text });
    expect(fresh).toStrictEqual([]);
  });
});

describe('compacte-kennisbasis-rails/AC-7: a backtick path in docs/framework.md exists or is marked', () => {
  const BASE = { 'scripts/kit/echt.mjs': 'export {};\n' };
  const framework = (line: string): Record<string, string> => ({ 'docs/framework.md': `# Framework\n\n${line}\n` });

  test('compacte-kennisbasis-rails/AC-7 a path that does not exist and is not marked: red with file and line', async () => {
    const fresh = await added(BASE, framework('See `scripts/kit/weg.mjs` for details.'));
    const message = fresh.find(({ message }) => message.includes('docs/framework.md'));
    expect(message, JSON.stringify(fresh)).toBeDefined();
    expect(namesFileAndLine(message ?? { key: '', message: '' }, 'docs/framework.md', 3)).toBe(true);
    expect(message?.message).toContain('scripts/kit/weg.mjs');
  });

  test('compacte-kennisbasis-rails/AC-7 a path that does not exist with (not yet built) right after it: green', async () => {
    expect(await added(BASE, framework('See `scripts/kit/weg.mjs` (nog niet gebouwd) for details.'))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 an existing path without a marker: green', async () => {
    expect(await added(BASE, framework('See `scripts/kit/echt.mjs` for details.'))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 the marker on an existing path: red', async () => {
    const fresh = await added(BASE, framework('See `scripts/kit/echt.mjs` (nog niet gebouwd) for details.'));
    const message = fresh.find(({ message }) => message.includes('docs/framework.md'));
    expect(message, JSON.stringify(fresh)).toBeDefined();
    expect(namesFileAndLine(message ?? { key: '', message: '' }, 'docs/framework.md', 3)).toBe(true);
  });

  test.each([
    ['the marker is not right after it', 'See `scripts/kit/weg.mjs`, later (nog niet gebouwd).'],
    ['another marker', 'See `scripts/kit/weg.mjs` (not built).'],
    [
      'the marker belongs to another path',
      'See `scripts/kit/weg.mjs` and `scripts/kit/ook-weg.mjs` (nog niet gebouwd).',
    ],
  ])('compacte-kennisbasis-rails/AC-7 %s: red', async (_name, line) => {
    const fresh = await added(BASE, framework(line));
    expect(fresh.some(({ message }) => message.includes('docs/framework.md'))).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-7 a non-existing path in a document other than framework.md falls outside this rule', async () => {
    const fresh = await added(BASE, { 'docs/dod.md': '# Dod\n\nSee `scripts/kit/weg.mjs`.\n' });
    expect(fresh).toStrictEqual([]);
  });

  // A runtime artifact (ignored by .gitignore) does not exist in a fresh copy or CI; it is not tested.
  const IGNORE = { ...BASE, '.gitignore': 'scripts/kit/.cache/\n*.log\n' };

  test.each(['scripts/kit/.cache/', 'scripts/kit/.cache/x.json', 'scripts/kit/run.log'])(
    'compacte-kennisbasis-rails/AC-7 an ignored path that does not exist (%s): green',
    async (path) => {
      expect(await added(IGNORE, framework(`See \`${path}\` for details.`))).toStrictEqual([]);
    },
  );

  test('compacte-kennisbasis-rails/AC-7 a non-ignored path that does not exist, next to a .gitignore: red', async () => {
    const fresh = await added(IGNORE, framework('See `scripts/kit/weg.mjs` for details.'));
    expect(fresh.some(({ message }) => message.includes('scripts/kit/weg.mjs'))).toBe(true);
  });

  // Only .gitignore files in the repo count; .git/info/exclude and the global excludesFile differ per machine.
  const LOCAL_PATH = 'scripts/kit/.cache/x.json';

  /** The reports about docs/framework.md; `exclude` goes into .git/info/exclude after `git init`. */
  async function withExclude(files: Record<string, string>, exclude: string): Promise<Message[]> {
    const root = repo({ ...BASE, ...files });
    mkdirSync(path.join(root, '.git', 'info'), { recursive: true });
    writeFileSync(path.join(root, '.git', 'info', 'exclude'), exclude);
    return (await docsViolations(root)).filter(({ message }) => message.includes('docs/framework.md'));
  }

  test('compacte-kennisbasis-rails/AC-7 a path only in .git/info/exclude, not existing: red', async () => {
    const messages = await withExclude(framework(`See \`${LOCAL_PATH}\` for details.`), 'scripts/kit/.cache/\n');
    expect(messages.map(({ message }) => message).join('\n')).toContain(LOCAL_PATH);
  });

  test('compacte-kennisbasis-rails/AC-7 a path only in .git/info/exclude with (not yet built): green', async () => {
    const line = `See \`${LOCAL_PATH}\` (nog niet gebouwd) for details.`;
    expect(await withExclude(framework(line), 'scripts/kit/.cache/\n')).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 a path only through a global excludesFile, not existing: red', async () => {
    const map = mkdtempSync(path.join(tmpdir(), 'archief-check-docs-global-'));
    writeFileSync(path.join(map, 'ignore'), 'scripts/kit/.cache/\n');
    writeFileSync(path.join(map, 'gitconfig'), `[core]\n\texcludesFile = ${path.join(map, 'ignore')}\n`);
    const before = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = path.join(map, 'gitconfig');
    try {
      const root = repo({ ...BASE, ...framework(`See \`${LOCAL_PATH}\` for details.`) });
      const messages = (await docsViolations(root)).map(({ message }) => message).join('\n');
      expect(messages).toContain(LOCAL_PATH);
    } finally {
      if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = before;
    }
  });

  test('compacte-kennisbasis-rails/AC-7 a path in .gitignore and in .git/info/exclude, not existing: green', async () => {
    const messages = await withExclude(
      { ...framework(`See \`${LOCAL_PATH}\` for details.`), '.gitignore': 'scripts/kit/.cache/\n' },
      'scripts/kit/.cache/\n',
    );
    expect(messages).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 a path with a negation in .gitignore, not existing: red', async () => {
    const path = 'scripts/kit/.cache/keep.json';
    const fresh = await added(
      { ...BASE, '.gitignore': 'scripts/kit/.cache/*\n!scripts/kit/.cache/keep.json\n' },
      framework(`See \`${path}\` for details.`),
    );
    expect(fresh.some(({ message }) => message.includes(path))).toBe(true);
  });

  const report = (messages: Message[]): string => messages.map(({ message }) => message).join('\n');

  test('compacte-kennisbasis-rails/AC-7 a global excludesFile named .gitignore outside the repo: red', async () => {
    const map = mkdtempSync(path.join(tmpdir(), 'archief-check-docs-global-'));
    writeFileSync(path.join(map, '.gitignore'), 'scripts/kit/.cache/\n');
    writeFileSync(path.join(map, 'gitconfig'), `[core]\n\texcludesFile = ${path.join(map, '.gitignore')}\n`);
    const before = process.env.GIT_CONFIG_GLOBAL;
    process.env.GIT_CONFIG_GLOBAL = path.join(map, 'gitconfig');
    try {
      const root = repo({ ...BASE, ...framework(`See \`${LOCAL_PATH}\` for details.`) });
      expect(report(await docsViolations(root))).toContain(LOCAL_PATH);
    } finally {
      if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL;
      else process.env.GIT_CONFIG_GLOBAL = before;
    }
  });

  test('compacte-kennisbasis-rails/AC-7 a relative core.excludesFile conf/.gitignore in the repo, not tracked: red', async () => {
    const root = repo({ ...BASE, ...framework(`See \`${LOCAL_PATH}\` for details.`) });
    execFileSync('git', ['config', 'core.excludesFile', 'conf/.gitignore'], { cwd: root });
    mkdirSync(path.join(root, 'conf'), { recursive: true });
    writeFileSync(path.join(root, 'conf', '.gitignore'), 'scripts/kit/.cache/\n');
    expect(report(await docsViolations(root))).toContain(LOCAL_PATH);
  });

  test('compacte-kennisbasis-rails/AC-7 a nested tracked scripts/kit/.gitignore with .cache/, not existing: green', async () => {
    const path = 'scripts/kit/.cache/y.json';
    const fresh = await added(
      { ...BASE, 'scripts/kit/.gitignore': '.cache/\n' },
      framework(`See \`${path}\` for details.`),
    );
    expect(fresh).toStrictEqual([]);
  });

  // Git cannot track a path behind a symlink (such as `node_modules/.bin` in the trial copy); not in .gitignore.
  /** The reports about docs/framework.md in a repo with `vendorlink` as a symlink to a directory outside the repo. */
  async function withSymlink(line: string): Promise<Message[]> {
    const { symlinkSync } = await import('node:fs');
    const root = repo({ ...BASE, ...framework(line) });
    const somewhere = mkdtempSync(path.join(tmpdir(), 'archief-check-docs-ergens-'));
    symlinkSync(somewhere, path.join(root, 'vendorlink'), 'dir');
    execFileSync('git', ['add', '-A'], { cwd: root });
    return (await docsViolations(root)).filter(({ message }) => message.includes('docs/framework.md'));
  }

  test('compacte-kennisbasis-rails/AC-7 a path behind a symlink (vendorlink/x.json): green', async () => {
    expect(await withSymlink('See `vendorlink/x.json` for details.')).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-7 a non-existing path next to a symlink: red', async () => {
    const messages = await withSymlink('See `vendorlink/x.json` and `scripts/kit/weg2.mjs` for details.');
    expect(messages.map(({ message }) => message).join('\n')).toContain('scripts/kit/weg2.mjs');
    expect(messages.some(({ message }) => message.includes('vendorlink/x.json'))).toBe(false);
  });

  // Every backtick word with an extension or a trailing `/` is a path, also in the root or under an unknown directory.
  test.each(['missing.json', 'unknown-dir/file.md', 'unknown-dir/'])(
    'compacte-kennisbasis-rails/AC-7 a non-existing path outside a tracked directory (%s): red',
    async (path) => {
      const fresh = await added(BASE, framework(`See \`${path}\` for details.`));
      expect(fresh.some(({ message }) => message.includes(path))).toBe(true);
    },
  );

  test('compacte-kennisbasis-rails/AC-7 a path from a tracked top directory does not match a deeper path: red', async () => {
    const base = { ...BASE, 'docs/dod.md': '# Dod\n', 'x/docs/operations/weg.md': '# Elsewhere\n' };
    const fresh = await added(base, framework('See `docs/operations/weg.md` for details.'));
    expect(fresh.some(({ message }) => message.includes('docs/operations/weg.md'))).toBe(true);
  });

  test.each(['package.json', 'echt.mjs', 'kit/'])(
    'compacte-kennisbasis-rails/AC-7 an existing file or a bare name that ends a tracked path (%s): green',
    async (path) => {
      expect(await added(BASE, framework(`See \`${path}\` for details.`))).toStrictEqual([]);
    },
  );
});

describe('compacte-kennisbasis-rails/AC-8: R-ids in .claude/rules/* and the rulebook', () => {
  const LINE = 'R-DB-03 Every table has RLS enabled and forced (0042)';
  const book = (...lines: string[]): Record<string, string> => ({
    'docs/framework.md': `# Framework\n\nThese rules always apply.\n\n${lines.join('\n')}\n`,
  });
  const pathRule = (...lines: string[]): Record<string, string> => ({
    '.claude/rules/database.md': `# Database\n\n${lines.join('\n')}\n`,
  });

  test('compacte-kennisbasis-rails/AC-8 an R-id in .claude/rules/* that is not in the rulebook: red', async () => {
    const fresh = await added(book('R-DB-01 Something else (0042)'), pathRule(LINE));
    const message = fresh.find(({ message }) => message.includes('R-DB-03'));
    expect(message, JSON.stringify(fresh)).toBeDefined();
    expect(message?.message).toContain('.claude/rules/database.md');
  });

  test('compacte-kennisbasis-rails/AC-8 an R-id in .claude/rules/* without a rulebook: red', async () => {
    const fresh = await added({}, pathRule(LINE));
    expect(fresh.some(({ message }) => message.includes('R-DB-03'))).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-8 an R-id that is literally in the rulebook: green', async () => {
    expect(await added({}, { ...book(LINE), ...pathRule(LINE) })).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-8 several R-ids: only the missing id is red', async () => {
    const fresh = await added({}, { ...book(LINE), ...pathRule(LINE, 'R-DB-04 Every policy has a test (0042)') });
    expect(fresh.some(({ message }) => message.includes('R-DB-04'))).toBe(true);
    expect(fresh.some(({ message }) => message.includes('R-DB-03'))).toBe(false);
  });

  test('compacte-kennisbasis-rails/AC-8 an id with another number does not count as literally equal (R-DB-03 versus R-DB-030): red', async () => {
    const fresh = await added(book('R-DB-030 Something else (0042)'), pathRule(LINE));
    expect(fresh.some(({ message }) => message.includes('R-DB-03'))).toBe(true);
  });

  test('compacte-kennisbasis-rails/AC-8 a duplicate R-id in the rulebook: red and the id is named', async () => {
    const fresh = await added({}, book(LINE, 'R-DB-04 Another rule (0042)', 'R-DB-03 One more rule (0048)'));
    const message = fresh.find(({ message }) => message.includes('R-DB-03'));
    expect(message, JSON.stringify(fresh)).toBeDefined();
    expect(message?.message).toContain('docs/framework.md');
  });

  test('compacte-kennisbasis-rails/AC-8 unique R-ids in the rulebook: green', async () => {
    expect(await added({}, book(LINE, 'R-DB-04 Another rule (0042)', 'R-API-01 A route (0045)'))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-8 R-ids with a letter suffix are not duplicates', async () => {
    // krimp-op-normen/AC-1 allows `R-DOC-03a` and `R-DOC-03b`; they are different norms.
    expect(await added({}, book('- **R-DB-03a** A rule (0042)', '- **R-DB-03b** Another rule (0042)'))).toStrictEqual(
      [],
    );
  });

  test('compacte-kennisbasis-rails/AC-8 without R-ids: green', async () => {
    expect(
      await added({}, { ...book('An ordinary line without an id.'), ...pathRule('A path rule without an id.') }),
    ).toStrictEqual([]);
  });
});
