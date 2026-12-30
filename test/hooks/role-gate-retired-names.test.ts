// english-conversion-contract/AC-5: a command that starts a program under an old name, or gives it an old flag that
// the role gate knew, is refused for every role with the way out; every other row with an old word is judged no milder
// than before. The verdicts in `OTHER` are literals, taken from the role gate before this PR, with the real
// `.claude/gates.json` and `sandbox.excludedCommands`. This file is the successor of `role-gate-both-names`.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { realNetworkForms } from './network-forms-kit.ts';
import { ROLES, type Role } from './role-gate-attack-corpus.ts';

const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const NETWORK_FORMS = realNetworkForms();

function judge(command: string, role: Role): { deny: string[]; ask: string[] } {
  return decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === '' ? {} : { agent_type: role }) },
    {
      root: '/repo',
      cwd: '/repo',
      config,
      read: () => null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
      worktrees: () => ['/repo'],
      networkForms: [...NETWORK_FORMS],
      // The most that the anchor check can give, so that no old name is refused only because the anchor is missing.
      kitTrusted: true,
    },
  );
}

interface Program {
  /** What the message names: the old name or flag as it stands in the command. */
  readonly name: string;
  readonly command: string;
}

/** A `pnpm` script under its old name, in every way of starting it. */
const scriptRows = (name: string, args: string): Program[] =>
  [
    `pnpm ${name} ${args}`,
    `pnpm run ${name} ${args}`,
    `pnpm -s ${name} ${args}`,
    `pnpm --silent run ${name} ${args}`,
    `pnpm -C /repo run ${name} ${args}`,
  ].map((command) => ({ name, command: command.trim() }));

/** A script file under its old name, by relative and absolute path. */
const fileRows = (name: string, file: string, args: string): Program[] =>
  [`node ${file} ${args}`, `node ./${file} ${args}`, `node /repo/${file} ${args}`].map((command) => ({
    name,
    command: command.trim(),
  }));

const WRAPPERS: readonly (readonly [string, (base: string) => string])[] = [
  ['behind env', (b) => `env ${b}`],
  ['behind a variable', (b) => `X=1 ${b}`],
  ['inside bash -c', (b) => `bash -c '${b}'`],
  ['inside sh -c', (b) => `sh -c "${b}"`],
  ['as second command', (b) => `true && ${b}`],
  ['after a semicolon', (b) => `ls; ${b}`],
  ['with a command behind it', (b) => `${b} | cat`],
];

const BASES: readonly Program[] = [
  ...scriptRows('issue:leerpunt', 'create title.txt body.txt'),
  ...scriptRows('meting', '--json'),
  ...scriptRows('leespad', '--json'),
  ...fileRows('issue-leerpunt', 'scripts/kit/issue-leerpunt.mjs', 'create title.txt body.txt'),
  ...fileRows('feiten', 'scripts/kit/feiten.mjs', 'gates'),
  ...fileRows('feiten', 'scripts/kit/feiten.mjs', '--json'),
  ...fileRows('werkstraat', 'rails/hooks/werkstraat.mjs', 'subagent-stop'),
  ...fileRows('werkstraat', 'rails/hooks/werkstraat.mjs', 'session-start'),
  ...fileRows('werkstraat', '.claude/hooks/werkstraat.mjs', 'subagent-stop'),
];

// The old flags that the gate knew, on the old and on the new name of the program.
const FLAGS: readonly Program[] = [
  { name: '--alle', command: 'node scripts/kit/facts.mjs --alle' },
  { name: '--alle', command: 'node /repo/scripts/kit/facts.mjs --alle' },
  { name: '--basis', command: 'pnpm reading-path --basis main' },
  { name: '--basis', command: 'pnpm reading-path --basis=main' },
  { name: '--basis', command: 'pnpm run reading-path --basis main' },
  { name: '--sessie', command: 'pnpm metrics --sessie abc' },
  { name: '--sessie', command: 'pnpm metrics --sessie=abc' },
  { name: '--pr-tabel', command: 'pnpm metrics --pr-tabel' },
  { name: '--pr-tabel', command: 'node scripts/kit/metrics.mjs --pr-tabel' },
  { name: '--sta-wijzigingen-toe', command: 'scripts/runner.sh db --sta-wijzigingen-toe' },
  { name: '--sta-wijzigingen-toe', command: 'bash scripts/runner.sh db --sta-wijzigingen-toe' },
];

const PROGRAMS: readonly Program[] = [
  ...BASES,
  ...BASES.filter(({ command }) => /^(?:pnpm |node (?:scripts|rails))/.test(command)).flatMap(({ name, command }) =>
    WRAPPERS.map(([, wrap]) => ({ name, command: wrap(command) })),
  ),
  ...FLAGS,
];

