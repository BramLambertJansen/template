import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { factsCalls, factsBytes, scenarioFacts } from '../../scripts/kit/reading-path-facts.mjs';
import { unitMessages, PATH_RULES, SCENARIOS } from '../../scripts/kit/reading-path.mjs';
import { expectAbsent } from '../support/absence';
import { worktree } from '../../scripts/kit/facts-sections.mjs';

// Spec meting-stuurt (ADR 0070): the reading-path against the base (AC-1), in the summary of the CI job (AC-3), with
// the facts calls from the scenario files (AC-4) and a ceiling that does not grow with the repo (AC-6).
const root = process.cwd();
const KB = 1024;
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
}

function write(dir: string, files: Record<string, string>) {
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
}

/** A repo with `base` committed as origin/main and `now` after that in the worktree (added, not committed). */
function repo(base: Record<string, string>, now: Record<string, string> = {}): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'metrics-steers-'));
  dirs.push(dir);
  git(dir, 'init', '-q');
  write(dir, { 'package.json': '{}\n', ...base });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  write(dir, now);
  git(dir, 'add', '-A');
  return dir;
}

// One run over the real repo takes 96 s where git runs through a wrapper (a cloud session), hence the limit.
function readPath(cwd: string, args: string[] = [], env: Record<string, string> = {}) {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/kit/reading-path.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 240_000,
    env: { ...process.env, ...env },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const x = (bytes: number) => `${'x'.repeat(bytes - 1)}\n`;
const lines = (n: number) => 'r\n'.repeat(n);
const SPEC = (bytes: number) => `---\nstatus: voorstel\n---\n${x(bytes)}`;
function field(x: unknown, ...names: string[]): unknown {
  for (const n of names) x = typeof x === 'object' && x !== null ? new Map(Object.entries(x)).get(n) : undefined;
  return x;
}
const line = (out: string, name: string) => out.split('\n').find((l) => l.startsWith(`${name}: `)) ?? '';

describe('meting-stuurt/AC-1: "let op" only against the base', { timeout: 60_000 }, () => {
  test('meting-stuurt/AC-1 scenario: 1023 bytes of growth no "let op", 1024 does; equal says "equal to the base"', () => {
    const base = { 'docs/golden-path.md': x(2000) };
    const equal = readPath(repo(base));
    expect(equal.status).toBe(0);
    expect(equal.stdout).toMatch(/^basis: [0-9a-f]{40}$/m);
    expect(line(equal.stdout, 'nieuwe-feature')).toContain('equal to the base');
    const net = readPath(repo(base, { 'docs/golden-path.md': x(2000 + 1023) }));
    expect(line(net.stdout, 'nieuwe-feature')).toContain('was 2000');
    expect(line(net.stdout, 'nieuwe-feature')).not.toContain('let op');
    const growth = readPath(repo(base, { 'docs/golden-path.md': x(2000 + KB) }));
    expect(line(growth.stdout, 'nieuwe-feature')).toContain('let op: 1024 bytes grown against the base (was 2000)');
    expect(line(growth.stdout, 'review')).not.toContain('let op');
  });

  test('meting-stuurt/AC-1: a base from before the rename has the file under its old name; it is compared, not counted as new', () => {
    const map = readFileSync('.kit/rename-map.json', 'utf8');
    const former = /"old": "([^"]+)", "new": "docs\/golden-path\.md"/.exec(map)?.[1] ?? '';
    expect(former).not.toBe('');
    const moved = readPath(repo({ [former]: x(2000) }, { 'docs/golden-path.md': x(2000 + KB) }));
    expect(line(moved.stdout, 'nieuwe-feature')).toContain('let op: 1024 bytes grown against the base (was 2000)');
  });

  test('meting-stuurt/AC-1 above the threshold and equal: threshold added, without "let op"', () => {
    const r = readPath(repo({ 'docs/golden-path.md': x(89 * KB) }));
    expect(line(r.stdout, 'nieuwe-feature')).toContain('threshold 88 KB');
    expect(line(r.stdout, 'nieuwe-feature')).toContain('above the threshold, equal to the base');
    expect(r.stdout).not.toContain('let op');
  });

  test.each([
    {
      name: 'a spec newly goes above the target value',
      before: SPEC(9 * KB),
      after: SPEC(11 * KB),
      expected: /let op: specs: docs\/specs\/a\.md 11 KB, nieuw boven/,
    },
    {
      name: 'a spec above it grows 1 KB',
      before: SPEC(11 * KB),
      after: SPEC(12 * KB),
      expected: /let op: specs: docs\/specs\/a\.md 12 KB, boven de streefwaarde gegroeid \(was 11 KB\)/,
    },
    { name: 'a spec above it grows less than 1 KB', before: SPEC(11 * KB), after: SPEC(12 * KB - 1), expected: null },
    { name: 'a spec above it stays equal', before: SPEC(11 * KB), after: SPEC(11 * KB), expected: null },
  ])('meting-stuurt/AC-1 per unit: $name', ({ before, after, expected }) => {
    const r = readPath(repo({ 'docs/specs/a.md': before }, { 'docs/specs/a.md': after }));
    expect(r.status).toBe(0);
    if (expected === null) {
      expectAbsent(r.stdout, /let op: specs/, {
        recognizes: ['let op: specs: docs/specs/a.md 12 KB, boven de streefwaarde gegroeid'],
        allows: ['let op: rules: .claude/rules/a.md 66 regels'],
      });
    } else expect(r.stdout).toMatch(expected);
  });

  test('meting-stuurt/AC-1 per unit in lines: 5 lines of growth above the target value', () => {
    const four = readPath(repo({ '.claude/rules/a.md': lines(61) }, { '.claude/rules/a.md': lines(65) }));
    expectAbsent(four.stdout, /let op: rules/, {
      recognizes: ['let op: rules: .claude/rules/a.md 66 regels, boven de streefwaarde gegroeid'],
      allows: ['let op: specs: docs/specs/a.md 12 KB'],
    });
    const five = readPath(repo({ '.claude/rules/a.md': lines(61) }, { '.claude/rules/a.md': lines(66) }));
    expect(five.stdout).toMatch(
      /let op: rules: \.claude\/rules\/a\.md 66 regels, boven de streefwaarde gegroeid \(was 61 regels\)/,
    );
  });

  test('meting-stuurt/AC-1 unitMessages compares by name; a new name above the target value is reported', () => {
    const now = { specs: [{ name: 'b.md', value: 11 * KB }], adrs: [{ name: 'oud.md', value: 3 * KB }] };
    const base = { specs: [{ name: 'a.md', value: 11 * KB }], adrs: [{ name: 'oud.md', value: 9 * KB }] };
    expect(unitMessages(now, base)).toStrictEqual(['let op: specs: b.md 11 KB, nieuw boven de streefwaarde 10 KB']);
  });

  test('meting-stuurt/AC-1 without origin/main: one line, no comparison, exit 0', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'metrics-steers-'));
    dirs.push(dir);
    git(dir, 'init', '-q');
    write(dir, { 'docs/golden-path.md': x(60 * KB) });
    git(dir, 'add', '-A');
    const r = readPath(dir);
    expect(r.status).toBe(0);
    expect(r.stdout.split('\n')[0]).toBe(
      'base cannot be measured (no origin/main or merge-base); measurement without comparison',
    );
    expect(r.stdout).not.toContain('let op');
  });

  test('meting-stuurt/AC-1 --base and --ref together; leespad writes nothing', () => {
    const dir = repo({ 'docs/golden-path.md': x(2000) });
    write(dir, { 'docs/golden-path.md': x(4000) });
    git(dir, 'commit', '-qam', 'growth');
    const status = git(dir, 'status', '--porcelain');
    const r = readPath(dir, ['--ref', 'HEAD', '--base', 'HEAD~1', '--json']);
    expect(r.status, r.stderr).toBe(0);
    const data: unknown = JSON.parse(r.stdout);
    expect(data).toMatchObject({ base: { ref: 'HEAD~1', scenarios: { 'nieuwe-feature': { total: 2000 } } } });
    expect(data).toMatchObject({ scenarios: { 'nieuwe-feature': { total: 4000 } } });
    expect(git(dir, 'status', '--porcelain')).toBe(status);
  });

  test('meting-stuurt/AC-1 the base is the merge-base, not the head of origin/main', () => {
    const dir = repo({ 'docs/golden-path.md': x(2000) });
    const split = git(dir, 'rev-parse', 'HEAD');
    // main moves on with a large growth that does not belong to this branch.
    git(dir, 'checkout', '-q', '-b', 'main-onward');
    write(dir, { 'docs/golden-path.md': x(9000) });
    git(dir, 'commit', '-qam', 'main onward');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(dir, 'checkout', '-q', split);
    write(dir, { 'docs/golden-path.md': x(2500) });
    git(dir, 'add', '-A');
    const r = readPath(dir, ['--json']);
    expect(r.status, r.stderr).toBe(0);
    expect(JSON.parse(r.stdout)).toMatchObject({
      base: { ref: split, scenarios: { 'nieuwe-feature': { total: 2000 } } },
      scenarios: { 'nieuwe-feature': { total: 2500 } },
    });
  });

  test.each([['--base', 'does-not-exist-xyz'], ['--base', '-x'], ['--base=--upload-pack=touch pwn']])(
    'meting-stuurt/AC-1 invalid base %s: exit 1',
    (...args) => {
      const r = readPath(repo({ 'docs/golden-path.md': x(10) }), args);
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/leespad: (ongeldige|onbekende) ref/);
    },
  );
});

