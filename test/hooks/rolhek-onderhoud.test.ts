import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { OUDE_GATES_TEKST } from '../rails/padtabel-kit';
import { GIT_ENV } from '../support/git-env.ts';

// ADR 0045 points 8 to 9 (contract B1 to B3): the mode `onderhoud` (only in the template repo) treats `voorReview`
// for the main session and the developer like the other gate paths, except the paths in `altijdVragen`. All else
// stays as it is.
const ROOT = '/repo';
const ROLHEK_SCRIPT = path.join(process.cwd(), 'rails/hooks/rolhek.mjs');
const REPOSITORY = 'BramLambertJansen/template';
const ALTIJD_VRAGEN = [
  '.github/**',
  '.claude/hooks/**',
  '.claude/settings.json',
  '.claude/gates.json',
  '.claude/decisions.json',
  'package.json',
  'pnpm-lock.yaml',
];

// `altijdVragen` as a separate list exists only in the old form: the base is the gates.json of 30cc352
// (padtabel-kit), which the readers still accept and which gives the same lists as the path table (ADR 0079, spec
// padtabel AC-6).
const echte = (): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(OUDE_GATES_TEKST);
  return typeof parsed === 'object' && parsed !== null ? { ...parsed } : {};
};
// The real configuration without the two new keys, so each test sets them (the real one gets them with the build).
const kaal = () =>
  Object.fromEntries(Object.entries(echte()).filter(([naam]) => naam !== 'onderhoud' && naam !== 'altijdVragen'));
const withKeys = (extra: Record<string, unknown>) => JSON.stringify({ ...kaal(), ...extra });

// ---------- B1: loadConfig ----------

describe('B1: loadConfig reads onderhoud and altijdVragen', () => {
  test('B1: a valid onderhoud and altijdVragen end up in the configuration', () => {
    const config = loadConfig(withKeys({ onderhoud: { repository: REPOSITORY }, altijdVragen: ALTIJD_VRAGEN }));

    expect(config).toMatchObject({ onderhoud: { repository: REPOSITORY }, altijdVragen: ALTIJD_VRAGEN });
  });

  test('B1: both keys are optional: without them loadConfig gives no error and no onderhoud', () => {
    const config = loadConfig(JSON.stringify(kaal()));

    expect([Reflect.get(config, 'onderhoud'), Reflect.get(config, 'altijdVragen')]).toStrictEqual([
      undefined,
      undefined,
    ]);
  });

  test.each([
    { naam: 'a string', onderhoud: 'BramLambertJansen/template' },
    { naam: 'a list', onderhoud: [REPOSITORY] },
    { naam: 'null', onderhoud: null },
    { naam: 'a number', onderhoud: 1 },
    { naam: 'repository not a string', onderhoud: { repository: 1 } },
    { naam: 'repository missing', onderhoud: {} },
    { naam: 'extra keys', onderhoud: { repository: REPOSITORY, extra: true } },
  ])('B1: onderhoud as $naam: loadConfig throws', ({ onderhoud }) => {
    expect(() => loadConfig(withKeys({ onderhoud }))).toThrow(/onderhoud/);
  });

  test.each([
    { naam: 'a string', altijdVragen: '.github/**' },
    { naam: 'a list with a number', altijdVragen: ['.github/**', 1] },
    { naam: 'an object', altijdVragen: { pad: '.github/**' } },
    { naam: 'null', altijdVragen: null },
  ])('B1: altijdVragen as $naam: loadConfig throws', ({ altijdVragen }) => {
    expect(() => loadConfig(withKeys({ altijdVragen }))).toThrow(/altijdVragen/);
  });
});

// ---------- B3: decide() ----------

const FILES: Record<string, string> = {
  'docs/framework.md': '# Framework\n',
  'package.json': JSON.stringify({ name: 'x', scripts: { lint: 'eslint .' }, dependencies: { a: '1' } }, null, 2),
  'db/migrations/20261009000000_baseline.sql': 'create table a();',
  'src/api/routes/a.test.ts': "test('a', () => {});\ntest('b', () => {});\n",
  'test/rails/fixtures/secdef/goed.sql': 'create function f() returns void;\n',
};

