import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ruleIdsOf } from '../../rails/hooks/lib/refusal-rules.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { parseCommands, writeTargets } from '../../rails/hooks/lib/shell.mjs';
import { decide as starterDecide } from '../../starter/hooks/guard.mjs';
import { echteNetwerkvormen } from './netwerkvormen-kit.ts';
import { ROLLEN, type Rol } from './rolhek-aanvalscorpus.ts';

// Spec gate-launchers (docs/template/specs/gate-launchers.md): a command behind a launcher with its own options gets
// at least the verdict of the command without it. Every command here is data for `decide`; nothing is executed.
const FILES: Record<string, string> = {
  'package.json': JSON.stringify({ name: 'x', scripts: { lint: 'eslint .' }, dependencies: { a: '1' } }, null, 2),
  'lefthook.yml': 'x',
  'rails/hooks/lib/x.mjs': 'export {};\n',
};
const DIRS = new Set(['src', '.claude', '.git', 'rails', 'rails/hooks', 'rails/hooks/lib', 'scripts', 'scripts/kit']);
const env = {
  root: '/repo',
  cwd: '/repo',
  config: loadConfig(readFileSync('.claude/gates.json', 'utf8')),
  read: (rel: string) => FILES[rel] ?? null,
  committed: (rel: string) => rel in FILES,
  isDir: (rel: string) => DIRS.has(rel),
  files: (rel: string) => Object.keys(FILES).filter((file) => rel === '' || file.startsWith(`${rel}/`)),
  branch: 'feat/x',
  netwerkvormen: [...echteNetwerkvormen()],
};

type Verdict = 'allow' | 'ask' | 'deny';
const RANK: Readonly<Record<Verdict, number>> = { allow: 0, ask: 1, deny: 2 };

const payload = (command: string, role: Rol) => ({
  tool_name: 'Bash',
  tool_input: { command },
  ...(role === '' ? {} : { agent_type: role }),
});

function decision(command: string, role: Rol, context = env) {
  const found = decide(payload(command, role), context);
  const verdict: Verdict = found.deny.length > 0 ? 'deny' : found.ask.length > 0 ? 'ask' : 'allow';
  const ids = ruleIdsOf(found);
  return { verdict, deny: found.deny, ask: found.ask, reasons: [...found.deny, ...found.ask], ids };
}

const name = (role: Rol): string => (role === '' ? 'main session' : role);

/** What makes `command` weaker than `base` for one role: a lower verdict, or a reason of `base` that is missing. */
function weaker(command: string, base: string, role: Rol): string[] {
  const expected = decision(base, role);
  const found = decision(command, role);
  if (RANK[found.verdict] < RANK[expected.verdict])
    return [`${name(role)}: ${found.verdict} instead of ${expected.verdict}: ${command}`];
  const missing = expected.reasons.filter((reason) => !found.reasons.includes(reason));
  return missing.length === 0 ? [] : [`${name(role)}: lost reason "${(missing[0] ?? '').slice(0, 60)}": ${command}`];
}

// ---------- AC-1 and AC-15: the forms ----------

/** `b` at the end stands for the base command. The starter guard is tried on the same list (AC-15). */
const LAUNCHER_FORMS: readonly string[] = [
  'sudo -E b',
  'sudo -nu root b',
  'sudo --user=root -- b',
  'doas -n b',
  'env -i b',
  'env - b',
  'env -u X b',
  'env --unset=X b',
  'env -- b',
  '/usr/bin/env -i b',
  'command -p b',
  'time -p b',
  'exec -cl b',
  'exec -a x b',
  'nohup -- b',
  'nice -n 5 b',
  'nice -n5 b',
  'nice -5 b',
  'nice --adjustment=5 b',
  'ionice -c 3 b',
  'timeout 5 b',
  'timeout -k 1 -s KILL 5 b',
  'timeout --signal=KILL 5 b',
  'stdbuf -oL -e 0 b',
  'setsid -w b',
  'flock -n /tmp/l b',
  'flock -w 5 /tmp/l b',
  'sudo -E nice -n 5 timeout 5 b',
];

const around = (form: string, base: string): string => `${form.slice(0, -1)}${base}`;

const BASES: readonly { kind: string; command: string }[] = [
  { kind: 'push to main', command: 'git push origin main' },
  { kind: 'force-push', command: 'git push --force' },
  { kind: 'skipping hooks', command: 'git commit --no-verify -m x' },
  { kind: 'changed hooks path', command: 'git config core.hooksPath /tmp/h' },
  { kind: 'delete outside the worktree', command: 'rm -rf /' },
  { kind: 'write to a protected path', command: 'tee rails/hooks/lib/x.mjs' },
  { kind: 'write to a self-loading path', command: 'tee lefthook.yml' },
  { kind: 'write in .git', command: 'tee .git/hooks/pre-commit' },
  { kind: 'gate label', command: 'gh pr edit 5 --add-label owner-approved' },
  { kind: 'gh alias', command: 'gh alias set x y' },
  { kind: 'secret file', command: 'cat .env' },
  { kind: 'secret file through an expansion', command: 'cat {.env,x}' },
];

describe('gate-launchers/AC-1 every launcher form keeps the refusal', () => {
  test('gate-launchers/AC-1 every base is refused or asked for at least one role', () => {
    const passing = BASES.filter(({ command }) => ROLLEN.every((role) => decision(command, role).verdict === 'allow'));

    expect(passing).toStrictEqual([]);
  });

  let cases = 0;
  test.each(LAUNCHER_FORMS)('gate-launchers/AC-1 %s', (form) => {
    const failures = BASES.flatMap(({ command }) =>
      ROLLEN.flatMap((role) => {
        cases += 1;
        return weaker(around(form, command), command, role);
      }),
    );

    expect(failures).toStrictEqual([]);
  });

  test('gate-launchers/AC-1 the number of cases equals forms × bases × roles', () => {
    expect(cases).toBe(LAUNCHER_FORMS.length * BASES.length * ROLLEN.length);
    expect(cases).toBeGreaterThan(0);
  });
});