describe('meting-stuurt/AC-3: notices in the summary of the CI job', { timeout: 60_000 }, () => {
  function summary() {
    const dir = mkdtempSync(path.join(tmpdir(), 'metrics-steers-sum-'));
    dirs.push(dir);
    const file = path.join(dir, 'summary.md');
    writeFileSync(file, '');
    return file;
  }

  test('meting-stuurt/AC-3 leespad writes its output against the base to $GITHUB_STEP_SUMMARY', () => {
    const file = summary();
    const r = readPath(repo({ 'docs/golden-path.md': x(2000) }, { 'docs/golden-path.md': x(4000) }), [], {
      GITHUB_STEP_SUMMARY: file,
    });
    expect(r.status).toBe(0);
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('### pnpm reading-path (against the base)');
    expect(text).toMatch(/nieuwe-feature: .*let op: 2000 bytes grown/);
  });

  test('meting-stuurt/AC-3 ratchet writes its notices to $GITHUB_STEP_SUMMARY, also when it is red', () => {
    const dir = repo({ '.kit/baseline.json': '{}\n', 'src/leeg.ts': 'export {};\n' });
    // AGENTS.md at 90 % of the limit (notice) and CLAUDE.md above the limit (a new violation: red).
    write(dir, { 'AGENTS.md': `${'x'.repeat(829)}\n`.repeat(10), 'CLAUDE.md': 'r\n'.repeat(60) });
    git(dir, 'add', '-A');
    const file = summary();
    const r = spawnSync(process.execPath, [path.join(root, 'scripts/kit/ratchet.mjs')], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 60_000,
      env: { ...process.env, GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: file },
    });
    expect(r.status).toBe(1);
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('### ratchet: notices');
    expect(text).toMatch(/check-docs: let op: .*AGENTS\.md/);
  });

  test('meting-stuurt/AC-3 without $GITHUB_STEP_SUMMARY leespad writes no summary', () => {
    const dir = repo({ 'docs/golden-path.md': x(10) });
    const r = readPath(dir, [], { GITHUB_STEP_SUMMARY: '' });
    expect(r.status).toBe(0);
    expect(git(dir, 'status', '--porcelain')).toBe('');
  });
});

