import { spawnSync } from 'node:child_process';
import { accessSync, chmodSync, constants, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { ports, statusLine } from '../../rails/hooks/lib/statusregel.mjs';

/** The first executable `name` on PATH, without a shell (ADR 0072). */
function onPath(name: string): string {
  for (const map of (process.env['PATH'] ?? '').split(path.delimiter)) {
    const candidate = path.join(map, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // next directory
    }
  }
  throw new Error(`${name} not on PATH`);
}

// Developer convenience 7: the Claude Code status line shows branch, lag, changes, the local stack and the model.

describe('poorten', () => {
  test('without .env.local: the default ports of scripts/doctor.sh', () => {
    expect(ports(null)).toStrictEqual([
      { name: 'Postgres', port: 54322 },
      { name: 'Mailpit', port: 54324 },
      { name: 'API', port: 8787 },
      { name: 'Web', port: 5173 },
    ]);
  });

  test('from .env.local: the last line wins, invalid or indented lines do not count', () => {
    const envLocal = [
      'PG_PORT=6000',
      'API_PORT=9000',
      'API_PORT=9001',
      'WEB_PORT=abc',
      ' MAIL_UI_PORT=7000',
      '# WEB_PORT=1234',
      'WEB_PORT=5173x',
      'MAIL_UI_PORT=7001',
      '',
    ].join('\n');

    expect(ports(envLocal)).toStrictEqual([
      { name: 'Postgres', port: 6000 },
      { name: 'Mailpit', port: 7001 },
      { name: 'API', port: 9001 },
      { name: 'Web', port: 5173 },
    ]);
  });
});

describe('statusregel', () => {
  test('all parts, in order', () => {
    expect(statusLine({ branch: 'feat/x', behind: 3, changed: 2, out: ['API', 'Web'], model: 'Opus' })).toBe(
      'feat/x · 3 behind main · 2 changed · stack ✗ (API, Web) · Opus',
    );
  });

  test('nothing behind, nothing changed, stack running, no model', () => {
    expect(statusLine({ branch: 'main', behind: 0, changed: 0, out: [] })).toBe('main · stack ✓');
  });

  test('an unknown lag drops out', () => {
    expect(statusLine({ branch: 'feat/y', behind: null, changed: 1, out: ['Postgres'], model: 'Sonnet' })).toBe(
      'feat/y · 1 changed · stack ✗ (Postgres) · Sonnet',
    );
  });
});

// The real entry script: one line, exit 0, and no network (git is logged: never a fetch).
const root = process.cwd();
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
    cwd,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(result.stderr);
}

function fixture() {
  const base = mkdtempSync(path.join(tmpdir(), 'statusregel-'));
  dirs.push(base);
  const repo = path.join(base, 'repo');
  spawnSync('git', ['init', '-q', '-b', 'feat/statusregel', repo]);
  writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'a');
  writeFileSync(path.join(repo, 'new.txt'), 'n\n');
  const bin = path.join(base, 'bin');
  mkdirSync(bin);
  const log = path.join(base, 'git.log');
  writeFileSync(log, '');
  const realGit = onPath('git');
  writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${realGit}' "$@"\n`);
  chmodSync(path.join(bin, 'git'), 0o755);
  return { repo, bin, log };
}

function entry(input: string, cwd: string, bin: string) {
  const result = spawnSync(process.execPath, [path.join(root, 'rails/hooks/statusregel.mjs')], {
    cwd,
    input,
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? ''}` },
    timeout: 10_000,
  });
  return { status: result.status, stdout: result.stdout };
}

describe('entry rails/hooks/statusregel.mjs', () => {
  test('one line with branch, changes, stack status and model; no fetch', () => {
    const { repo, bin, log } = fixture();
    const result = entry(JSON.stringify({ cwd: repo, model: { display_name: 'Opus' } }), repo, bin);

    expect(result.status).toBe(0);
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? '';
    expect(line.startsWith('feat/statusregel · ')).toBe(true);
    expect(line).toContain('1 changed');
    expect(line).toMatch(/stack (✓|✗ \(.+\))/);
    expect(line.endsWith(' · Opus')).toBe(true);
    expect(line).not.toContain('behind main');
    expect(readFileSync(log, 'utf8')).not.toMatch(/(^|\s)fetch(\s|$)/m);
  });

  test.each(['', 'broken{'])('broken payload (%j): exit 0', (input) => {
    const { repo, bin } = fixture();

    expect(entry(input, repo, bin).status).toBe(0);
  });
});

describe('statusregel: share of context in use', () => {
  const facts = { branch: 'feat/x', behind: 0, changed: 2, out: [] };

  test.each([
    [42.4, '42% context'],
    [42.6, '43% context'],
    [0, '0% context'],
  ])('handoff/AC-12: a share of %s shows as "%s" between stack and model, or last', (context, part) => {
    const withModel = { ...facts, context, model: 'Opus' };
    const withoutModel = { ...facts, context };

    expect(statusLine(withModel)).toBe(`feat/x · 2 changed · stack ✓ · ${part} · Opus`);
    expect(statusLine(withoutModel)).toBe(`feat/x · 2 changed · stack ✓ · ${part}`);
  });
});

function payload(cwd: string, contextWindow: string) {
  return `{"cwd":${JSON.stringify(cwd)},"model":{"display_name":"Opus"},"context_window":${contextWindow}}`;
}

describe('entry rails/hooks/statusregel.mjs: share of context in use', () => {
  test('handoff/AC-13: a used_percentage of 42 in the payload is on the line', () => {
    const { repo, bin } = fixture();

    const result = entry(payload(repo, '{"used_percentage":42}'), repo, bin);

    expect(result.status).toBe(0);
    expect(result.stdout.trimEnd()).toMatch(/ · stack (✓|✗ \(.+\)) · 42% context · Opus$/);
  });

  test.each([
    ['a null share', '{"used_percentage":null}'],
    ['a missing share', '{}'],
    ['a share as a string', '{"used_percentage":"42"}'],
    ['a share that is not finite', '{"used_percentage":1e999}'],
    ['a null context_window', 'null'],
  ])('handoff/AC-14: %s gives a line without a context part', (_name, contextWindow) => {
    const { repo, bin } = fixture();

    const result = entry(payload(repo, contextWindow), repo, bin);
    const parts = result.stdout.trimEnd().split(' · ');

    expect(result.status).toBe(0);
    expect(parts[0]).toBe('feat/statusregel');
    expect(parts.at(-1)).toBe('Opus');
    expect(parts.filter((part) => part.includes('context'))).toStrictEqual([]);
  });
});