const conMetAltijd = loadConfig(withKeys({ onderhoud: { repository: REPOSITORY }, altijdVragen: ALTIJD_VRAGEN }));
const zonderAltijd = loadConfig(withKeys({ onderhoud: { repository: REPOSITORY } }));

type Modus = boolean | undefined;
const basis = {
  root: ROOT,
  cwd: ROOT,
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: () => false,
  branch: 'feat/x',
};
// A variable, not a literal: Ctx knows `onderhoud` only after the build, and a literal would give a type error.
const ctxVoor = (config: typeof conMetAltijd, onderhoud: Modus) => ({
  ...basis,
  config,
  ...(onderhoud === undefined ? {} : { onderhoud }),
});

function run(payload: unknown, onderhoud: Modus, config = conMetAltijd) {
  const ctx = ctxVoor(config, onderhoud);
  return decide(payload, ctx);
}

type Verdict = 'allow' | 'ask' | 'deny' | 'context';
function verdict(payload: unknown, onderhoud: Modus, config = conMetAltijd): Verdict {
  const decision = run(payload, onderhoud, config);
  if (decision.deny.length > 0) return 'deny';
  if (decision.ask.length > 0) return 'ask';
  return decision.context.length > 0 ? 'context' : 'allow';
}

const as = (agent: string | undefined) => (agent === undefined ? {} : { agent_type: agent });
const bash = (command: string, agent?: string) => ({ tool_name: 'Bash', tool_input: { command }, ...as(agent) });
const write = (file: string, content: string, agent?: string) => ({
  tool_name: 'Write',
  tool_input: { file_path: `${ROOT}/${file}`, content },
  ...as(agent),
});
const edit = (file: string, [from, to]: [string, string], agent?: string) => ({
  tool_name: 'Edit',
  tool_input: { file_path: `${ROOT}/${file}`, old_string: from, new_string: to },
  ...as(agent),
});

const IN_VOOR_REVIEW_NIET_ALTIJD = [
  'scripts/kit/x.mjs',
  'rails/hooks/lib/x.mjs',
  'docs/framework.md',
  '.claude/agents/x.md',
];
const ALTIJD = [
  '.claude/hooks/rolhek.mjs',
  '.claude/hooks/lib/x.mjs',
  '.claude/gates.json',
  '.claude/settings.json',
  '.claude/decisions.json',
  '.github/workflows/x.yml',
  'pnpm-lock.yaml',
];
const ROLLEN = [undefined, 'developer'] as const;

describe('B3: onderhoud on, voorReview outside altijdVragen: no ask and no deny, but a notice', () => {
  test.each(IN_VOOR_REVIEW_NIET_ALTIJD.flatMap((file) => ROLLEN.map((agent) => [file, agent] as const)))(
    'B3: Write %s (%s)',
    (file, agent) => {
      const decision = run(write(file, 'x', agent), true);

      expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
      expect(decision.context.join('\n')).toMatch(/maintenance/i);
    },
  );

  test.each(ROLLEN)('B3: Edit on an existing file (docs/framework.md, %s)', (agent) => {
    const decision = run(edit('docs/framework.md', ['# Framework', '# Outline'], agent), true);

    expect([decision.deny, decision.ask]).toStrictEqual([[], []]);
    expect(decision.context.join('\n')).toMatch(/maintenance/i);
  });
});

describe('B3: onderhoud on, path in altijdVragen: as now (main session ask, developer deny)', () => {
  test.each(ALTIJD)('B3: %s', (file) => {
    expect([verdict(write(file, 'x'), true), verdict(write(file, 'x', 'developer'), true)]).toStrictEqual([
      'ask',
      'deny',
    ]);
  });

  test('B3: package.json: a change to scripts stays a gate (jsonGates), also in onderhoud', () => {
    const payload = (agent?: string) => edit('package.json', ['"lint": "eslint ."', '"lint": "true"'], agent);

    expect([verdict(payload(), true), verdict(payload('developer'), true)]).toStrictEqual(['ask', 'deny']);
  });

  test('B3: package.json: a change to a dependency stays allowed as now (jsonGates handles it)', () => {
    const payload = edit('package.json', ['"a": "1"', '"a": "2"']);

    expect(verdict(payload, true)).toBe(verdict(payload, false));
  });
});

