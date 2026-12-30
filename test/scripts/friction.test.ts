import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { frictionOf, frictionText } from '../../scripts/kit/friction.mjs';
import ts from 'typescript';
import { branch, repoRoot } from '../../rails/hooks/lib/metrics.mjs';
import { envWith } from '../support/env.ts';
import { expectNegativeTable } from '../support/negative-table.ts';

// Spec frictie (docs/template/specs/frictie.md), AC-1 to AC-5: the friction record over the local metrics directory.
const root = process.cwd();
const script = path.join(root, 'scripts/kit/friction.mjs');
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'frictie-'));
  dirs.push(dir);
  return dir;
}

type Line = Record<string, unknown> | string;
let clock = 0;
const stamp = (): string => new Date(Date.UTC(2026, 11, 1, 10, 0, clock++)).toISOString();
type Rec = Record<string, unknown>;
const refusal = (a: string, k: string, r: string): Rec => ({ t: stamp(), e: 'Refusal', s: 's1', b: 'feat-x', a, k, r });
const preTool =
  (tool: string) =>
  (a: string, k: string, id: string): Rec => ({ t: stamp(), e: 'PreToolUse', s: 's1', b: 'feat-x', a, k, tool, id });
const pre = preTool('Bash');
const post = (id: string, e = 'PostToolUse'): Rec => ({ t: stamp(), e, s: 's1', b: 'feat-x', a: 'x', id });
const other = (line: Rec, over: Rec): Rec => ({ ...line, ...over });

function store(files: Record<string, Line[]>): string {
  const dir = tmp();
  for (const [name, lines] of Object.entries(files))
    writeFileSync(
      path.join(dir, `${name}.jsonl`),
      `${lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')}\n`,
    );
  return dir;
}

const one = (lines: Line[]) => frictionOf(store({ s1: lines }), 'feat-x');

describe('frictie/AC-1 result shape and ordering', () => {
  test('frictie/AC-1 counts refusals and sorts per rule and role by count, rule, role', () => {
    const result = one([
      refusal('main', 'a', 'r-b'),
      refusal('main', 'b', 'r-b'),
      refusal('dev', 'c', 'r-a'),
      refusal('main', 'd', 'r-a'),
      refusal('dev', 'e', 'r-c'),
    ]);
    expect(result.refusals).toBe(5);
    expect(result.perRuleRole).toEqual([
      { r: 'r-b', a: 'main', n: 2 },
      { r: 'r-a', a: 'dev', n: 1 },
      { r: 'r-a', a: 'main', n: 1 },
      { r: 'r-c', a: 'dev', n: 1 },
    ]);
  });

  test('frictie/AC-1 orders candidates by t, ties by file name then line number, and stop rows by count, rule, role, key', () => {
    const t = '2026-12-01T10:00:00.000Z';
    const mk = (k: string, id: string): Line[] => [
      { t, e: 'Refusal', s: 'x', b: 'feat-x', a: 'dev', k, r: 'r1' },
      { t, e: 'PreToolUse', s: 'x', a: 'dev', k, tool: 'Bash', id },
      { t, e: 'PostToolUse', id },
    ];
    const result = frictionOf(store({ b: mk('k2', 'i2'), a: [...mk('k1', 'i1'), ...mk('k0', 'i0')] }), 'feat-x');
    expect(result.candidates.map((c) => c.k)).toEqual(['k1', 'k0', 'k2']);
    const rep = (n: number, k: string, r: string): Line[] => Array.from({ length: n }, () => refusal('dev', k, r));
    const stops = one([...rep(3, 'k', 'r-b'), ...rep(3, 'k', 'r-a'), ...rep(4, 'z', 'r-z')]);
    expect(stops.stopRows).toEqual([
      { r: 'r-z', a: 'dev', k: 'z', n: 4 },
      { r: 'r-a', a: 'dev', k: 'k', n: 3 },
      { r: 'r-b', a: 'dev', k: 'k', n: 3 },
    ]);
  });

  test('frictie/AC-1 ignores invalid JSON, missing fields and other event types; the branch filter applies only to Refusal lines', () => {
    const result = one([
      'not json',
      '[]',
      { t: stamp(), e: 'Refusal', s: 's1', b: 'feat-x', a: 'dev', k: 'k' },
      { t: stamp(), e: 'Refusal', s: 's1', b: 'feat-x', a: 'dev', k: 7, r: 'r1' },
      { t: stamp(), e: 'Other', s: 's1', b: 'feat-x', a: 'dev', k: 'k', r: 'r1' },
      refusal('dev', 'git push', 'r1'),
      { t: stamp(), e: 'PreToolUse', s: 's1', a: 'dev', k: 'git push', id: 'i1' },
      { e: 'PostToolUse' },
      { t: stamp(), e: 'PreToolUse', s: 's1', b: 'other', a: 'dev', k: 'git push', tool: 'Bash', id: 'i2' },
      { t: stamp(), e: 'PostToolUseFailure', s: 's1', b: 'other', id: 'i2' },
    ]);
    expect(result.refusals).toBe(1);
    expect(result.candidates).toEqual([{ r: 'r1', a: 'dev', k: 'git push' }]);
  });

  test('frictie/AC-1 required fields per line type: no tool, no id and no role-less retry close a refusal', () => {
    const noTool = { t: stamp(), e: 'PreToolUse', s: 's1', a: 'dev', k: 'git push', id: 'i1' };
    expect(one([refusal('dev', 'git push', 'r1'), noTool, post('i1')]).candidates).toEqual([]);
    const withTool = pre('dev', 'git push', 'i2');
    const noId = { t: stamp(), e: 'PostToolUse', s: 's1', a: 'dev' };
    expect(one([refusal('dev', 'git push', 'r1'), withTool, noId]).candidates).toEqual([]);
    expect(one([refusal('dev', 'git push', 'r1'), withTool, post('i2')]).candidates).toHaveLength(1);
  });

  test('frictie/AC-1 a missing directory or null gives zero everywhere', () => {
    const zero = { refusals: 0, perRuleRole: [], candidates: [], stopRows: [] };
    expect(frictionOf(null, 'feat-x')).toEqual(zero);
    expect(frictionOf(path.join(tmp(), 'missing'), 'feat-x')).toEqual(zero);
  });
});