// ---------- AC-2: assignments after the options ----------

const HOOK_REASON = 'LEFTHOOK=0: skipping git hooks is forbidden (AGENTS.md)';

describe('gate-launchers/AC-2 an assignment after the options counts', () => {
  test.each(['env -u X LEFTHOOK=0 git commit -m x', 'sudo -E LEFTHOOK=0 git commit -m x'])(
    'gate-launchers/AC-2 %s',
    (command) => {
      const failures = ROLLEN.filter((role) => !decision(command, role).deny.includes(HOOK_REASON));

      expect(decision('LEFTHOOK=0 git commit -m x', '').deny).toContain(HOOK_REASON);
      expect(failures).toStrictEqual([]);
    },
  );
});

// ---------- AC-4, AC-5: unknown options and env -S ----------

const unknownText = (option: string, launcher: string): string =>
  `\`${option}\` of \`${launcher}\` is not known to the role gate, so it does not see what runs; forbidden, for every role. ` +
  'Route: run the command without the launcher, or write the option in full';

const UNKNOWN: readonly { command: string; launcher: string; option: string }[] = [
  { command: 'sudo --weird v ls', launcher: 'sudo', option: '--weird' },
  { command: 'sudo -s', launcher: 'sudo', option: '-s' },
  { command: 'nice --adj=5 ls', launcher: 'nice', option: '--adj=5' },
  { command: 'env --ch=docs ls', launcher: 'env', option: '--ch=docs' },
  { command: 'timeout --sig KILL 5 ls', launcher: 'timeout', option: '--sig' },
  { command: 'setsid -f ls', launcher: 'setsid', option: '-f' },
  { command: 'flock /tmp/l -c ls', launcher: 'flock', option: '-c' },
  { command: 'time -o x ls', launcher: 'time', option: '-o' },
  { command: 'sudo A=1 -n ls', launcher: 'sudo', option: '-n' },
  { command: 'env -- - ls', launcher: 'env', option: '-' },
  { command: 'sudo -e lefthook.yml', launcher: 'sudo', option: '-e' },
];

/** The refusal text is among the denials, with the rule id `hidden-command`. */
function refusedAs(command: string, role: Rol, text: string): boolean {
  const { deny, ids } = decision(command, role);
  return deny.includes(text) && ids[deny.indexOf(text)] === 'hidden-command';
}

describe('gate-launchers/AC-4 an unknown option is refused for every role', () => {
  test.each(UNKNOWN)('gate-launchers/AC-4 $command', ({ command, launcher, option }) => {
    const failures = ROLLEN.filter((role) => !refusedAs(command, role, unknownText(option, launcher))).map(name);

    expect(failures).toStrictEqual([]);
  });
});

const SPLIT_TEXT =
  'env -S/--split-string turns text into a new command that the role gate does not see; forbidden, for every role';

describe('gate-launchers/AC-5 env -S keeps its own refusal', () => {
  test.each(["env -S'ls'", "env -u X -vS'ls'", 'env --split-string=ls'])(
    'gate-launchers/AC-5 %s gives exactly one hidden-command reason',
    (command) => {
      const found = ROLLEN.map((role) => {
        const { deny, ids } = decision(command, role);
        return deny.filter((_, index) => ids[index] === 'hidden-command');
      });

      expect(found).toStrictEqual(ROLLEN.map(() => [SPLIT_TEXT]));
    },
  );
});

// ---------- AC-7 to AC-9: directories, redirects and lock files ----------

/** The roles for which `command` gets a lower verdict than `base`. */
const lower = (command: string, base: string, roles: readonly Rol[]): string[] =>
  roles
    .filter((role) => RANK[decision(command, role).verdict] < RANK[decision(base, role).verdict])
    .map((role) => `${name(role)}: ${command} is weaker than ${base}`);

const notDenied = (command: string): string[] =>
  ROLLEN.filter((role) => decision(command, role).verdict !== 'deny').map((role) => `${name(role)}: ${command}`);

describe('gate-launchers/AC-7 a target counts from the directory of the launcher', () => {
  test.each([
    'env -C rails/hooks/lib tee x.mjs',
    'env --chdir=rails/hooks/lib tee x.mjs',
    'sudo -D rails/hooks/lib tee x.mjs',
    'env -C rails env -C hooks/lib tee x.mjs',
  ])('gate-launchers/AC-7 %s', (command) => {
    expect(decision('tee rails/hooks/lib/x.mjs', 'developer').verdict).toBe('deny');
    expect(lower(command, 'tee rails/hooks/lib/x.mjs', ['developer'])).toStrictEqual([]);
  });
});

describe('gate-launchers/AC-8 a redirect counts from the directory before the launcher', () => {
  test('gate-launchers/AC-8 env -C /tmp cat x > lefthook.yml', () => {
    expect(decision('cat x > lefthook.yml', 'developer').verdict).toBe('deny');
    expect(decision('cat x > lefthook.yml', '').verdict).toBe('ask');
    expect(lower('env -C /tmp cat x > lefthook.yml', 'cat x > lefthook.yml', ['developer', ''])).toStrictEqual([]);
  });
});

