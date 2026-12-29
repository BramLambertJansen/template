import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { envWith } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// Spec leesbudget (ADR 0065), rails ACs leesbudget/AC-1 to AC-7. Expected shape (the build PR makes the exports):
// - scripts/kit/check-docs.mjs: docsViolations(root) (exists) without a budget for chapter, rulebook, spec and ADR;
//   AGENTS.md (9 KB, 100 lines) and CLAUDE.md (50 lines, key `docs:CLAUDE.md:regels:<n>`) stay red.
//   docsMessages(root): Promise<string[]> | string[] with "let op: <eenheid> op <n> % van de grens; verplaats naar een
//   lagere laag" from ceil(0,85 × grens). normViolations({ boek, lijst, bytes }): Violation[] (AC-6,
//   now krimp-op-normen).
// - scripts/kit/ratchet.mjs: prints the notices (exit unchanged); a shrink violation never goes into the baseline.
// - scripts/kit/reading-path.mjs: chapterText(framework, n): string | null; leespad() counts of docs/framework.md only
//   the text before the first `## ` heading plus chapter 8 with 8a, 8b…; metingen(paden, lees) per kind
//   { streefwaarde, eenheid, aantal, boven, grootste: { naam, waarde }[] (max 5, descending) }; CLI --json also gives
//   `measurements` and per scenario `threshold` (and `aimTarget` for nieuwe-feature).
// - scripts/kit/facts.mjs: section `hoofdstuk <n>`.
// - scripts/kit/metrics-trend.mjs: trend(prs); `pnpm metrics --trend` (METING_GH).
const root = process.cwd();
const KB = 1024;
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function field(x: unknown, ...names: string[]): unknown {
  for (const n of names) x = isRecord(x) ? x[n] : undefined;
  return x;
}

async function load(file: string): Promise<Record<string, unknown> | undefined> {
  try {
    const mod: unknown = await import(pathToFileURL(path.join(root, file)).href);
    return isRecord(mod) ? mod : undefined;
  } catch {
    return undefined;
  }
}

/** The export `name` of `file` as a function; if it is missing, the test fails on an assertion. */
async function func(file: string, name: string): Promise<(...args: unknown[]) => unknown> {
  const fn = (await load(file))?.[name];
  expect(typeof fn, `${file} exports ${name}()`).toBe('function');
  if (typeof fn !== 'function') throw new Error('unreachable');
  return (...args: unknown[]): unknown => Reflect.apply(fn, undefined, args);
}

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function write(dir: string, files: Record<string, string>) {
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
}

/** A git repo with the files (added, not committed), as in knowledge-base-budget.test.ts. */
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'leesbudget-'));
  dirs.push(dir);
  write(dir, {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    '.kit/baseline.json': '{}\n',
    ...files,
  });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  return dir;
}

