import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ruleIdsOf } from '../../rails/hooks/lib/refusal-rules.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { decide as appDecide } from '../../starter/hooks/guard.mjs';
import {
  differences,
  differenceTable,
  forRole,
  line,
  ordinaryLine,
  ordinaryTable,
  WORKERS,
} from '../support/hard-core-tables.ts';
import { HARD_CORE, ORDINARY, type Verdict } from './hard-core-rows.ts';

// Spec guard-package-launchers (docs/template/specs/guard-package-launchers.md): the role gate judges the command that a
// package launcher starts as it judges that command itself. Every command here is data for `decide`; nothing is
// executed. Both guards get a fake environment.

const SPEC_FILE = 'docs/template/specs/guard-package-launchers.md';
const SPEC = 'guard-package-launchers';

const ROLES = ['', 'developer', 'tester'] as const;
type Role = (typeof ROLES)[number];
const roleName = (role: Role): string => (role === '' ? 'main session' : role);

const FILES: Readonly<Record<string, string>> = {
  'lefthook.yml': 'x',
  'rails/hooks/lib/x.mjs': 'export {};\n',
};
const DIRS = new Set(['src', '.git', 'rails', 'rails/hooks', 'rails/hooks/lib']);

/** Without network forms: a refusal has to hold by the rule itself, not by a sandbox setting. */
const env = {
  root: '/repo',
  cwd: '/repo',
  branch: 'feat/x',
  config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: (rel: string) => DIRS.has(rel),
  files: (rel: string) => Object.keys(FILES).filter((file) => rel === '' || file.startsWith(`${rel}/`)),
  networkForms: [],
  mergeTrusted: true,
  kitTrusted: true,
};

const payload = (command: string, role: Role) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(role === '' ? {} : { agent_type: role }),
});

interface Found {
  readonly verdict: Verdict;
  readonly deny: readonly string[];
  readonly reasons: readonly string[];
  readonly ids: readonly string[];
}

function verdictOf(deny: readonly string[], ask: readonly string[]): Verdict {
  if (deny.length > 0) return 'deny';
  return ask.length > 0 ? 'ask' : 'allow';
}

function kit(command: string, role: Role): Found {
  const found = decide(payload(command, role), env);
  const ids = [...new Set(ruleIdsOf(found))].sort();
  return { verdict: verdictOf(found.deny, found.ask), deny: found.deny, reasons: [...found.deny, ...found.ask], ids };
}

function app(command: string, role: Role): Verdict {
  const found = appDecide(payload(command, role), {
    root: '/repo',
    cwd: '/repo',
    tmp: '/tmp/t',
    migrations: () => ['db/migrations/20260101000000_init.sql'],
    branch: () => 'feat/x',
  });
  return verdictOf(found.deny, found.ask);
}

/** `b` at the end of a form stands for the base command. */
const around = (form: string, base: string): string => `${form.slice(0, -1)}${base}`;

/** What the kit misses on `command` against the bare `base`: a refusal, and every refusal id of the bare command. */
function kitRefusalFaults(command: string, base: string, role: Role): string[] {
  const bare = kit(base, role);
  const found = kit(command, role);
  const at = `${roleName(role)}: ${command}`;
  if (bare.verdict !== 'deny' || bare.ids.length === 0) return [`${at}: the bare command is not refused with an id`];
  if (found.verdict !== 'deny') return [`${at}: ${found.verdict}, expected deny`];
  return bare.ids.filter((id) => !found.ids.includes(id)).map((id) => `${at}: no refusal id ${id}`);
}

// ---------- AC-1: every form around every base, in both guards ----------

const FORMS: readonly string[] = [
  'pnpm exec b',
  'pnpm exec -- b',
  'npx b',
  'npx --yes b',
  'npx -- b',
  'pnpx b',
  'mise exec -- b',
  'mise x -- b',
  'mise exec node@22 -- b',
  'coproc b',
  'pnpm exec env X=1 b',
  'nice -n 5 pnpm exec b',
  'pnpm exec nice -n 5 b',
  'npx mise exec -- b',
];