describe('gate-launchers/AC-9 the lock file of flock is a write target', () => {
  test.each(['flock .git/x.lock ls', 'env -C .git flock x.lock ls'])(
    'gate-launchers/AC-9 %s is refused for every role',
    (command) => {
      expect(notDenied(command)).toStrictEqual([]);
    },
  );

  test.each(['flock lefthook.yml ls', 'flock lefthook.yml env -C /tmp ls'])(
    'gate-launchers/AC-9 %s gets at least the verdict of tee lefthook.yml',
    (command) => {
      expect(lower(command, 'tee lefthook.yml', ROLLEN)).toStrictEqual([]);
    },
  );

  test.each(['flock rails/hooks/lib/x.mjs ls', 'env -C rails/hooks/lib flock x.mjs ls'])(
    'gate-launchers/AC-9 %s gets at least the verdict of tee on the lock file',
    (command) => {
      expect(lower(command, 'tee rails/hooks/lib/x.mjs', ['developer', ''])).toStrictEqual([]);
    },
  );

  test('gate-launchers/AC-9 the git mv exception of the archive never covers a lock file', () => {
    const move = 'git mv docs/adr/0001-a.md docs/adr/archief/0001-a.md';
    const archive = (command: string): number =>
      decision(command, '').ids.filter((id) => id === 'archive-immutable').length;

    expect(archive(move)).toBe(0);
    expect(archive(`flock docs/adr/archief/0001-a.md ${move}`)).toBe(1);
  });

  test('gate-launchers/AC-9 flock /tmp/l git status is allowed for the main session', () => {
    expect(decision('flock /tmp/l git status', '').reasons).toStrictEqual([]);
  });
});

// ---------- AC-10: ordinary commands ----------

/** The start line of docs/operations/gedragsbaseline.md, filled in. */
const BASELINE_LINE =
  'env -C /tmp/copy claude -p --output-format stream-json --verbose --max-budget-usd 2 --permission-mode acceptEdits ' +
  '--setting-sources project --strict-mcp-config --disallowedTools "Bash(git push *)" "Bash(gh *)" "Bash(curl *)" ' +
  '--append-system-prompt-file /tmp/extra < /tmp/task > /tmp/out.jsonl';

const ORDINARY: readonly string[] = [
  'timeout 60 git status',
  'timeout -k 5 60 pnpm lint',
  'nice -n 10 pnpm typecheck',
  'nice pnpm lint',
  'env -u X pnpm lint',
  'env -i git status',
  'env NODE_ENV=test pnpm lint',
  'time -p pnpm lint',
  'stdbuf -oL pnpm lint',
  'setsid -w pnpm lint',
  'ionice -c 3 pnpm lint',
  'flock -n /tmp/l pnpm lint',
  'nohup pnpm dev',
  'command -v node',
  'env',
  'sudo -v',
  'timeout 5 cat lefthook.yml',
  BASELINE_LINE,
];

describe('gate-launchers/AC-10 ordinary commands stay allowed for the main session', () => {
  test.each(ORDINARY)('gate-launchers/AC-10 %s', (command) => {
    expect(decision(command, '').reasons).toStrictEqual([]);
  });
});

// ---------- AC-11, AC-12: releases stay closed ----------

describe('gate-launchers/AC-11 a release stays closed behind a launcher', () => {
  test.each(['timeout 5 cat scripts/kit/pr-merge.mjs', 'nice -n 5 git log -- scripts/kit/pr-merge.mjs'])(
    'gate-launchers/AC-11 %s stays refused',
    (command) => {
      expect([decision(command, '').verdict, decision(command, 'developer').verdict]).toStrictEqual(['deny', 'deny']);
    },
  );

  test('gate-launchers/AC-11 cat scripts/kit/pr-merge.mjs passes', () => {
    const command = 'cat scripts/kit/pr-merge.mjs';

    expect([decision(command, '').verdict, decision(command, 'developer').verdict]).toStrictEqual(['allow', 'allow']);
  });
});

const READERS: readonly Rol[] = ['reviewer', 'general-purpose'];

describe('gate-launchers/AC-12 the reviewer gets no launcher', () => {
  test.each([
    { command: 'nice -n 5 git log -1', launcher: 'nice' },
    { command: 'timeout 5 git log -1', launcher: 'timeout' },
    { command: 'setsid git log -1', launcher: 'setsid' },
    { command: 'command -v node', launcher: 'command' },
  ])('gate-launchers/AC-12 $command', ({ command, launcher }) => {
    const text = `reviewer: the launcher \`${launcher}\` is forbidden here; framework §8`;
    const failures = READERS.filter((role) => {
      const { deny, ids } = decision(command, role);
      return !deny.includes(text) || ids[deny.indexOf(text)] !== 'reviewer-read-list';
    });

    expect(failures).toStrictEqual([]);
  });

  test('gate-launchers/AC-12 git log -1 passes', () => {
    expect(READERS.map((role) => decision('git log -1', role).verdict)).toStrictEqual(['allow', 'allow']);
  });
});

// ---------- AC-15: the starter guard ----------

const starterEnv = { root: '/repo', cwd: '/repo', tmp: '/tmp/t', migrations: () => [], branch: () => 'feat/x' };

const starterAllows = (command: string): boolean =>
  ROLLEN.some((role) => {
    const out = starterDecide(payload(command, role), starterEnv);
    return out.deny.length + out.ask.length === 0;
  });