/** Commits what is in the repo and sets origin/main on it, so the ratchet has a base (spec gate-basis). */
function withOrigin(dir: string): string {
  git(dir, 'commit', '-qm', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}

/** A text of exactly `bytes` bytes (ASCII) in `regels` lines, each ended by a line break. */
function text(bytes: number, lines = 1): string {
  const per = Math.floor(bytes / lines);
  const rest = bytes - per * lines;
  return Array.from({ length: lines }, (_r, i) => `${'x'.repeat(per - 1 + (i === 0 ? rest : 0))}\n`).join('');
}

const H = (n: string, content: string): string => `## ${n}. Heading ${n}\n\n${content}\n\n`;
const BEFORE = '# Framework\n\nINTRODUCTION before the first heading.\n\n';
const H8 = H('8', 'EIGHT_MAIN\n\n### 8.1 Sub\n\nmore eight');
const H8A = H('8a', 'EIGHT_A');
const H8B = H('8b', 'EIGHT_B');
/** A rulebook with preamble, §1, §7, §8 with 8a and 8b, §9, §11a, §13 and §80. */
const FRAMEWORK =
  BEFORE +
  H('1', 'ONE') +
  H('7', 'SEVEN') +
  H8 +
  H8A +
  H8B +
  H('9', 'NINE') +
  H('11a', 'ELEVEN_A') +
  H('13', 'THIRTEEN') +
  H('80', 'EIGHTY');

const SPEC_HEADING = (name: string): string => `---\nstatus: voorstel\nnamespace: ${name}\n---\n\n`;
const ADR_HEADING = (nr: string): string => `# ${nr} — Demo\n\nStatus: voorgesteld\n\n`;
const budgetKeys = (v: { key: string }[]) => v.map(({ key }) => key).filter((k) => /:(budget|regels):/.test(k));

async function docsViolations(dir: string): Promise<{ key: string; message: string }[]> {
  const fn = await func('scripts/kit/check-docs.mjs', 'docsViolations');
  const out: unknown = await fn(dir);
  expect(Array.isArray(out)).toBe(true);
  return (Array.isArray(out) ? out : []).map((v: unknown) => ({
    key: String(field(v, 'key')),
    message: String(field(v, 'message')),
  }));
}

async function docsMessages(dir: string): Promise<string[]> {
  const fn = await func('scripts/kit/check-docs.mjs', 'docsMessages');
  const out: unknown = await fn(dir);
  expect(Array.isArray(out), 'docsMessages gives a list of text').toBe(true);
  return (Array.isArray(out) ? out : []).map(String);
}

// A temporary repo without origin/main is red locally and in CI (spec gate-basis); a test that expects the whole
// ratchet green therefore first sets an origin/main with `withOrigin`.
function node(cwd: string, [script = '', ...args]: string[], env: Record<string, string> = { GITHUB_ACTIONS: '' }) {
  const r = spawnSync(process.execPath, [path.join(root, script), ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 60_000,
    env: envWith(process.env, { METING_DIR: undefined, METING_GH: undefined, METING_GH_TIMEOUT_MS: undefined, ...env }), // GEWIJZIGD (english-conversion-expand/AC-44)
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}\n${r.stderr}` };
}

describe('leesbudget/AC-1: only AGENTS.md and CLAUDE.md have a hard limit', { timeout: 60_000 }, () => {
  test.each([
    ['docs/framework.md of 60 KB', 'docs/framework.md', text(60 * KB)],
    ['a spec of 50 KB', 'docs/specs/groot.md', SPEC_HEADING('groot') + text(50 * KB)],
    ['an ADR of 9 KB', 'docs/adr/0070-groot.md', ADR_HEADING('0070') + text(9 * KB)],
    ['an ADR of 9 KB in archief/', 'docs/adr/archief/0071-groot.md', ADR_HEADING('0071') + text(9 * KB)],
    ['a chapter of 20 KB', 'docs/framework.md', BEFORE + H('8', text(20 * KB)) + H('9', 'NINE')],
  ])('leesbudget/AC-1 %s: no budget violation', async (_name, file, content) => {
    expect(budgetKeys(await docsViolations(repo({ [file]: content })))).toStrictEqual([]);
  });

  test.each([
    [
      'AGENTS.md of 9 KB + 1 byte',
      { file: 'AGENTS.md', content: text(9 * KB + 1, 100), entryKey: 'docs:AGENTS.md:budget:9217' },
    ],
    [
      'AGENTS.md with 101 lines',
      { file: 'AGENTS.md', content: text(2000, 101), entryKey: 'docs:AGENTS.md:regels:101' },
    ],
    ['CLAUDE.md with 51 lines', { file: 'CLAUDE.md', content: text(1000, 51), entryKey: 'docs:CLAUDE.md:regels:51' }],
  ])('leesbudget/AC-1 %s: violation with the expected key', async (_name, { file, content, entryKey }) => {
    const v = await docsViolations(repo({ [file]: content }));
    expect(budgetKeys(v)).toStrictEqual([entryKey]);
    expect(v.find(({ key }) => key === entryKey)?.message).toContain(file);
  });

  test.each([
    ['AGENTS.md at 9 KB and 100 lines', 'AGENTS.md', text(9 * KB, 100)],
    ['CLAUDE.md with 50 lines', 'CLAUDE.md', text(1000, 50)],
  ])('leesbudget/AC-1 %s (equal to the limit): no violation', async (_name, file, content) => {
    expect(budgetKeys(await docsViolations(repo({ [file]: content })))).toStrictEqual([]);
  });

  test('leesbudget/AC-1 rule 8: framework §13 and §8a are valid when the rulebook has that heading; §14 without a heading is not', async () => {
    const dir = repo({
      'docs/framework.md': FRAMEWORK,
      'docs/x.md': 'See framework §13, framework §8a and framework §14.\n',
    });
    const keys = (await docsViolations(dir)).map(({ key }) => key).filter((k) => k.includes(':paragraaf:'));
    expect(keys).toStrictEqual(['docs:docs/x.md:paragraaf:§14']);
  });

  test('leesbudget/AC-1 rule 8: the anchors §1–§12 and §11a stay valid', async () => {
    const dir = repo({
      'docs/framework.md': FRAMEWORK,
      'docs/x.md': 'framework §1, framework §12 and framework §11a.\n',
    });
    expect((await docsViolations(dir)).filter(({ key }) => key.includes(':paragraaf:'))).toStrictEqual([]);
  });

  test('leesbudget/AC-1 .kit/baseline.json no longer has a budget entry for rulebook, spec or ADR', () => {
    const baseline: unknown = JSON.parse(readFileSync(path.join(root, '.kit/baseline.json'), 'utf8'));
    const list = field(baseline, 'check-docs');
    const keys = Array.isArray(list) ? list.map(String) : [];
    expect(keys.filter((k) => /^docs:(adr:\d{4}|docs\/.+\.md):budget:/.test(k))).toStrictEqual([]);
  });

  // CHANGED (gate-basis/AC-5): without origin/main the ratchet is now red; the fixture gets a base. AC text holds.
  test('leesbudget/AC-1 ratchet: an existing overrun of AGENTS.md in the baseline is green, growth red', () => {
    const dir = withOrigin(repo({ 'AGENTS.md': text(9 * KB + 100, 100) }));
    expect(node(dir, ['scripts/kit/ratchet.mjs', '--update']).status).toBe(0);
    expect(readFileSync(path.join(dir, '.kit/baseline.json'), 'utf8')).toContain('docs:AGENTS.md:budget:9316');
    expect(node(dir, ['scripts/kit/ratchet.mjs']).status).toBe(0);
    writeFileSync(path.join(dir, 'AGENTS.md'), text(9 * KB + 101, 100));
    const growth = node(dir, ['scripts/kit/ratchet.mjs']);
    expect(growth.status).toBe(1);
    expect(growth.stderr).toContain('AGENTS.md');
  });

  test('leesbudget/AC-1 ratchet --update does not put an oversized rulebook in the baseline', () => {
    const dir = repo({ 'docs/framework.md': text(45 * KB) });
    expect(node(dir, ['scripts/kit/ratchet.mjs', '--update']).status).toBe(0);
    expect(readFileSync(path.join(dir, '.kit/baseline.json'), 'utf8')).not.toContain('framework.md:budget');
  });
});

const MESSAGE = (unit: string, percent: number) =>
  new RegExp(`^let op: .*${unit.replace('.', '\\.')}.* at ${String(percent)} % of the limit; move to a lower layer`);

describe('leesbudget/AC-2: notice from 85 % of a hard limit', { timeout: 60_000 }, () => {
  test.each([
    ['AGENTS.md at 7834 bytes (ceil(0,85 × 9216))', { file: 'AGENTS.md', content: text(7834, 10), percent: 85 }],
    ['AGENTS.md at exactly 9216 bytes (the limit)', { file: 'AGENTS.md', content: text(9 * KB, 10), percent: 100 }],
    ['AGENTS.md with 85 lines', { file: 'AGENTS.md', content: text(1000, 85), percent: 85 }],
    ['CLAUDE.md with 43 lines (ceil(0,85 × 50))', { file: 'CLAUDE.md', content: text(500, 43), percent: 86 }],
    ['CLAUDE.md with 50 lines (the limit)', { file: 'CLAUDE.md', content: text(500, 50), percent: 100 }],
  ])('leesbudget/AC-2 %s: notice, no violation', async (_name, { file, content, percent }) => {
    const dir = repo({ [file]: content });
    const messages = await docsMessages(dir);
    expect(messages.filter((m) => MESSAGE(file, percent).test(m))).toHaveLength(1);
    expect(budgetKeys(await docsViolations(dir))).toStrictEqual([]);
  });

  test.each([
    ['AGENTS.md at 7833 bytes and 84 lines', 'AGENTS.md', text(7833, 84)],
    ['CLAUDE.md with 42 lines', 'CLAUDE.md', text(500, 42)],
  ])('leesbudget/AC-2 %s (below the threshold): no notice', async (_name, file, content) => {
    const messages = await docsMessages(repo({ [file]: content }));
    expect(messages.filter((m) => m.includes(file))).toStrictEqual([]);
  });

  // CHANGED (gate-basis/AC-5): without origin/main the ratchet is now red; the fixture gets a base. AC text holds.
  test('leesbudget/AC-2 pnpm ratchet prints the notice and stays at exit 0', () => {
    const dir = withOrigin(repo({ 'AGENTS.md': text(8300, 10) }));
    expect(node(dir, ['scripts/kit/ratchet.mjs', '--update']).status).toBe(0);
    const r = node(dir, ['scripts/kit/ratchet.mjs']);
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/let op: .*AGENTS\.md.* at 90 % of the limit; move to a lower layer/);
  });

  test('leesbudget/AC-2 pnpm reading-path prints the notice and stays at exit 0', () => {
    const r = node(repo({ 'AGENTS.md': text(8300, 10) }), ['scripts/kit/reading-path.mjs']);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/let op: .*AGENTS\.md.* at 90 % of the limit; move to a lower layer/);
  });
});

const EXPECTED_8 = BEFORE + H8 + H8A + H8B;

describe('leesbudget/AC-3: leespad counts §8 and shows measurements', { timeout: 60_000 }, () => {
  test('leesbudget/AC-3 chapterText: preamble plus chapter with letter subchapters; unknown gives null', async () => {
    const fn = await func('scripts/kit/reading-path.mjs', 'chapterText');
    expect(fn(FRAMEWORK, '8')).toBe(EXPECTED_8);
    expect(fn(FRAMEWORK, '13')).toBe(BEFORE + H('13', 'THIRTEEN'));
    expect(fn(FRAMEWORK, '11a')).toBe(BEFORE + H('11a', 'ELEVEN_A'));
    expect(fn(FRAMEWORK, '99')).toBeNull();
  });

  test('leesbudget/AC-3 leespad() counts only the preamble and §8 with 8a and 8b of docs/framework.md', async () => {
    const fn = await func('scripts/kit/reading-path.mjs', 'readPath');
    const content: Record<string, string> = { 'docs/framework.md': FRAMEWORK, 'AGENTS.md': FRAMEWORK };
    const out = fn((p: string) => content[p] ?? null, { fw: ['docs/framework.md'], other: ['AGENTS.md'] });
    expect(field(out, 'fw', 'bytes')).toBe(Buffer.byteLength(EXPECTED_8));
    expect(field(out, 'other', 'bytes')).toBe(Buffer.byteLength(FRAMEWORK));
  });

  test('leesbudget/AC-3 CLI --json: target and warning threshold per scenario', () => {
    const r = node(repo({ 'docs/framework.md': FRAMEWORK }), ['scripts/kit/reading-path.mjs', '--json']);
    expect(r.status).toBe(0);
    const data: unknown = JSON.parse(r.stdout);
    // CHANGED (ADR 0070 point 4): the build of meting-stuurt recalibrates the values on the honest measurement.
    expect(field(data, 'scenarios', 'nieuwe-feature', 'aimTarget')).toBe(50 * KB);
    expect(field(data, 'scenarios', 'nieuwe-feature', 'threshold')).toBe(88 * KB);
    expect(field(data, 'scenarios', 'lichte-fix', 'threshold')).toBe(22 * KB);
    expect(field(data, 'scenarios', 'review', 'threshold')).toBe(34 * KB);
    expect(field(data, 'scenarios', 'review', 'bytes')).toBe(Buffer.byteLength(EXPECTED_8));
  });

  // CHANGED (meting-stuurt/AC-1, ADR 0070 point 1): "let op" comes only from the difference with the base; without a
  // base the threshold is shown without "let op". The case with a base is in test/rails/metrics-steer-reading-path.test.ts.
  test('leesbudget/AC-3 CLI text: target and thresholds; above the threshold without a base no "let op"', () => {
    const r = node(repo({ 'docs/golden-path.md': text(89 * KB) }), ['scripts/kit/reading-path.mjs']);
    expect(r.status).toBe(0);
    // CHANGED (ADR 0070 point 4): recalibrated values.
    for (const kb of ['50 KB', '88 KB', '34 KB', '22 KB']) expect(r.stdout).toContain(kb);
    expect(r.stdout).toContain('base cannot be measured');
    expect(r.stdout).not.toContain('let op');
  });
});

/** A repo content with per kind one unit above and one at the target value. */
function measurementFixture(): Record<string, string> {
  const specs = Object.fromEntries(
    [1, 2, 3, 4, 5, 6, 7].map((i) => [
      `docs/specs/s${String(i)}.md`,
      SPEC_HEADING(`s${String(i)}`) + text((10 + i) * KB),
    ]),
  );
  return {
    'docs/framework.md': BEFORE + H('8', text(11 * KB)) + H('13', text(20 * KB)) + text(30 * KB),
    ...specs,
    'docs/specs/klein.md': SPEC_HEADING('klein') + 'short\n',
    'docs/specs/_template.md': text(90 * KB),
    'docs/adr/0070-groot.md': ADR_HEADING('0070') + text(9 * KB),
    'docs/adr/0071-klein.md': ADR_HEADING('0071') + 'short\n',
    '.claude/rules/lang.md': text(700, 61),
    '.claude/rules/precies.md': text(600, 60),
    '.claude/skills/groot/SKILL.md': text(3000, 201),
    '.claude/skills/klein/SKILL.md': text(300, 200),
    'docs/operations/runbook.md': text(70 * KB),
  };
}

async function measurements(files: Record<string, string>): Promise<unknown> {
  const fn = await func('scripts/kit/reading-path.mjs', 'measurements');
  return fn(Object.keys(files), (p: string) => files[p] ?? null);
}

describe('leesbudget/AC-3: measurements against target values', () => {
  test.each([
    ['chapters', { aim: 12 * KB, unit: 'bytes', above: 1 }],
    ['rulebook', { aim: 40 * KB, unit: 'bytes', above: 1 }],
    ['specs', { aim: 10 * KB, unit: 'bytes', above: 7 }],
    ['adrs', { aim: 6 * KB, unit: 'bytes', above: 1 }],
    ['rules', { aim: 60, unit: 'regels', above: 1 }],
    ['skills', { aim: 200, unit: 'regels', above: 1 }],
  ])('leesbudget/AC-3 measurements().%s: target value, unit and count above it', async (kind, { aim, unit, above }) => {
    const out = await measurements(measurementFixture());
    expect(field(out, kind, 'aimValue')).toBe(aim);
    expect(field(out, kind, 'unit')).toBe(unit);
    expect(field(out, kind, 'above')).toBe(above);
  });

  test('leesbudget/AC-3 metingen(): per kind at most the five largest, descending; _template.md does not count', async () => {
    const out = await measurements(measurementFixture());
    const largest: unknown = field(out, 'specs', 'largest');
    const names: unknown = Array.isArray(largest) ? largest.map((g: unknown) => field(g, 'name')) : largest;
    expect(names).toStrictEqual([7, 6, 5, 4, 3].map((i) => `docs/specs/s${String(i)}.md`));
    expect(field(out, 'specs', 'count')).toBe(8);
  });

  test('leesbudget/AC-3 metingen(): a chapter (also §13) is a unit of its own; the largest is §13', async () => {
    const out = await measurements(measurementFixture());
    const first = field(out, 'chapters', 'largest');
    const top: unknown = Array.isArray(first) ? first[0] : undefined;
    expect(String(field(top, 'name'))).toContain('13');
    expect(field(top, 'value')).toBeGreaterThan(20 * KB);
  });

  test('leesbudget/AC-3 metingen(): operations docs without a target value', async () => {
    const out = await measurements(measurementFixture());
    expect(field(out, 'operations', 'aimValue')).toBeNull();
    expect(field(out, 'operations', 'count')).toBe(1);
  });

  // CHANGED (meting-stuurt/AC-1): without a base "N erboven" instead of "let op".
  test('leesbudget/AC-3 CLI: measurements with the count above it, bounded output, exit 0 and never a violation', () => {
    const r = node(repo(measurementFixture()), ['scripts/kit/reading-path.mjs']);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('7 above it');
    expect(r.stdout).toContain('docs/specs/s7.md');
    for (const small of ['docs/specs/s1.md', 'docs/specs/s2.md']) expect(r.stdout).not.toContain(small);
    expect(r.out).not.toMatch(/violation/i);
    expect(r.stdout).toContain('docs/operations/runbook.md');
  });
});

describe('leesbudget/AC-4: facts.mjs hoofdstuk <n>', { timeout: 60_000 }, () => {
  test('leesbudget/AC-4 hoofdstuk 8: preamble, §8, §8a and §8b, nothing else', () => {
    const r = node(repo({ 'docs/framework.md': FRAMEWORK }), ['scripts/kit/facts.mjs', 'hoofdstuk', '8']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(BEFORE.trim());
    expect(r.stdout).toContain((H8 + H8A + H8B).trim());
    for (const other of ['ONE', 'SEVEN', 'NINE', 'ELEVEN_A', 'THIRTEEN', 'EIGHTY'])
      expect(r.stdout).not.toContain(other);
  });

  test('leesbudget/AC-4 hoofdstuk 13 (above §12) works', () => {
    const r = node(repo({ 'docs/framework.md': FRAMEWORK }), ['scripts/kit/facts.mjs', 'hoofdstuk', '13']);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain('THIRTEEN');
    expect(r.stdout).not.toContain('EIGHT_MAIN');
  });

  test('leesbudget/AC-4 an unknown chapter: error message and exit 1', () => {
    const r = node(repo({ 'docs/framework.md': FRAMEWORK }), ['scripts/kit/facts.mjs', 'hoofdstuk', '99']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('99');
  });
});

describe('leesbudget/AC-5: growth test', { timeout: 60_000 }, () => {
  /** Chapter of 20 KB, rulebook of 60 KB with a new §13, spec of 50 KB and ADR of 9 KB. */
  const GROWTH = {
    'docs/framework.md': BEFORE + H('8', text(20 * KB)) + H('13', 'THIRTEEN' + text(11 * KB)) + H('14', text(11 * KB)),
    'docs/specs/groot.md': SPEC_HEADING('groot') + text(50 * KB),
    'docs/adr/0070-groot.md': ADR_HEADING('0070') + text(9 * KB),
    'docs/x.md': 'See framework §13.\n',
  };

  test('leesbudget/AC-5 check-docs: no budget or anchor violation', async () => {
    const keys = (await docsViolations(repo(GROWTH))).map(({ key }) => key);
    expect(keys.filter((k) => /:(budget|regels|paragraaf):/.test(k))).toStrictEqual([]);
  });

  // CHANGED (meting-stuurt/AC-1): "let op" comes from the difference with the base, so the growth now stands against a
  // base (an empty commit as origin/main) instead of only in the worktree.
  test('leesbudget/AC-5 leespad: "let op" for chapter, rulebook, spec and ADR against the base; exit 0', () => {
    const r = node(repo(GROWTH), ['scripts/kit/reading-path.mjs', '--json']);
    expect(r.status).toBe(0);
    const data: unknown = JSON.parse(r.stdout || '{}');
    for (const kind of ['chapters', 'rulebook', 'specs', 'adrs'])
      expect(field(data, 'measurements', kind, 'above')).toBe(1);
    const dir = mkdtempSync(path.join(tmpdir(), 'leesbudget-base-'));
    dirs.push(dir);
    git(dir, 'init', '-q');
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'base');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    write(dir, GROWTH);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'growth');
    const textFrom = node(dir, ['scripts/kit/reading-path.mjs']);
    expect(textFrom.status).toBe(0);
    for (const kind of ['chapters', 'rulebook', 'specs', 'adrs'])
      expect(textFrom.stdout).toMatch(new RegExp(`^let op: ${kind}: .+ nieuw boven de streefwaarde`, 'm'));
  });

  test.each([
    ['AGENTS.md above 9 KB', 'AGENTS.md', text(9 * KB + 1, 50)],
    ['AGENTS.md above 100 lines', 'AGENTS.md', text(2000, 101)],
    ['CLAUDE.md above 50 lines', 'CLAUDE.md', text(1000, 51)],
  ])('leesbudget/AC-5 %s: red', async (_name, file, content) => {
    expect(budgetKeys(await docsViolations(repo({ ...GROWTH, [file]: content })))).toHaveLength(1);
  });
});

// leesbudget/AC-6 is superseded by krimp-op-normen (ADR 0067): the byte threshold stays, the inventory is in
// docs/normen-vervallen.md. The cases below are those of the old AC-6 with the list as the only place; the other
// cases are in test/rails/shrink-on-norms.test.ts.
type Shrink = { old: Record<string, number>; fresh: Record<string, number>; list?: string | null };
const LIST_HEADING = '# Dropped norms\n\nExplanation.\n';

async function shrink({ old, fresh, list = null }: Shrink): Promise<{ key: string; message: string }[]> {
  const fn = await func('scripts/kit/check-docs.mjs', 'normViolations');
  const book = '- **R-DOC-01** A norm.\n- **R-TEST-02** Another norm.\n';
  const out = fn({
    book: { old: book, fresh: book },
    list: { old: LIST_HEADING, fresh: list ?? LIST_HEADING },
    bytes: { old, fresh },
  });
  expect(Array.isArray(out)).toBe(true);
  return (Array.isArray(out) ? out : []).map((v: unknown) => ({
    key: String(field(v, 'key')),
    message: String(field(v, 'message')),
  }));
}

const INVENTORY = (filePath: string) =>
  `${LIST_HEADING}\n## ${filePath}\n\n- rule about X → R-DOC-01\n- rule about Y → geschrapt: duplicate of the lint\n`;

describe('leesbudget/AC-6: shrinking a binding document requires a line in docs/normen-vervallen.md', () => {
  test.each(['docs/framework.md', 'AGENTS.md', 'CLAUDE.md', '.claude/rules/web.md', 'docs/dod.md'])(
    'leesbudget/AC-6 %s shrinks 22 % and 11000 bytes without an inventory: red',
    async (filePath) => {
      const v = await shrink({ old: { [filePath]: 50_000 }, fresh: { [filePath]: 39_000 } });
      expect(v).toHaveLength(1);
      expect(v[0]?.message).toContain(filePath);
    },
  );

  test.each(['docs/specs/x.md', 'docs/adr/0070-x.md', 'docs/operations/y.md', '.claude/skills/z/SKILL.md'])(
    'leesbudget/AC-6 %s (not binding) shrinks 50 %: green',
    async (filePath) => {
      expect(await shrink({ old: { [filePath]: 50_000 }, fresh: { [filePath]: 25_000 } })).toStrictEqual([]);
    },
  );

  test.each([
    ['exactly 20 % (2000 bytes)', { old: 10_000, fresh: 8000, count: 0 }],
    ['20,01 % (2001 bytes)', { old: 10_000, fresh: 7999, count: 1 }],
    ['25 % but 1000 bytes (< 1 KB)', { old: 4000, fresh: 3000, count: 0 }],
    ['25,6 % and exactly 1024 bytes', { old: 4000, fresh: 2976, count: 1 }],
    ['growth', { old: 4000, fresh: 9000, count: 0 }],
  ])('leesbudget/AC-6 limit: %s', async (_name, { old, fresh, count }) => {
    expect(await shrink({ old: { 'docs/framework.md': old }, fresh: { 'docs/framework.md': fresh } })).toHaveLength(
      count,
    );
  });

  test('leesbudget/AC-6 deleted counts as 100 % shrink; a new binding document does not', async () => {
    expect(await shrink({ old: { 'docs/dod.md': 5000 }, fresh: {} })).toHaveLength(1);
    expect(await shrink({ old: {}, fresh: { '.claude/rules/nieuw.md': 5000 } })).toStrictEqual([]);
  });

  test('leesbudget/AC-6 a rename counts against the old file; with a line under that heading green', async () => {
    const rename = { old: { '.claude/rules/a.md': 5000 }, fresh: { '.claude/rules/b.md': 5000 } };
    const v = await shrink(rename);
    expect(v).toHaveLength(1);
    expect(v[0]?.message).toContain('.claude/rules/a.md');
    expect(await shrink({ ...rename, list: INVENTORY('.claude/rules/a.md') })).toStrictEqual([]);
  });

  test('leesbudget/AC-6 a new line under the heading of the document: green', async () => {
    const k = { old: { 'docs/dod.md': 50_000 }, fresh: { 'docs/dod.md': 30_000 } };
    expect(await shrink({ ...k, list: INVENTORY('docs/dod.md') })).toStrictEqual([]);
  });

  test.each([
    [
      'without a heading for the document',
      `${LIST_HEADING}\n## AGENTS.md\n\n- rule about X → R-DOC-01\n`,
      'docs/dod.md',
    ],
    ['with the heading but without lines', `${LIST_HEADING}\n## docs/dod.md\n`, 'docs/dod.md'],
    [
      'with an R-id that is not in the rulebook',
      `${LIST_HEADING}\n## docs/dod.md\n\n- rule X → R-DOC-99\n`,
      'R-DOC-99',
    ],
    ['with "geschrapt:" without a reason', `${LIST_HEADING}\n## docs/dod.md\n\n- rule X → geschrapt:\n`, 'three words'],
  ])('leesbudget/AC-6 inventory %s: red', async (_name, list, named) => {
    const k = { old: { 'docs/dod.md': 50_000 }, fresh: { 'docs/dod.md': 30_000 } };
    const v = await shrink({ ...k, list });
    expect(v.length).toBeGreaterThan(0);
    expect(v.map(({ message }) => message).join('\n')).toContain(named);
  });
});

describe(
  'leesbudget/AC-6: shrink against git merge-base origin/main HEAD, never in the baseline',
  { timeout: 60_000 },
  () => {
    const BOOK = (padding: number) => `# Framework\n\n## 9. Docs\n\n- **R-DOC-01** A norm.\n\n${text(padding)}`;
    const LOCAL = { GITHUB_ACTIONS: '' };

    function shrunk(): string {
      const dir = repo({ 'docs/framework.md': BOOK(10_000), 'docs/normen-vervallen.md': LIST_HEADING });
      git(dir, 'commit', '-qm', 'base');
      git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
      expect(node(dir, ['scripts/kit/ratchet.mjs', '--update']).status).toBe(0);
      git(dir, 'commit', '-qam', 'baseline');
      writeFileSync(path.join(dir, 'docs/framework.md'), BOOK(4000));
      git(dir, 'commit', '-qam', 'shrink');
      return dir;
    }

    test('leesbudget/AC-6 ratchet: shrink without an inventory is red, also after ratchet --update', () => {
      const dir = shrunk();
      const r = node(dir, ['scripts/kit/ratchet.mjs']);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('docs/framework.md');
      expect(node(dir, ['scripts/kit/ratchet.mjs', '--update']).status).toBe(0);
      expect(node(dir, ['scripts/kit/ratchet.mjs']).status).toBe(1);
    });

    test('leesbudget/AC-6 ratchet: shrink with a new line in the list is green', () => {
      const dir = shrunk();
      write(dir, { 'docs/normen-vervallen.md': INVENTORY('docs/framework.md') });
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'inventory');
      const r = node(dir, ['scripts/kit/ratchet.mjs']);
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
    });

    test('leesbudget/AC-6 ratchet: a line from an earlier PR does not cover a new shrink', () => {
      const dir = repo({
        'docs/framework.md': BOOK(10_000),
        'docs/normen-vervallen.md': INVENTORY('docs/framework.md'),
      });
      git(dir, 'commit', '-qm', 'base with old inventory');
      git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
      expect(node(dir, ['scripts/kit/ratchet.mjs', '--update']).status).toBe(0);
      git(dir, 'commit', '-qam', 'baseline');
      writeFileSync(path.join(dir, 'docs/framework.md'), BOOK(4000));
      git(dir, 'commit', '-qam', 'shrink without a new line');
      expect(node(dir, ['scripts/kit/ratchet.mjs']).status).toBe(1);
    });

    test('leesbudget/AC-6 ratchet: a norm inventory in another file no longer counts', () => {
      const dir = shrunk();
      write(dir, { 'docs/notities.md': '# PR\n\n## Normeninventaris\n\n- rule about X → R-DOC-01\n' });
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'inventory in the old place');
      expect(node(dir, ['scripts/kit/ratchet.mjs']).status).toBe(1);
    });

    // CHANGED (gate-basis/AC-5): without origin/main the shrink check is red, locally and in CI; no "let op" notice any
    // more.
    test('leesbudget/AC-6 without origin/main: red with docs:normen:geen-basis, no let-op notice', () => {
      const dir = repo({ 'docs/framework.md': BOOK(10_000) });
      git(dir, 'commit', '-qm', 'base');
      const r = node(dir, ['scripts/kit/ratchet.mjs'], LOCAL);
      expect(r.status).toBe(1);
      expect(r.out).toContain('docs:normen:geen-basis');
      expect(r.out).toContain('no base: ');
      expect(r.out).not.toContain('let op: geen merge-base');
    });
  },
);

type Pr = {
  number: number;
  ciRed: number | 'onbekend';
  reviewRounds: number | 'onbekend';
};

/** `count` PRs, newest first; the newest ten get `nieuw`, the rest `old`. */
function prs(count: number, fresh: Partial<Pr>, old: Partial<Pr> = {}): Pr[] {
  return Array.from({ length: count }, (_x, i) => ({
    number: 500 - i,
    ciRed: 0,
    reviewRounds: 1,
    ...(i < 10 ? fresh : old),
  }));
}

async function trend(list: Pr[]): Promise<{ out: unknown; messages: string[] }> {
  const fn = await func('scripts/kit/metrics-trend.mjs', 'trend');
  const out = fn(list);
  const messages = field(out, 'messages');
  return { out, messages: Array.isArray(messages) ? messages.map(String) : [] };
}

describe('leesbudget/AC-7: meting --trend over twenty merged PRs', () => {
  // CHANGED (agent-samenvoegen/AC-11, R-TEST-02): the metrics no longer count findings of an external review service;
  // that row is gone.
  test.each([
    ['CI-rood', { fresh: { ciRed: 2 }, old: { ciRed: 1 }, entryKey: 'ciRed' }],
    ['reviewrondes', { fresh: { reviewRounds: 3 }, old: { reviewRounds: 1 }, entryKey: 'reviewRounds' }],
  ])(
    'leesbudget/AC-7 %s higher over the last ten: "let op: <measure> rose"',
    async (size, { fresh, old, entryKey }) => {
      const { out, messages } = await trend(prs(20, fresh, old));
      expect(messages.filter((m) => m.startsWith(`let op: ${size} rose`))).toHaveLength(1);
      expect(messages).toHaveLength(1);
      expect(field(out, 'sizes', entryKey, 'rose')).toBe(true);
      expect(field(out, 'tooLittleData')).toBe(false);
    },
  );

  test('leesbudget/AC-7 equal or lower: no notice', async () => {
    expect((await trend(prs(20, { ciRed: 1, reviewRounds: 1 }, { ciRed: 1, reviewRounds: 2 }))).messages).toStrictEqual(
      [],
    );
  });

  test('leesbudget/AC-7 averages over ten against the ten before', async () => {
    const list = prs(20, {}, {}).map((p, i) => ({ ...p, ciRed: i === 0 ? 5 : i === 15 ? 2 : 0 }));
    const { out } = await trend(list);
    expect(field(out, 'sizes', 'ciRed', 'last')).toBe(0.5);
    expect(field(out, 'sizes', 'ciRed', 'previous')).toBe(0.2);
  });

  test('leesbudget/AC-7 fewer than twenty PRs: too little data, no notice', async () => {
    const { out, messages } = await trend(prs(19, { ciRed: 9 }));
    expect(field(out, 'tooLittleData')).toBe(true);
    expect(messages).toStrictEqual([]);
  });

  // If an implementation counts all 25 (ten against fifteen), the old average drops and a notice follows.
  test('leesbudget/AC-7 more than twenty: only the newest twenty count', async () => {
    const list = prs(25, { ciRed: 1 }, { ciRed: 1 }).map((p, i) => (i >= 20 ? { ...p, ciRed: 0 } : p));
    expect((await trend(list)).messages).toStrictEqual([]);
  });

  test('leesbudget/AC-7 reviewrondes without measurement data: "onbekend", never 0, no notice', async () => {
    const { out, messages } = await trend(prs(20, { reviewRounds: 'onbekend' }, { reviewRounds: 'onbekend' }));
    expect(field(out, 'sizes', 'reviewRounds', 'last')).toBe('onbekend');
    expect(field(out, 'sizes', 'reviewRounds', 'previous')).toBe('onbekend');
    expect(messages).toStrictEqual([]);
  });
});

/**
 * Fake gh (node): logs every call; `api …/pulls?state=closed` gives `count` merged PRs plus one closed without
 * merge, `api …/actions/runs?branch=` two red runs for the newest ten.
 */
function fakeGh(count: number): { gh: string; log: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'leesbudget-gh-'));
  dirs.push(dir);
  const log = path.join(dir, 'log');
  const prList = [
    ...Array.from({ length: count }, (_x, i) => ({
      number: 500 - i,
      head: { ref: `b${String(500 - i)}` },
      // CHANGED (leesbudget/AC-7, R-TEST-02): the trend counts per period of the PR, so the list also has `created_at`.
      created_at: '2026-10-20T08:00:00Z',
      merged_at: '2026-10-20T10:00:00Z',
    })),
    { number: 400, head: { ref: 'closed' }, merged_at: null },
  ];
  const body = `const a = process.argv.slice(2); require('node:fs').appendFileSync(${JSON.stringify(log)}, a.join(' ') + '\\n');
const prs = ${JSON.stringify(prList)};
const b = decodeURIComponent(/branch=([^&]*)/.exec(a[1] ?? '')?.[1] ?? '');
const nieuw = prs.slice(0, 10).some((p) => p.head.ref === b);
const run = (c) => ({ databaseId: 1, conclusion: c, status: 'completed', headBranch: b, createdAt: '2026-10-20T09:00:00Z' });
let uit = '[]';
if (a[0] === 'api' && a[1].includes('/pulls?')) uit = JSON.stringify(prs);
else if (a[0] === 'api' && a[1].includes('/actions/runs?')) uit = JSON.stringify(nieuw ? [run('failure'), run('failure'), run('success')] : [run('success')]);
process.stdout.write(uit);`;
  const gh = path.join(dir, 'gh');
  writeFileSync(gh, `#!/usr/bin/env node\n${body}\n`);
  chmodSync(gh, 0o755);
  return { gh, log };
}

