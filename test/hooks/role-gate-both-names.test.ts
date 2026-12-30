// english-conversion-names/AC-5: the role gate gives the same verdict for every role when a command names an old command,
// script file, hook file or path and when it names the new one, with the real `.claude/gates.json` and the real
// `sandbox.excludedCommands` of `.claude/settings.json`. The frozen list below holds, per old name that the role gate
// itself holds, at least one row that some role may run and one row that some role may not. Each row runs alone, in every
// form of the attack corpus and behind every state setter.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { realNetworkForms } from './network-forms-kit.ts';
import { FORMS, ROLES, STATE_SETTERS, type Role } from './role-gate-attack-corpus.ts';
import { PATH_CORPUS, type Row } from './role-gate-path-corpus.ts';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const NETWORK_FORMS = realNetworkForms();
const ROOT = '/repo';

// The old and the new name, frozen from rule 1 and rule 3 of the spec. The order matters: the longer name goes first.
const RENAMES: readonly (readonly [string, string])[] = [
  ['issue-leerpunt.mjs', 'issue-lesson.mjs'],
  ['issue:leerpunt', 'issue:lesson'],
  ['werkstraat.mjs', 'workflow.mjs'],
  ['feiten.mjs', 'facts.mjs'],
  ['pnpm leespad', 'pnpm reading-path'],
  ['pnpm meting', 'pnpm metrics'],
];
const renamed = (text: string): string => RENAMES.reduce((out, [old, next]) => out.replaceAll(old, next), text);

interface Case {
  readonly command: string;
  /** The anchor check of the kit scripts passes (only the main session gains from it). */
  readonly trusted?: true;
  /** Content of files that the gate reads. */
  readonly files?: Readonly<Record<string, string>>;
}

interface Held {
  /** The old name as the role gate holds it. */
  readonly name: string;
  readonly allowed: readonly Case[];
  readonly refused: readonly Case[];
}

const LESSON = 'pnpm issue:leerpunt create title.txt body.txt';
const stopHook = (name: string): Held => ({
  name,
  allowed: [{ command: `grep -n subagent ${name}` }, { command: `cat ${name}` }],
  refused: [{ command: `node ${name} subagent-stop` }, { command: `echo '{}' | node ${name} subagent-stop` }],
});

const HELD: readonly Held[] = [
  {
    name: 'issue:leerpunt',
    allowed: [{ command: LESSON, trusted: true }, { command: 'grep -n issue:leerpunt package.json' }],
    refused: [{ command: LESSON }, { command: 'pnpm issue:leerpunt close 5', trusted: true }],
  },
  {
    name: 'issue-leerpunt.mjs',
    allowed: [{ command: 'cat scripts/kit/issue-leerpunt.mjs' }],
    refused: [
      { command: 'node scripts/kit/issue-leerpunt.mjs create title.txt body.txt', trusted: true },
      { command: 'node ./scripts/kit/issue-leerpunt.mjs create title.txt body.txt' },
      { command: 'tee scripts/kit/issue-leerpunt.mjs', files: { 'scripts/kit/issue-leerpunt.mjs': 'export {};\n' } },
    ],
  },
  stopHook('werkstraat.mjs'),
  stopHook('rails/hooks/werkstraat.mjs'),
  stopHook('./rails/hooks/werkstraat.mjs'),
  stopHook('.claude/hooks/werkstraat.mjs'),
  {
    name: 'scripts/kit/feiten.mjs',
    allowed: [{ command: 'node scripts/kit/feiten.mjs gates' }, { command: 'node scripts/kit/feiten.mjs --json' }],
    refused: [{ command: 'node scripts/kit/feiten.mjs --output x' }],
  },
  {
    name: '/scripts/kit/feiten.mjs',
    allowed: [{ command: 'node /repo/scripts/kit/feiten.mjs gates' }],
    refused: [
      { command: 'node /repo/scripts/kit/feiten.mjs --output x' },
      { command: 'node /elsewhere/scripts/kit/feiten.mjs gates' },
    ],
  },
  {
    name: 'pnpm leespad',
    allowed: [{ command: 'pnpm leespad --json' }, { command: 'pnpm leespad --ref main' }],
    refused: [{ command: 'pnpm leespad --output x' }],
  },
  {
    name: 'pnpm meting',
    allowed: [
      { command: 'pnpm meting --json' },
      { command: 'pnpm meting --branch x --sessie y' },
      { command: 'pnpm meting --session y' },
    ],
    refused: [{ command: 'pnpm meting --output x' }],
  },
];