describe('B3: altijdVragen is missing or the mode is off: every voorReview gate stays as now', () => {
  test.each(IN_VOOR_REVIEW_NIET_ALTIJD)(
    'B3: without altijdVragen %s fails closed (main session ask, developer deny)',
    (file) => {
      expect([
        verdict(write(file, 'x'), true, zonderAltijd),
        verdict(write(file, 'x', 'developer'), true, zonderAltijd),
      ]).toStrictEqual(['ask', 'deny']);
    },
  );

  test.each(ALTIJD)('B3: without altijdVragen also %s (main session ask, developer deny)', (file) => {
    expect([
      verdict(write(file, 'x'), true, zonderAltijd),
      verdict(write(file, 'x', 'developer'), true, zonderAltijd),
    ]).toStrictEqual(['ask', 'deny']);
  });

  test.each([false, undefined] as const)(
    'B3: onderhoud %s: voorReview path outside altijdVragen is ask/deny, also with altijdVragen',
    (modus) => {
      for (const file of [...IN_VOOR_REVIEW_NIET_ALTIJD, ...ALTIJD])
        expect(
          [verdict(write(file, 'x'), modus), verdict(write(file, 'x', 'developer'), modus)],
          `${file} (mode ${String(modus)})`,
        ).toStrictEqual(['ask', 'deny']);
    },
  );

  test.each([false, undefined] as const)('B3: onderhoud %s: no notice about onderhoud', (modus) => {
    const decision = run(write('docs/framework.md', 'x'), modus);

    expect(decision.context.join('\n')).not.toMatch(/maintenance/i);
  });
});

describe('B3: unchanged, also in onderhoud', () => {
  test.each(['unknown', 'something-else'])(
    'B3: an unknown subagent (%s) gets deny on a voorReview path outside altijdVragen',
    (agent) => {
      expect(verdict(write('scripts/kit/x.mjs', 'x', agent), true)).toBe('deny');
    },
  );

  test.each([
    { agent: 'tester', file: 'scripts/kit/x.mjs', expected: 'deny' },
    { agent: 'tester', file: 'docs/framework.md', expected: 'deny' },
    { agent: 'tester', file: 'src/api/routes/b.test.ts', expected: 'allow' },
    { agent: 'reviewer', file: 'scripts/kit/x.mjs', expected: 'deny' },
    { agent: 'reviewer', file: 'docs/framework.md', expected: 'deny' },
    { agent: 'architect', file: 'docs/framework.md', expected: 'deny' },
    { agent: 'architect', file: 'rails/hooks/lib/x.mjs', expected: 'deny' },
    { agent: 'architect', file: 'docs/adr/0099-x.md', expected: 'allow' },
    // CHANGED (shared-agents/AC-14): no agent has the role docs any more; an unknown subagent only reads, so its
    // docs paths went from allow to deny.
    { agent: 'general-purpose', file: 'scripts/kit/x.mjs', expected: 'deny' },
    { agent: 'general-purpose', file: 'docs/framework.md', expected: 'deny' },
    { agent: 'general-purpose', file: 'docs/operations/x.md', expected: 'deny' },
  ])('B3: $agent writes $file: $expected (write access)', ({ agent, file, expected }) => {
    expect(verdict(write(file, 'x', agent), true)).toBe(expected);
  });

  test.each([
    { name: 'change a committed migration', payload: edit('db/migrations/20261009000000_baseline.sql', ['a', 'b']) },
    { name: 'write a generated file', payload: write('src/api/db/schema.ts', 'x') },
  ])('B3: $name: deny for main session and developer', ({ payload }) => {
    expect([verdict(payload, true), verdict({ ...payload, agent_type: 'developer' }, true)]).toStrictEqual([
      'deny',
      'deny',
    ]);
  });

  test.each([
    { name: 'delete an existing test', payload: bash('rm src/api/routes/a.test.ts') },
    { name: 'remove test cases', payload: write('src/api/routes/a.test.ts', "test('a', () => {});\n") },
    { name: 'change a fixture', payload: edit('test/rails/fixtures/secdef/goed.sql', ['void', 'int']) },
  ])('B3: $name: main session asks, developer refuses', ({ payload }) => {
    expect([verdict(payload, true), verdict({ ...payload, agent_type: 'developer' }, true)]).toStrictEqual([
      'ask',
      'deny',
    ]);
  });

  test.each([
    'git push origin main',
    'git push origin HEAD:main',
    'git push --force origin feat/x',
    'git commit --no-verify -m x',
    'gh pr merge 12',
    'gh pr edit 12 --add-label gate-wijziging',
  ])('B3: Bash %s: deny for main session and developer (rolhek ghForbidden and git rules)', (command) => {
    expect([verdict(bash(command), true), verdict(bash(command, 'developer'), true)]).toStrictEqual(['deny', 'deny']);
  });
});

