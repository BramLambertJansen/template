// Spec kit-update-apply, "The sandbox and the guard": the guard of an app lets `pnpm kit:update <tag>` show the plan and
// asks before every other form of the command.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { decide } from '../../starter/hooks/guard.mjs';
import { commitAll, git, ROOT, tempDir, write } from '../support/schema-from-ci.ts';

const env = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => ['db/migrations/20260101000000_init.sql'],
  branch: () => 'feat/x',
  ownRoot: () => true,
  // As in an app: the guard knows the script by its name, and that name asks (spec starter-guard-commands).
  scripts: () => ({ lint: 'eslint .', 'kit:update': 'node scripts/kit/kit-update.mjs' }),
};

function judged(command: string, role?: string) {
  const out = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === undefined ? {} : { agent_type: role }) },
    env,
  );
  const verdict = out.deny.length > 0 ? 'deny' : out.ask.length > 0 ? 'ask' : 'allow';
  return { verdict, ask: out.ask };
}

const PNPM = 'pnpm kit:update template-v9.9.9';
const NODE = 'node scripts/kit/kit-update.mjs template-v9.9.9';
const SHOWS = [PNPM, NODE];
const scriptAsks = (name: string): string => `${name} can put an update on a new branch: confirm`;

const ROLES = [
  { who: 'the main session', role: undefined },
  { who: 'the developer', role: 'developer' },
  { who: 'the architect', role: 'architect' },
];

describe('showing the plan', () => {
  const cases = SHOWS.flatMap((command) => ROLES.map((one) => ({ command, ...one })));

  test.each(cases)('kit-update-apply/AC-25: $command passes without a question for $who', ({ command, role }) => {
    expect(judged(command, role)).toStrictEqual({ verdict: 'allow', ask: [] });
  });

  test.each(SHOWS)('kit-update-apply/AC-25: %s passes with a line end behind it', (command) => {
    expect(judged(`${command}\n`).verdict).toBe('allow');
  });
});

/** Forms of one call of the command that are not the one that only shows. */
const formsOf = (call: string): string[] => [
  `${call} template-v9.9.9 --apply`,
  `${call} --apply template-v9.9.9`,
  `${call} template-v9.9.9 --apply=1`,
  `${call} template-v9.9.9 --apply --take-kit docs/x.md`,
  `${call} template-v9.9.9 x`,
  call,
  `${call} template-v9.9`,
  `${call} v9.9.9`,
  `${call} template-v9.9.9-rc1`,
  `${call} template-v09.9.9`,
  `${call} template-v9.9.9x`,
];

describe('every other form', () => {
  test.each(formsOf('pnpm kit:update'))('kit-update-apply/AC-26: %s asks', (command) => {
    expect(judged(command).verdict).toBe('ask');
  });

  test.each([...formsOf('node scripts/kit/kit-update.mjs'), 'node ./scripts/kit/kit-update.mjs template-v9.9.9'])(
    'kit-update-apply/AC-26: %s asks, with the line of the script',
    (command) => {
      const { verdict, ask } = judged(command);

      expect(verdict).toBe('ask');
      expect(ask).toContain(scriptAsks('kit-update.mjs'));
    },
  );

  // Behind pnpm the guard refuses a variable that it cannot read, which is more than asking; behind node it asks.
  test.each([
    { command: `${PNPM} $X`, verdict: 'deny' },
    { command: 'pnpm kit:update $X', verdict: 'deny' },
    { command: `${NODE} $X`, verdict: 'ask' },
    { command: 'node scripts/kit/kit-update.mjs $X', verdict: 'ask' },
  ])('kit-update-apply/AC-26: $command does not pass', ({ command, verdict }) => {
    expect(judged(command).verdict).toBe(verdict);
  });

  test.each(['pnpm run', 'npm run', 'yarn'].flatMap((by) => ['', ' --apply'].map((more) => ({ by, more }))))(
    'kit-update-apply/AC-26: $by kit:update template-v9.9.9$more asks',
    ({ by, more }) => {
      // The neighbour shows that the question is about this script, not about the form.
      expect(judged(`${by} lint`).verdict).toBe('allow');
      expect(judged(`${by} kit:update template-v9.9.9${more}`).verdict).toBe('ask');
    },
  );

  test.each([
    { command: 'node scripts/kit/kit-plan-apply.mjs', name: 'kit-plan-apply.mjs' },
    { command: 'node scripts/kit/kit-plan-apply.mjs --app x -- ', name: 'kit-plan-apply.mjs' },
    { command: 'node scripts/kit/Kit-Plan-Apply.mjs', name: 'Kit-Plan-Apply.mjs' },
    { command: 'node scripts/Kit/kit-plan-apply.mjs', name: 'kit-plan-apply.mjs' },
    { command: 'node scripts/kit/Kit-Update.mjs template-v9.9.9', name: 'Kit-Update.mjs' },
    { command: 'node Scripts/kit/kit-update.mjs template-v9.9.9', name: 'kit-update.mjs' },
  ])('kit-update-apply/AC-27: $command asks, with the line of the script', ({ command, name }) => {
    const { verdict, ask } = judged(command);

    expect(verdict).toBe('ask');
    expect(ask.join('\n').toLowerCase()).toContain(scriptAsks(name).toLowerCase());
  });

  // TZ is a variable that the guard lets through for another command, so the question is about this script.
  const prefixes = ['env ', 'command ', 'timeout 60 ', 'nice ', 'pnpm exec ', 'TZ=UTC '];

  test.each(['pnpm lint', 'node scripts/own.mjs'])(
    'kit-update-apply/AC-28: TZ=UTC in front of %s passes, as the neighbour',
    (command) => {
      expect(judged(`TZ=UTC ${command}`)).toStrictEqual({ verdict: 'allow', ask: [] });
    },
  );

  const longer = SHOWS.flatMap((command) => [
    `${command}\u00A0`,
    `git status && ${command}`,
    `${command} && git status`,
    `${command} | cat`,
    `${command} > src/x.ts`,
    ...prefixes.map((prefix) => `${prefix}${command}`),
  ]);

  test.each(longer)('kit-update-apply/AC-28: %s asks', (command) => {
    expect(judged(command).verdict).toBe('ask');
  });

  const elsewhereByName = ['scripts', 'scripts/other', 'scripts/kit/old'].flatMap((folder) =>
    ['kit-update.mjs', 'kit-plan-apply.mjs'].flatMap((name) =>
      ['', ' --apply'].map((more) => ({ command: `node ${folder}/${name} template-v9.9.9${more}`, name })),
    ),
  );

  test.each(elsewhereByName)(
    'kit-update-apply/AC-50: $command asks, with the line of the script',
    ({ command, name }) => {
      // The neighbour shows that the folder is no reason for a question.
      expect(judged(`${command.slice(0, command.indexOf(name))}own.mjs`).verdict).toBe('allow');

      const { verdict, ask } = judged(command);

      expect(verdict).toBe('ask');
      expect(ask).toContain(scriptAsks(name));
    },
  );

  const refused = ['tester', 'reviewer'].flatMap((role) =>
    SHOWS.flatMap((show) => [show, `${show} --apply`].map((command) => ({ role, command }))),
  );

  test.each(refused)('kit-update-apply/AC-29: $command is refused to the $role', ({ role, command }) => {
    expect(judged(command, role).verdict).toBe('deny');
  });
});

