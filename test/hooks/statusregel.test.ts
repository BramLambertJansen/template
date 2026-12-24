import { spawnSync } from 'node:child_process';
import { accessSync, chmodSync, constants, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { poorten, statusregel } from '../../rails/hooks/lib/statusregel.mjs';

/** The first executable `naam` on PATH, without a shell (ADR 0072). */
function opPad(naam: string): string {
  for (const map of (process.env['PATH'] ?? '').split(path.delimiter)) {
    const kandidaat = path.join(map, naam);
    try {
      accessSync(kandidaat, constants.X_OK);
      return kandidaat;
    } catch {
      // next directory
    }
  }
  throw new Error(`${naam} not on PATH`);
}

// Developer convenience 7: the Claude Code status line shows branch, lag, changes, the local stack and the model.

describe('poorten', () => {
  test('without .env.local: the default ports of scripts/doctor.sh', () => {
    expect(poorten(null)).toStrictEqual([
      { naam: 'Postgres', poort: 54322 },
      { naam: 'Mailpit', poort: 54324 },
      { naam: 'API', poort: 8787 },
      { naam: 'Web', poort: 5173 },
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

    expect(poorten(envLocal)).toStrictEqual([
      { naam: 'Postgres', poort: 6000 },
      { naam: 'Mailpit', poort: 7001 },
      { naam: 'API', poort: 9001 },
      { naam: 'Web', poort: 5173 },
    ]);
  });
});

describe('statusregel', () => {
  test('all parts, in order', () => {
    expect(statusregel({ branch: 'feat/x', achter: 3, gewijzigd: 2, uit: ['API', 'Web'], model: 'Opus' })).toBe(
      'feat/x · 3 behind main · 2 changed · stack ✗ (API, Web) · Opus',
    );
  });

  test('nothing behind, nothing changed, stack running, no model', () => {
    expect(statusregel({ branch: 'main', achter: 0, gewijzigd: 0, uit: [] })).toBe('main · stack ✓');
  });

  test('an unknown lag drops out', () => {
    expect(statusregel({ branch: 'feat/y', achter: null, gewijzigd: 1, uit: ['Postgres'], model: 'Sonnet' })).toBe(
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
  const basis = mkdtempSync(path.join(tmpdir(), 'statusregel-'));
  dirs.push(basis);
  const repo = path.join(basis, 'repo');
  spawnSync('git', ['init', '-q', '-b', 'feat/statusregel', repo]);
  writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'a');
  writeFileSync(path.join(repo, 'new.txt'), 'n\n');
  const bin = path.join(basis, 'bin');
  mkdirSync(bin);
  const log = path.join(basis, 'git.log');
  writeFileSync(log, '');
  const echteGit = opPad('git');
  writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${echteGit}' "$@"\n`);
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
    const regels = result.stdout.trimEnd().split('\n');
    expect(regels).toHaveLength(1);
    const regel = regels[0] ?? '';
    expect(regel.startsWith('feat/statusregel · ')).toBe(true);
    expect(regel).toContain('1 changed');
    expect(regel).toMatch(/stack (✓|✗ \(.+\))/);
    expect(regel.endsWith(' · Opus')).toBe(true);
    expect(regel).not.toContain('behind main');
    expect(readFileSync(log, 'utf8')).not.toMatch(/(^|\s)fetch(\s|$)/m);
  });

  test.each(['', 'broken{'])('broken payload (%j): exit 0', (input) => {
    const { repo, bin } = fixture();

    expect(entry(input, repo, bin).status).toBe(0);
  });
});

describe('statusregel: share of context in use', () => {
  const facts = { branch: 'feat/x', achter: 0, gewijzigd: 2, uit: [] };

  test.each([
    [42.4, '42% context'],
    [42.6, '43% context'],
    [0, '0% context'],
  ])('handoff/AC-12: a share of %s shows as "%s" between stack and model, or last', (context, part) => {
    const withModel = { ...facts, context, model: 'Opus' };
    const withoutModel = { ...facts, context };

    expect(statusregel(withModel)).toBe(`feat/x · 2 changed · stack ✓ · ${part} · Opus`);
    expect(statusregel(withoutModel)).toBe(`feat/x · 2 changed · stack ✓ · ${part}`);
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
