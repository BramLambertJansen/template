import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ruleIdsOf } from '../../rails/hooks/lib/refusal-rules.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import {
  differences,
  differenceTable,
  line,
  listTable,
  ordinaryLine,
  ordinaryTable,
} from '../support/hard-core-tables.ts';
import { HARD_CORE, ORDINARY, type Verdict } from './hard-core-rows.ts';
import { echteNetwerkvormen } from './netwerkvormen-kit.ts';

// Spec guard-text-commands (docs/template/specs/guard-text-commands.md): the role gate judges a command that a shell
// gets as text as it judges that command itself. Every command here is data for `decide`; nothing is executed.

const SPEC_FILE = 'docs/template/specs/guard-text-commands.md';
const SPEC = 'guard-text-commands';

const ROLES = ['', 'developer', 'tester'] as const;
type Role = (typeof ROLES)[number] | 'reviewer';
const roleName = (role: Role): string => (role === '' ? 'main session' : role);

const FILES: Readonly<Record<string, string>> = {
  'lefthook.yml': 'x',
  'rails/hooks/lib/x.mjs': 'export {};\n',
};
const DIRS = new Set(['src', '.git', 'rails', 'rails/hooks', 'rails/hooks/lib']);
const NO_FORMS: readonly string[] = [];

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
  netwerkvormen: NO_FORMS,
  mergeTrusted: true,
  kitTrusted: true,
};

interface Found {
  readonly verdict: Verdict;
  readonly deny: readonly string[];
  readonly ids: readonly string[];
}

function verdictOf(deny: readonly string[], ask: readonly string[]): Verdict {
  if (deny.length > 0) return 'deny';
  return ask.length > 0 ? 'ask' : 'allow';
}

function judgeIn(context: typeof env, command: string, role: Role): Found {
  const payload = { tool_name: 'Bash', tool_input: { command }, ...(role === '' ? {} : { agent_type: role }) };
  const found = decide(payload, context);
  const ids = [...new Set(ruleIdsOf(found))].sort();
  return { verdict: verdictOf(found.deny, found.ask), deny: found.deny, ids };
}

const kit = (command: string, role: Role): Found => judgeIn(env, command, role);

/** `x` between single quotes, a quote in it as `'\''`. */
const q = (x: string): string => `'${x.replaceAll("'", "'\\''")}'`;

interface Form {
  readonly name: string;
  readonly make: (x: string) => string;
}

/** A form on one line, with `x` quoted at the place of the `@`. */
const quoted = (name: string, pattern: string): Form => ({ name, make: (x) => pattern.replace('@', () => q(x)) });

const FORMS: readonly Form[] = [
  quoted('eval x', 'eval @'),
  quoted('eval -- x', 'eval -- @'),
  quoted('builtin eval x', 'builtin eval @'),
  quoted('rbash -c x', 'rbash -c @'),
  quoted('bash -c x', 'bash -c @'),
  quoted('sh -lc x', 'sh -lc @'),
  quoted('bash +c x', 'bash +c @'),
  quoted('bash -o pipefail -c x', 'bash -o pipefail -c @'),
  quoted('bash -co pipefail x', 'bash -co pipefail @'),
  quoted('bash --rcfile f -c x', 'bash --rcfile f -c @'),
  quoted('bash -c -- x', 'bash -c -- @'),
  quoted('bash <<<x', 'bash <<<@'),
  quoted('bash -s <<<x', 'bash -s <<<@'),
  quoted('bash /dev/stdin <<<x', 'bash /dev/stdin <<<@'),
  quoted('{ bash; } <<<x', '{ bash; } <<<@'),
  quoted('( bash ) <<<x', '( bash ) <<<@'),
  quoted('if true; then bash; fi <<<x', 'if true; then bash; fi <<<@'),
  { name: "bash <<'E'", make: (x) => `bash <<'E'\n${x}\nE` },
  { name: 'bash <<-E', make: (x) => `bash <<-E\n\t${x}\n\tE` },
  quoted('trap x EXIT', 'trap @ EXIT'),
  quoted('trap -- x EXIT', 'trap -- @ EXIT'),
  quoted('alias g=x', 'alias g=@'),
  quoted('npx -c x', 'npx -c @'),
  quoted('npx --call=x', 'npx --call=@'),
  quoted('npm exec -c x', 'npm exec -c @'),
  quoted('pnpm exec -c x', 'pnpm exec -c @'),
  quoted('pnpm --shell-mode exec x', 'pnpm --shell-mode exec @'),
  quoted('mise exec -c x', 'mise exec -c @'),
  quoted('mise x --command=x', 'mise x --command=@'),
  quoted('nice -n 5 bash -c x', 'nice -n 5 bash -c @'),
  quoted('mise exec -- bash -c x', 'mise exec -- bash -c @'),
  quoted('coproc bash -c x', 'coproc bash -c @'),
  quoted('if bash -c x; then :; fi', 'if bash -c @; then :; fi'),
  quoted('echo "$(bash -c x)"', 'echo "$(bash -c @)"'),
];

