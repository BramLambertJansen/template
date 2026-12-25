import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { bewakingMelding, bewakingMeldingIn } from '../../scripts/kit/bewaking.mjs';
import { afterEach, describe, expect, test } from 'vitest';
import { envWith } from '../support/env-pairs.ts'; // CHANGED (english-conversion-expand/AC-44)
import { ruleId } from '../support/rule-ids.ts';

// Spec bewaking-zichtbaar (lesson #462). Every test sets CLAUDECODE, CLAUDE_CODE_SESSION_ID and METING_DIR itself, so the
// result does not depend on the session that runs the tests.
const REPO = path.join(import.meta.dirname, '../..');
const NU = Date.parse('2026-11-04T12:00:00Z');
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tijdelijk() {
  const dir = mkdtempSync(path.join(tmpdir(), 'bewaking-'));
  dirs.push(dir);
  return dir;
}

/** A metrics file with modification time `ouderdom` ms before NU. */
function meting(map: string, naam: string, ouderdom: number) {
  mkdirSync(map, { recursive: true });
  const pad = path.join(map, naam);
  writeFileSync(pad, '{}\n');
  const tijd = new Date(NU - ouderdom);
  utimesSync(pad, tijd, tijd);
  return pad;
}

const BASIS = {
  inClaudeCode: true,
  recenteMeting: true,
  buitenWerkmapSchrijfbaar: false,
  map: '/r/.git/agent-meting',
  ouder: '/home',
};

describe('bewakingMelding (bewaking-zichtbaar/AC-1)', () => {
  test('outside Claude Code: null, also when everything is missing', () => {
    expect(
      bewakingMelding({ ...BASIS, inClaudeCode: false, recenteMeting: false, buitenWerkmapSchrijfbaar: true }),
    ).toBeNull();
  });

  test('hooks run and sandbox shields: null', () => {
    expect(bewakingMelding(BASIS)).toBeNull();
  });

  test.each([
    { naam: 'no metrics', feiten: { recenteMeting: false }, hooks: true, sandbox: false },
    { naam: 'parent writable', feiten: { buitenWerkmapSchrijfbaar: true }, hooks: false, sandbox: true },
    { naam: 'both', feiten: { recenteMeting: false, buitenWerkmapSchrijfbaar: true }, hooks: true, sandbox: true },
  ])('$naam: one line with exactly the parts found and the consequences', ({ feiten, hooks, sandbox }) => {
    const regel = bewakingMelding({ ...BASIS, ...feiten }) ?? '';

    expect(regel).toMatch(/^⚠ safeguards inactive in this session:/);
    expect(regel).not.toContain('\n');
    expect(
      regel.includes(
        'project hooks from .claude/settings.json do not run (no recent metrics found in /r/.git/agent-meting)',
      ),
    ).toBe(hooks);
    expect(regel.includes('the Bash sandbox does not shield (/home is writable)')).toBe(sandbox);
    for (const deel of [
      // CHANGED (ADR 0091): the message no longer names the test on effect.
      'Role gate and workflow hooks',
      // CHANGED (english-conversion-expand/AC-30): the ids in the code message are resolved through ruleId
      ruleId('R-WERK-23'),
      `cage (${ruleId('R-TOOL-03')})`,
      'docs/ENVIRONMENT.md',
    ])
      expect(regel).toContain(deel);
  });

  test('without a storage directory the message says so', () => {
    expect(bewakingMelding({ ...BASIS, recenteMeting: false, map: null })).toContain('(no storage directory)');
  });
});