// Through the real process: which folder is the root of the checkout, and which file a path is, is read from disk.
describe('the folder, and the script by its real path', () => {
  let dir = '';
  beforeAll(() => {
    dir = tempDir('guard-kit-update-');
    const app = path.join(dir, 'app');
    for (const repo of ['app', 'app/clone']) {
      mkdirSync(path.join(dir, repo), { recursive: true });
      git(path.join(dir, repo), 'init', '-q', '-b', 'main');
    }
    write(app, '.claude/hooks/guard.mjs', readFileSync(path.join(ROOT, 'starter/hooks/guard.mjs'), 'utf8'));
    // CHANGED (guard-one-reader, "Tests that change"): the guard imports its reader from lib/, so the copy gets it too.
    const reader = 'hooks/lib/shell-exact.mjs';
    write(app, `.claude/${reader}`, readFileSync(path.join(ROOT, 'starter', reader), 'utf8'));
    write(app, '.gitignore', 'clone\n');
    for (const folder of ['app', 'app/sub', 'app/clone', 'plain']) {
      write(path.join(dir, folder), 'scripts/kit/kit-update.mjs', 'export {};\n');
      write(path.join(dir, folder), 'package.json', JSON.stringify({ scripts: env.scripts() }));
    }
    symlinkSync('kit/kit-update.mjs', path.join(app, 'scripts/other.mjs'));
    write(app, 'scripts/own.mjs', 'export {};\n');
    commitAll(app);
    git(app, 'worktree', 'add', '-q', '--detach', '../linked');
  });
  afterAll(() => {
    if (dir !== '') rmSync(dir, { recursive: true, force: true });
  });

  function run(folder: string, command: string) {
    const cwd = path.join(dir, folder);
    const ran = spawnSync(process.execPath, [path.join(dir, 'app/.claude/hooks/guard.mjs')], {
      cwd,
      encoding: 'utf8',
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd }),
      env: { HOME: dir, PATH: '/usr/bin:/bin', TMPDIR: '/tmp' },
    });
    expect({ status: ran.status, stderr: ran.stderr }).toStrictEqual({ status: 0, stderr: '' });
    return ran.stdout;
  }

  test.each(SHOWS)('kit-update-apply/AC-25: %s passes in the root of a linked worktree', (command) => {
    expect(run('linked', command)).toBe('');
  });

  const elsewhere = ['app/sub', 'app/clone', 'plain'].flatMap((folder) =>
    SHOWS.map((command) => ({ folder, command })),
  );

  test.each(elsewhere)('kit-update-apply/AC-28: $command in $folder asks', ({ folder, command }) => {
    // The neighbour shows that the folder itself is no reason for a question.
    expect(run(folder, 'pnpm lint')).toBe('');
    expect(run(folder, command)).toContain('"permissionDecision":"ask"');
  });

  test('kit-update-apply/AC-27: a link to kit-update.mjs under another name is that script', () => {
    expect(run('app', 'node scripts/own.mjs')).toBe('');

    expect(run('app', 'node scripts/other.mjs')).toContain(scriptAsks('kit-update.mjs'));
  });
});