// The bases of guard-package-launchers/AC-1.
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

const UNREFUSED: readonly string[] = [
  'git config core.pager x',
  'pnpm format',
  'git switch -c feat/x',
  'tee rails/hooks/lib/x.mjs',
  'git push origin HEAD',
  'git status',
  'cd src && ls',
  'ls -la src',
];

/** What the kit misses on `command` against the bare `base`: a refusal, and every refusal id of the bare command. */
function refusalFaults(command: string, base: string, role: Role): string[] {
  const bare = kit(base, role);
  const found = kit(command, role);
  const at = `${roleName(role)}: ${command}`;
  if (bare.verdict !== 'deny' || bare.ids.length === 0) return [`${at}: the bare command is not refused with an id`];
  if (found.verdict !== 'deny') return [`${at}: ${found.verdict}, expected deny`];
  return bare.ids.filter((id) => !found.ids.includes(id)).map((id) => `${at}: no refusal id ${id}`);
}

const RANK: Readonly<Record<Verdict, number>> = { allow: 0, ask: 1, deny: 2 };

/** The form gives the strongest of the verdicts on `x` and on the form with `true`, and no id of another. */
function strongestFaults(form: Form, x: string, role: Role): string[] {
  const command = form.make(x);
  const [bare, empty, found] = [kit(x, role), kit(form.make('true'), role), kit(command, role)];
  const at = `${roleName(role)}: ${command}`;
  const expected = RANK[bare.verdict] >= RANK[empty.verdict] ? bare.verdict : empty.verdict;
  const other = found.ids.filter((id) => !bare.ids.includes(id) && !empty.ids.includes(id));
  return [
    ...(found.verdict === expected ? [] : [`${at}: ${found.verdict}, expected ${expected}`]),
    ...other.map((id) => `${at}: other refusal id ${id}`),
  ];
}

describe('guard-text-commands/AC-1: the kit gives a text the verdict of the command in it', () => {
  test('guard-text-commands/AC-1: 34 forms, 17 refused and 8 other commands, 3 roles', () => {
    const counts = [
      new Set(FORMS.map((form) => form.name)).size,
      new Set(FORMS.map((form) => form.make('x y'))).size,
      new Set(BASES).size,
      new Set(UNREFUSED).size,
      ROLES.length,
    ];
    expect(counts).toStrictEqual([34, 34, 17, 8, 3]);
    expect(FORMS.filter((form) => !form.make('a b').includes('a b'))).toStrictEqual([]);
  });

  test.each(FORMS)('guard-text-commands/AC-1: refused: $name', ({ make }) => {
    const cases = BASES.flatMap((base) => ROLES.map((role) => ({ base, role })));
    expect(cases).toHaveLength(51);
    expect(cases.flatMap(({ base, role }) => refusalFaults(make(base), base, role))).toStrictEqual([]);
  });

  test.each(FORMS)('guard-text-commands/AC-1: the strongest of both: $name', (form) => {
    const cases = UNREFUSED.flatMap((x) => ROLES.map((role) => ({ x, role })));
    expect(cases).toHaveLength(24);
    expect(cases.flatMap(({ x, role }) => strongestFaults(form, x, role))).toStrictEqual([]);
  });
});

// ---------- AC-2: texts in each other ----------

/** A layer around `x`; `delimiter` is that of a here-document at this level. */
type Layer = (x: string, delimiter: string) => string;

const LAYERS: readonly (readonly [string, Layer])[] = [
  ['eval', (x) => `eval ${q(x)}`],
  ['bash -c', (x) => `bash -c ${q(x)}`],
  ['bash <<<', (x) => `bash <<<${q(x)}`],
  ["bash <<'E'", (x, delimiter) => `bash <<'${delimiter}'\n${x}\n${delimiter}`],
  ['trap', (x) => `trap ${q(x)} EXIT`],
  ['alias', (x) => `alias g=${q(x)}`],
  ['npx -c', (x) => `npx -c ${q(x)}`],
  ['pnpm exec -c', (x) => `pnpm exec -c ${q(x)}`],
  ['mise exec -c', (x) => `mise exec -c ${q(x)}`],
];