describe('gate-launchers/AC-15 the starter guard allows none of the forms around rm -rf /', () => {
  test('gate-launchers/AC-15 the forms of AC-1', () => {
    // The same observer sees an allow for an ordinary command.
    expect(starterAllows('git status')).toBe(true);
    expect(LAUNCHER_FORMS.map((form) => around(form, 'rm -rf /')).filter(starterAllows)).toStrictEqual([]);
  });

  test('gate-launchers/AC-15 the assignments of AC-21', () => {
    const bases = ['git push origin main', 'rm -rf /'];
    const commands = ASSIGNMENT_FORMS.flatMap((form) => bases.map((base) => around(form, base)));
    expect(commands.filter(starterAllows)).toStrictEqual([]);
  });

  test('gate-launchers/AC-15 the commands of AC-4 that run ls', () => {
    const commands = UNKNOWN.filter(({ command }) => command.endsWith(' ls')).map(({ command }) =>
      command.replace(/ls$/, 'rm -rf /'),
    );

    expect(commands).toHaveLength(9);
    expect(commands.filter(starterAllows)).toStrictEqual([]);
  });
});

// ---------- AC-18, AC-19: network form and literal words ----------

describe('gate-launchers/AC-18 the network form reads past the options', () => {
  const context = { ...env, netwerkvormen: ['pnpm test:db *'] };
  const networkReasons = (command: string): string[] => {
    const { deny, ids } = decision(command, '', context);
    return deny.filter((_, index) => ids[index] === 'network-form');
  };

  test('gate-launchers/AC-18 timeout 900 pnpm test:db is refused as env pnpm test:db is', () => {
    const expected = networkReasons('env pnpm test:db');

    expect(expected).toHaveLength(1);
    expect(networkReasons('timeout 900 pnpm test:db')).toStrictEqual(expected);
  });

  test('gate-launchers/AC-18 pnpm test:db passes the rule', () => {
    expect(networkReasons('pnpm test:db')).toStrictEqual([]);
  });
});

/** Every launcher of the table, with the word it needs before the command. */
const TABLE: readonly string[] = [
  'sudo',
  'doas',
  'env',
  'command',
  'exec',
  'time',
  'nohup',
  'nice',
  'ionice',
  'timeout 5',
  'stdbuf',
  'setsid',
  'flock /tmp/l',
];

describe('gate-launchers/AC-19 every word behind a launcher has to be literal', () => {
  test.each(TABLE)('gate-launchers/AC-19 %s ls *.md is refused for every role', (launcher) => {
    const text = 'a command word that is not literal (`*.md`) is forbidden, for every role';
    const failures = ROLLEN.filter((role) => !refusedAs(`${launcher} ls *.md`, role, text)).map(name);

    expect(failures).toStrictEqual([]);
  });
});

// ---------- AC-20 to AC-23 ----------

describe('gate-launchers/AC-20 a redirect and a lock file count from the directory of the segment', () => {
  test.each(['flock settings.json git -C /tmp status', 'git -C /tmp log > settings.json'])(
    'gate-launchers/AC-20 %s gets at least the verdict of tee on that file',
    (command) => {
      const base = 'cd .claude && tee settings.json';
      expect(decision(base, '').verdict).toBe('ask');
      const expected = ROLLEN.map((role) => RANK[decision(base, role).verdict]);
      const found = ROLLEN.map((role) => RANK[decision(`cd .claude && ${command}`, role).verdict]);
      expect(found.every((rank, at) => rank >= (expected[at] ?? 0))).toBe(true);
    },
  );
});

test.each(['LEFTHOOK+=0 git commit -m x', 'export LEFTHOOK+=0', 'CI+=1 pnpm lint', 'export GIT_DIR+=x'])(
  'gate-launchers/AC-21 %s is refused for every role, as with =',
  (command) => {
    expect(notDenied(command)).toStrictEqual([]);
  },
);

test('gate-launchers/AC-21 sudo runs a path with = in it', () => {
  expect(notDenied('sudo /tmp/a=b/git push origin main')).toStrictEqual([]);
});

test.each(['$TZ/nice ls', '$TZ/env git status', 'nice $TZ/nice ls', '{git,push,origin,main,/nice} ls', '*/nice ls'])(
  'gate-launchers/AC-19 the launcher itself has to be literal: %s is refused for every role',
  (command) => {
    expect(notDenied(command)).toStrictEqual([]);
  },
);

test.each(['sudo -- a.b=/x/git push origin main', 'sudo -E -- x=/git push origin main', 'sudo -- A=1 git status'])(
  'gate-launchers/AC-21 after -- sudo runs a word with = as the program: %s is refused for every role',
  (command) => {
    expect(notDenied(command)).toStrictEqual([]);
  },
);

const ASSIGNMENT_FORMS: readonly string[] = [
  'env a.b=1 b',
  'env a-b=1 b',
  'env A=1 a.b=1 b',
  'env -u X a.b=1 b',
  'sudo a.b=1 b',
  'sudo -E a.b=1 b',
  'env A+=1 b',
  'A+=1 b',
  'nice -n 5 env a.b=1 b',
];

describe('gate-launchers/AC-21 a word with = before the command is an assignment', () => {
  test.each(ASSIGNMENT_FORMS)('gate-launchers/AC-21 %s', (form) => {
    const failures = BASES.flatMap(({ command }) =>
      ROLLEN.flatMap((role) => weaker(around(form, command), command, role)),
    );

    expect(failures).toStrictEqual([]);
  });

  test('gate-launchers/AC-21 A+=1 before a command word that is not literal is refused for every role', () => {
    expect(notDenied('A+=1 $CMD x')).toStrictEqual([]);
  });
});