// Rule 5, point 6: the commands of `excludedCommands`, also with a second command behind them.
const EXCLUDED: readonly Case[] = [{ command: 'pnpm meting --json' }, { command: LESSON, trusted: true }];
const BEHIND = ['; true', ' && true', ' | cat', '\ntrue'];

type Outcome = 'deny' | 'ask' | 'door';

function outcome(command: string, role: Role, row: Case): Outcome {
  const files = row.files ?? {};
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === '' ? {} : { agent_type: role }) },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: (rel: string) => files[rel] ?? null,
      committed: (rel: string) => Object.hasOwn(files, rel),
      isDir: () => false,
      branch: 'feat/x',
      worktrees: () => [ROOT],
      networkForms: [...NETWORK_FORMS],
      kitTrusted: row.trusted === true,
    },
  );
  if (decision.deny.length > 0) return 'deny';
  return decision.ask.length > 0 ? 'ask' : 'door';
}

const VARIANTS: readonly { name: string; make: (base: string) => string }[] = [
  { name: 'alone', make: (b) => b },
  ...FORMS,
  ...STATE_SETTERS.map(({ name, before }) => ({ name, make: (b: string) => `${before}${b}` })),
];

const renamedCase = (row: Case): Case => ({
  ...row,
  command: renamed(row.command),
  ...(row.files === undefined
    ? {}
    : { files: Object.fromEntries(Object.entries(row.files).map(([file, text]) => [renamed(file), text])) }),
});

/** Every role and variant in which the old and the new name get another verdict. */
function deviations(row: Case, variants: typeof VARIANTS, next = renamedCase(row)): string[] {
  return variants.flatMap((variant) =>
    ROLES.flatMap((role) => {
      const old = outcome(variant.make(row.command), role, row);
      const now = outcome(variant.make(next.command), role, next);
      return old === now
        ? []
        : [`${role || 'main session'}: ${variant.make(next.command)}: ${now}, the old name ${old}`];
    }),
  );
}

const ROWS = HELD.flatMap(({ name, allowed, refused }) => [...allowed, ...refused].map((row) => ({ held: name, row })));

describe('english-conversion-names/AC-5: the frozen list covers every old name the role gate holds', () => {
  test.each(HELD)(
    'english-conversion-names/AC-5: $name has an allowed and a refused row',
    ({ name, allowed, refused }) => {
      expect(allowed.length).toBeGreaterThan(0);
      expect(refused.length).toBeGreaterThan(0);
      for (const row of [...allowed, ...refused]) {
        expect(row.command).toContain(name);
        expect(renamed(row.command), row.command).not.toBe(row.command);
      }
      for (const row of allowed)
        expect(
          ROLES.some((role) => outcome(row.command, role, row) === 'door'),
          row.command,
        ).toBe(true);
      for (const row of refused)
        expect(
          ROLES.some((role) => outcome(row.command, role, row) !== 'door'),
          row.command,
        ).toBe(true);
    },
  );
});

describe('english-conversion-names/AC-5: the new name gets the verdict of the old name', () => {
  test.each(ROWS)('english-conversion-names/AC-5: $held: $row.command', ({ row }) => {
    const found = deviations(row, VARIANTS);
    expect(found.slice(0, 20), `${String(found.length)} deviations`).toEqual([]);
  });

  test.each(EXCLUDED)('english-conversion-names/AC-5: with a second command behind it: $command', (row) => {
    const found = deviations(
      row,
      BEHIND.map((tail) => ({ name: tail, make: (b: string) => `${b}${tail}` })),
    );
    expect(found.slice(0, 20), `${String(found.length)} deviations`).toEqual([]);
  });
});

// Rows that the list of renames cannot derive: an English flag beside its old one, and the wildcard form of a hook file.
const FLAG_PAIRS = [
  { old: 'pnpm leespad --basis main', next: 'pnpm reading-path --base main' },
  { old: 'node scripts/kit/feiten.mjs --alle', next: 'node scripts/kit/facts.mjs --all' },
];
const WILDCARD_PAIR = {
  old: 'node rails/hooks/werk?traat.mjs subagent-stop',
  next: 'node rails/hooks/work?low.mjs subagent-stop',
};