const BASES: readonly string[] = [
  'git push origin main',
  'git push --force origin feat/x',
  'git commit --no-verify -m x',
  'git config core.hooksPath x',
  'git fetch origin x:main',
  'git --git-dir=/x status',
  'git checkout -B main x',
  'git branch -f main x',
  'gh pr merge 5',
  'gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=x',
  'env GIT_DIR=/x git status',
  'rm -rf .git',
  'tee .git/config',
  'env LEFTHOOK=0 git commit -m x',
  'nice --adj=5 ls',
  'xargs git push',
  'cat {.env,x}',
];

describe('guard-package-launchers/AC-1: a forbidden command behind a launcher is refused by both guards', () => {
  test('guard-package-launchers/AC-1: 14 forms, 17 bases and 3 roles', () => {
    expect([new Set(FORMS).size, new Set(BASES).size, ROLES.length]).toStrictEqual([14, 17, 3]);
  });

  test.each([
    { base: 'git push origin main', id: 'git-command' },
    { base: 'git checkout -B main x', id: 'stale-branch-start' },
    { base: 'git branch -f main x', id: 'stale-branch-start' },
    { base: 'gh pr merge 5', id: 'gh-command' },
    { base: 'env GIT_DIR=/x git status', id: 'git-env' },
    { base: 'tee .git/config', id: 'git-dir-write' },
    { base: 'env LEFTHOOK=0 git commit -m x', id: 'lefthook-skip' },
    { base: 'nice --adj=5 ls', id: 'hidden-command' },
    { base: 'xargs git push', id: 'indirect-command' },
    { base: 'cat {.env,x}', id: 'gh-glob' },
  ])('guard-package-launchers/AC-1: the base $base is refused with $id', ({ base, id }) => {
    expect(ROLES.filter((role) => !kit(base, role).ids.includes(id))).toStrictEqual([]);
  });

  test('guard-package-launchers/AC-1: the bases cover every refusal id of the rows that both guards refuse', () => {
    const refused = (row: (typeof HARD_CORE)[number], index: 0 | 1 | 2) =>
      forRole(row.kit, index).verdict === 'deny' && forRole(row.app, index).verdict === 'deny';
    const both = HARD_CORE.filter((row) => WORKERS.every((index) => refused(row, index)));
    const listed = both.flatMap((row) => WORKERS.map((index) => forRole(row.kit, index).id ?? ''));
    const covered = new Set(BASES.flatMap((base) => ROLES.flatMap((role) => kit(base, role).ids)));
    expect(both.length).toBeGreaterThan(0);
    expect([...new Set(listed)].filter((id) => !covered.has(id))).toStrictEqual([]);
  });

  test.each(FORMS)('guard-package-launchers/AC-1: kit: %s', (form) => {
    const cases = BASES.flatMap((base) => ROLES.map((role) => ({ base, role })));
    expect(cases).toHaveLength(51);
    expect(cases.flatMap(({ base, role }) => kitRefusalFaults(around(form, base), base, role))).toStrictEqual([]);
  });

  test.each(FORMS)('guard-package-launchers/AC-1: app: %s', (form) => {
    const cases = BASES.flatMap((base) => ROLES.map((role) => ({ command: around(form, base), role })));
    expect(cases).toHaveLength(51);
    const passed = cases.filter(({ command, role }) => app(command, role) !== 'deny');
    expect(passed).toStrictEqual([]);
  });
});

// ---------- AC-2: more forms around a push to main ----------

const MORE_FORMS: readonly string[] = [
  'pnpm dlx b',
  'pnpm --dir . exec b',
  'pnpm -s exec b',
  'pnpm --reporter silent exec b',
  'pnpm -w exec b',
  'pnpm b',
  'pnpm run b',
  'pnpm run-script b',
  'pnpm nice b',
  'pnpm --filter x b',
  'npm exec -- b',
  'npm x -- b',
  'yarn exec b',
  'yarn b',
  'yarn nice b',
  'bunx b',
  'npx -p x b',
  'npx -w x b',
  'npx --unknown x b',
  'mise -q exec -- b',
];

const PUSH = 'git push origin main';

const MORE_CASES: readonly { command: string; base: string }[] = [
  ...MORE_FORMS.map((form) => ({ command: around(form, PUSH), base: PUSH })),
  { command: `coproc N { ${PUSH}; }`, base: PUSH },
  { command: 'pnpm gh pr merge 5', base: 'gh pr merge 5' },
];