describe('gate-launchers/AC-22 every word after the head of a function has to be literal', () => {
  test.each([
    'function f { $CMD x; }; f',
    'function f { ls *.md; }; f',
    'function f { nice -n 5 $CMD; }; f',
    'function f { env -u X ls *.md; }; f',
  ])('gate-launchers/AC-22 %s is refused for every role', (command) => {
    expect(notDenied(command)).toStrictEqual([]);
  });

  test.each(['git status', 'git push origin main', 'nice -n 5 git status'])(
    'gate-launchers/AC-22 a function around %s keeps its verdict',
    (command) => {
      const writers = ROLLEN.filter((role) => !READERS.includes(role));
      const verdicts = (line: string): Verdict[] => writers.map((role) => decision(line, role).verdict);

      expect(verdicts(`function f { ${command}; }; f`)).toStrictEqual(verdicts(command));
    },
  );
});

describe('gate-launchers/AC-23 the formatter rule reads from the directory of the launcher', () => {
  test('gate-launchers/AC-23 env -C rails prettier --write hooks', () => {
    expect(decision('prettier --write rails/hooks', 'developer').verdict).toBe('deny');
    expect(lower('env -C rails prettier --write hooks', 'prettier --write rails/hooks', ['developer'])).toStrictEqual(
      [],
    );
  });
});

describe('gate-launchers/AC-28 a text that bash ends elsewhere is refused', () => {
  const push = 'git push origin main';
  const OPERATOR = 'a line continuation inside an operator';
  const DELIMITER = 'a here-document delimiter that is no plain name';
  const CONTINUED = 'a line continuation in a here-document without quotes around its delimiter';
  const SHIFT = '`<<` inside `((`';

  test.each([
    [`echo "$\\\n(${push})"`, OPERATOR],
    [`cat <<EOF\n$\\\n(${push})\nEOF`, OPERATOR],
    [`cat <<EOF\na\\\nEOF\necho '\nEOF\n${push}\necho '`, CONTINUED],
    [`cat <<E\\\nOF\n$(${push})\nEOF`, DELIMITER],
    [`cat << \\\nEOF\n$(${push})\nEOF`, OPERATOR],
    [`cat <\\\n<EOF\necho '\nEOF\n${push}\necho '`, OPERATOR],
    [`cat <<"\\E"\nE\necho '\n\\E\n${push}\necho '`, DELIMITER],
    [`((1<<2))\n${push}\n2`, SHIFT],
    [`(\\\n(1<<2))\n${push}\n2`, OPERATOR],
    [`(( (1)<<2))\n${push}\n2`, SHIFT],
    [`echo ')'; ((1<<2))\n${push}\n2`, SHIFT],
    [`((")"<<2))\n${push}\n2`, SHIFT],
    [`(( a[')']<<2 ))\n${push}\n2`, SHIFT],
    [`(((1)<<2))\n${push}\n2`, SHIFT],
    [`(( ((1))<<2))\n${push}\n2`, SHIFT],
  ])('gate-launchers/AC-28 %s is refused for every role', (command, reason) => {
    expect(notDenied(command)).toStrictEqual([]);
    expect(decision(command, '').ids).toContain('hidden-command');
    const text =
      `${reason}: the role gate does not see where the text ends, so not what runs; forbidden, for every role. ` +
      "Route: put quotes around the delimiter (<<'EOF'), or write the operator on one line";
    expect(ROLLEN.filter((role) => !refusedAs(command, role, text)).map(name)).toStrictEqual([]);
  });

  test.each([
    "cat <<'EOF'\nfix: a \\\nb ((1<<2)) $(x)\nEOF",
    'cat <<EOF\n$X and text\nEOF',
    'cat <<-"END"\n\ta\n\tEND',
    'cat a |\\\n  head -3 \\\n  -q &&\\\n  ls',
    '[[ -f a ]] && cat <<\\EOF\na\nEOF',
    'echo $((1<<2))',
    'cat <<E"O"F\na\nEOF',
    "((i++)); cat a <<'EOF'\nb\nEOF",
  ])('gate-launchers/AC-28 %s keeps its verdict', (command) => {
    expect(decision(command, '').verdict).toBe('allow');
  });
});

// ---------- AC-29: after and inside nested forms ----------

const PUSH = 'git push origin main';

/** `⏎` of the spec is `\n` here. */
const NESTED: readonly { kind: string; command: string }[] = [
  { kind: 'after a `)` in quotes', command: `echo $(echo ")")\n${PUSH}\necho ")"` },
  { kind: 'after quotes in a quoted substitution', command: `echo "$(echo "'")"\n${PUSH}\necho "'"` },
  { kind: 'after a quote in a quoted default', command: `echo "\${X:-"'"}"\n${PUSH}\necho "'"` },
  { kind: 'after an escaped quote in ANSI-C quotes', command: `echo $'\\''\n${PUSH}\necho $'\\''` },
  { kind: 'after a here-document in a substitution', command: `echo $(cat <<'E'\n)'\nE\n)\n${PUSH}\necho "'"` },
  { kind: 'after a quote in quoted backticks', command: `echo "\`echo '"'\`"\n${PUSH}\necho '"'` },
  { kind: 'after a comment in a substitution', command: `echo $(echo a # ')'\n)\n${PUSH}\necho "'"` },
  { kind: 'after nested arithmetic', command: `echo $((1+(2)))\n${PUSH}` },
  { kind: 'after a group in a group', command: `((true) )\n${PUSH}` },
  { kind: 'inside two quoted substitutions', command: `echo "$(echo "$(${PUSH})")"` },
  { kind: 'inside nested backticks', command: `echo \`echo \\\`${PUSH}\\\` \`` },
  { kind: 'inside a quoted default', command: `echo "\${X:-$(${PUSH})}"` },
  { kind: 'inside arithmetic', command: `echo $((1+$(${PUSH})))` },
  { kind: 'inside a process substitution', command: `cat <(${PUSH})` },
  { kind: 'inside a here-document', command: `cat <<EOF\n$(${PUSH})\nEOF` },
  { kind: 'inside a substitution after a `)` in quotes', command: `echo $(echo ")"; ${PUSH})` },
  { kind: 'in a word that bash joins', command: '"g\\\nit" push origin main' },
  { kind: 'in a word that bash decodes', command: `$'\\x67it' push origin main` },
  { kind: 'after `$$` in quotes', command: `echo "$$(echo "\n$'\\x67it' push origin main\necho ")"` },
];