describe('frictie/AC-2 fixture cases', () => {
  test('frictie/AC-2 refusals of two rules by two roles', () => {
    const result = one([refusal('dev', 'k', 'r1'), refusal('dev', 'k2', 'r2'), refusal('tester', 'k', 'r1')]);
    expect(result.refusals).toBe(3);
    expect(result.perRuleRole).toHaveLength(3);
  });

  test('frictie/AC-2 a passed retry is one candidate, with the refused PreToolUse written after the Refusal line', () => {
    const result = one([
      refusal('dev', 'git push', 'r1'),
      pre('dev', 'git push', 'refused'),
      pre('dev', 'git push', 'retry'),
      post('retry'),
    ]);
    expect(result.candidates).toEqual([{ r: 'r1', a: 'dev', k: 'git push' }]);
  });

  test('frictie/AC-2 a PostToolUseFailure also counts as a passed retry', () => {
    const result = one([
      pre('dev', 'git push', 'refused'),
      refusal('dev', 'git push', 'r1'),
      pre('dev', 'git push', 'retry'),
      post('retry', 'PostToolUseFailure'),
    ]);
    expect(result.candidates).toHaveLength(1);
  });

  test('frictie/AC-2 one refused call with two reasons and one passed retry gives two refusals and two candidates', () => {
    const result = one([
      refusal('dev', 'git push', 'r1'),
      refusal('dev', 'git push', 'r2'),
      pre('dev', 'git push', 'refused'),
      pre('dev', 'git push', 'retry'),
      post('retry'),
    ]);
    expect(result.refusals).toBe(2);
    expect(result.candidates.map((c) => c.r)).toEqual(['r1', 'r2']);
  });

  test('frictie/AC-2 a refused retry, another role, another key or beyond the next three lines give no candidate', () => {
    expect(one([refusal('dev', 'k', 'r1'), pre('dev', 'k', 'a'), pre('dev', 'k', 'b')]).candidates).toEqual([]);
    expect(one([refusal('dev', 'k', 'r1'), pre('tester', 'k', 'a'), post('a')]).candidates).toEqual([]);
    expect(one([refusal('dev', 'k', 'r1'), pre('dev', 'other', 'a'), post('a')]).candidates).toEqual([]);
    const far = one([
      refusal('dev', 'k', 'r1'),
      pre('dev', 'k', 'refused'),
      pre('dev', 'x1', 'a'),
      pre('dev', 'x2', 'b'),
      pre('dev', 'x3', 'c'),
      pre('dev', 'k', 'late'),
      post('late'),
    ]);
    expect(far.candidates).toEqual([]);
    const near = one([
      refusal('dev', 'k', 'r1'),
      pre('dev', 'k', 'refused'),
      pre('dev', 'x1', 'a'),
      pre('dev', 'x2', 'b'),
      pre('dev', 'k', 'ok'),
      post('ok'),
    ]);
    expect(near.candidates).toHaveLength(1);
  });

  test('frictie/AC-2 key empty, outside-repo and a passed Read, Grep or Glob of the same key are no candidates', () => {
    expect(one([refusal('dev', '', 'r1'), pre('dev', '', 'a'), post('a')]).candidates).toEqual([]);
    expect(one([refusal('dev', 'outside-repo', 'r1'), pre('dev', 'outside-repo', 'a'), post('a')]).candidates).toEqual(
      [],
    );
    const refusedEdit = preTool('Edit')('dev', 'src/a.ts', 'edit');
    expect(
      one([refusal('dev', 'src/a.ts', 'r1'), refusedEdit, preTool('Read')('dev', 'src/a.ts', 'a'), post('a')])
        .candidates,
    ).toEqual([]);
    const reads = one([
      refusal('dev', 'src/a.ts', 'r1'),
      preTool('Grep')('dev', 'src/a.ts', 'a'),
      post('a'),
      preTool('Glob')('dev', 'src/a.ts', 'b'),
      post('b'),
    ]);
    expect(reads.candidates).toEqual([]);
  });

  test('frictie/AC-2 retries match only within the same session file', () => {
    const dir = store({
      s1: [refusal('dev', 'k', 'r1')],
      s2: [other(pre('dev', 'k', 'a'), { s: 's2' }), other(post('a'), { s: 's2' })],
    });
    expect(frictionOf(dir, 'feat-x').candidates).toEqual([]);
  });

  test('frictie/AC-2 three refusals of one rule, role and key are a stop row, two are not', () => {
    const result = one([
      refusal('dev', 'k', 'r1'),
      pre('dev', 'k', 'a'),
      post('a'),
      refusal('dev', 'k', 'r1'),
      refusal('dev', 'k', 'r1'),
      refusal('dev', 'k2', 'r1'),
      refusal('dev', 'k2', 'r1'),
    ]);
    expect(result.stopRows).toEqual([{ r: 'r1', a: 'dev', k: 'k', n: 3 }]);
  });

  test('frictie/AC-2 Refusal lines of another branch do not count', () => {
    const result = one([
      other(refusal('dev', 'k', 'r1'), { b: 'other' }),
      other(refusal('dev', 'k', 'r1'), { b: 'other' }),
      other(refusal('dev', 'k', 'r1'), { b: 'other' }),
      refusal('dev', 'k', 'r1'),
    ]);
    expect(result.refusals).toBe(1);
    expect(result.stopRows).toEqual([]);
  });
});

