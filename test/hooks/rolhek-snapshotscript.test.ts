import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { padNiveau, samengevoegd } from '../../rails/hooks/lib/padtabel.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import * as runner from '../../rails/hooks/lib/runner-authority.mjs';

// Cloud route without a prompt (owner decision, floor change; ADR 0119, anchor check as ADR 0102): `pnpm pr:snapshot <nr>` fetches the
// generated schema files from the job log. Same rules as `pnpm pr:log <nr>`, mirrored from rolhek-logscript.test.ts.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

interface Opties {
  agent?: string;
  kitTrusted?: boolean;
  mergeTrusted?: boolean;
  cwd?: string;
}

function beslis(command: string, opties: Opties = {}, netwerkvormen: string[] = []) {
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
      netwerkvormen,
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
  'pnpm pr:snapshot only from the repo root, with scripts, rails and host files (package.json, .npmrc, …) equal to the anchor (ADR 0119)';
const REDEN_SUBAGENT = 'Only the main session fetches the generated schema files via pnpm pr:snapshot (ADR 0119)';
const REDEN_VORM = 'The snapshot script runs only as exactly `pnpm pr:snapshot <nummer>` (ADR 0119)';

describe('role gate on pnpm pr:snapshot', () => {
  test.each(['pnpm pr:snapshot 12', '  pnpm  pr:snapshot 7 '])(
    'main session, kitTrusted true, from the repo root: allow (%s)',
    (command) => {
      expect(verdict(command).uitslag).toBe('allow');
    },
  );

  test('kitTrusted true and mergeTrusted false: still allow', () => {
    expect(verdict('pnpm pr:snapshot 12', { kitTrusted: true, mergeTrusted: false }).uitslag).toBe('allow');
  });

  test('main session, kitTrusted false (scripts differ from the anchor): deny with the base message', () => {
    const uitslag = verdict('pnpm pr:snapshot 12', { kitTrusted: false });
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).toContain(REDEN_BASIS);
  });

  test('outside the repo root: deny with the base message', () => {
    const uitslag = verdict('pnpm pr:snapshot 12', { cwd: '/repo/src' });
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).toContain(REDEN_BASIS);
  });

  test.each(['developer', 'tester', 'architect', 'reviewer', 'docs', 'unknown'])(
    'subagent %s: deny with the subagent message',
    (agent) => {
      const uitslag = verdict('pnpm pr:snapshot 12', { agent });
      expect(uitslag.uitslag).toBe('deny');
      expect(uitslag.reden).toContain(REDEN_SUBAGENT);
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
    const uitslag = verdict(command);
    expect(uitslag.uitslag).toBe('deny');
    expect(uitslag.reden).toContain(REDEN_VORM);
  });

  test.each(['cat scripts/kit/pr-snapshot.mjs', 'git add test/scripts/pr-snapshots.ts'])(
    'reading and another file name stay free (%s)',
    (command) => {
      expect(verdict(command).uitslag).not.toBe('deny');
    },
  );

  test('with the network form pnpm pr:snapshot * only the own rule refuses, once', () => {
    const decision = beslis('pnpm pr:snapshot 12 --x', {}, ['pnpm pr:snapshot *']);
    expect(decision.deny).toStrictEqual([REDEN_VORM]);
  });
});

describe('configuration', () => {
  test('package.json has the script line', () => {
    const scripts: unknown = Reflect.get(JSON.parse(readFileSync('package.json', 'utf8')), 'scripts');
    expect(Reflect.get(Object(scripts), 'pr:snapshot')).toBe('node scripts/kit/pr-snapshot.mjs');
  });

  test('.claude/gates.json gives scripts/kit/pr-snapshot.mjs besluit besluit-pr, like pr-log', () => {
    const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
    expect(padNiveau('scripts/kit/pr-snapshot.mjs', samengevoegd(gates, null)).besluit).toBe('besluit-pr');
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
const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Snapshot test',
  GIT_AUTHOR_EMAIL: 'snapshot@example.test',
  GIT_COMMITTER_NAME: 'Snapshot test',
  GIT_COMMITTER_EMAIL: 'snapshot@example.test',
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

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'pr-snap-'));
  ROOTS.push(root);
  git(root, ['init', '-q', '-b', 'main']);
  const gates = JSON.stringify({ merge: 'eigenaar' });
  schrijf(root, '.claude/gates.json', gates);
  schrijf(root, 'package.json', '{"scripts":{"pr:snapshot":"node scripts/kit/pr-snapshot.mjs"}}\n');
  schrijf(root, 'scripts/kit/pr-snapshot.mjs', '// fixture; never run\n');
  schrijf(root, 'rails/hooks/lib/x.mjs', '// fixture\n');
  git(root, ['add', '.']);
  git(root, ['commit', '-q', '-m', 'test: fixture']);
  const sha = git(root, ['rev-parse', 'HEAD']);
  git(root, ['switch', '-q', '-c', 'feat/x']);
  return { root, basis: { sha, read: (rel: string) => (rel === '.claude/gates.json' ? gates : null) } };
}

describe('anchor check on a real git fixture', () => {
  test('unchanged: trusted; a changed script: not trusted', () => {
    const schoon = fixture();
    expect(runner.trustedKitScript(schoon.root, schoon.basis)).toBe(true);
    const gewijzigd = fixture();
    schrijf(gewijzigd.root, 'scripts/kit/pr-snapshot.mjs', '// changed\n');
    expect(runner.trustedKitScript(gewijzigd.root, gewijzigd.basis)).toBe(false);
  });
});