describe('bewakingMeldingIn (bewaking-zichtbaar/AC-2, bewaking-zichtbaar/AC-3)', () => {
  test('CLAUDECODE not 1: null without reading anything', () => {
    expect(
      bewakingMeldingIn('/does/not/exist', { CLAUDECODE: undefined, METING_DIR: '/does/not/exist' }, NU),
    ).toBeNull();
    expect(bewakingMeldingIn('/does/not/exist', { CLAUDECODE: '0', METING_DIR: '/does/not/exist' }, NU)).toBeNull();
  });

  // The sandbox result depends on the machine (as root every directory is writable); these tests test only the hooks part.
  test('own metrics file 120 s old: no hooks part', () => {
    const map = tijdelijk();
    meting(map, 'session-1.jsonl', 120_000);
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-1', METING_DIR: map };

    expect(bewakingMeldingIn(REPO, env, NU) ?? '').not.toContain('project hooks');
  });

  test('parent writable: sandbox part with that directory', () => {
    const map = tijdelijk();
    meting(map, 'session-1.jsonl', 0);
    const root = path.join(tijdelijk(), 'repo');
    mkdirSync(root);
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-1', METING_DIR: map };

    const regel = bewakingMeldingIn(root, env, NU) ?? '';
    expect(regel).toContain(`the Bash sandbox does not shield (${path.dirname(root)} is writable)`);
    expect(regel).not.toContain('project hooks');
  });

  test.each([
    {
      naam: 'own file too old',
      maak: (map: string) => meting(map, 'session-1.jsonl', 120_001),
      sessie: 'session-1',
    },
    {
      naam: 'only another session recent',
      maak: (map: string) => meting(map, 'other.jsonl', 0),
      sessie: 'session-1',
    },
    {
      naam: 'directory does not exist',
      maak: (map: string) => {
        rmSync(map, { recursive: true });
      },
      sessie: 'session-1',
    },
    { naam: 'empty directory', maak: () => undefined, sessie: undefined },
    {
      naam: 'without session id: file older than 10 s',
      maak: (map: string) => meting(map, 'other.jsonl', 10_001),
      sessie: undefined,
    },
    { naam: 'without session id: no .jsonl', maak: (map: string) => meting(map, 'other.txt', 0), sessie: undefined },
    {
      naam: 'without session id: broken link',
      maak: (map: string) => {
        symlinkSync(path.join(map, 'gone'), path.join(map, 'broken.jsonl'));
      },
      sessie: undefined,
    },
    {
      naam: 'own file is a broken link',
      maak: (map: string) => {
        symlinkSync(path.join(map, 'gone'), path.join(map, 'session-1.jsonl'));
      },
      sessie: 'session-1',
    },
  ])('$naam: message about hooks (fails closed)', ({ maak, sessie }) => {
    const map = tijdelijk();
    maak(map);
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: sessie, METING_DIR: map };

    expect(bewakingMeldingIn(REPO, env, NU)).toContain(
      `project hooks from .claude/settings.json do not run (no recent metrics found in ${map})`,
    );
  });

  test('unreadable directory (a file) without session id: message about hooks', () => {
    const map = path.join(tijdelijk(), 'not-a-directory');
    writeFileSync(map, '');

    expect(
      bewakingMeldingIn(REPO, { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: undefined, METING_DIR: map }, NU),
    ).toContain('project hooks');
  });

  test('without session id every recent .jsonl within 10 s counts', () => {
    const map = tijdelijk();
    meting(map, 'other.jsonl', 10_000);

    expect(
      bewakingMeldingIn(REPO, { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: '', METING_DIR: map }, NU) ?? '',
    ).not.toContain('project hooks');
  });

  // The file of events without a session is `onbekend.jsonl`: test runs and calls by hand (lesson #1649).
  test('without a session id a recent file of events without a session does not hide the message about hooks, and a session file beside it does', () => {
    const map = tijdelijk();
    meting(map, 'onbekend.jsonl', 0);
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: undefined, METING_DIR: map };

    expect(bewakingMeldingIn(REPO, env, NU) ?? '').toContain('project hooks');
    meting(map, 'other.jsonl', 0);
    expect(bewakingMeldingIn(REPO, env, NU) ?? '').not.toContain('project hooks');
  });

  test('without METING_DIR and outside a repo: no storage directory', () => {
    const regel =
      bewakingMeldingIn(tijdelijk(), { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'x', METING_DIR: undefined }, NU) ?? '';

    expect(regel).toContain('(no storage directory)');
  });

  test('without METING_DIR in a repo: <git common dir>/agent-meting, like the metrics hook', () => {
    const root = path.join(tijdelijk(), 'repo');
    mkdirSync(root);
    spawnSync('git', ['init', '-q'], { cwd: root });
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-1', METING_DIR: undefined };

    expect(bewakingMeldingIn(root, env, NU)).toContain(
      `no recent metrics found in ${path.join(root, '.git', 'agent-meting')})`,
    );
    meting(path.join(root, '.git', 'agent-meting'), 'session-1.jsonl', 0);
    expect(bewakingMeldingIn(root, env, NU) ?? '').not.toContain('project hooks');
  });

  test('access on the parent fails: no sandbox part', () => {
    const map = tijdelijk();
    const env = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-1', METING_DIR: map };

    const regel = bewakingMeldingIn(path.join(map, 'does-not-exist', 'repo'), env, NU) ?? '';
    expect(regel).toContain('project hooks');
    expect(regel).not.toContain('Bash sandbox');
  });
});

