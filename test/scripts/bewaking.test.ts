import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { monitorMessage, monitorMessageIn } from '../../scripts/kit/bewaking.mjs';
import { afterEach, describe, expect, test } from 'vitest';
import { envWith } from '../support/env-pairs.ts'; // CHANGED (english-conversion-expand/AC-44)
import { ruleId } from '../support/rule-ids.ts';

// Spec bewaking-zichtbaar (lesson #462). Every test sets CLAUDECODE, CLAUDE_CODE_SESSION_ID and METING_DIR itself, so the
// result does not depend on the session that runs the tests.
const REPO = path.join(import.meta.dirname, '../..');
const NOW = Date.parse('2026-11-04T12:00:00Z');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temporary() {
  const dir = mkdtempSync(path.join(tmpdir(), 'bewaking-'));
  dirs.push(dir);
  return dir;
}

/** A metrics file with modification time `ouderdom` ms before NU. */
function measurement(map: string, name: string, age: number) {
  mkdirSync(map, { recursive: true });
  const filePath = path.join(map, name);
  writeFileSync(filePath, '{}\n');
  const time = new Date(NOW - age);
  utimesSync(filePath, time, time);
  return filePath;
}

const BASE = {
  inClaudeCode: true,
  recentMeasurement: true,
  outsideWorktreeWritable: false,
  map: '/r/.git/agent-meting',
  parent: '/home',
};

describe('bewakingMelding (bewaking-zichtbaar/AC-1)', () => {
  test('outside Claude Code: null, also when everything is missing', () => {
    expect(
      monitorMessage({ ...BASE, inClaudeCode: false, recentMeasurement: false, outsideWorktreeWritable: true }),
    ).toBeNull();
  });

  test('hooks run and sandbox shields: null', () => {
    expect(monitorMessage(BASE)).toBeNull();
  });

  test.each([
    { name: 'no metrics', facts: { recentMeasurement: false }, hooks: true, sandbox: false },
    { name: 'parent writable', facts: { outsideWorktreeWritable: true }, hooks: false, sandbox: true },
    { name: 'both', facts: { recentMeasurement: false, outsideWorktreeWritable: true }, hooks: true, sandbox: true },
  ])('$naam: one line with exactly the parts found and the consequences', ({ facts, hooks, sandbox }) => {
    const line = monitorMessage({ ...BASE, ...facts }) ?? '';

    expect(line).toMatch(/^⚠ safeguards inactive in this session:/);
    expect(line).not.toContain('\n');
    expect(
      line.includes(
        'project hooks from .claude/settings.json do not run (no recent metrics found in /r/.git/agent-meting)',
      ),
    ).toBe(hooks);
    expect(line.includes('the Bash sandbox does not shield (/home is writable)')).toBe(sandbox);
    for (const part of [
      // CHANGED (ADR 0091): the message no longer names the test on effect.
      'Role gate and workflow hooks',
      // CHANGED (english-conversion-expand/AC-30): the ids in the code message are resolved through ruleId
      ruleId('R-WERK-23'),
      `cage (${ruleId('R-TOOL-03')})`,
      'docs/ENVIRONMENT.md',
    ])
      expect(line).toContain(part);
  });

  test('without a storage directory the message says so', () => {
    expect(monitorMessage({ ...BASE, recentMeasurement: false, map: null })).toContain('(no storage directory)');
  });
});

