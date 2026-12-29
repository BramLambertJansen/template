// english-conversion-names/AC-8: the anchor has two environment names, RAILS_ANKER and RAILS_ANCHOR (rule 5, point 3).
// One present: it counts. Both present and different: a set but invalid anchor, so no reader falls back to origin/main.
// Neither name reaches a check that a hook starts.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { trustedBase } from '../../rails/hooks/lib/authority-context.mjs';
import { checkEnv } from '../../rails/hooks/lib/check-env.mjs';
import { anchor } from '../../rails/hooks/lib/objecten.mjs';
import { createRun } from '../../rails/hooks/lib/run.mjs';
import { toolchainRepair } from '../../rails/hooks/lib/toolchain-herstel.mjs';
import { GIT_ENV } from '../support/git-env.ts';

const ROOT = process.cwd();
const NAMES = ['RAILS_ANKER', 'RAILS_ANCHOR'] as const;
const [OLD, NEW] = NAMES;
const MISSING = 'f'.repeat(40);
const dirs: string[] = [];

beforeEach(() => {
  for (const name of NAMES) vi.stubEnv(name, '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string) {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function commit(dir: string, files: Record<string, string>) {
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'c');
  return git(dir, 'rev-parse', 'HEAD');
}

/** Two readable commits: `first` to hand over as anchor, and `main`, which origin/main points to. */
function twoBases() {
  const dir = tmp('anchor-names-');
  git(dir, 'init', '-q', '-b', 'main');
  const claude = Object.fromEntries(
    ['gates.json', 'settings.json', 'decisions.json'].map((file) => [
      `.claude/${file}`,
      readFileSync(path.join(ROOT, '.claude', file), 'utf8'),
    ]),
  );
  const first = commit(dir, claude);
  const main = commit(dir, { 'README.md': 'main\n' });
  git(dir, 'update-ref', 'refs/remotes/origin/main', main);
  git(dir, 'switch', '-q', '-c', 'feat/x');
  return { dir, first, main };
}

function setNames(values: { old?: string; next?: string }) {
  vi.stubEnv(OLD, values.old ?? '');
  vi.stubEnv(NEW, values.next ?? '');
}

describe('english-conversion-names/AC-8: the trusted base', () => {
  test('english-conversion-names/AC-8: either name alone, or both with one value, is the anchor', () => {
    const { dir, first } = twoBases();
    for (const values of [{ old: first }, { next: first }, { old: first, next: first }]) {
      setNames(values);
      expect(anchor(), JSON.stringify(values)).toBe(first);
      expect(trustedBase(dir, undefined)?.sha, JSON.stringify(values)).toBe(first);
    }
  });

  test('english-conversion-names/AC-8: without either name the base is origin/main', () => {
    const { dir, main } = twoBases();

    expect(anchor()).toBeNull();
    expect(trustedBase(dir, undefined)?.sha).toBe(main);
  });

  test('english-conversion-names/AC-8: two different values are an invalid anchor, in both orders, never origin/main', () => {
    const { dir, first, main } = twoBases();
    for (const values of [
      { old: first, next: main },
      { old: main, next: first },
      { old: first, next: MISSING },
      { old: MISSING, next: first },
    ]) {
      setNames(values);
      expect(anchor(), JSON.stringify(values)).not.toBeNull();
      expect(trustedBase(dir, undefined), JSON.stringify(values)).toBeNull();
    }
  });
});

function roleGate(dir: string, values: { old?: string; next?: string }) {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'rails/hooks/rolhek.mjs')], {
    cwd: dir,
    encoding: 'utf8',
    input: JSON.stringify({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
      cwd: dir,
    }),
    env: { ...process.env, ...GIT_ENV, [OLD]: values.old ?? '', [NEW]: values.next ?? '' },
    timeout: 60_000,
  });
  return { status: result.status, stderr: result.stderr };
}

describe('english-conversion-names/AC-8: the role gate', () => {
  test('english-conversion-names/AC-8: passes a harmless call with either name or both with one value', () => {
    const { dir, first } = twoBases();
    for (const values of [{ old: first }, { next: first }, { old: first, next: first }]) {
      const result = roleGate(dir, values);
      expect(result.status, `${JSON.stringify(values)}: ${result.stderr}`).toBe(0);
    }
  }, 60_000);

  test.each(['old', 'next'])(
    'english-conversion-names/AC-8: exits 2 for an unusable anchor in the %s name',
    (name) => {
      const { dir } = twoBases();
      const result = roleGate(dir, { [name]: MISSING });

      expect(result.status, result.stderr).toBe(2);
    },
    60_000,
  );

  test('english-conversion-names/AC-8: exits 2 for two different values, with a readable origin/main', () => {
    const { dir, first, main } = twoBases();
    for (const values of [
      { old: first, next: main },
      { old: main, next: first },
    ]) {
      const result = roleGate(dir, values);
      expect(result.status, `${JSON.stringify(values)}: ${result.stderr}`).toBe(2);
    }
  }, 60_000);
});