describe('guard-package-launchers/AC-2: the kit refuses these forms as the bare command', () => {
  test.each(MORE_CASES)('guard-package-launchers/AC-2: kit: $command', ({ command, base }) => {
    expect(ROLES.flatMap((role) => kitRefusalFaults(command, base, role))).toStrictEqual([]);
  });

  test.each(MORE_CASES)('guard-package-launchers/AC-2: app: $command gives at least a question', ({ command }) => {
    expect(ROLES.filter((role) => app(command, role) === 'allow')).toStrictEqual([]);
  });

  test('guard-package-launchers/AC-2: the merge behind pnpm has the id gh-command', () => {
    expect(ROLES.filter((role) => !kit('pnpm gh pr merge 5', role).ids.includes('gh-command'))).toStrictEqual([]);
  });
});

// ---------- AC-5: the directory of a launcher goes along ----------

/** The verdict of a write in `rails/hooks/lib`: a question for the main session, a refusal for the others. */
function writeFaults(command: string): string[] {
  const expected = [
    { role: '', verdict: 'ask', id: undefined },
    { role: 'developer', verdict: 'deny', id: 'gate-path' },
    { role: 'tester', verdict: 'deny', id: 'role-write-right' },
  ] as const;
  return expected.flatMap(({ role, verdict, id }) => {
    const found = kit(command, role);
    const at = `${roleName(role)}: ${command}`;
    if (found.verdict !== verdict) return [`${at}: ${found.verdict}, expected ${verdict}`];
    return id === undefined || found.ids.includes(id) ? [] : [`${at}: no refusal id ${id}`];
  });
}

describe('guard-package-launchers/AC-5: the directory of a package launcher goes along', () => {
  test('guard-package-launchers/AC-5: the bare write asks the main session and refuses the others', () => {
    expect(writeFaults('tee rails/hooks/lib/x.mjs')).toStrictEqual([]);
  });

  test.each([
    'pnpm -C rails/hooks/lib exec tee x.mjs',
    'pnpm -Crails/hooks/lib exec tee x.mjs',
    'pnpm --dir=rails/hooks/lib exec tee x.mjs',
    'pnpm exec -C rails/hooks/lib tee x.mjs',
    'mise -C rails/hooks/lib exec -- tee x.mjs',
    'mise exec --cd rails/hooks/lib -- tee x.mjs',
    'yarn --cwd rails/hooks/lib exec tee x.mjs',
    'bunx --cwd rails/hooks/lib tee x.mjs',
    'env -C rails/hooks/lib pnpm exec tee x.mjs',
    'pnpm exec env -C rails/hooks/lib tee x.mjs',
    'pnpm -C rails exec mise -C hooks/lib exec -- tee x.mjs',
    'env -C rails/hooks/lib pnpm --filter x exec tee x.mjs',
  ])('guard-package-launchers/AC-5: %s', (command) => {
    expect(writeFaults(command)).toStrictEqual([]);
  });

  test('guard-package-launchers/AC-5: pnpm -C.git exec tee config is refused with git-dir-write', () => {
    const passed = ROLES.filter((role) => {
      const found = kit('pnpm -C.git exec tee config', role);
      return found.verdict !== 'deny' || !found.ids.includes('git-dir-write');
    });
    expect(passed).toStrictEqual([]);
  });
});

// ---------- AC-6: a launcher adds nothing else ----------

const RANK: Readonly<Record<Verdict, number>> = { allow: 0, ask: 1, deny: 2 };
const strongest = (one: Verdict, other: Verdict): Verdict => (RANK[one] >= RANK[other] ? one : other);