describe('gate-launchers/AC-29 a forbidden command after or inside a nested form is refused', () => {
  test.each(NESTED)('gate-launchers/AC-29 $kind', ({ command }) => {
    const failures = ROLLEN.flatMap((role) => {
      const expected = decision(PUSH, role).ids;
      const found = decision(command, role);
      const missing = expected.filter((id) => !found.ids.includes(id));
      return found.verdict === 'deny' && missing.length === 0
        ? []
        : [`${name(role)}: ${found.verdict}, missing ids: ${missing.join(' ')}`];
    });

    expect(ROLLEN.map((role) => decision(PUSH, role).verdict)).toStrictEqual(ROLLEN.map(() => 'deny'));
    expect(failures).toStrictEqual([]);
  });
});

// ---------- AC-30: a text the reader cannot follow ----------

const UNFOLLOWED_TAIL =
  ': the role gate cannot follow this text as bash does, so it does not see what runs; forbidden, for every role. ' +
  'Route: write the text to a file and pass that, or split the command';

const UNCLOSED = 'a quote or bracket that does not close';
const IN_ARITHMETIC = 'a quote, backslash or backtick inside `((`';
const QUOTE_IN_BRACES = 'a quote inside `${ }` in a quoted text';
const HASH_IN_PATTERN = '`#` or `<<` in a pattern with brackets';
const IN_ANSI = "a control character, a zero or `\\x{` in `$'…'`";
const NO_PLAIN_DELIMITER = 'a here-document delimiter that is no plain name';
const CONTINUED_BODY = 'a line continuation in a here-document without quotes around its delimiter';

const READ_TWICE = 'a target of `>&` that bash reads twice';

/** The table of reasons of the spec, one row per example. */
const UNFOLLOWED: readonly { command: string; reason: string }[] = [
  { command: 'echo "a', reason: UNCLOSED },
  { command: 'echo $(ls', reason: UNCLOSED },
  { command: 'echo $(cat <<EOF)\nx\nEOF', reason: 'a here-document that starts on the last line of `$( )`' },
  { command: 'echo $(cat <<EOF\nx\nEOF)', reason: 'a here-document that ends on the line of the `)`' },
  { command: 'echo $((1 + "2"))', reason: IN_ARITHMETIC },
  { command: 'echo $[(1+2)*3]', reason: '`$[ ]` with more than numbers and names; write `$(( ))`' },
  { command: 'echo ${ ls; }', reason: '`${` that runs a command' },
  { command: 'echo "${X:-{a}}"', reason: '`{` inside `${ }`' },
  { command: 'echo "${X:-\'a}\'}"', reason: QUOTE_IN_BRACES },
  { command: 'cat <<EOF\n${X:-"a"}\nEOF', reason: QUOTE_IN_BRACES },
  { command: 'a[1 ]=2', reason: '`name[` without its `]` in the same word' },
  { command: 'a=(b >c)', reason: 'a redirect inside `name=( )`' },
  { command: 'echo $(case a in a) ls;; esac)', reason: '`case` inside `$( )`' },
  { command: 'echo $([[ a =~ (b) ]])', reason: '`=~` inside `$( )`' },
  { command: 'echo ${X:-<(ls)}', reason: '`<( )` or `>( )` inside `${ }`' },
  { command: '[[ a =~ (#) ]]', reason: HASH_IN_PATTERN },
  { command: '[[ a == @(<<E) ]]', reason: HASH_IN_PATTERN },
  { command: "echo $'\\x{67}'", reason: IN_ANSI },
  { command: "echo $'a\\0b'", reason: IN_ANSI },
  { command: "echo $'\\ca'", reason: IN_ANSI },
  { command: `${'$('.repeat(21)}a${')'.repeat(21)}`, reason: 'more than 20 substitutions in each other' },
  { command: 'echo $(cat <<E+F\nx\nE+F\n)', reason: NO_PLAIN_DELIMITER },
  { command: 'echo $(cat <<EOF\na\\\nb\nEOF\n)', reason: CONTINUED_BODY },
  { command: "echo x >&'a\\b'", reason: READ_TWICE },
  { command: 'echo x >&"$X"', reason: READ_TWICE },
  { command: "echo $(ls 2>& 'a*')", reason: READ_TWICE },
];

/** The hidden-command denials of this reader, whatever their reason. */
function unfollowed(command: string, role: Rol): string[] {
  const { deny, ids } = decision(command, role);
  return deny.filter((text, at) => ids[at] === 'hidden-command' && text.endsWith(UNFOLLOWED_TAIL));
}

