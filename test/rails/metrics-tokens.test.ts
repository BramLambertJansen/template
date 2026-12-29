import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { collect, defaultDirectory, main, render, report } from '../../scripts/kit/metrics-tokens.mjs';

// scripts/kit/metrics-tokens.mjs (`pnpm metrics:tokens`): tokens per role from synthetic transcripts in a temp dir.

type Usage = {
  input_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  output_tokens: number;
};

function usage([input, creation, read, output]: readonly [number, number, number, number]): Usage {
  return {
    input_tokens: input,
    cache_creation_input_tokens: creation,
    cache_read_input_tokens: read,
    output_tokens: output,
  };
}

function line(id: string, u: Usage, extra: { model?: string; tool?: string } = {}): string {
  const content = extra.tool === undefined ? [] : [{ type: 'tool_use', name: extra.tool }];
  return JSON.stringify({ type: 'assistant', message: { id, model: extra.model ?? 'model-a', usage: u, content } });
}

function write(file: string, text: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
}

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temp(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'meting-tokens-'));
  dirs.push(dir);
  return dir;
}

function fixture(): string {
  const dir = temp();
  write(
    path.join(dir, 's1.jsonl'),
    [
      line('m1', usage([1, 100, 900, 10]), { tool: 'Read' }),
      line('m1', usage([1, 100, 900, 10]), { tool: 'Read' }),
      '{broken json',
      line('m2', usage([2, 0, 3000, 20])),
      line('m3', usage([5, 5, 5, 5]), { model: '<synthetic>' }),
    ].join('\n'),
  );
  const sub = path.join(dir, 's1', 'subagents');
  write(path.join(sub, 'agent-a.jsonl'), line('x1', usage([10, 0, 0, 1])));
  write(path.join(sub, 'agent-a.meta.json'), JSON.stringify({ agentType: 'developer' }));
  write(path.join(sub, 'agent-b.jsonl'), line('y1', usage([10, 0, 0, 1])));
  write(path.join(sub, 'agent-c.jsonl'), line('z1', usage([10, 0, 0, 1])));
  write(path.join(sub, 'agent-c.meta.json'), '{not json');
  return dir;
}

test('deduplicates by message id but counts tool_use blocks on every line', () => {
  const main = report(collect(fixture())).roles.find((r) => r.role === 'main');
  expect(main?.calls).toBe(2);
  expect(main?.cacheRead).toBe(3900);
  expect(report(collect(fixture())).mainTopTools).toStrictEqual([{ name: 'Read', count: 2 }]);
});

test('skips the synthetic model for min and max context', () => {
  const main = report(collect(fixture())).roles.find((r) => r.role === 'main');
  expect(main?.minContext).toBe(1001);
  expect(main?.maxContext).toBe(3002);
  expect(main?.averageContext).toBe(2002);
  expect(main?.models).toStrictEqual(['model-a']);
});

test('takes the subagent role from meta.json and uses unknown without meta', () => {
  const names = report(collect(fixture())).roles.map((r) => r.role);
  expect(names).toContain('developer');
  expect(names).toContain('unknown');
  const roles = report(collect(fixture())).roles;
  const developer = roles.find((r) => r.role === 'developer');
  expect([developer?.sessions, developer?.calls, developer?.inputAndCacheCreation, developer?.output]).toStrictEqual([
    1, 1, 10, 1,
  ]);
  // agent-b has no meta and agent-c a broken meta: both land under unknown
  expect(roles.find((r) => r.role === 'unknown')?.sessions).toBe(2);
});

test('a missing default transcript directory fails even without a projects directory', () => {
  let out = '';
  const code = main([], { home: temp(), root: '/home/user/template', out: (t) => (out += t) });
  expect(code).toBe(1);
  expect(out).toMatch(/No transcript directory found/);
  expect(out).toContain('-home-user-template');
});

test('a missing explicit directory in JSON mode suggests projects without measuring another session', () => {
  const home = temp();
  const actual = defaultDirectory('/home/user', home);
  mkdirSync(actual, { recursive: true });
  writeFileSync(path.join(actual, '..', 'ignore.txt'), '');
  let out = '';
  const code = main([defaultDirectory('/home/user/template', home), '--json'], { home, out: (t) => (out += t) });
  expect(code).toBe(1);
  expect(out.split('\n')).toContain(actual);
  expect(out).not.toContain('ignore.txt');
});

test('derives the default directory name from the repo root', () => {
  expect(defaultDirectory('/home/user/my.repo', '/h')).toBe(
    path.join('/h', '.claude', 'projects', '-home-user-my-repo'),
  );
});

test('JSON output has the documented shape', () => {
  let out = '';
  main([fixture(), '--json'], { out: (t) => (out += t) });
  const data = unsafeCast<ReturnType<typeof report>>(JSON.parse(out), 'JSON output of the script');
  // CHANGED (tokens-per-model/AC-4): the cost at list price stands next to the tokens.
  expect(Object.keys(data)).toStrictEqual(['roles', 'total', 'cost', 'mainTopTools', 'mainContextMix', 'mainHandover']);
  expect(Object.keys(data.total)).toStrictEqual(['tokens', 'cacheReadShareOfInput']);
  const mainRole = data.roles.find((r) => r.role === 'main');
  expect([mainRole?.sessions, mainRole?.calls]).toStrictEqual([1, 2]);
  expect(data.mainTopTools).toStrictEqual([{ name: 'Read', count: 2 }]);
});

test('markdown output has a table, a total and the main tool calls', () => {
  const text = render(report(collect(fixture())));
  expect(text).toMatch(/\| main \| 1 \| 2 \|/);
  expect(text).toMatch(/Total tokens .*cache-read share of input/);
  expect(text).toMatch(/Main session tool calls: Read 2/);
});

test('computes total tokens and share per role', () => {
  const data = report(collect(fixture()));
  expect(data.total.tokens).toBe(4033 + 11 + 11 + 11);
  expect(data.roles.find((r) => r.role === 'main')?.share).toBe(99.2);
});

test('a resumed session copying history is not counted twice', () => {
  const dir = temp();
  write(path.join(dir, 'a.jsonl'), line('m1', usage([1, 0, 100, 5])));
  write(path.join(dir, 'b.jsonl'), [line('m1', usage([1, 0, 100, 5])), line('m2', usage([1, 0, 200, 5]))].join('\n'));
  const main = report(collect(dir)).roles.find((r) => r.role === 'main');
  expect([main?.sessions, main?.calls, main?.cacheRead]).toStrictEqual([2, 2, 300]);
});

test('a file as directory argument gives a clear message and exit 1', () => {
  const file = path.join(temp(), 'x.jsonl');
  write(file, '');
  let out = '';
  expect(main([file], { out: (t) => (out += t) })).toBe(1);
  expect(out).toMatch(/is not a directory/);
});

test('runs as a process with --help', () => {
  const run = spawnSync('node', ['scripts/kit/metrics-tokens.mjs', '--help'], { cwd: process.cwd(), encoding: 'utf8' });
  expect(run.status).toBe(0);
  expect(run.stdout).toMatch(/Usage: pnpm metrics:tokens/);
});