describe('bewakingMeldingIn (bewaking-zichtbaar/AC-2, bewaking-zichtbaar/AC-3)', () => {
  test('CLAUDECODE not 1: null without reading anything', () => {
    expect(
      monitorMessageIn('/does/not/exist', { CLAUDECODE: undefined, METING_DIR: '/does/not/exist' }, NOW),
    ).toBeNull();
    expect(monitorMessageIn('/does/not/exist', { CLAUDECODE: '0', METING_DIR: '/does/not/exist' }, NOW)).toBeNull();
  });

  // The sandbox result depends on the machine (as root every directory is writable); these tests test only the hooks part.
  test('own metrics file 120 s old: no hooks part', () => {
    const map = temporary();
    measurement(map, 'session-1.jsonl', 120_000);
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-1', METING_DIR: map };

    expect(monitorMessageIn(REPO, env, NOW) ?? '').not.toContain('project hooks');
  });

  test('parent writable: sandbox part with that directory', () => {
    const map = temporary();
    measurement(map, 'session-1.jsonl', 0);
    const root = path.join(temporary(), 'repo');
    mkdirSync(root);
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-1', METING_DIR: map };

    const line = monitorMessageIn(root, env, NOW) ?? '';
    expect(line).toContain(`the Bash sandbox does not shield (${path.dirname(root)} is writable)`);
    expect(line).not.toContain('project hooks');
  });

  test.each([
    {
      name: 'own file too old',
      make: (map: string) => measurement(map, 'session-1.jsonl', 120_001),
      session: 'session-1',
    },
    {
      name: 'only another session recent',
      make: (map: string) => measurement(map, 'other.jsonl', 0),
      session: 'session-1',
    },
    {
      name: 'directory does not exist',
      make: (map: string) => {
        rmSync(map, { recursive: true });
      },
      session: 'session-1',
    },
    { name: 'empty directory', make: () => undefined, session: undefined },
    {
      name: 'without session id: file older than 10 s',
      make: (map: string) => measurement(map, 'other.jsonl', 10_001),
      session: undefined,
    },
    {
      name: 'without session id: no .jsonl',
      make: (map: string) => measurement(map, 'other.txt', 0),
      session: undefined,
    },
    {
      name: 'without session id: broken link',
      make: (map: string) => {
        symlinkSync(path.join(map, 'gone'), path.join(map, 'broken.jsonl'));
      },
      session: undefined,
    },
    {
      name: 'own file is a broken link',
      make: (map: string) => {
        symlinkSync(path.join(map, 'gone'), path.join(map, 'session-1.jsonl'));
      },
      session: 'session-1',
    },
  ])('$naam: message about hooks (fails closed)', ({ make, session }) => {
    const map = temporary();
    make(map);
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: session, METING_DIR: map };

    expect(monitorMessageIn(REPO, env, NOW)).toContain(
      `project hooks from .claude/settings.json do not run (no recent metrics found in ${map})`,
    );
  });

  test('unreadable directory (a file) without session id: message about hooks', () => {
    const map = path.join(temporary(), 'not-a-directory');
    writeFileSync(map, '');

    expect(
      monitorMessageIn(REPO, { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: undefined, METING_DIR: map }, NOW),
    ).toContain('project hooks');
  });

  test('without session id every recent .jsonl within 10 s counts', () => {
    const map = temporary();
    measurement(map, 'other.jsonl', 10_000);

    expect(
      monitorMessageIn(REPO, { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: '', METING_DIR: map }, NOW) ?? '',
    ).not.toContain('project hooks');
  });

  // The file of events without a session is `onbekend.jsonl`: test runs and calls by hand (lesson #1649).
  test('without a session id a recent file of events without a session does not hide the message about hooks, and a session file beside it does', () => {
    const map = temporary();
    measurement(map, 'onbekend.jsonl', 0);
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: undefined, METING_DIR: map };

    expect(monitorMessageIn(REPO, env, NOW) ?? '').toContain('project hooks');
    measurement(map, 'other.jsonl', 0);
    expect(monitorMessageIn(REPO, env, NOW) ?? '').not.toContain('project hooks');
  });

  test('without METING_DIR and outside a repo: no storage directory', () => {
    const line =
      monitorMessageIn(temporary(), { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', METING_DIR: undefined }, NOW) ?? '';

    expect(line).toContain('(no storage directory)');
  });

  test('without METING_DIR in a repo: <git common dir>/agent-meting, like the metrics hook', () => {
    const root = path.join(temporary(), 'repo');
    mkdirSync(root);
    spawnSync('git', ['init', '-q'], { cwd: root });
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-1', METING_DIR: undefined };

    expect(monitorMessageIn(root, env, NOW)).toContain(
      `no recent metrics found in ${path.join(root, '.git', 'agent-meting')})`,
    );
    measurement(path.join(root, '.git', 'agent-meting'), 'session-1.jsonl', 0);
    expect(monitorMessageIn(root, env, NOW) ?? '').not.toContain('project hooks');
  });

  test('access on the parent fails: no sandbox part', () => {
    const map = temporary();
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-1', METING_DIR: map };

    const line = monitorMessageIn(path.join(map, 'does-not-exist', 'repo'), env, NOW) ?? '';
    expect(line).toContain('project hooks');
    expect(line).not.toContain('Bash sandbox');
  });
});

