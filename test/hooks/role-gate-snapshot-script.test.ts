import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { pathLevel, combined } from '../../rails/hooks/lib/path-table.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import * as runner from '../../rails/hooks/lib/runner-authority.mjs';
import { gitFixtureEnv } from '../support/git-env.ts';

// Cloud route without a prompt (owner decision, floor change; ADR 0119, anchor check as ADR 0102): `pnpm pr:snapshot <nr>` fetches the
// generated schema files from the job log. Same rules as `pnpm pr:log <nr>`, mirrored from role-gate-log-script.test.ts.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

interface Options {
  agent?: string;
  kitTrusted?: boolean;
  mergeTrusted?: boolean;
  cwd?: string;
}

function verdictOf(command: string, options: Options = {}, networkForms: string[] = []) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: options.agent ?? '' },
    {
      root: '/repo',
      cwd: options.cwd ?? '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: options.mergeTrusted ?? true,
      kitTrusted: options.kitTrusted ?? true,
      networkForms,
    },
  );
}

function verdict(command: string, options: Options = {}) {
  const decision = verdictOf(command, options);
  if (decision.deny.length > 0) return { result: 'deny', reason: decision.deny.join('; ') };
  if (decision.ask.length > 0) return { result: 'ask', reason: decision.ask.join('; ') };
  return { result: decision.allow === true ? 'allow' : 'context', reason: '' };
}

const REASON_BASE =
  'pnpm pr:snapshot only from the repo root, with scripts, rails and host files (package.json, .npmrc, …) equal to the anchor (ADR 0119)';
const REASON_SUBAGENT = 'Only the main session fetches the generated schema files via pnpm pr:snapshot (ADR 0119)';
const REASON_FORM = 'The snapshot script runs only as exactly `pnpm pr:snapshot <nummer>` (ADR 0119)';

describe('role gate on pnpm pr:snapshot', () => {
  test.each(['pnpm pr:snapshot 12', '  pnpm  pr:snapshot 7 '])(
    'main session, kitTrusted true, from the repo root: allow (%s)',
    (command) => {
      expect(verdict(command).result).toBe('allow');
    },
  );

  test('kitTrusted true and mergeTrusted false: still allow', () => {
    expect(verdict('pnpm pr:snapshot 12', { kitTrusted: true, mergeTrusted: false }).result).toBe('allow');
  });

  test('main session, kitTrusted false (scripts differ from the anchor): deny with the base message', () => {
    const result = verdict('pnpm pr:snapshot 12', { kitTrusted: false });
    expect(result.result).toBe('deny');
    expect(result.reason).toContain(REASON_BASE);
  });

  test('outside the repo root: deny with the base message', () => {
    const result = verdict('pnpm pr:snapshot 12', { cwd: '/repo/src' });
    expect(result.result).toBe('deny');
    expect(result.reason).toContain(REASON_BASE);
  });

  test.each(['developer', 'tester', 'architect', 'reviewer', 'unknown'])(
    'subagent %s: deny with the subagent message',
    (agent) => {
      const result = verdict('pnpm pr:snapshot 12', { agent });
      expect(result.result).toBe('deny');
      expect(result.reason).toContain(REASON_SUBAGENT);
    },
  );

  test.each([
    'pnpm pr:snapshot',
    'pnpm pr:snapshot 12 --x',
    'pnpm pr:snapshot 12 && ls',
    'pnpm pr:snapshot 12; ls',
    'node scripts/kit/pr-snapshot.mjs 12',
    'pnpm run pr:snapshot 12',
  ])('other form: deny with the form message (%s)', (command) => {
    const result = verdict(command);
    expect(result.result).toBe('deny');
    expect(result.reason).toContain(REASON_FORM);
  });

  test.each(['cat scripts/kit/pr-snapshot.mjs', 'git add test/scripts/pr-snapshots.ts'])(
    'reading and another file name stay free (%s)',
    (command) => {
      expect(verdict(command).result).not.toBe('deny');
    },
  );

  test('with the network form pnpm pr:snapshot * only the own rule refuses, once', () => {
    const decision = verdictOf('pnpm pr:snapshot 12 --x', {}, ['pnpm pr:snapshot *']);
    expect(decision.deny).toStrictEqual([REASON_FORM]);
  });
});

describe('configuration', () => {
  test('package.json has the script line', () => {
    const scripts: unknown = Reflect.get(JSON.parse(readFileSync('package.json', 'utf8')), 'scripts');
    expect(Reflect.get(Object(scripts), 'pr:snapshot')).toBe('node scripts/kit/pr-snapshot.mjs');
  });

  test('.claude/gates.json gives scripts/kit/pr-snapshot.mjs decision decision-pr, like pr-log', () => {
    const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
    expect(pathLevel('scripts/kit/pr-snapshot.mjs', combined(gates, null)).besluit).toBe('besluit-pr');
  });
});

describe('script', () => {
  test.each([[[]], [['x']], [['1', '2']], [['0']]])('wrong arguments %j: usage line, exit 1', (args) => {
    let stderr = '';
    let status = 0;
    try {
      execFileSync('node', ['scripts/kit/pr-snapshot.mjs', ...args], { encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      status = Number(Reflect.get(Object(error), 'status'));
      stderr = String(Reflect.get(Object(error), 'stderr'));
    }
    expect(status).toBe(1);
    expect(stderr).toContain('Usage: pnpm pr:snapshot <nummer>');
  });
});

// The anchor check is shared with pr:log (trustedKitScript); pin that it covers the snapshot script on a real git fixture.
const ROOTS: string[] = [];
const GIT_ENV = gitFixtureEnv('Snapshot test', 'snapshot@example.test');

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
}

function write(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'pr-snap-'));
  ROOTS.push(root);
  git(root, ['init', '-q', '-b', 'main']);
  const gates = JSON.stringify({ merge: 'eigenaar' });
  write(root, '.claude/gates.json', gates);
  write(root, 'package.json', '{"scripts":{"pr:snapshot":"node scripts/kit/pr-snapshot.mjs"}}\n');
  write(root, 'scripts/kit/pr-snapshot.mjs', '// fixture; never run\n');
  write(root, 'rails/hooks/lib/x.mjs', '// fixture\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'test: fixture']);
  const sha = git(root, ['rev-parse', 'HEAD']);
  git(root, ['switch', '-q', '-c', 'feat/x']);
  return { root, base: { sha, read: (rel: string) => (rel === '.claude/gates.json' ? gates : null) } };
}

describe('anchor check on a real git fixture', () => {
  test('unchanged: trusted; a changed script: not trusted', () => {
    const clean = fixture();
    expect(runner.trustedKitScript(clean.root, clean.base)).toBe(true);
    const changed = fixture();
    write(changed.root, 'scripts/kit/pr-snapshot.mjs', '// changed\n');
    expect(runner.trustedKitScript(changed.root, changed.base)).toBe(false);
  });
});