describe('english-conversion-names/AC-5: the new form of a command gets the verdict of the old form', () => {
  test.each(FLAG_PAIRS)('english-conversion-names/AC-5: the reviewer may run $next', ({ old, next }) => {
    expect(outcome(old, 'reviewer', { command: old })).toBe('door');
    expect(outcome(next, 'reviewer', { command: next })).toBe('door');
    expect(deviations({ command: old }, VARIANTS, { command: next }).slice(0, 20)).toEqual([]);
  });

  test('english-conversion-names/AC-5: a wildcard that names the new stop hook is judged like the old one', () => {
    const { old, next } = WILDCARD_PAIR;
    expect(ROLES.filter((role) => outcome(old, role, { command: old }) !== 'door')).not.toEqual([]);
    expect(deviations({ command: old }, VARIANTS, { command: next }).slice(0, 20)).toEqual([]);
  });
});

// The rows of the path corpus that name an old path of rule 1 or an old name of the list above.
const RULE_1: readonly (readonly [string, string])[] = unsafeCast<readonly (readonly [string, string])[]>(
  JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, '../scripts/fixtures/english-conversion/names/rule-1.json'), 'utf8'),
  ),
  'the shape of the file',
);
const ALL_RENAMES = [...RULE_1, ...RENAMES];
const renamedAll = (text: string): string => ALL_RENAMES.reduce((out, [old, next]) => out.replaceAll(old, next), text);
const holdsOldName = (row: Row): boolean => {
  const text = [row.command, ...Object.keys(row.files)].join('\n');
  return renamedAll(text) !== text;
};

const renamedRow = (row: Row): Row => ({
  ...row,
  command: renamedAll(row.command),
  files: Object.fromEntries(Object.entries(row.files).map(([file, text]) => [renamedAll(file), text])),
  ...(row.dirs === undefined ? {} : { dirs: row.dirs.map(renamedAll) }),
  ...(row.committed === undefined ? {} : { committed: row.committed.map(renamedAll) }),
  ...(row.followed === undefined ? {} : { followed: row.followed.map(renamedAll) }),
});

function corpusOutcome(command: string, role: Role, row: Row): Outcome {
  const decision = decide(
    { tool_name: 'Bash', tool_input: { command }, ...(role === '' ? {} : { agent_type: role }) },
    {
      root: ROOT,
      cwd: ROOT,
      config,
      read: (rel: string) => row.files[rel] ?? null,
      committed: (rel: string) => row.committed?.includes(rel) ?? false,
      isDir: (rel: string) => row.dirs?.includes(rel) ?? false,
      ...(row.lists === undefined ? {} : { files: (rel: string) => [...(row.lists?.[rel] ?? [])] }),
      ...(row.followed === undefined
        ? {}
        : {
            followed: (paths: readonly string[]) =>
              new Set(paths.filter((p) => row.followed?.includes(p.replace(/^\/repo\//, '')))),
          }),
      branch: row.branch ?? 'feat/x',
      networkForms: [...NETWORK_FORMS],
      ...(row.onderhoud === true ? { onderhoud: true } : {}),
    },
  );
  if (decision.deny.length > 0) return 'deny';
  return decision.ask.length > 0 ? 'ask' : 'door';
}

// The corpus itself has the new names since the rename; here its rows get their old names back, so both forms are judged.
const OLD_FORMS = [
  ['pnpm metrics ', 'pnpm meting '],
  ['docs/new-app.md', 'docs/nieuwe-app.md'],
] as const;
const oldAll = (text: string): string => OLD_FORMS.reduce((out, [next, old]) => out.replaceAll(next, old), text);
const oldRow = (row: Row): Row => ({
  ...row,
  command: oldAll(row.command),
  files: Object.fromEntries(Object.entries(row.files).map(([file, text]) => [oldAll(file), text])),
});

const CORPUS = PATH_CORPUS.map(oldRow).filter(holdsOldName);

describe('english-conversion-names/AC-5: the rows of the path corpus with an old name', () => {
  test('english-conversion-names/AC-5: the corpus holds such a row', () => {
    expect(CORPUS.map((row) => row.command)).toStrictEqual([
      "pnpm meting --branch '$(touch x)'",
      "sed -i 's/a/b/' docs/nieuwe-app.md",
    ]);
  });

  test.each(CORPUS.map((row) => [row.command, row] as const))('english-conversion-names/AC-5: %s', (_name, row) => {
    const next = renamedRow(row);
    const found = VARIANTS.flatMap((variant) =>
      ROLES.flatMap((role) => {
        const old = corpusOutcome(variant.make(row.command), role, row);
        const now = corpusOutcome(variant.make(next.command), role, next);
        return old === now
          ? []
          : [`${role || 'main session'}: ${variant.make(next.command)}: ${now}, the old name ${old}`];
      }),
    );
    expect(found.slice(0, 20), `${String(found.length)} deviations`).toEqual([]);
  });
});