/** A cloud work directory whose kit differs from the anchor commit, so the repair reports and never installs. */
function workdir() {
  const root = tmp('anchor-th-root-');
  const home = tmp('anchor-th-home-');
  const stubs = tmp('anchor-th-stubs-');
  git(root, 'init', '-q', '-b', 'main');
  const first = commit(root, {
    'package.json': JSON.stringify({ name: 'x', packageManager: 'pnpm@12.21.0' }),
    'mise.toml': '[tools]\nnode = "26.13.0"\n',
    'scripts/cloud-setup.sh': '#!/bin/bash\nexit 0\n',
    'scripts/kit/toolchain.mjs': '// kit\n',
  });
  mkdirSync(path.join(root, 'node_modules/typescript'), { recursive: true });
  writeFileSync(path.join(root, 'node_modules/.modules.yaml'), '{}');
  writeFileSync(path.join(root, 'node_modules/typescript/package.json'), '{}');
  writeFileSync(path.join(stubs, 'pnpm'), '#!/bin/sh\necho 11.28.2\n');
  chmodSync(path.join(stubs, 'pnpm'), 0o755);
  writeFileSync(path.join(root, 'scripts/kit/toolchain.mjs'), '// changed\n');
  const env = {
    PATH: `${stubs}${path.delimiter}${process.env['PATH'] ?? ''}`,
    HOME: home,
    CLAUDE_CODE_REMOTE: 'true',
    ...GIT_ENV,
  };
  return { root, env, first };
}

async function repairLine(w: ReturnType<typeof workdir>, names: Record<string, string>) {
  const env = { ...w.env, ...names };
  const result = await toolchainRepair({ source: 'startup', cwd: w.root }, { root: w.root, env });
  expect(result.exit ?? 0).toBe(0);
  return result.stdout ?? '';
}

describe('english-conversion-names/AC-8: the toolchain hook', () => {
  test('english-conversion-names/AC-8: compares with the anchor from either name', async () => {
    const w = workdir();
    for (const names of [{ [OLD]: w.first }, { [NEW]: w.first }, { [OLD]: w.first, [NEW]: w.first }]) {
      const line = await repairLine(w, names);
      expect(line, Object.keys(names).join(' + ')).toContain('scripts/kit/toolchain.mjs');
      expect(line, Object.keys(names).join(' + ')).toContain(w.first.slice(0, 12));
    }
  }, 60_000);

  test('english-conversion-names/AC-8: repairs nothing and compares with neither when the two differ', async () => {
    const w = workdir();
    for (const [old, next] of [
      [w.first, MISSING],
      [MISSING, w.first],
    ] as const) {
      const line = await repairLine(w, { [OLD]: old, [NEW]: next });
      expect(line.startsWith('! toolchain not repaired:'), line).toBe(true);
      expect(line).not.toContain(w.first.slice(0, 12));
      expect(line).toContain('RAILS_ANKER and RAILS_ANCHOR differ');
    }
  }, 60_000);
});

describe('english-conversion-names/AC-8: the checks a hook starts', () => {
  test('english-conversion-names/AC-8: checkEnv removes both names and keeps the rest', () => {
    const base = { PATH: '/bin', [OLD]: 'a'.repeat(40), [NEW]: 'b'.repeat(40), RAILS_ANCHORED: 'kept' };

    expect(checkEnv(base, { A: '1' })).toStrictEqual({ PATH: '/bin', RAILS_ANCHORED: 'kept', A: '1' });
    expect(checkEnv({ [NEW]: 'a'.repeat(40) }, undefined)).toStrictEqual({});
  });

  test('english-conversion-names/AC-8: a command started by a hook sees neither name', () => {
    setNames({ old: 'a'.repeat(40), next: 'b'.repeat(40) });
    const script = `process.stdout.write(JSON.stringify([process.env.${OLD} ?? null, process.env.${NEW} ?? null]))`;

    expect(createRun(tmp('anchor-run-'))(process.execPath, ['-e', script])).toStrictEqual({
      code: 0,
      output: '[null,null]',
    });
  });
});