describe('guard-text-commands/AC-2: texts in each other are refused as the bare command', () => {
  test('guard-text-commands/AC-2: 9 layers around 9 layers, 17 bases, 3 roles', () => {
    expect([new Set(LAYERS.map(([name]) => name)).size, BASES.length, ROLES.length]).toStrictEqual([9, 17, 3]);
  });

  test.each(LAYERS)('guard-text-commands/AC-2: %s around every text', (_, outer) => {
    const cases = LAYERS.flatMap(([, inner]) =>
      BASES.flatMap((base) => ROLES.map((role) => ({ command: outer(inner(base, 'F'), 'E'), base, role }))),
    );
    expect(cases).toHaveLength(459);
    expect(cases.flatMap(({ command, base, role }) => refusalFaults(command, base, role))).toStrictEqual([]);
  });
});

// ---------- AC-5 and AC-6: the directory ----------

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

const verdicts = (command: string): Verdict[] => ROLES.map((role) => kit(command, role).verdict);

describe('guard-text-commands/AC-5: the directory goes along into a text', () => {
  test('guard-text-commands/AC-5: the bare write asks the main session and refuses the others', () => {
    expect(writeFaults('tee rails/hooks/lib/x.mjs')).toStrictEqual([]);
  });

  test.each([
    "env -C rails/hooks/lib bash -c 'tee x.mjs'",
    "mise -C rails/hooks/lib exec -c 'tee x.mjs'",
    "pnpm -C rails/hooks/lib exec -c 'tee x.mjs'",
    `env -C rails bash -c "env -C hooks/lib bash -c 'tee x.mjs'"`,
    "bash -c 'tee x.mjs'; env -C rails/hooks/lib bash -c 'tee x.mjs'",
  ])('guard-text-commands/AC-5: %s', (command) => {
    expect(writeFaults(command)).toStrictEqual([]);
  });

  test('guard-text-commands/AC-5: a cd in front of a text gives the verdicts of the same cd without the text', () => {
    const bare = 'cd rails && tee ../lefthook.yml';
    const text = "cd rails && bash -c 'tee ../lefthook.yml'";
    expect(verdicts(bare)).toStrictEqual(['ask', 'deny', 'deny']);
    expect(verdicts(text)).toStrictEqual(verdicts(bare));
    for (const role of ROLES) {
      expect(kit(text, role).ids).toStrictEqual(expect.arrayContaining([...kit(bare, role).ids]));
    }
  });
});

describe('guard-text-commands/AC-6: the directory comes out of a text only where the shell is the same', () => {
  test('guard-text-commands/AC-6: bash -c gives the verdicts of the command without it', () => {
    expect(verdicts("bash -c 'cd src' && echo x > a.txt")).toStrictEqual(verdicts('echo x > a.txt'));
  });

  test('guard-text-commands/AC-6: an unknown directory asks the main session', () => {
    expect([kit('echo x > a.txt', '').verdict, kit('cd "$X" && echo x > a.txt', '').verdict]).toStrictEqual([
      'allow',
      'ask',
    ]);
  });

  test.each([
    "eval 'cd src' && echo x > a.txt",
    "eval 'c\\d src' && echo x > a.txt",
    "eval 'pushd src' && echo x > a.txt",
    "trap 'cd src' DEBUG; echo x > a.txt",
  ])('guard-text-commands/AC-6: the main session is asked: %s', (command) => {
    expect(kit(command, '').verdict).toBe('ask');
  });

  test("guard-text-commands/AC-6: cd .git && eval 'cd ..' && tee config stays refused with git-dir-write", () => {
    const command = "cd .git && eval 'cd ..' && tee config";
    expect(ROLES.filter((role) => !kit(command, role).ids.includes('git-dir-write'))).toStrictEqual([]);
  });
});

// ---------- AC-7: a text that is still filled in ----------

const FILLED: readonly string[] = [
  'bash <<<"ls $X"',
  'trap "ls $X" EXIT',
  'alias g="ls $X"',
  'npx -c "ls $X"',
  'bash <<E\nls $X\nE',
  'bash <<E\nls \\$X\nE',
];

describe('guard-text-commands/AC-7: a text that is still filled in is refused', () => {
  test.each(FILLED)('guard-text-commands/AC-7: refused with indirect-command and a route: %j', (command) => {
    for (const role of ROLES) {
      const found = kit(command, role);
      expect([role, found.verdict]).toStrictEqual([role, 'deny']);
      expect(found.ids).toContain('indirect-command');
      expect(found.deny.join('\n')).toMatch(/running text with expansion is forbidden, for every role.*Route:.*file/);
    }
  });

  test.each(["trap 'ls $X' EXIT", "bash <<<'ls $X'", "bash <<'E'\nls $X\nE"])(
    'guard-text-commands/AC-7: the main session may run %j',
    (command) => {
      expect(kit(command, '').verdict).toBe('allow');
    },
  );
});