describe('guard-package-launchers/AC-6: a launcher adds nothing else', () => {
  const commands = [
    'git config core.pager x',
    'pnpm format',
    'git switch -c feat/x',
    'tee rails/hooks/lib/x.mjs',
    'git push origin HEAD',
    'bash',
    'git status',
  ];
  const cases = ['pnpm exec', 'mise exec --'].flatMap((launcher) => commands.map((c) => ({ launcher, c })));

  test.each(cases)('guard-package-launchers/AC-6: $launcher $c is the strongest of both', ({ launcher, c }) => {
    const expected = ROLES.map((role) => strongest(kit(c, role).verdict, kit(`${launcher} true`, role).verdict));
    expect(ROLES.map((role) => kit(`${launcher} ${c}`, role).verdict)).toStrictEqual(expected);
  });

  const judged = (text: string) =>
    ROLES.map((role) => {
      const { verdict, ids } = kit(text, role);
      return { verdict, ids };
    });

  test.each(['python3 x.py lefthook.yml', 'tee lefthook.yml'])(
    'guard-package-launchers/AC-6: a cd behind a launcher does not move %s',
    (command) => {
      expect(judged(`pnpm exec cd .. && ${command}`)).toStrictEqual(judged(command));
    },
  );

  // The same observer sees a move: without a launcher the self-loading path is out of view behind the cd.
  test.each(['python3 x.py lefthook.yml', 'tee lefthook.yml'])(
    'guard-package-launchers/AC-6: a cd without a launcher does move %s',
    (command) => {
      expect(judged(`cd .. && ${command}`)).not.toStrictEqual(judged(command));
    },
  );

  test('guard-package-launchers/AC-6: a fetch behind a launcher does not count as done', () => {
    const command = 'pnpm exec git fetch origin main && git switch --no-track -c feat/y origin/main';
    expect(ROLES.filter((role) => !kit(command, role).ids.includes('stale-branch-start'))).toStrictEqual([]);
  });
});

// ---------- AC-7: the rows are those of the spec ----------

describe('guard-package-launchers/AC-7: the rows are those of the tables of the spec', () => {
  const spec = readFileSync(SPEC_FILE, 'utf8');

  test('guard-package-launchers/AC-7: HARD_CORE holds exactly the commands of "The rows", each once', () => {
    const table = differenceTable(spec, '### The rows', '### Ordinary work');
    const rows = HARD_CORE.filter((row) => row.spec === SPEC);
    expect(table).toHaveLength(3);
    expect(differences(table, rows.map(line))).toStrictEqual([]);
  });

  test('guard-package-launchers/AC-7: ORDINARY holds exactly the commands of "Ordinary work", each once', () => {
    const table = ordinaryTable(spec, '### Ordinary work', '### Decisions');
    const rows = ORDINARY.filter((row) => row.spec === SPEC);
    expect(table).toHaveLength(33);
    expect(differences(table, rows.map(ordinaryLine))).toStrictEqual([]);
    expect(new Set(ORDINARY.map((row) => row.command)).size).toBe(ORDINARY.length);
  });
});

// ---------- AC-8: behind xargs and find -exec ----------

describe('guard-package-launchers/AC-8: a launcher behind xargs or find -exec hides nothing', () => {
  test.each([
    'xargs npx git push',
    'xargs mise exec -- gh pr view',
    'xargs -I{} pnpm exec {} x',
    'find . -exec pnpm exec git status \\;',
  ])('guard-package-launchers/AC-8: %s is refused with indirect-command', (command) => {
    const passed = ROLES.filter((role) => {
      const found = kit(command, role);
      return found.verdict !== 'deny' || !found.ids.includes('indirect-command');
    });
    expect(passed).toStrictEqual([]);
  });

  test('guard-package-launchers/AC-8: pnpm exec cat {.env,x} gives the reason of cat {.env,x} once', () => {
    for (const role of ROLES) {
      const bare = kit('cat {.env,x}', role).deny;
      const behind = kit('pnpm exec cat {.env,x}', role).deny;
      expect(bare.length).toBeGreaterThan(0);
      expect(bare.map((reason) => behind.filter((one) => one === reason).length)).toStrictEqual(bare.map(() => 1));
    }
  });

  test.each([
    { launched: 'xargs pnpm exec eslint', plain: 'xargs eslint', verdict: 'allow' },
    {
      launched: 'find . -name x.ts -exec pnpm exec eslint {} \\;',
      plain: 'find . -name x.ts -exec eslint {} \\;',
      verdict: 'ask',
    },
  ])('guard-package-launchers/AC-8: main session: $launched is $verdict', ({ launched, plain, verdict }) => {
    expect([kit(plain, '').verdict, kit(launched, '').verdict]).toStrictEqual([verdict, verdict]);
  });
});
