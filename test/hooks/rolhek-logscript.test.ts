import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { padNiveau, samengevoegd } from '../../rails/hooks/lib/padtabel.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import * as runner from '../../rails/hooks/lib/runner-authority.mjs';

// spec ci-log (docs/template/specs/ci-log.md, ADR 0102), tests before the build: AC-7 the role gate on
// `pnpm pr:log <nr>` (ctx field `kitTrusted`, separate from `mergeTrusted`), AC-8 the anchor check in
// runner-authority.mjs, AC-9 the configuration. The shape follows test/hooks/rolhek-gesprekken-sluiten.test.ts.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

interface Opties {
  agent?: string;
  kitTrusted?: boolean;
  mergeTrusted?: boolean;
  cwd?: string;
}

function beslis(command: string, opties: Opties = {}) {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, agent_type: opties.agent ?? '' },
    {
      root: '/repo',
      cwd: opties.cwd ?? '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      mergeTrusted: opties.mergeTrusted ?? true,
      kitTrusted: opties.kitTrusted ?? true,
    },
  );
}

function verdict(command: string, opties: Opties = {}) {
  const decision = beslis(command, opties);
  if (decision.deny.length > 0) return { uitslag: 'deny', reden: decision.deny.join('; ') };
  if (decision.ask.length > 0) return { uitslag: 'ask', reden: decision.ask.join('; ') };
  return { uitslag: decision.allow === true ? 'allow' : 'context', reden: '' };
}

const REDEN_BASIS =
  'pnpm pr:log only from the repo root, with scripts, rails and host files (package.json, .npmrc, …) equal to the anchor (ADR 0102)';
const REDEN_SUBAGENT = 'Only the main session reads the CI log via pnpm pr:log (ADR 0102)';
const REDEN_VORM = 'The log script runs only as exactly `pnpm pr:log <nummer>` (ADR 0102)';

describe('ci-log/AC-7 role gate on pnpm pr:log', () => {
  test.each(['pnpm pr:log 12', '  pnpm  pr:log 7 '])(
    'ci-log/AC-7: main session, kitTrusted true, from the repo root: allow (%s)',
    (command) => {
      expect(verdict(command).uitslag).toBe('allow');
    },
  );

  test('ci-log/AC-7: kitTrusted true and mergeTrusted false (mode eigenaar): still allow', () => {
    expect(verdict('pnpm pr:log 12', { kitTrusted: true, mergeTrusted: false }).uitslag).toBe('allow');
  });

  test('ci-log/AC-7: main session, kitTrusted false: deny with the base message', () => {
    const uitslag = verdict('pnpm pr:log 12', { kitTrusted: false });
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).toContain(REDEN_BASIS);
  });

  test('ci-log/AC-7: outside the repo root: deny with the base message', () => {
    const uitslag = verdict('pnpm pr:log 12', { cwd: '/repo/src' });
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).toContain(REDEN_BASIS);
  });

  test.each(['developer', 'tester', 'architect', 'reviewer', 'docs', 'unknown'])(
    'ci-log/AC-7: subagent %s: deny with the subagent message',
    (agent) => {
      const uitslag = verdict('pnpm pr:log 12', { agent });
      expect(uitslag.uitslag).toBe('deny');
      expect(uitslag.reden).toContain(REDEN_SUBAGENT);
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
    const uitslag = verdict(command);
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).toContain(REDEN_VORM);
  });

  test.each(['cat scripts/kit/pr-log.mjs', 'git add test/scripts/pr-login.ts'])(
    'ci-log/AC-7: reading and another file name stay free (%s)',
    (command) => {
      expect(verdict(command).uitslag).not.toBe('deny');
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
        netwerkvormen: ['pnpm pr:log *'],
      },
    );
    expect(decision.deny).toStrictEqual([REDEN_VORM]);
  });

  test('ci-log/AC-7: the merge script with mergeTrusted false and kitTrusted true stays deny', () => {
    const uitslag = verdict(['pnpm', 'pr:merge', '12'].join(' '), { mergeTrusted: false, kitTrusted: true });
    expect(uitslag.uitslag).toBe('deny');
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
    const basis = {
      sha: 'a'.repeat(40),
      read: (bestand: string) => (bestand === '.claude/gates.json' ? JSON.stringify({ merge: 'eigenaar' }) : null),
    };
    expect(runner.trustedMerge('/repo', basis)).toBe(false);
  });

  test('ci-log/AC-8: trustedMerge is no without a base', () => {
    expect(runner.trustedMerge('/repo', null)).toBe(false);
  });
});

// AC-9: the configuration.
function sectie(waarde: unknown): Record<string, unknown> {
  return typeof waarde === 'object' && waarde !== null && !Array.isArray(waarde)
    ? Object.fromEntries(Object.entries(waarde))
    : {};
}