describe('frictie/AC-3 text', () => {
  const rows = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i));

  test('frictie/AC-3 without refusals the output is the single header line', () => {
    const text = frictionText({ refusals: 0, perRuleRole: [], candidates: [], stopRows: [] }, 'feat-x');
    expect(text.trimEnd().split('\n')).toEqual([
      'frictie feat-x: 0 gate refusals (one per reason), 0 candidates, 0 stop rows',
    ]);
  });

  test('frictie/AC-3 prints the fixed layout with (no key)', () => {
    const text = frictionText(
      {
        refusals: 3,
        perRuleRole: [{ r: 'r1', a: 'dev', n: 3 }],
        candidates: [{ r: 'r1', a: 'dev', k: '' }],
        stopRows: [{ r: 'r1', a: 'dev', k: 'git push', n: 3 }],
      },
      'feat-x',
    );
    expect(text.trimEnd().split('\n')).toEqual([
      'frictie feat-x: 3 gate refusals (one per reason), 1 candidates, 1 stop rows',
      'per rule and role:',
      '  r1 dev: 3',
      'candidates (a retry that went through after a refusal):',
      '  r1 dev (no key)',
      'stop rule signal (same refusal 3 times or more):',
      '  r1 dev git push: 3',
    ]);
  });

  test('frictie/AC-3 caps at 15 lines with "… n more" per section', () => {
    const lines = frictionText(
      {
        refusals: 40,
        perRuleRole: rows(7, (i) => ({ r: `r${String(i)}`, a: 'dev', n: 1 })),
        candidates: rows(5, (i) => ({ r: 'r', a: 'dev', k: `k${String(i)}` })),
        stopRows: rows(6, (i) => ({ r: 'r', a: 'dev', k: `k${String(i)}`, n: 3 })),
      },
      'feat-x',
    )
      .trimEnd()
      .split('\n');
    expect(lines).toHaveLength(15);
    expect(lines).toContain('  … 3 more');
    expect(lines.filter((l) => l === '  … 4 more')).toHaveLength(1);
    expect(lines.filter((l) => l === '  … 3 more')).toHaveLength(2);
  });
});

const FORBIDDEN = new Set(['child_process', 'net', 'http', 'https', 'dns'].flatMap((name) => [name, `node:${name}`]));

