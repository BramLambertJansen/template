import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { measurements } from '../../scripts/kit/reading-path.mjs';

// compacte-kennisbasis-rails/AC-9 (ADR 0063 point 3): budget as a ratchet in `check-docs`, in bytes (1 KB = 1024):
// AGENTS.md <= 100 lines and 9 KB. Framework.md 40 KB, a spec 10 KB and an ADR 6 KB are target values since ADR 0065
// (metrics in `pnpm reading-path`), no budget. Existing
// overruns are in a baseline that may only go down: growth, shrinkage (the baseline stays too loose) and a baseline
// value made too loose by hand are red. Two kinds of tests: `docsViolations` on a fixture (what is added) and the real
// `scripts/kit/ratchet.mjs` on a fixture with its own baseline (so the baseline format is not pinned).
// ADR 0065 (spec leesbudget): only AGENTS.md and CLAUDE.md keep a hard limit. The cases for framework, spec and ADR
// have become report cases: no violation and no baseline entry, but a measurement in `pnpm reading-path` (`measurements`).
// The strictness of the ratchet in two directions still applies to AGENTS.md.
const RATCHET = path.resolve('scripts/kit/ratchet.mjs');
const directories: string[] = [];
afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'kennisbasis-budget-'));
  directories.push(root);
  const all = {
    'package.json': JSON.stringify({ scripts: {} }),
    'src/leeg.ts': 'export {};\n',
    '.kit/baseline.json': '{}\n',
    ...files,
  };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  // CHANGED (compacte-kennisbasis-rails/AC-9): without origin/main the ratchet is now red (spec gate-basis). The base
  // is an empty commit, so everything in the fixture is new, as before without a base. AC text holds.
  execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'empty'], { cwd: root });
  execFileSync('git', ['update-ref', 'refs/remotes/origin/main', 'HEAD'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

/** A text of exactly `bytes` bytes (ASCII) in `lines` lines, each ended by a line break. */
function text(bytes: number, lines = 1): string {
  const per = Math.floor(bytes / lines);
  const rest = bytes - per * lines;
  return Array.from({ length: lines }, (_r, index) => `${'x'.repeat(per - 1 + (index === 0 ? rest : 0))}\n`).join('');
}

/** The findings that `files` adds to an empty repo, for the file `file`. */
async function budgetMessages(file: string, content: string): Promise<{ key: string; message: string }[]> {
  const messages = await docsViolations(repo({ [file]: content }));
  return messages.filter(({ key, message }) => key.includes(file) || message.includes(file));
}

const KB = 1024;

/** The largest unit of a kind in the reading-path metrics, for one file. */
function measured(file: string, content: string, kind: 'rulebook' | 'specs' | 'adrs'): unknown {
  const out: Record<string, { largest: { value: number }[] }> = measurements([file], (p: string) =>
    p === file ? content : null,
  );
  return out[kind]?.largest[0]?.value;
}

const SPEC_HEADING = (name: string): string => `---\nstatus: voorstel\nnamespace: ${name}\n---\n\n`;
const adrHeading = (nr: string): string => `# ${nr} — Demo\n\nStatus: voorgesteld\n\n`;

describe('compacte-kennisbasis-rails/AC-9: budgets in bytes (1 KB = 1024)', () => {
  test('compacte-kennisbasis-rails/AC-9 AGENTS.md at exactly 9 KB (9216 bytes) and 100 lines: green', async () => {
    expect(await budgetMessages('AGENTS.md', text(9 * KB, 100))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-9 AGENTS.md of 9 KB + 1 byte: red and the file is named', async () => {
    const messages = await budgetMessages('AGENTS.md', text(9 * KB + 1, 100));
    expect(messages).toHaveLength(1);
    expect(messages[0]?.message).toContain('AGENTS.md');
  });

  test('compacte-kennisbasis-rails/AC-9 AGENTS.md with 101 lines (under 9 KB): red', async () => {
    expect(await budgetMessages('AGENTS.md', text(2000, 101))).toHaveLength(1);
  });

  test('compacte-kennisbasis-rails/AC-9 AGENTS.md with 100 lines under 9 KB: green', async () => {
    expect(await budgetMessages('AGENTS.md', text(2000, 100))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-9 AGENTS.md of 9100 bytes: green (the budget is 9216, not 9000)', async () => {
    expect(await budgetMessages('AGENTS.md', text(9100, 100))).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-9 docs/framework.md at exactly 40 KB (40960 bytes): green', async () => {
    expect(await budgetMessages('docs/framework.md', text(40 * KB))).toStrictEqual([]);
  });

  // Owner decision: the keys fit `compare()` and carry the value. Since ADR 0065 no key for the rulebook.
  test('compacte-kennisbasis-rails/AC-9 key form: docs:AGENTS.md:budget:<bytes> and docs:AGENTS.md:regels:<n>; none for the rulebook', async () => {
    const large = await docsViolations(repo({ 'docs/framework.md': text(40 * KB + 7), 'AGENTS.md': text(9 * KB + 7) }));
    expect(large.map(({ key }) => key)).toContain(`docs:AGENTS.md:budget:${String(9 * KB + 7)}`);
    expect(large.map(({ key }) => key).filter((key) => key.includes('framework.md:budget'))).toStrictEqual([]);
    const lines = await docsViolations(repo({ 'AGENTS.md': text(2000, 101) }));
    expect(lines.map(({ key }) => key)).toContain('docs:AGENTS.md:regels:101');
  });

  test('compacte-kennisbasis-rails/AC-9 docs/framework.md of 40 KB + 1 byte: no violation, but measured (ADR 0065)', async () => {
    expect(await budgetMessages('docs/framework.md', text(40 * KB + 1))).toStrictEqual([]);
    expect(measured('docs/framework.md', text(40 * KB + 1), 'rulebook')).toBe(40 * KB + 1);
  });

  test('compacte-kennisbasis-rails/AC-9 a spec at exactly 10 KB (10240 bytes): green', async () => {
    const heading = SPEC_HEADING('groot');
    expect(
      await budgetMessages('docs/specs/groot.md', heading + text(10 * KB - Buffer.byteLength(heading))),
    ).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-9 a spec of 10 KB + 1 byte: no violation, but measured (ADR 0065)', async () => {
    const heading = SPEC_HEADING('groot');
    const content = heading + text(10 * KB + 1 - Buffer.byteLength(heading));
    expect(await budgetMessages('docs/specs/groot.md', content)).toStrictEqual([]);
    expect(measured('docs/specs/groot.md', content, 'specs')).toBe(10 * KB + 1);
  });

  test('compacte-kennisbasis-rails/AC-9 an ADR at exactly 6 KB (6144 bytes): green', async () => {
    const heading = adrHeading('0070');
    expect(
      await budgetMessages('docs/adr/0070-groot.md', heading + text(6 * KB - Buffer.byteLength(heading))),
    ).toStrictEqual([]);
  });

  test('compacte-kennisbasis-rails/AC-9 an ADR of 6 KB + 1 byte: no violation, but measured (ADR 0065)', async () => {
    const heading = adrHeading('0070');
    const content = heading + text(6 * KB + 1 - Buffer.byteLength(heading));
    expect(await budgetMessages('docs/adr/0070-groot.md', content)).toStrictEqual([]);
    expect(measured('docs/adr/0070-groot.md', content, 'adrs')).toBe(6 * KB + 1);
  });
});

describe('compacte-kennisbasis-rails/AC-9: the ratchet is strict in two directions', { timeout: 60_000 }, () => {
  function ratchet(root: string, ...args: string[]): { status: number | null; stderr: string; stdout: string } {
    // A temporary repo without origin/main is local: in CI the shrink check would be red there (krimp-op-normen/AC-5).
    const { status, stderr, stdout } = spawnSync(process.execPath, [RATCHET, ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTIONS: '' },
    });
    return { status, stderr, stdout };
  }

  const BASELINE = '.kit/baseline.json';
  const OVER = text(40 * KB + 500);
  const AGENTS_OVER = text(9 * KB + 500, 50);

  /** A repo with `file` at `content`, and a baseline that knows exactly what is then violated. */
  function withBaseline(file = 'docs/framework.md', content = OVER): string {
    const root = repo({ [file]: content });
    const update = ratchet(root, '--update');
    expect(update.status, update.stderr).toBe(0);
    return root;
  }

  /** Green and quiet: no violation, no resolved baseline entry. */
  function green(root: string) {
    const result = ratchet(root);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  }

  test('compacte-kennisbasis-rails/AC-9 an existing overrun in the baseline, unchanged: green', () => {
    const root = withBaseline('AGENTS.md', text(9 * KB + 1, 50));
    const result = ratchet(root);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  test('compacte-kennisbasis-rails/AC-9 a rulebook over 40 KB without a baseline entry: green (metrics, ADR 0065)', () => {
    const root = repo({ 'docs/framework.md': text(1000) });
    expect(ratchet(root, '--update').status).toBe(0);
    writeFileSync(path.join(root, 'docs/framework.md'), OVER);
    green(root);
  });

  test('compacte-kennisbasis-rails/AC-9 growth of a rulebook over 40 KB by 1 byte: green (metrics, ADR 0065)', () => {
    const root = withBaseline();
    writeFileSync(path.join(root, 'docs/framework.md'), text(40 * KB + 501));
    green(root);
  });

  test('compacte-kennisbasis-rails/AC-9 shrink of a rulebook over 40 KB by 1 byte: green without a baseline update (ADR 0065)', () => {
    const root = withBaseline();
    writeFileSync(path.join(root, 'docs/framework.md'), text(40 * KB + 499));
    green(root);
  });

  test('compacte-kennisbasis-rails/AC-9 shrink of a rulebook to under 40 KB: green without a baseline update (ADR 0065)', () => {
    const root = withBaseline();
    writeFileSync(path.join(root, 'docs/framework.md'), text(1000));
    green(root);
  });

  test('compacte-kennisbasis-rails/AC-9 shrink of an existing overrun of AGENTS.md without a baseline update: red', () => {
    const root = withBaseline('AGENTS.md', AGENTS_OVER);
    writeFileSync(path.join(root, 'AGENTS.md'), text(9 * KB + 499, 50));
    expect(ratchet(root).status).toBe(1);
  });

  test('compacte-kennisbasis-rails/AC-9 an overly loose value in the baseline (the size of AGENTS.md raised): red', () => {
    const root = withBaseline('AGENTS.md', AGENTS_OVER);
    const file = path.join(root, BASELINE);
    const clean = readFileSync(file, 'utf8').replaceAll(String(9 * KB + 500), String(9 * KB + 5000));
    expect(clean).not.toBe(readFileSync(file, 'utf8'));
    writeFileSync(file, clean);
    expect(ratchet(root).status).toBe(1);
  });

  // Since ADR 0065 an ADR has no budget entry: a move to the archive leaves the baseline alone.
  test('compacte-kennisbasis-rails/AC-9 an ADR over 6 KB moves byte-equal to archief/: green, no baseline entry', () => {
    const large = adrHeading('0050') + text(7 * KB);
    const root = repo({ 'docs/adr/0050-groot.md': large });
    expect(ratchet(root, '--update').status).toBe(0);
    const baseline = readFileSync(path.join(root, BASELINE), 'utf8');
    expect(baseline).not.toContain('docs:adr:0050:budget');
    mkdirSync(path.join(root, 'docs/adr/archief'), { recursive: true });
    execFileSync('git', ['mv', 'docs/adr/0050-groot.md', 'docs/adr/archief/0050-groot.md'], { cwd: root });
    const result = ratchet(root);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(readFileSync(path.join(root, BASELINE), 'utf8')).toBe(baseline);
  });

  test('compacte-kennisbasis-rails/AC-9 an ADR over 6 KB only in archief/, not in the baseline: green (ADR 0065)', () => {
    const root = repo({ 'docs/adr/0040-klein.md': `${adrHeading('0040')}Kort.\n` });
    expect(ratchet(root, '--update').status).toBe(0);
    mkdirSync(path.join(root, 'docs/adr/archief'), { recursive: true });
    writeFileSync(path.join(root, 'docs/adr/archief/0050-groot.md'), adrHeading('0050') + text(7 * KB));
    execFileSync('git', ['add', '-A'], { cwd: root });
    green(root);
  });

  test('compacte-kennisbasis-rails/AC-9 within all budgets and an empty baseline: green', () => {
    const root = repo({ 'docs/framework.md': text(1000), 'AGENTS.md': text(1000, 50) });
    expect(ratchet(root, '--update').status).toBe(0);
    const result = ratchet(root);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });
});