function teksten(waarde: unknown): string[] {
  return Array.isArray(waarde) ? waarde.filter((item): item is string => typeof item === 'string') : [];
}

describe('ci-log/AC-9 configuration', () => {
  const settings = sectie(JSON.parse(readFileSync('.claude/settings.json', 'utf8')));

  // CHANGED (owner decision 2026-12-18, plan Appendix B item 13, R-TEST-02): no longer in ask. An ask rule prompts even
  // where the role gate releases the command (baseline run 3); every other form still prompts, outside the sandbox and
  // not in allow.
  test('ci-log/AC-9: .claude/settings.json has Bash(pnpm pr:log *) neither in permissions.ask nor in allow', () => {
    const permissies = sectie(settings['permissions']);
    expect(teksten(permissies['ask'])).not.toContain('Bash(pnpm pr:log *)');
    expect(teksten(permissies['allow'])).not.toContain('Bash(pnpm pr:log *)');
  });

  test('ci-log/AC-9: .claude/settings.json has pnpm pr:log * in sandbox.excludedCommands', () => {
    expect(teksten(sectie(settings['sandbox'])['excludedCommands'])).toContain('pnpm pr:log *');
  });

  test('ci-log/AC-9: package.json has the script line for the log script', () => {
    const scripts = sectie(sectie(JSON.parse(readFileSync('package.json', 'utf8')))['scripts']);
    expect(scripts['pr:log']).toBe('node scripts/kit/pr-log.mjs');
  });

  test('ci-log/AC-9: .claude/gates.json gives scripts/kit/pr-log.mjs besluit besluit-pr', () => {
    const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
    expect(padNiveau('scripts/kit/pr-log.mjs', samengevoegd(gates, null)).besluit).toBe('besluit-pr');
    expect(sectie(sectie(gates)['paden'])['scripts/kit/pr-log.mjs']).toStrictEqual({ besluit: 'besluit-pr' });
  });
});

// Build review N-1: on a real git fixture (anchor = main, branch off it), like test/hooks/rolhek-pr-merge.test.ts. This
// pins that the anchor check of the log script does not read the mode (ADR 0102 point 2) and does read the files and
// `node_modules/.bin`.
const ROOTS: string[] = [];
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Log test',
  GIT_AUTHOR_EMAIL: 'log@example.test',
  GIT_COMMITTER_NAME: 'Log test',
  GIT_COMMITTER_EMAIL: 'log@example.test',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

afterEach(() => {
  for (const root of ROOTS.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();
}

function schrijf(root: string, bestand: string, tekst: string): void {
  mkdirSync(path.dirname(path.join(root, bestand)), { recursive: true });
  writeFileSync(path.join(root, bestand), tekst);
}

function fixture(modus: string) {
  const root = mkdtempSync(path.join(tmpdir(), 'pr-log-'));
  ROOTS.push(root);
  git(root, ['init', '-q', '-b', 'main']);
  const gates = JSON.stringify({ merge: modus });
  schrijf(root, '.claude/gates.json', gates);
  schrijf(root, 'package.json', '{"scripts":{"pr:log":"node scripts/kit/pr-log.mjs"}}\n');
  schrijf(root, 'scripts/kit/pr-log.mjs', '// fixture; never run\n');
  schrijf(root, 'rails/hooks/lib/x.mjs', '// fixture\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'test: fixture']);
  const sha = git(root, ['rev-parse', 'HEAD']);
  git(root, ['switch', '-q', '-c', 'feat/x']);
  return { root, basis: { sha, read: (rel: string) => (rel === '.claude/gates.json' ? gates : null) } };
}

describe('ci-log/AC-8 anchor check on a real git fixture', () => {
  test('ci-log/AC-8: mode eigenaar and unchanged: trustedKitScript yes, trustedMerge no', () => {
    const { root, basis } = fixture('eigenaar');
    expect(runner.trustedKitScript(root, basis)).toBe(true);
    expect(runner.trustedMerge(root, basis)).toBe(false);
  });

  test('ci-log/AC-8: a changed script or a planted node_modules/.bin/gh: trustedKitScript no', () => {
    const gewijzigd = fixture('eigenaar');
    schrijf(gewijzigd.root, 'scripts/kit/pr-log.mjs', '// changed\n');
    expect(runner.trustedKitScript(gewijzigd.root, gewijzigd.basis)).toBe(false);
    const geplant = fixture('eigenaar');
    schrijf(geplant.root, 'node_modules/.bin/gh', '#!/bin/sh\n');
    expect(runner.trustedKitScript(geplant.root, geplant.basis)).toBe(false);
  });
});