// ---------- B2: the role gate script sets onderhoud only with a trusted key and a matching origin ----------

const dirs: string[] = [];

function tmp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function write2(dir: string, rel: string, content: string) {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  writeFileSync(path.join(dir, rel), content);
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const GATES = (extra: Record<string, unknown>) => JSON.stringify({ ...kaal(), ...extra }, null, 2);
const MET_ONDERHOUD = GATES({ onderhoud: { repository: REPOSITORY }, altijdVragen: ALTIJD_VRAGEN });
const ZONDER_ONDERHOUD = GATES({ altijdVragen: ALTIJD_VRAGEN });

interface Opzet {
  /** gates.json on origin/main (the first commit) */
  origin: string;
  /** the url of remote origin after pushing to the local bare repo */
  url: string;
  /** gates.json of the anchor (a second commit); without it: no anchor */
  anker?: string;
  /** gates.json in the worktree, uncommitted */
  werk?: string;
}

/** Repo with a local bare remote; the url the role gate sees is set afterwards, so no network is needed. */
function scriptRepo(opzet: Opzet) {
  const dir = tmp('maintenance-repo-');
  git(dir, 'init', '-q', '-b', 'main');
  write2(dir, '.claude/gates.json', opzet.origin);
  write2(dir, 'README.md', 'x\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'origin');
  const bare = tmp('maintenance-bare-');
  git(bare, 'init', '-q', '--bare', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', bare);
  git(dir, 'push', '-q', 'origin', 'main');
  git(dir, 'fetch', '-q', 'origin');
  git(dir, 'remote', 'set-url', 'origin', opzet.url);
  git(dir, 'switch', '-q', '-c', 'feat/x');
  if (opzet.anker !== undefined) {
    write2(dir, '.claude/gates.json', opzet.anker);
    git(dir, 'commit', '-q', '--allow-empty', '-am', 'anchor');
  }
  const anker = git(dir, 'rev-parse', 'HEAD');
  if (opzet.werk !== undefined) write2(dir, '.claude/gates.json', opzet.werk);
  return { dir, anker };
}

function runRolhek(dir: string, file: string, ankerSha?: string) {
  const payload = { tool_name: 'Write', tool_input: { file_path: `${dir}/${file}`, content: 'x\n' }, cwd: dir };
  const env: Record<string, string | undefined> = { ...process.env, ...GIT_ENV, CLAUDE_PROJECT_DIR: dir };
  delete env['RAILS_ANKER'];
  if (ankerSha !== undefined) env['RAILS_ANKER'] = ankerSha;
  const result = spawnSync('node', [ROLHEK_SCRIPT], { input: JSON.stringify(payload), encoding: 'utf8', env });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

type Uitkomst = 'maintenance' | 'ask' | 'other';
/** The script on a voorReview path outside altijdVragen: onderhoud gives a notice, otherwise the main session asks. */
function uitkomst(result: ReturnType<typeof runRolhek>): Uitkomst {
  if (result.status !== 0) return 'other';
  if (result.stdout.includes('"permissionDecision":"ask"')) return 'ask';
  return /maintenance/i.test(result.stdout) ? 'maintenance' : 'other';
}

const VRIJ_PAD = 'scripts/kit/x.mjs';
const HTTPS = `https://github.com/${REPOSITORY}.git`;

describe('B2: the script turns onderhoud on with a trusted key and a matching origin', () => {
  test.each([
    { naam: 'https-url', url: HTTPS },
    { naam: 'https-url without .git', url: `https://github.com/${REPOSITORY}` },
    { naam: 'ssh-url (scp form)', url: `git@github.com:${REPOSITORY}.git` },
    { naam: 'ssh-url (ssh://)', url: `ssh://git@github.com/${REPOSITORY}.git` },
    { naam: 'different case', url: `https://github.com/${REPOSITORY.toUpperCase()}.git` },
    { naam: 'lower case', url: `https://github.com/${REPOSITORY.toLowerCase()}.git` },
  ])(
    'B2: on with a matching repository ($naam): voorReview path outside altijdVragen gives a notice, no ask',
    ({ url }) => {
      const { dir } = scriptRepo({ origin: MET_ONDERHOUD, url });

      expect(uitkomst(runRolhek(dir, VRIJ_PAD))).toBe('maintenance');
    },
  );

  test('B2: on: a path in altijdVragen stays an ask', () => {
    const { dir } = scriptRepo({ origin: MET_ONDERHOUD, url: HTTPS });

    expect(uitkomst(runRolhek(dir, '.github/workflows/x.yml'))).toBe('ask');
  });

  test('B2: on in the config of origin/main and case-insensitive against the key (key with different case)', () => {
    const origin = GATES({ onderhoud: { repository: REPOSITORY.toLowerCase() }, altijdVragen: ALTIJD_VRAGEN });
    const { dir } = scriptRepo({ origin, url: HTTPS });

    expect(uitkomst(runRolhek(dir, VRIJ_PAD))).toBe('maintenance');
  });

  test('B2: off with another origin (an app from the template)', () => {
    const { dir } = scriptRepo({ origin: MET_ONDERHOUD, url: 'https://github.com/acme/app.git' });

    expect(uitkomst(runRolhek(dir, VRIJ_PAD))).toBe('ask');
  });

  test('B2: off when the key is only in the worktree gates.json (origin/main does not have it)', () => {
    const { dir } = scriptRepo({ origin: ZONDER_ONDERHOUD, url: HTTPS, werk: MET_ONDERHOUD });

    expect(uitkomst(runRolhek(dir, VRIJ_PAD))).toBe('ask');
  });

  test('B2: off without a key', () => {
    const { dir } = scriptRepo({ origin: ZONDER_ONDERHOUD, url: HTTPS });

    expect(uitkomst(runRolhek(dir, VRIJ_PAD))).toBe('ask');
  });

  test('B2: on stays on when the worktree gates.json removes the key (the worktree does not count)', () => {
    const { dir } = scriptRepo({ origin: MET_ONDERHOUD, url: HTTPS, werk: ZONDER_ONDERHOUD });

    expect(uitkomst(runRolhek(dir, VRIJ_PAD))).toBe('maintenance');
  });
});

describe('B2: with RAILS_ANKER the key comes from the anchor, not from origin/main or the worktree', () => {
  test('B2: key in the anchor, not in origin/main or worktree: on', () => {
    const { dir, anker } = scriptRepo({
      origin: ZONDER_ONDERHOUD,
      url: HTTPS,
      anker: MET_ONDERHOUD,
      werk: ZONDER_ONDERHOUD,
    });

    expect(uitkomst(runRolhek(dir, VRIJ_PAD, anker))).toBe('maintenance');
  });

  test('B2: key in origin/main and worktree, not in the anchor: off', () => {
    const { dir, anker } = scriptRepo({
      origin: MET_ONDERHOUD,
      url: HTTPS,
      anker: ZONDER_ONDERHOUD,
      werk: MET_ONDERHOUD,
    });

    expect(uitkomst(runRolhek(dir, VRIJ_PAD, anker))).toBe('ask');
  });

  test('B2: key in the anchor but another origin (an app): off', () => {
    const { dir, anker } = scriptRepo({
      origin: MET_ONDERHOUD,
      url: 'https://github.com/acme/app.git',
      anker: MET_ONDERHOUD,
    });

    expect(uitkomst(runRolhek(dir, VRIJ_PAD, anker))).toBe('ask');
  });

  test('B2: with an anchor a path in altijdVragen stays an ask', () => {
    const { dir, anker } = scriptRepo({ origin: ZONDER_ONDERHOUD, url: HTTPS, anker: MET_ONDERHOUD });

    expect(uitkomst(runRolhek(dir, '.claude/hooks/rolhek.mjs', anker))).toBe('ask');
  });
});