describe('leesbudget/AC-7: pnpm metrics --trend as a process', { timeout: 60_000 }, () => {
  function trendCli(count: number) {
    const { gh, log } = fakeGh(count);
    const measurementDir = mkdtempSync(path.join(tmpdir(), 'leesbudget-metrics-'));
    dirs.push(measurementDir);
    const r = node(root, ['scripts/kit/metrics.mjs', '--trend'], { METING_GH: gh, METING_DIR: measurementDir });
    return { ...r, calls: existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [] };
  }

  test('leesbudget/AC-7 CI-rood rose: notice, exit 0, reviewrondes onbekend without measurement data', () => {
    const r = trendCli(20);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^let op: CI-rood rose/m);
    expect(r.stdout).toMatch(/reviewrondes[^\n]*onbekend/);
    expect(r.stdout).not.toMatch(/let op: reviewrondes rose/);
  });

  test('leesbudget/AC-7 never measures more than twenty PRs', () => {
    const r = trendCli(20);
    // CHANGED (L4): the list comes through REST instead of `gh pr list` (GraphQL, refused in cloud sessions).
    expect(r.calls.filter((a) => a.startsWith('pr '))).toStrictEqual([]);
    const prList = r.calls.filter((a) => a.startsWith('api ') && a.includes('/pulls?'));
    expect(prList).toHaveLength(1);
    expect(prList[0]).toContain('state=closed');
    expect(prList[0]).toContain('sort=updated');
    expect(prList[0]).toContain('--jq');
    expect(prList[0]).toContain('per_page=100');
    expect(prList[0]).not.toContain('--paginate');
    // CHANGED (agent-samenvoegen/AC-11, R-TEST-02): the metrics no longer count findings of an external review service:
    // the trend no longer requests comments per PR.
    expect(r.calls.filter((a) => a.startsWith('api ') && a.includes('/comments'))).toStrictEqual([]);
    // CHANGED (github-route/AC-20): the CI runs come through REST too, not `gh run list`.
    expect(r.calls.filter((a) => a.startsWith('run '))).toStrictEqual([]);
    const runList = r.calls.filter((a) => a.includes('/actions/runs?'));
    expect(runList.length).toBeGreaterThan(0);
    expect(runList.length).toBeLessThanOrEqual(20);
  });

  test('leesbudget/AC-7 fewer than twenty merged PRs: "too little data", exit 0', () => {
    const r = trendCli(19);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('too little data');
    expect(r.stdout).not.toContain('let op');
  });
});