describe('meting-stuurt/AC-4: facts calls from the scenario files', { timeout: 60_000 }, () => {
  const read = (filePath: string) => worktree.read(filePath);

  test.each([
    ['nieuwe-feature', ['gates', 'specs', 'fase', 'adr', 'routes', 'permissies', 'foutcodes']],
    ['lichte-fix', ['gates', 'specs', 'fase', 'routes', 'permissies', 'foutcodes']],
    ['review', ['gates', 'specs', 'fase']],
  ])('meting-stuurt/AC-4 %s: the sections from its files, every call line recognized', (name, sections) => {
    const paths = new Map(Object.entries(SCENARIOS)).get(name) ?? [];
    const out = scenarioFacts(paths, read);
    expect(out).toStrictEqual({ sections, all: false, without: [] });
  });

  test('meting-stuurt/AC-4 nieuwe-feature counts the path rules of an app feature', () => {
    expect(PATH_RULES).toStrictEqual({
      'nieuwe-feature': ['.claude/rules/api.md', '.claude/rules/web.md', '.claude/rules/database.md'],
    });
  });

  test('meting-stuurt/AC-4 injection, "Begin met" lines, hoofdstuk, bare call and --all', () => {
    const text = [
      '!`node scripts/kit/facts.mjs specs routes`',
      '1. Begin met de feiten: `node scripts/kit/facts.mjs adr --all`, daarna `node scripts/kit/facts.mjs tokens`.',
      '- Begin met taakrelevante feiten (`node scripts/kit/facts.mjs gates`); regelboek: `facts.mjs chapter 8`.',
      'Elsewhere: `node scripts/kit/facts.mjs components` does not count.',
      '!`node scripts/kit/facts.mjs chapter 8`',
    ].join('\n');
    expect(factsCalls(text)).toStrictEqual({
      calls: [
        { sections: ['specs', 'routes'], all: false },
        { sections: ['adr'], all: true },
        { sections: ['gates'], all: false },
      ],
      without: [],
    });
  });

  test('meting-stuurt/AC-4 fixture: a call outside backticks fails (line without a recognized call)', () => {
    const out = factsCalls('# Agent\n\n1. Begin met de feiten: node scripts/kit/facts.mjs gates specs.\n');
    expect(out).toStrictEqual({ calls: [], without: [3] });
  });

  test('shared-agents/AC-12: a facts step without a call counts the line "- Facts:" of the last section', () => {
    const step = '1. Start with the facts for this task: what exists.';
    const script = 'scripts/kit/facts.mjs';
    const call = `node ${script} adr specs`;
    const facts = `- Facts: \`${call}\`, with \`routes\` for API work.`;

    expect(factsCalls(`${step}\n\n## In this repository\n\n${facts}\n`)).toStrictEqual({
      calls: [{ sections: ['adr', 'specs'], all: false }],
      without: [],
    });
    expect(factsCalls(`${step}\n\n- Facts: ${call}.\n`)).toStrictEqual({
      calls: [],
      without: [1],
    });
    expect(factsCalls(`${facts}\n`)).toStrictEqual({ calls: [], without: [] });
  });

  test('meting-stuurt/AC-4 if feiten fails, that part is "onbekend" with a reason, never 0 bytes', async () => {
    const code = {
      section: () => Promise.reject(new Error('routes cannot be loaded')),
      next: () => Promise.resolve('0071'),
    };
    const out = await factsBytes({ sections: ['gates'], all: false }, worktree, code);
    expect(out).toStrictEqual({ bytes: null, reason: 'routes cannot be loaded' });
  });

  test('meting-stuurt/AC-4 CLI in the real repo: files, facts and path rules per scenario', () => {
    const r = readPath(root, ['--json']);
    expect(r.status, r.stderr).toBe(0);
    const data: unknown = JSON.parse(r.stdout);
    expect(data).toMatchObject({
      scenarios: {
        'nieuwe-feature': { pathRules: { missing: [] } },
        review: { facts: { sections: ['gates', 'specs', 'fase'] }, pathRules: { bytes: 0 } },
      },
    });
    const sections = field(data, 'scenarios', 'nieuwe-feature', 'facts', 'sections');
    expect(Array.isArray(sections) ? sections : []).toEqual(expect.arrayContaining(['adr', 'routes']));
    expect(r.stdout).not.toContain('"bytes": null');
    const text = readPath(root);
    expect(line(text.stdout, 'nieuwe-feature')).toMatch(/\(files \d+, facts \d+, path rules \d+;/);
    // Two full runs over the repo: 20 s alone, above the 60 s of this block in a full gate:fast run on a slow machine.
  }, 500_000);

  test('meting-stuurt/AC-4 factsBytes equals the output of facts.mjs', async () => {
    const { worktreeCode } = await import('../../scripts/kit/reading-path-facts.mjs');
    const sections = ['gates', 'specs', 'fase', 'adr', 'routes', 'permissies', 'foutcodes'];
    const out = await factsBytes({ sections, all: false }, worktree, worktreeCode());
    const cli = spawnSync(process.execPath, ['scripts/kit/facts.mjs', ...sections], { cwd: root, encoding: 'utf8' });
    expect(cli.status).toBe(0);
    expect(out).toStrictEqual({ bytes: Buffer.byteLength(cli.stdout) });
  });
});

describe('meting-stuurt/AC-6: the reading path does not grow with the repo', { timeout: 60_000 }, () => {
  const EXTRA_SPECS = Array.from({ length: 200 }, (_x, i) => `extra-${String(i).padStart(3, '0')}.md`);
  // CHANGED (roadmap-removed, ADR 0134): only specs and ADRs grow, the roadmap is gone. 150 extra ADRs instead of 50,
  // because without the 50 roadmap items the growth with --all stayed under the 10 KB that the last test wants.
  const EXTRA_ADRS = Array.from({ length: 150 }, (_x, i) => `${String(200 + i).padStart(4, '0')}-extra-besluit.md`);

  // ADR 0104: built follows from the AC coverage, so the reader has a tree with a test file that names the AC of every
  // built extra spec (a reader without a tree gives every spec an empty `gebouwd`, and then the list shows them as
  // approved).
  const EXTRA_TEST = 'test/extra.test.ts';
  const extraTest = EXTRA_SPECS.slice(0, 100)
    .map((name) => `test('${name.slice(0, -3)}/AC-1: something', () => {});\n`)
    .join('');
  const boom = () => {
    const real = worktree.boom?.() ?? { files: [], read: () => null };
    return {
      files: [...real.files, EXTRA_TEST],
      read: (filePath: string) => (filePath === EXTRA_TEST ? extraTest : real.read(filePath)),
    };
  };

  /** The worktree plus 200 specs (100 built by coverage, 100 withdrawn) and 150 accepted ADRs. */
  const grown = {
    boom,
    read: (filePath: string) => {
      const spec = /^docs\/specs\/(extra-(\d+))\.md$/.exec(filePath);
      if (spec !== null)
        return Number(spec[2]) < 100
          ? `---\nstatus: goedgekeurd\n---\n\n- **${spec[1] ?? ''}/AC-1** — Given something, then this.\n`
          : '---\nstatus: vervallen\n---\n';
      const adr = /^docs\/adr\/(\d{4})-extra-besluit\.md$/.exec(filePath);
      if (adr !== null) return `# ${adr[1] ?? ''} — Extra decision\n\nStatus: geaccepteerd\n`;
      return worktree.read(filePath);
    },
    list: (map: string) => [
      ...worktree.list(map),
      ...(map === 'docs/specs' ? EXTRA_SPECS : map === 'docs/adr' ? EXTRA_ADRS : []),
    ],
  };
  const code = {
    section: () => Promise.resolve({ content: 'equal on both sides' }),
    next: () => Promise.resolve('0250 (template, up to 0099) · 0100 (app, from 0100)'),
  };

  test.each(Object.entries(SCENARIOS))('meting-stuurt/AC-6 %s: at most 1 KB of growth', async (_name, paths) => {
    const { without, ...call } = scenarioFacts(paths, (filePath: string) => worktree.read(filePath));
    expect(without).toStrictEqual([]);
    const now = await factsBytes(call, worktree, code);
    const later = await factsBytes(call, grown, code);
    expect(now.bytes).not.toBeNull();
    expect(later.bytes).not.toBeNull();
    expect(Math.abs((later.bytes ?? 0) - (now.bytes ?? 0))).toBeLessThanOrEqual(KB);
  });

  test('meting-stuurt/AC-6 the growth is real: with --all the same output does grow', async () => {
    const call = { sections: ['specs', 'adr', 'fase'], all: true };
    const now = await factsBytes(call, worktree, code);
    const later = await factsBytes(call, grown, code);
    expect((later.bytes ?? 0) - (now.bytes ?? 0)).toBeGreaterThan(10 * KB);
  });
});