describe('feiten.mjs (bewaking-zichtbaar/AC-4)', () => {
  function feiten(args: string[], env: Record<string, string | undefined>) {
    return spawnSync('node', ['scripts/kit/feiten.mjs', ...args], {
      cwd: REPO,
      encoding: 'utf8',
      env: envWith(process.env, { METING_DIR: undefined, CLAUDE_CODE_SESSION_ID: 'test-bewaking', ...env }), // CHANGED (english-conversion-expand/AC-44)
    });
  }

  test('CLAUDECODE=1 and empty METING_DIR: message on stderr, valid JSON, exit code 0', () => {
    const uit = feiten(['adr', '--json'], { CLAUDECODE: '1', METING_DIR: tijdelijk() });

    expect(uit.status).toBe(0);
    expect(uit.stderr).toMatch(/^⚠ safeguards inactive in this session:/m);
    const lees = (): unknown => JSON.parse(uit.stdout);
    expect(lees).not.toThrow();
  });

  test('message also with hoofdstuk, before the text', () => {
    const uit = feiten(['hoofdstuk', '1'], { CLAUDECODE: '1', METING_DIR: tijdelijk() });

    expect(uit.status).toBe(0);
    expect(uit.stderr).toContain('⚠ safeguards inactive in this session:');
  });

  test('without CLAUDECODE: no message', () => {
    const uit = feiten(['adr', '--json'], { CLAUDECODE: undefined, METING_DIR: tijdelijk() });

    expect(uit.status).toBe(0);
    expect(uit.stderr).not.toContain('safeguards');
  });

  test('the message comes before the toolchain check', () => {
    const bron = readFileSync(path.join(REPO, 'scripts/kit/feiten.mjs'), 'utf8');

    expect(bron.indexOf("import('./bewaking.mjs')")).toBeGreaterThan(-1);
    expect(bron.indexOf("import('./bewaking.mjs')")).toBeLessThan(bron.indexOf('toolchainProbleemIn(fileURLToPath'));
  });
});

describe('feiten.mjs error branch (bewaking-zichtbaar/AC-4)', () => {
  test('bewaking.mjs missing: warning on stderr, feiten keeps running', () => {
    const root = tijdelijk();
    const kit = path.join(root, 'scripts/kit');
    mkdirSync(kit, { recursive: true });
    for (const naam of ['feiten.mjs', 'toolchain.mjs', 'woordtabel.mjs'])
      writeFileSync(path.join(kit, naam), readFileSync(path.join(REPO, 'scripts/kit', naam)));
    writeFileSync(path.join(root, 'mise.toml'), readFileSync(path.join(REPO, 'mise.toml')));

    const metCc = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, CLAUDECODE: '1' },
    });
    const zonderCc = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, CLAUDECODE: undefined },
    });

    expect(metCc.stderr).toMatch(/^⚠ monitoring cannot be checked: /m);
    expect(metCc.stderr).toContain('✗ toolchain missing');
    expect(zonderCc.stderr).not.toContain('monitoring');
  });
});

describe('docs (bewaking-zichtbaar/AC-5)', () => {
  // Not CHANGELOG.md: app:init rewrites it in an app (check:new-resource).
  test.each(['docs/ENVIRONMENT.md'])('%s names the message of feiten.mjs', (bestand) => {
    expect(readFileSync(path.join(REPO, bestand), 'utf8').includes('⚠ safeguards inactive in this session')).toBe(true);
  });
});
