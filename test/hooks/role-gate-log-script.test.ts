import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { pathLevel, combined } from '../../rails/hooks/lib/path-table.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import * as runner from '../../rails/hooks/lib/runner-authority.mjs';
import { gitFixtureEnv } from '../support/git-env.ts';

// spec ci-log (docs/template/specs/ci-log.md, ADR 0102), tests before the build: AC-7 the role gate on
// `pnpm pr:log <nr>` (ctx field `kitTrusted`, separate from `mergeTrusted`), AC-8 the anchor check in
// runner-authority.mjs, AC-9 the configuration. The shape follows test/hooks/role-gate-conversations-close.test.ts.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

interface Options {
  agent?: string;
  kitTrusted?: boolean;
  mergeTrusted?: boolean;
  cwd?: string;
}

function verdictOf(command: string, options: Options = {}) {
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
  'pnpm pr:log only from the repo root, with scripts, rails and host files (package.json, .npmrc, …) equal to the anchor (ADR 0102)';
const REASON_SUBAGENT = 'Only the main session reads the CI log via pnpm pr:log (ADR 0102)';
const REASON_FORM = 'The log script runs only as exactly `pnpm pr:log <nummer>` (ADR 0102)';

describe('ci-log/AC-7 role gate on pnpm pr:log', () => {
  test.each(['pnpm pr:log 12', '  pnpm  pr:log 7 '])(
    'ci-log/AC-7: main session, kitTrusted true, from the repo root: allow (%s)',
    (command) => {
      expect(verdict(command).result).toBe('allow');
    },
  );

  test('ci-log/AC-7: kitTrusted true and mergeTrusted false (mode eigenaar): still allow', () => {
    expect(verdict('pnpm pr:log 12', { kitTrusted: true, mergeTrusted: false }).result).toBe('allow');
  });

  test('ci-log/AC-7: main session, kitTrusted false: deny with the base message', () => {
    const result = verdict('pnpm pr:log 12', { kitTrusted: false });
    expect(result.result).toBe('deny');
    expect(result.reason).toContain(REASON_BASE);
  });

  test('ci-log/AC-7: outside the repo root: deny with the base message', () => {
    const result = verdict('pnpm pr:log 12', { cwd: '/repo/src' });
    expect(result.result).toBe('deny');
    expect(result.reason).toContain(REASON_BASE);
  });

  test.each(['developer', 'tester', 'architect', 'reviewer', 'unknown'])(
    'ci-log/AC-7: subagent %s: deny with the subagent message',
    (agent) => {
      const result = verdict('pnpm pr:log 12', { agent });
      expect(result.result).toBe('deny');
      expect(result.reason).toContain(REASON_SUBAGENT);
    },
  );

  test.each([
    'pnpm pr:log',
    'pnpm pr:log 12 --x',
    'pnpm pr:log 12 && ls',
    'pnpm pr:log 12; ls',
    'node scripts/kit/pr-log.mjs 12',
    'pnpm run pr:log 12',
  ])('ci-log/AC-7: other form: deny with the form message (%s)', (command) => {
    const result = verdict(command);
    expect(result.result).toBe('deny');
    expect(result.reason).toContain(REASON_FORM);
  });

  test.each(['cat scripts/kit/pr-log.mjs', 'git add test/scripts/pr-login.ts'])(
    'ci-log/AC-7: reading and another file name stay free (%s)',
    (command) => {
      expect(verdict(command).result).not.toBe('deny');
    },
  );

  test('ci-log/AC-7: with the network form pnpm pr:log * only the own rule refuses, once', () => {
    const decision = decide(
      { tool_name: 'Bash', tool_input: { command: 'pnpm pr:log 12 --x' }, agent_type: '' },
      {
        root: '/repo',
        cwd: '/repo',
        config,
        read: () => null,
        committed: () => false,
        isDir: () => false,
        branch: 'feat/x',
        mergeTrusted: true,
        kitTrusted: true,
        networkForms: ['pnpm pr:log *'],
      },
    );
    expect(decision.deny).toStrictEqual([REASON_FORM]);
  });

  test('ci-log/AC-7: the merge script with mergeTrusted false and kitTrusted true stays deny', () => {
    const result = verdict(['pnpm', 'pr:merge', '12'].join(' '), { mergeTrusted: false, kitTrusted: true });
    expect(result.result).toBe('deny');
  });
});

describe('ci-log/AC-8 anchor check in runner-authority.mjs', () => {
  test('ci-log/AC-8: trustedKitScript exists', () => {
    expect(typeof runner.trustedKitScript).toBe('function');
  });

  test('ci-log/AC-8: trustedKitScript is no without a base', () => {
    const kitScript: unknown = Reflect.get(runner, 'trustedKitScript');
    expect(typeof kitScript).toBe('function');
    expect(typeof kitScript === 'function' ? Reflect.apply(kitScript, undefined, ['/repo', null]) : undefined).toBe(
      false,
    );
  });

  test('ci-log/AC-8: trustedMerge is no with another mode (eigenaar), regardless of the files', () => {
    const base = {
      sha: 'a'.repeat(40),
      read: (file: string) => (file === '.claude/gates.json' ? JSON.stringify({ merge: 'eigenaar' }) : null),
    };
    expect(runner.trustedMerge('/repo', base)).toBe(false);
  });

  test('ci-log/AC-8: trustedMerge is no without a base', () => {
    expect(runner.trustedMerge('/repo', null)).toBe(false);
  });
});

// AC-9: the configuration.
function section(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

function texts(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

describe('ci-log/AC-9 configuration', () => {
  const settings = section(JSON.parse(readFileSync('.claude/settings.json', 'utf8')));

  // CHANGED (owner decision 2026-12-18, plan Appendix B item 13, R-TEST-02): no longer in ask. An ask rule prompts even
  // where the role gate releases the command (baseline run 3); every other form still prompts, outside the sandbox and
  // not in allow.
  test('ci-log/AC-9: .claude/settings.json has Bash(pnpm pr:log *) neither in permissions.ask nor in allow', () => {
    const permissions = section(settings['permissions']);
    expect(texts(permissions['ask'])).not.toContain('Bash(pnpm pr:log *)');
    expect(texts(permissions['allow'])).not.toContain('Bash(pnpm pr:log *)');
  });

  test('ci-log/AC-9: .claude/settings.json has pnpm pr:log * in sandbox.excludedCommands', () => {
    expect(texts(section(settings['sandbox'])['excludedCommands'])).toContain('pnpm pr:log *');
  });

  test('ci-log/AC-9: package.json has the script line for the log script', () => {
    const scripts = section(section(JSON.parse(readFileSync('package.json', 'utf8')))['scripts']);
    expect(scripts['pr:log']).toBe('node scripts/kit/pr-log.mjs');
  });

  test('ci-log/AC-9: .claude/gates.json gives scripts/kit/pr-log.mjs decision decision-pr', () => {
    const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
    expect(pathLevel('scripts/kit/pr-log.mjs', combined(gates, null)).besluit).toBe('besluit-pr');
    expect(section(section(gates)['paths'])['scripts/kit/pr-log.mjs']).toStrictEqual({ decision: 'decision-pr' });
  });
});

// Build review N-1: on a real git fixture (anchor = main, branch off it), like test/hooks/role-gate-pr-merge.test.ts. This
// pins that the anchor check of the log script does not read the mode (ADR 0102 point 2) and does read the files and
// `node_modules/.bin`.
const ROOTS: string[] = [];
const GIT_ENV = gitFixtureEnv('Log test', 'log@example.test');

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

function fixture(mode: string) {
  const root = mkdtempSync(path.join(tmpdir(), 'pr-log-'));
  ROOTS.push(root);
  git(root, ['init', '-q', '-b', 'main']);
  const gates = JSON.stringify({ merge: mode });
  write(root, '.claude/gates.json', gates);
  write(root, 'package.json', '{"scripts":{"pr:log":"node scripts/kit/pr-log.mjs"}}\n');
  write(root, 'scripts/kit/pr-log.mjs', '// fixture; never run\n');
  write(root, 'rails/hooks/lib/x.mjs', '// fixture\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'test: fixture']);
  const sha = git(root, ['rev-parse', 'HEAD']);
  git(root, ['switch', '-q', '-c', 'feat/x']);
  return { root, base: { sha, read: (rel: string) => (rel === '.claude/gates.json' ? gates : null) } };
}

describe('ci-log/AC-8 anchor check on a real git fixture', () => {
  test('ci-log/AC-8: mode eigenaar and unchanged: trustedKitScript yes, trustedMerge no', () => {
    const { root, base } = fixture('eigenaar');
    expect(runner.trustedKitScript(root, base)).toBe(true);
    expect(runner.trustedMerge(root, base)).toBe(false);
  });

  test('ci-log/AC-8: a changed script or a planted node_modules/.bin/gh: trustedKitScript no', () => {
    const changed = fixture('eigenaar');
    write(changed.root, 'scripts/kit/pr-log.mjs', '// changed\n');
    expect(runner.trustedKitScript(changed.root, changed.base)).toBe(false);
    const planted = fixture('eigenaar');
    write(planted.root, 'node_modules/.bin/gh', '#!/bin/sh\n');
    expect(runner.trustedKitScript(planted.root, planted.base)).toBe(false);
  });
});