/** Forbidden module specifiers (static and dynamic imports) and `fetch` calls in a source, read from its syntax tree. */
function forbiddenUses(source: string): string[] {
  const file = ts.createSourceFile('x.mjs', source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) found.push(node.moduleSpecifier.text);
    if (ts.isCallExpression(node)) {
      const first = node.arguments[0];
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && first !== undefined && ts.isStringLiteral(first)) {
        found.push(first.text);
      }
      if (ts.isIdentifier(node.expression) && node.expression.text === 'fetch') found.push('fetch');
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found.filter((name) => name === 'fetch' || FORBIDDEN.has(name));
}

function run(args: string[], env: Record<string, string | undefined>, cwd = root) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env: envWith(process.env, env) });
}

describe('frictie/AC-4 command', () => {
  test('frictie/AC-4 reads METRICS_DIR and --branch', () => {
    const dir = store({ s1: [other(refusal('dev', 'k', 'r1'), { b: 'feat-y' }), refusal('dev', 'k', 'r1')] });
    const out = run(['--branch', 'feat-y'], { METRICS_DIR: dir });
    expect(out.status).toBe(0);
    expect(out.stdout.split('\n')[0]).toBe(
      'frictie feat-y: 1 gate refusals (one per reason), 0 candidates, 0 stop rows',
    );
  });

  test('frictie/AC-4 no storage directory gives the zero header and exit 0', () => {
    const out = run(['--branch', 'feat-y'], { METRICS_DIR: undefined }, tmp());
    expect(out.status).toBe(0);
    expect(out.stdout).toBe('frictie feat-y: 0 gate refusals (one per reason), 0 candidates, 0 stop rows\n');
  });

  test('frictie/AC-4 without --branch the current branch is used', () => {
    const out = run([], { METRICS_DIR: tmp() });
    expect(out.status).toBe(0);
    expect(out.stdout.split('\n')[0]).toMatch(new RegExp(`^frictie ${branch(repoRoot(root))}: 0 gate refusals`));
  });

  test('frictie/AC-4 --help explains the numbers', () => {
    const out = run(['--help'], {});
    expect(out.status).toBe(0);
    expect(out.stdout).toMatch(/Retro/);
    expect(out.stdout).toMatch(/candidate/i);
    expect(out.stdout).toMatch(/signal/i);
    expect(out.stdout).toMatch(/role-gate/);
    expect(out.stdout).toMatch(/upper bound/);
    expect(out.stdout).toMatch(/pnpm metrics/);
  });

  test('frictie/AC-4 an unknown option or --branch without a value exits 1 with one stderr line', () => {
    const dir = tmp();
    expectNegativeTable({
      base: ['--branch', 'feat-y'],
      check: (args) => run(args, { METRICS_DIR: dir }).status === 0,
      cases: [
        { name: 'an unknown option', change: (base) => [...base, '--nope'] },
        { name: '--branch without a value', change: () => ['--branch'] },
        { name: '--branch followed by an option', change: () => ['--branch', '--help'] },
      ],
    });
    for (const args of [['--nope'], ['--branch'], ['--branch', '--help']]) {
      const out = run(args, { METRICS_DIR: dir });
      expect(out.stderr.trimEnd().split('\n')).toHaveLength(1);
      expect(out.stderr.length).toBeGreaterThan(1);
    }
  });

  test('frictie/AC-4 the source imports no process or network module and calls no fetch', () => {
    expect(forbiddenUses(readFileSync(script, 'utf8'))).toEqual([]);
  });

  test('frictie/AC-4 the helper detects a forbidden import, a dynamic import and a fetch call', () => {
    expect(forbiddenUses("import http from 'node:http';")).toEqual(['node:http']);
    expect(forbiddenUses("import { exec } from 'child_process';")).toEqual(['child_process']);
    expect(forbiddenUses("const m = await import('node:net');")).toEqual(['node:net']);
    expect(forbiddenUses("await fetch('https://example.test');")).toEqual(['fetch']);
    expect(forbiddenUses("import path from 'node:path';")).toEqual([]);
  });
});

describe('frictie/AC-5 documentation', () => {
  test('frictie/AC-5 "Reading measurements" names the command, the Retro heading and the difference with pnpm metrics --pr-table', () => {
    const doc = readFileSync(path.join(root, 'docs/operations/agent-walkthrough.md'), 'utf8');
    const from = doc.slice(doc.indexOf('## Reading measurements') + 1);
    const section = from.split('\n## ')[0] ?? '';
    expect(section).toContain('node scripts/kit/friction.mjs');
    expect(section).toContain('## Retro');
    expect(section).toMatch(/upper bound/);
    expect(section).toContain('--pr-table');
  });
});