// One character per role of `ROLES` (main session, architect, developer, tester, reviewer, general-purpose), as the
// gate judged the row before this PR: d refused, a asks, - passes.
const OTHER: readonly (readonly [string, string])[] = [
  ['----dd', 'cat scripts/kit/feiten.mjs'],
  ['----dd', 'cat scripts/kit/issue-leerpunt.mjs'],
  ['----dd', 'cat rails/hooks/werkstraat.mjs'],
  ['----dd', 'head -n 5 .claude/hooks/werkstraat.mjs'],
  ['----dd', 'grep -n subagent rails/hooks/werkstraat.mjs'],
  ['----dd', 'grep -n issue:leerpunt package.json'],
  ['----dd', 'grep -n meting package.json'],
  ['----dd', 'grep -n -e --sessie scripts/kit/metrics.mjs'],
  ['------', 'ls scripts/kit/issue-leerpunt.mjs'],
  ['------', 'git log --oneline -- scripts/kit/feiten.mjs'],
  ['------', 'git show HEAD:scripts/kit/feiten.mjs'],
  ['------', 'git diff HEAD -- rails/hooks/werkstraat.mjs'],
  ['------', 'git grep -n -F -e leespad -- package.json'],
  ['dddddd', 'tee scripts/kit/issue-leerpunt.mjs'],
  ['addddd', 'rm scripts/kit/feiten.mjs'],
  ['addddd', 'sed -i s/a/b/ rails/hooks/werkstraat.mjs'],
  // An old subcommand is judged as an unknown word.
  ['------', 'node scripts/kit/facts.mjs pad package.json'],
  ['------', 'node scripts/kit/facts.mjs hoofdstuk 3'],
  ['------', 'node scripts/kit/facts.mjs migraties'],
  ['----dd', 'node scripts/kit/sync.mjs volg'],
  ['----dd', 'node scripts/kit/new-app.mjs koppel'],
  ['----dd', 'scripts/runner.sh gen-volgorde'],
  ['dddddd', 'node rails/hooks/werk?traat.mjs subagent-stop'],
];

const READS = /^(?:cat|head|grep|ls|git (?:log|show|diff|grep)) /;
const STRENGTH: Readonly<Record<string, number>> = { '-': 0, a: 1, d: 2 };
const WAY_OUT = 'is a name from before the English names; bring main into this branch and use the name in package.json';

const escaped = (text: string): string => text.replaceAll(/[$()*+.?[\\\]^{|}]/g, '\\$&');

describe('english-conversion-contract/AC-5: the frozen commands', () => {
  test('english-conversion-contract/AC-5: the lists are complete and every old name and flag has a row', () => {
    expect(BASES).toHaveLength(33);
    expect(PROGRAMS).toHaveLength(184);
    expect(OTHER).toHaveLength(23);
    expect([...new Set(PROGRAMS.map((row) => row.name))].toSorted()).toStrictEqual(
      [
        '--alle',
        '--basis',
        '--pr-tabel',
        '--sessie',
        '--sta-wijzigingen-toe',
        'feiten',
        'issue-leerpunt',
        'issue:leerpunt',
        'leespad',
        'meting',
        'werkstraat',
      ].toSorted(),
    );
    for (const { name, command } of PROGRAMS) expect(command).toContain(name);
  });
});

describe('english-conversion-contract/AC-5: a program under an old name, or with an old flag, is refused', () => {
  test.each(PROGRAMS)('english-conversion-contract/AC-5: refused with the way out: $command', ({ name, command }) => {
    const message = new RegExp(`^[^\\n]*${escaped(name)}[^\\n]* ${WAY_OUT}`);
    const without = ROLES.filter((role) => !judge(command, role).deny.some((line) => message.test(line)));
    expect(without, `roles without the retired-name refusal of ${name} in: ${command}`).toStrictEqual([]);
  });
});

describe('english-conversion-contract/AC-5: no other row gets a milder verdict, and reading stays as it was', () => {
  test.each(OTHER)('english-conversion-contract/AC-5: before %s: %s', (before, command) => {
    const milder = ROLES.flatMap((role, index) => {
      const decision = judge(command, role);
      const now = decision.deny.length > 0 ? 'd' : decision.ask.length > 0 ? 'a' : '-';
      const old = before.charAt(index);
      // D3: reading a file with an old name stays as it was, so there a stricter verdict is a difference too.
      return (READS.test(command) ? now === old : (STRENGTH[now] ?? 0) >= (STRENGTH[old] ?? 2))
        ? []
        : [`${role || 'main session'}: ${command}: ${now}, before ${old}`];
    });
    expect(milder).toStrictEqual([]);
  });
});