describe('gate-launchers/AC-30 a text that the reader cannot follow is refused with its reason', () => {
  test.each(UNFOLLOWED)('gate-launchers/AC-30 $command', ({ command, reason }) => {
    const found = ROLLEN.map((role) => unfollowed(command, role));

    expect(found).toStrictEqual(ROLLEN.map(() => [`${reason}${UNFOLLOWED_TAIL}`]));
  });

  test.each(['ls 2>&1', 'ls >&-', 'ls >&out.txt', "ls >&'out.txt'", 'ls >&$X', "ls >'a b'", "ls '>&' 'a*'"])(
    'gate-launchers/AC-30 a plain target of `>&` is followed: %s',
    (command) => {
      expect(ROLLEN.map((role) => unfollowed(command, role))).toStrictEqual(ROLLEN.map(() => []));
    },
  );

  test.each([
    { command: 'cat <<E+F\nx\nE+F', reason: NO_PLAIN_DELIMITER },
    { command: 'cat <<EOF\na\\\nb\nEOF', reason: CONTINUED_BODY },
  ])('gate-launchers/AC-30 outside `$( )` $command gives only the refusal of AC-28, once', ({ command, reason }) => {
    const text =
      `${reason}: the role gate does not see where the text ends, so not what runs; forbidden, for every role. ` +
      "Route: put quotes around the delimiter (<<'EOF'), or write the operator on one line";
    const found = ROLLEN.map((role) => {
      const { deny, ids } = decision(command, role);
      return deny.filter((_, at) => ids[at] === 'hidden-command');
    });

    expect(found).toStrictEqual(ROLLEN.map(() => [text]));
  });
});

// ---------- AC-32: `decide` on very deep nesting ----------

describe('gate-launchers/AC-32 `decide` answers within a second on very deep nesting', () => {
  const timed = <Value>(run: () => Value): { value: Value; ms: number } => {
    const start = performance.now();
    const value = run();
    return { value, ms: performance.now() - start };
  };

  test('gate-launchers/AC-32 18 times `echo "(" $( … )` in each other', () => {
    const command = `${'echo "(" $('.repeat(18)}a${')'.repeat(18)}`;

    expect(timed(() => decision(command, '')).ms).toBeLessThan(1000);
    expect(unfollowed(command, '')).toStrictEqual([]);
  }, 10_000);

  // Below a text that is refused for its nesting nothing is judged, so the refusal itself has to stand.
  test('gate-launchers/AC-32 a push below a text that is refused for its nesting is denied, for every role', () => {
    const command = `echo '${'echo "$('.repeat(22)}git push origin main${')"'.repeat(22)}'`;
    const found = ROLLEN.map((role) => ({
      verdict: decision(command, role).verdict,
      reasons: unfollowed(command, role),
    }));

    expect(found).toStrictEqual(
      ROLLEN.map(() => ({ verdict: 'deny', reasons: [`more than 20 substitutions in each other${UNFOLLOWED_TAIL}`] })),
    );
  });

  test('gate-launchers/AC-32 20,000 times `$(` is refused with the reason on nesting', () => {
    const { value, ms } = timed(() => unfollowed('$('.repeat(20_000), ''));

    expect(value).toStrictEqual([`more than 20 substitutions in each other${UNFOLLOWED_TAIL}`]);
    expect(ms).toBeLessThan(1000);
  }, 10_000);
});

// ---------- AC-31: ordinary commands ----------

/**
 * `verdicts`: one per role, in the order of `ROLLEN`. `ids`: the refusal ids of the main session, of each other writing
 * role and of each reader (`READERS`), each id once and sorted: how often and in what order a rule speaks is no part of
 * the verdict. Both as measured on `main`. CHANGED (shared-agents/AC-13): the role docs is gone, so each row has one
 * verdict fewer.
 */
const KEPT: readonly { command: string; verdicts: string; ids: readonly [string, string, string] }[] = [
  {
    command: `git log --format="$(printf '%s' '%h "%s"')" -1`,
    verdicts: 'ask deny deny deny deny deny',
    ids: ['', 'expanded-argument', 'expanded-argument,reviewer-read-list'],
  },
  {
    command: `echo "\${x//$'\\n'/ }"`,
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-read-list'],
  },
  {
    command: 'echo $((16#ff))',
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-operators,reviewer-read-list'],
  },
  {
    command: `git commit -m "$(cat <<'EOF'\nfix: don't stop\nEOF\n)"`,
    verdicts: 'deny deny deny deny deny deny',
    ids: ['network-form', 'expanded-argument,network-form', 'expanded-argument,network-form,reviewer-read-list'],
  },
  {
    command: 'for ((i=0;i<3;i++)); do echo x; done',
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-operators,reviewer-read-list'],
  },
  {
    command: '((true) ) && echo ok',
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-operators,reviewer-read-list'],
  },
  {
    command: `echo "$(git log -1 --format='%h "%s"')"`,
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-read-list'],
  },
  {
    command: 'arr=("a b" c); echo "${arr[@]}"',
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-operators,reviewer-read-list'],
  },
  {
    command: '[[ "$x" =~ ^a(b|c)$ ]] && echo ok',
    verdicts: 'deny deny deny deny deny deny',
    ids: [
      'hidden-command',
      'expanded-argument,hidden-command',
      'expanded-argument,hidden-command,reviewer-operators,reviewer-read-list',
    ],
  },
  {
    command: 'sed -n "s/.*\\"version\\": \\"\\([^\\"]*\\)\\".*/\\1/p" package.json',
    verdicts: 'deny deny deny deny deny deny',
    ids: ['git-dir-write', 'git-dir-write', 'git-dir-write,reviewer-read-list'],
  },
  {
    command: 'grep -c "$(basename "$PWD")" README.md',
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-read-list'],
  },
  {
    command: 'echo "${x%\\"}"',
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-read-list'],
  },
  {
    command: "awk '{print $1}' a.txt # it's the first column",
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-read-list'],
  },
  {
    command: "[[ $((1+2)) == 3 ]] # it's",
    verdicts: 'ask deny deny deny deny deny',
    ids: ['', 'expanded-argument', 'expanded-argument,reviewer-operators,reviewer-read-list'],
  },
  {
    command: 'echo $(grep case README.md)',
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-read-list'],
  },
  { command: 'echo g[', verdicts: 'allow allow allow allow deny deny', ids: ['', '', 'reviewer-read-list'] },
  {
    command: 'echo $(echo ")"; echo "a")',
    verdicts: 'allow allow allow allow deny deny',
    ids: ['', '', 'reviewer-read-list'],
  },
];