describe('feiten.mjs (bewaking-zichtbaar/AC-4)', () => {
  function facts(args: string[], env: Record<string, string | undefined>) {
    return spawnSync('node', ['scripts/kit/feiten.mjs', ...args], {
      cwd: REPO,
      encoding: 'utf8',
      env: envWith(process.env, { METING_DIR: undefined, CLAUDE_CODE_SESSION_ID: 'test-bewaking', ...env }), // CHANGED (english-conversion-expand/AC-44)
    });
  }

  test('CLAUDECODE=1 and empty METING_DIR: message on stderr, valid JSON, exit code 0', () => {
    const out = facts(['adr', '--json'], { CLAUDECODE: '1', METING_DIR: temporary() });

    expect(out.status).toBe(0);
    expect(out.stderr).toMatch(/^⚠ safeguards inactive in this session:/m);
    const read = (): unknown => JSON.parse(out.stdout);
    expect(read).not.toThrow();
  });

  test('message also with hoofdstuk, before the text', () => {
    const out = facts(['hoofdstuk', '1'], { CLAUDECODE: '1', METING_DIR: temporary() });

    expect(out.status).toBe(0);
    expect(out.stderr).toContain('⚠ safeguards inactive in this session:');
  });

  test('without CLAUDECODE: no message', () => {
    const out = facts(['adr', '--json'], { CLAUDECODE: undefined, METING_DIR: temporary() });

    expect(out.status).toBe(0);
    expect(out.stderr).not.toContain('safeguards');
  });

  test('the message comes before the toolchain check', () => {
    const source = readFileSync(path.join(REPO, 'scripts/kit/feiten.mjs'), 'utf8');

    expect(source.indexOf("import('./bewaking.mjs')")).toBeGreaterThan(-1);
    expect(source.indexOf("import('./bewaking.mjs')")).toBeLessThan(
      source.indexOf('toolchainProbleemIn(fileURLToPath'),
    );
  });
});

describe('feiten.mjs error branch (bewaking-zichtbaar/AC-4)', () => {
  test('bewaking.mjs missing: warning on stderr, feiten keeps running', () => {
    const root = temporary();
    const kit = path.join(root, 'scripts/kit');
    mkdirSync(kit, { recursive: true });
    for (const name of ['feiten.mjs', 'toolchain.mjs', 'woordtabel.mjs'])
      writeFileSync(path.join(kit, name), readFileSync(path.join(REPO, 'scripts/kit', name)));
    writeFileSync(path.join(root, 'mise.toml'), readFileSync(path.join(REPO, 'mise.toml')));

    const withCc = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, CLAUDECODE: '1' },
    });
    const withoutCc = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, CLAUDECODE: undefined },
    });

    expect(withCc.stderr).toMatch(/^⚠ monitoring cannot be checked: /m);
    expect(withCc.stderr).toContain('✗ toolchain missing');
    expect(withoutCc.stderr).not.toContain('monitoring');
  });
});

describe('docs (bewaking-zichtbaar/AC-5)', () => {
  // Not CHANGELOG.md: in an app that file is the app's own.
  test.each(['docs/ENVIRONMENT.md'])('%s names the message of feiten.mjs', (file) => {
    expect(readFileSync(path.join(REPO, file), 'utf8').includes('⚠ safeguards inactive in this session')).toBe(true);
  });
});