// ---------- AC-8: input goes to the shell that reads it ----------

describe('guard-text-commands/AC-8: input goes to the shell that reads it', () => {
  test.each(["bash -c bash <<<'git push origin main'", "eval bash <<<'git push origin main'"])(
    'guard-text-commands/AC-8: %s is refused with git-command',
    (command) => {
      const passed = ROLES.filter((role) => {
        const found = kit(command, role);
        return found.verdict !== 'deny' || !found.ids.includes('git-command');
      });
      expect(passed).toStrictEqual([]);
    },
  );

  test.each([
    "bash scripts/x.sh <<<'git push origin main'",
    "{ bash scripts/x.sh; } <<<'git push origin main'",
    "bash -c 'cat' <<<'git push origin main'",
    "{ cat; } <<<'git push origin main'",
    "cat <<<'git push origin main'",
  ])('guard-text-commands/AC-8: the main session may run %s', (command) => {
    expect(kit(command, '').verdict).toBe('allow');
  });
});

// ---------- AC-10: the network form ----------

describe('guard-text-commands/AC-10: a network command in a text is refused with its form', () => {
  const context = { ...env, netwerkvormen: echteNetwerkvormen() };
  const without = (command: string) =>
    ROLES.filter((role) => !judgeIn(context, command, role).ids.includes('network-form'));

  test('guard-text-commands/AC-10: the bare form is no network-form refusal, the same in a group is one', () => {
    expect(without('git push origin HEAD')).toStrictEqual([...ROLES]);
    expect(without('( git push origin HEAD )')).toStrictEqual([]);
  });

  test("guard-text-commands/AC-10: bash -c 'git push origin HEAD' is refused with network-form", () => {
    expect(without("bash -c 'git push origin HEAD'")).toStrictEqual([]);
  });
});

// ---------- AC-11: behind xargs and find -exec ----------

describe('guard-text-commands/AC-11: a text behind xargs or find -exec is refused', () => {
  test.each(["xargs npx -c 'ls'", "xargs mise exec -c 'ls'", "find . -exec pnpm exec -c 'ls' \\;"])(
    'guard-text-commands/AC-11: %s is refused with indirect-command',
    (command) => {
      const passed = ROLES.filter((role) => {
        const found = kit(command, role);
        return found.verdict !== 'deny' || !found.ids.includes('indirect-command');
      });
      expect(passed).toStrictEqual([]);
    },
  );

  test('guard-text-commands/AC-11: the main session may run xargs npx prettier -c a.ts', () => {
    expect(kit('xargs npx prettier -c a.ts', '').verdict).toBe('allow');
  });
});

// ---------- AC-12: the rows are those of the spec ----------

describe('guard-text-commands/AC-12: the rows are those of the tables of the spec', () => {
  const spec = readFileSync(SPEC_FILE, 'utf8');

  test('guard-text-commands/AC-12: HARD_CORE holds exactly the commands of "Both refuse" and "The app asks"', () => {
    const both = listTable(spec, '### Both refuse', '### The app asks');
    const asks = differenceTable(spec, '### The app asks', '### Ordinary work');
    expect([both.length, asks.length]).toStrictEqual([9, 5]);
    const rows = HARD_CORE.filter((row) => row.spec === SPEC);
    expect(differences([...both, ...asks], rows.map(line))).toStrictEqual([]);
  });

  test('guard-text-commands/AC-12: ORDINARY holds exactly the commands of "Ordinary work", each once', () => {
    const table = ordinaryTable(spec, '### Ordinary work', '### Decisions');
    expect(table).toHaveLength(22);
    const rows = ORDINARY.filter((row) => row.spec === SPEC);
    expect(differences(table, rows.map(ordinaryLine))).toStrictEqual([]);
    expect(new Set(ORDINARY.map((row) => row.commando)).size).toBe(ORDINARY.length);
  });
});

// ---------- AC-13: the edge cases ----------