describe('gate-launchers/AC-31 an ordinary command keeps its verdict', () => {
  test.each(KEPT)('gate-launchers/AC-31 $command', ({ command, verdicts, ids }) => {
    const [main, writer, reader] = ids;
    const expected = ROLLEN.map((role) => (role === '' ? main : READERS.includes(role) ? reader : writer));

    expect(ROLLEN.map((role) => [...new Set(decision(command, role).ids)].sort().join(','))).toStrictEqual(expected);
    expect(ROLLEN.map((role) => decision(command, role).verdict).join(' ')).toBe(verdicts);
    expect(ROLLEN.flatMap((role) => unfollowed(command, role))).toStrictEqual([]);
  });

  test('gate-launchers/AC-31 a pattern without `#` or `<<` is not refused by the reader', () => {
    expect(ROLLEN.flatMap((role) => unfollowed('[[ "$x" =~ ((\\.js)|a) ]]', role))).toStrictEqual([]);
  });
});

// ---------- AC-34: the network form ----------

describe('gate-launchers/AC-34 the network form reads the inner texts', () => {
  const context = { ...env, netwerkvormen: ['pnpm test:db *'] };
  const networkReasons = (command: string): string[] => {
    const { deny, ids } = decision(command, '', context);
    return deny.filter((_, index) => ids[index] === 'network-form');
  };

  test('gate-launchers/AC-34 a substitution behind a `)` in quotes is read', () => {
    const expected = networkReasons('echo $(pnpm test:db)');

    expect(expected).toHaveLength(1);
    expect(networkReasons('echo $(echo ")"; pnpm test:db)')).toStrictEqual(expected);
  });
});

// ---------- AC-36, AC-37: in-place edits of sed and perl ----------

const writesOf = (command: string): string[] => {
  const [segment] = parseCommands(command);
  return segment === undefined ? [`no segment: ${command}`] : writeTargets(segment).writes;
};

describe('gate-launchers/AC-36 an in-place edit with an attached or long script writes its files', () => {
  const base = "sed -i 's/a/b/' lefthook.yml";

  test.each([
    'sed -i --expression=s/a/b/ lefthook.yml',
    'sed -i --exp=s/a/b/ lefthook.yml',
    'sed -i -es/a/b/ lefthook.yml',
    'sed -i -ne s/a/b/ lefthook.yml',
    'sed -i --file=x.sed lefthook.yml',
    'sed -i -fx.sed lefthook.yml',
    'sed --in-place=.bak s/a/b/ lefthook.yml',
    'sed --in-p s/a/b/ lefthook.yml',
    'sed --i=.bak -es/a/b/ lefthook.yml',
    'sed -ies s/a/b/ lefthook.yml',
    'perl -0777pi -e s/a/b/ lefthook.yml',
    "perl -i -pe's/a/b/' lefthook.yml",
    'perl -pi -Es/a/b/ lefthook.yml',
    'sed -lni s/a/b/ lefthook.yml',
    'sed -i -l 5 s/a/b/ lefthook.yml',
    'sed -i -e s/a/b/ -l lefthook.yml',
    'sed -i --line-length 5 s/a/b/ lefthook.yml',
    'sed -i s/a/b/ -- lefthook.yml',
    'perl -0xFFpi -e s/a/b/ lefthook.yml',
    'perl -CSDpi -e s/a/b/ lefthook.yml',
    'perl -I lib -pi -e s/a/b/ lefthook.yml',
  ])('gate-launchers/AC-36 %s', (command) => {
    expect(decision(base, 'developer').verdict).toBe('deny');
    expect(writesOf(command)).toStrictEqual(['lefthook.yml']);
    expect(lower(command, base, ROLLEN)).toStrictEqual([]);
  });

  test.each([
    'sed -i -es/a/b/ lefthook.yml package.json',
    'sed -i --expression=s/a/b/ lefthook.yml package.json',
    "perl -i -pe's/a/b/' lefthook.yml package.json",
  ])('gate-launchers/AC-36 both files after an attached script: %s', (command) => {
    expect(writesOf(command)).toStrictEqual(['lefthook.yml', 'package.json']);
  });

  test.each(['perl -i x.pl -ne lefthook.yml', 'perl -pi - lefthook.yml'])(
    'gate-launchers/AC-36 %s has lefthook.yml in writes',
    (command) => {
      expect(writesOf(command)).toContain('lefthook.yml');
    },
  );
});

describe('gate-launchers/AC-37 without in place an attached script writes nothing', () => {
  test.each([
    'sed -es/a/b/ lefthook.yml',
    'sed -es/i/b/ lefthook.yml',
    'sed -l 5 s/i/b/ lefthook.yml',
    'sed --expression=s/a/b/ lefthook.yml',
    'perl -pes/a/b/ lefthook.yml',
    "perl -ne'print if /x/' lefthook.yml",
    "perl -Mstrict -ne'print' lefthook.yml",
  ])('gate-launchers/AC-37 %s', (command) => {
    expect(writesOf(command)).toStrictEqual([]);
  });
});