describe('guard-text-commands/AC-13: the edge cases', () => {
  test('guard-text-commands/AC-13: a fetch outside a text does not count inside it', () => {
    const command = "git fetch origin main && bash -c 'git switch --no-track -c feat/x origin/main'";
    expect(kit(command, '').ids).toContain('stale-branch-start');
  });

  test('guard-text-commands/AC-13: a text with an open quote is refused with hidden-command', () => {
    expect(kit(`bash -c 'echo "a'`, '').ids).toContain('hidden-command');
  });

  test('guard-text-commands/AC-13: $TMPDIR in a single-quoted text asks, typed it is allowed', () => {
    expect(kit('node $TMPDIR/x.mjs', '').verdict).toBe('allow');
    expect(kit("trap 'node $TMPDIR/x.mjs' EXIT", '').verdict).toBe('ask');
  });
});

// ---------- Witnesses of the review: substitutions, directories and input in texts ----------

const PUSH = 'git push origin main';
const notRefused = (command: string): string[] =>
  ROLES.filter((role) => kit(command, role).verdict !== 'deny').map(roleName);

describe('guard-text-commands: what stands in a text is judged, at every level', () => {
  test.each([`bash <<'E'\necho $(${PUSH})\nE`, `trap 'echo $(git '\\''push'\\'' origin main)' EXIT`])(
    'guard-text-commands/AC-2: a substitution in a text is refused: %j',
    (command) => {
      expect(notRefused(command)).toStrictEqual([]);
    },
  );

  test.each([
    `mise exec -- pnpm exec npx bash -c '${PUSH}'`,
    `bash -c '{ bash; }; { cat; } <<<a' <<<'${PUSH}'`,
    `{ bash 3<<<'ls'; } <<<'${PUSH}'`,
    `{ bash 3<<<'ls'; } <<<"$X"`,
  ])('guard-text-commands/AC-8: refused: %s', (command) => {
    expect(notRefused(command)).toStrictEqual([]);
  });

  test("guard-text-commands/AC-5: a substitution in a text starts in the text's directory", () => {
    expect(writeFaults("env -C rails/hooks/lib bash <<<'echo $(tee x.mjs)'")).toStrictEqual([]);
  });

  test('guard-text-commands/AC-5: a cd in front of a text and one in it add up', () => {
    const command = "cd rails && bash -c 'cd hooks && tee ../../lefthook.yml'";
    expect(verdicts(command).slice(0, 2)).toStrictEqual(['ask', 'deny']);
  });

  test.each([`eval 'c"d" src' && echo x > a.txt`, "eval 'c\\\nd src' && echo x > a.txt"])(
    'guard-text-commands/AC-6: a cd written with quotes or a continuation is seen: %j',
    (command) => {
      expect(kit(command, '').verdict).toBe('ask');
    },
  );

  test.each(['xargs mksh', 'xargs ash f.sh', 'find . -exec rbash f.sh \\;'])(
    'guard-text-commands/AC-11: every shell behind xargs or find -exec is refused: %s',
    (command) => {
      expect(notRefused(command)).toStrictEqual([]);
    },
  );

  test.each([`bash -c 'echo "{a,b}"'`, "bash <<'E'\nnode $TMPDIR/x.mjs\nE"])(
    'guard-text-commands/AC-7: the main session may run %j',
    (command) => {
      expect(kit(command, '').verdict).toBe('allow');
    },
  );

  test('guard-text-commands: a refused takeover in a text gets the route for the developer', () => {
    const found = kit(`bash -c 'git cherry-pick main && ${PUSH}'`, 'developer');
    expect(found.deny.join('\n')).toContain('git checkout <sha> -- <paths>');
  });
});

// ---------- AC-14: builtin releases nothing ----------

describe('guard-text-commands/AC-14: builtin releases nothing', () => {
  const all: readonly Role[] = [...ROLES, 'reviewer'];

  test('guard-text-commands/AC-14: builtin git status stays refused for the reviewer', () => {
    expect(kit('git status', 'reviewer').verdict).toBe('allow');
    expect(kit('builtin git status', 'reviewer').verdict).toBe('deny');
  });

  test.each([
    { command: 'builtin cat scripts/kit/pr-merge.mjs', id: 'kit-script' },
    { command: 'builtin git fetch origin main && git branch -f main origin/main', id: 'stale-branch-start' },
  ])('guard-text-commands/AC-14: $command stays refused with $id', ({ command, id }) => {
    const passed = all.filter((role) => {
      const found = kit(command, role);
      return found.verdict !== 'deny' || !found.ids.includes(id);
    });
    expect(passed).toStrictEqual([]);
  });

  test('guard-text-commands/AC-14: builtin sed -n 1p lefthook.yml still asks the main session', () => {
    expect(kit('builtin sed -n 1p lefthook.yml', '').verdict).toBe('ask');
  });
});
