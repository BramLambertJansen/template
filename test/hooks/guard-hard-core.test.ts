import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { ruleIdsOf } from '../../rails/hooks/lib/refusal-rules.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';
import { decide as appDecide } from '../../starter/hooks/guard.mjs';
import {
  HARD_CORE,
  KIT_TEXTS,
  ORDINARY,
  REASONS,
  SPECS,
  type AppVerdict,
  type Category,
  type HardCoreRow,
  type KitVerdict,
  type OrdinaryRow,
  type PerRole,
  type Verdict,
} from './hard-core-rows.ts';

// Spec guard-hard-core (docs/template/specs/guard-hard-core.md): one list for the role gate of the kit and the guard of
// an app. Every command here is data for `decide`; nothing is executed. Both guards get a fake environment.

const SPEC_FILE = 'docs/template/specs/guard-hard-core.md';
const ROLES = ['', 'developer', 'tester', 'reviewer'] as const;
type Role = (typeof ROLES)[number];
const WORKERS = [0, 1, 2] as const;
const roleName = (role: Role): string => (role === '' ? 'main session' : role);

// ---------- the two guards ----------

const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));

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

interface Call {
  readonly command: string;
  readonly role: Role;
  readonly branch?: string | undefined;
}

/** The kit without network forms: a row has to hold by a rule of the hard core, not by a sandbox setting. */
function kit({ command, role, branch = 'feat/x' }: Call): Found {
  const found = decide(payload(command, role), {
    root: '/repo',
    cwd: '/repo',
    branch,
    config,
    read: () => null,
    committed: () => false,
    isDir: (rel: string) => rel === 'src',
    files: () => [],
    netwerkvormen: [],
    mergeTrusted: true,
    kitTrusted: true,
  });
  const reasons = [...found.deny, ...found.ask];
  return { verdict: verdictOf(found.deny, found.ask), deny: found.deny, reasons, ids: ruleIdsOf(found) };
}

function app({ command, role, branch = 'feat/x' }: Call): Found {
  const found = appDecide(payload(command, role), {
    root: '/repo',
    cwd: '/repo',
    tmp: '/tmp/t',
    migrations: () => ['db/migrations/20260101000000_init.sql'],
    branch: () => branch,
  });
  const reasons = [...found.deny, ...found.ask];
  return { verdict: verdictOf(found.deny, found.ask), deny: found.deny, reasons, ids: [] };
}

// ---------- AC-1: every row in both guards ----------

function forRole<T extends object>(value: PerRole<T>, index: 0 | 1 | 2): T {
  if (!isTriple(value)) return value;
  return value[index];
}

function isTriple<T>(value: PerRole<T>): value is readonly [T, T, T] {
  return Array.isArray(value);
}

const hasNumber = (reasons: readonly string[], nr: string): boolean =>
  nr.split(', ').some((one) => reasons.some((reason) => new RegExp(`${one}(?!\\d)`).test(reason)));

function kitFaults(row: HardCoreRow): string[] {
  const piece = row.text === undefined ? undefined : KIT_TEXTS[row.text];
  return WORKERS.flatMap((index) => {
    const role = ROLES[index];
    const expected: KitVerdict = forRole(row.kit, index);
    const found = kit({ command: row.commando, role, branch: row.branch });
    const at = `${row.commando} | kit | ${roleName(role)}`;
    const faults: string[] = [];
    if (found.verdict !== expected.verdict) faults.push(`${at}: ${found.verdict}, expected ${expected.verdict}`);
    if (expected.id !== undefined && !found.ids.some((id) => id === expected.id))
      faults.push(`${at}: no refusal id ${expected.id}`);
    if (piece !== undefined && !found.deny.some((reason) => reason.includes(piece)))
      faults.push(`${at}: no text ${String(row.text)}`);
    return faults;
  });
}

function appFaults(row: HardCoreRow): string[] {
  return WORKERS.flatMap((index) => {
    const role = ROLES[index];
    const expected: AppVerdict = forRole(row.app, index);
    const found = app({ command: row.commando, role, branch: row.branch });
    const at = `${row.commando} | app | ${roleName(role)}`;
    const faults: string[] = [];
    if (found.verdict !== expected.verdict) faults.push(`${at}: ${found.verdict}, expected ${expected.verdict}`);
    if (expected.nr !== undefined && !hasNumber(found.reasons, expected.nr))
      faults.push(`${at}: no rule number ${expected.nr}`);
    return faults;
  });
}

const label = (row: { readonly commando: string; readonly branch?: string }): string =>
  row.branch === undefined ? row.commando : `${row.commando} (on ${row.branch})`;

const NAMED_ROWS = HARD_CORE.map((row) => [label(row), row] as const);

describe('guard-hard-core/AC-1: each row gives in each guard exactly its verdict', () => {
  test.each(NAMED_ROWS)('guard-hard-core/AC-1: kit: %s', (_name, row) => {
    expect(kitFaults(row)).toStrictEqual([]);
  });

  test.each(NAMED_ROWS)('guard-hard-core/AC-1: app: %s', (_name, row) => {
    expect(appFaults(row)).toStrictEqual([]);
  });
});

// ---------- AC-2: reasons and texts ----------

type Table = Readonly<Record<string, string>>;

const allDeny = (row: HardCoreRow): boolean =>
  WORKERS.every((index) => forRole(row.kit, index).verdict === 'deny' && forRole(row.app, index).verdict === 'deny');

function rowFaults(row: HardCoreRow, reasons: Table, texts: Table): string[] {
  const at = row.commando;
  if (!allDeny(row)) {
    if (row.reason === undefined) return [`${at}: a difference without a reason`];
    return Object.hasOwn(reasons, row.reason) ? [] : [`${at}: unknown reason ${row.reason}`];
  }
  if (row.reason !== undefined) return [`${at}: a reason without a difference`];
  if (row.text === undefined) return [`${at}: no text`];
  return Object.hasOwn(texts, row.text) ? [] : [`${at}: unknown text ${row.text}`];
}

function tableFaults(name: string, table: Table, used: readonly (string | undefined)[]): string[] {
  return Object.entries(table).flatMap(([key, value]) => [
    ...(used.includes(key) ? [] : [`${name} ${key}: not used`]),
    ...(value.trim() === '' ? [`${name} ${key}: empty`] : []),
  ]);
}

function listFaults(rows: readonly HardCoreRow[], reasons: Table, texts: Table): string[] {
  const usedReasons = rows.map((row) => row.reason);
  const usedTexts = rows.map((row) => row.text);
  return [
    ...rows.flatMap((row) => rowFaults(row, reasons, texts)),
    ...tableFaults('reason', reasons, usedReasons),
    ...tableFaults('text', texts, usedTexts),
  ];
}

const same: HardCoreRow = {
  commando: 'a',
  spec: 'guard-hard-core',
  category: 'main',
  kit: { verdict: 'deny', id: 'git-command' },
  text: 'T',
  app: { verdict: 'deny', nr: '#7' },
};
const differing: HardCoreRow = {
  commando: 'b',
  spec: 'guard-hard-core',
  category: 'main',
  kit: { verdict: 'allow' },
  app: { verdict: 'deny', nr: '#7' },
  reason: 'r',
};
const oneRole: HardCoreRow = {
  ...same,
  commando: 'c',
  app: [{ verdict: 'deny' }, { verdict: 'ask' }, { verdict: 'deny' }],
};

describe('guard-hard-core/AC-2: a difference has its reason', () => {
  test('guard-hard-core/AC-2: the list has no fault', () => {
    expect(listFaults(HARD_CORE, REASONS, KIT_TEXTS)).toStrictEqual([]);
  });

  test('guard-hard-core/AC-2: a list with a row of each kind has no fault', () => {
    expect(listFaults([same, differing], { r: 'why' }, { T: 'text' })).toStrictEqual([]);
  });

  test.each([
    { name: 'a difference without a reason', row: oneRole, fault: 'c: a difference without a reason' },
    { name: 'an unknown reason', row: { ...differing, reason: 'z' }, fault: 'b: unknown reason z' },
    { name: 'a reason without a difference', row: { ...same, reason: 'r' }, fault: 'a: a reason without a difference' },
    { name: 'an unknown text', row: { ...same, text: 'Z' }, fault: 'a: unknown text Z' },
  ])('guard-hard-core/AC-2: $name is a fault', ({ row, fault }) => {
    expect(listFaults([same, differing, row], { r: 'why' }, { T: 'text' })).toStrictEqual([fault]);
  });

  test('guard-hard-core/AC-2: a row with only deny and no text is a fault', () => {
    const bare: HardCoreRow = {
      commando: 'a',
      spec: 'guard-hard-core',
      category: 'main',
      kit: same.kit,
      app: same.app,
    };
    expect(listFaults([same, differing, bare], { r: 'why' }, { T: 'text' })).toStrictEqual(['a: no text']);
  });

  test.each([
    { name: 'an empty reason', reasons: { r: ' ' }, texts: { T: 'text' }, fault: 'reason r: empty' },
    { name: 'an empty text', reasons: { r: 'why' }, texts: { T: '' }, fault: 'text T: empty' },
    { name: 'an unused reason', reasons: { r: 'why', s: 'why' }, texts: { T: 't' }, fault: 'reason s: not used' },
    { name: 'a text that no row names', reasons: { r: 'why' }, texts: { T: 't', U: 'u' }, fault: 'text U: not used' },
  ])('guard-hard-core/AC-2: $name is a fault', ({ reasons, texts, fault }) => {
    expect(listFaults([same, differing], reasons, texts)).toStrictEqual([fault]);
  });
});

// ---------- the tables of the spec ----------

const spec = readFileSync(SPEC_FILE, 'utf8');

/** The data rows of the first table between `from` and `to`, as cells. */
function tableRows(text: string, from: string, to: string): string[][] {
  const start = text.indexOf(from);
  const end = text.indexOf(to, start + from.length);
  if (start === -1 || end === -1) throw new Error(`no section from "${from}" to "${to}"`);
  const lines = text.slice(start + from.length, end).split('\n');
  const first = lines.findIndex((line) => line.startsWith('|'));
  const rest = first === -1 ? [] : lines.slice(first);
  const length = rest.findIndex((line) => !line.startsWith('|'));
  return rest.slice(2, length === -1 ? rest.length : length).map((line) =>
    line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );
}

/** The code spans of a cell, also those in double backticks. */
const codes = (cell: string): string[] =>
  [...cell.matchAll(/``\s?(.+?)\s?``|`([^`]+)`/g)].map((match) => match[1] ?? match[2] ?? '');

function cellAt(cells: readonly string[], index: number): string {
  const cell = cells[index];
  if (cell === undefined) throw new Error(`no cell ${String(index)} in: ${cells.join(' | ')}`);
  return cell;
}

const codeAt = (cells: readonly string[], index: number): string => codes(cellAt(cells, index))[0] ?? '';

/** A table that gives no command is a fault of the table or of this reader. */
function nonEmpty<T>(rows: readonly T[], table: string): readonly T[] {
  if (rows.length === 0) throw new Error(`the table "${table}" gives no command`);
  return rows;
}

const CATEGORIES: readonly Category[] = ['secrets', 'main', 'hooks', 'outside', 'unreadable'];

function categoryOf(cell: string): Category {
  const found = CATEGORIES.find((category) => category === codes(cell)[0]);
  if (found === undefined) throw new Error(`no category in: ${cell}`);
  return found;
}

/** One row as one line: what AC-3 compares. */
function line(row: HardCoreRow): string {
  const roles = (value: PerRole<{ readonly verdict: Verdict; readonly id?: string; readonly nr?: string }>) =>
    WORKERS.map((index) => {
      const one = forRole(value, index);
      return [one.verdict, one.id ?? one.nr ?? ''].join(' ').trim();
    }).join(', ');
  const head = `${row.commando} | on ${row.branch ?? 'feat/x'} | ${row.category}`;
  const inKit = `kit ${roles(row.kit)} | text ${row.text ?? '-'}`;
  return `${head} | ${inKit} | app ${roles(row.app)} | reason ${row.reason ?? '-'}`;
}

function listTable(text: string): readonly string[] {
  const rows = tableRows(text, '### The list, by category', '### The differences that stay');
  const lines = rows.flatMap((cells) => {
    const branch = cellAt(cells, 0).includes('on the branch `main`') ? { branch: 'main' } : {};
    return codes(cellAt(cells, 4)).map((commando) =>
      line({
        commando,
        spec: 'guard-hard-core',
        ...branch,
        category: categoryOf(cellAt(cells, 0)),
        kit: { verdict: 'deny', id: codeAt(cells, 1) },
        text: cellAt(cells, 2),
        app: { verdict: 'deny', nr: cellAt(cells, 3) },
      }),
    );
  });
  return nonEmpty(lines, 'The list, by category');
}

const LETTER: Readonly<Record<string, Verdict>> = { A: 'allow', Q: 'ask', D: 'deny' };

function letters(cell: string, count: number): Verdict[] {
  const found = Array.from(codes(cell)[0] ?? '').flatMap((letter) => LETTER[letter] ?? []);
  if (found.length !== count) throw new Error(`not ${String(count)} verdict letters: ${cell}`);
  return found;
}

/** The id goes to the roles with `D` in the kit, the number to the roles with `Q` or `D` in the app. */
function differenceVerdicts(cells: readonly string[]): { kit: PerRole<KitVerdict>; app: PerRole<AppVerdict> } {
  const id = codeAt(cells, 3);
  const nr = cellAt(cells, 5) === 'none' ? undefined : cellAt(cells, 5);
  const kitRoles = letters(cellAt(cells, 2), 3).map((verdict): KitVerdict =>
    verdict === 'deny' ? { verdict, id } : { verdict },
  );
  const appLetters = letters(cellAt(cells, 4), 3);
  // Where the app asks or allows the others, it refuses the tester because its git is limited there: no number then.
  const limited = (index: number): boolean => index === 2 && appLetters[0] !== 'deny';
  const appRoles = appLetters.map((verdict, index): AppVerdict =>
    verdict === 'allow' || nr === undefined || limited(index) ? { verdict } : { verdict, nr },
  );
  const [k0, k1, k2] = kitRoles;
  const [a0, a1, a2] = appRoles;
  if (!k0 || !k1 || !k2 || !a0 || !a1 || !a2) throw new Error(`not three roles: ${cells.join(' | ')}`);
  return { kit: [k0, k1, k2], app: [a0, a1, a2] };
}

function differenceTable(text: string): readonly string[] {
  const rows = tableRows(text, '### The differences that stay', '### What each guard refuses');
  const lines = rows.flatMap((cells) =>
    codes(cellAt(cells, 6)).map((commando) =>
      line({
        commando,
        spec: 'guard-hard-core',
        category: categoryOf(cellAt(cells, 1)),
        ...differenceVerdicts(cells),
        reason: codeAt(cells, 0),
      }),
    ),
  );
  return nonEmpty(lines, 'The differences that stay');
}

const ordinaryLine = (row: OrdinaryRow): string =>
  `${row.commando} | kit ${row.kit.join(', ')} | app ${row.app.join(', ')}`;

function ordinaryTable(text: string): readonly string[] {
  const rows = tableRows(text, '### Ordinary work', '### Decisions');
  const lines = rows.flatMap((cells) =>
    codes(cellAt(cells, 2)).map((commando) => {
      const inKit = letters(cellAt(cells, 0), 4).join(', ');
      return `${commando} | kit ${inKit} | app ${letters(cellAt(cells, 1), 4).join(', ')}`;
    }),
  );
  return nonEmpty(lines, 'Ordinary work');
}

/** What is in one list and not in the other, counted: a line that stands twice in one list differs too. */
function differences(table: readonly string[], list: readonly string[]): string[] {
  const left = [...list];
  const missing = table.flatMap((one) => {
    const found = left.indexOf(one);
    if (found === -1) return [`missing from the list: ${one}`];
    left.splice(found, 1);
    return [];
  });
  return [...missing, ...left.map((one) => `not in the tables: ${one}`)];
}

interface Named {
  readonly commando: string;
  readonly spec: string;
}

function specFaults(rows: readonly Named[], specs: readonly string[], exists: (name: string) => boolean): string[] {
  return [
    ...rows.filter((row) => !specs.includes(row.spec)).map((row) => `${row.commando}: unknown spec ${row.spec}`),
    ...specs.filter((name) => !rows.some((row) => row.spec === name)).map((name) => `${name}: no row`),
    ...specs.filter((name) => !exists(name)).map((name) => `${name}: no file`),
  ];
}

const ofThisSpec = (row: Named): boolean => row.spec === 'guard-hard-core';

describe('guard-hard-core/AC-3: the list is that of the spec', () => {
  test('guard-hard-core/AC-3: HARD_CORE holds exactly the commands of the two tables, each once', () => {
    const table = [...listTable(spec), ...differenceTable(spec)];
    expect(differences(table, HARD_CORE.filter(ofThisSpec).map(line))).toStrictEqual([]);
    expect(new Set(HARD_CORE.map(label)).size).toBe(HARD_CORE.length);
  });

  test('guard-hard-core/AC-3: ORDINARY holds exactly the commands of "Ordinary work", each once', () => {
    expect(differences(ordinaryTable(spec), ORDINARY.filter(ofThisSpec).map(ordinaryLine))).toStrictEqual([]);
    expect(new Set(ORDINARY.map((row) => row.commando)).size).toBe(ORDINARY.length);
  });

  test.each(CATEGORIES)('guard-hard-core/AC-3: the category %s has a row that both guards refuse', (category) => {
    expect(HARD_CORE.some((row) => row.category === category && allDeny(row))).toBe(true);
  });

  test('guard-hard-core/AC-3: a row that is missing, too many or twice is named', () => {
    expect(differences(['a', 'b'], ['a'])).toStrictEqual(['missing from the list: b']);
    expect(differences(['a'], ['a', 'b'])).toStrictEqual(['not in the tables: b']);
    expect(differences(['a'], ['a', 'a'])).toStrictEqual(['not in the tables: a']);
  });

  test.each([
    { name: 'the list', read: listTable, from: '### The list, by category', to: '### The differences that stay' },
    {
      name: 'the differences',
      read: differenceTable,
      from: '### The differences that stay',
      to: '### What each guard refuses',
    },
    { name: 'ordinary work', read: ordinaryTable, from: '### Ordinary work', to: '### Decisions' },
  ])('guard-hard-core/AC-3: a table of $name without a command fails', ({ read, from, to }) => {
    expect(() => read(`${from}\n\n| a | b |\n|---|---|\n\n${to}\n`)).toThrow('gives no command');
  });

  test('guard-hard-core/AC-3: every row names a spec of SPECS, and every name has a row and a file', () => {
    const exists = (name: string): boolean => existsSync(`docs/template/specs/${name}.md`);
    expect(specFaults([...HARD_CORE, ...ORDINARY], SPECS, exists)).toStrictEqual([]);
  });

  test('guard-hard-core/AC-3: an unknown spec, a spec without a row and one without a file are faults', () => {
    const rows = [{ commando: 'a', spec: 'other' }];
    expect(specFaults(rows, ['one'], () => false)).toStrictEqual([
      'a: unknown spec other',
      'one: no row',
      'one: no file',
    ]);
  });
});

// ---------- AC-4 and AC-5: ordinary work ----------

const ORDINARY_ROWS = ORDINARY.map((row) => [row.commando, row] as const);
const GUARDS = { kit, app } as const;

function ordinaryFaults(row: OrdinaryRow, guard: 'kit' | 'app'): string[] {
  return ROLES.flatMap((role, index) => {
    const expected = row[guard][index];
    const found = GUARDS[guard]({ command: row.commando, role }).verdict;
    if (found === expected) return [];
    return [`${row.commando} | ${guard} | ${roleName(role)}: ${found}, expected ${String(expected)}`];
  });
}

describe('guard-hard-core/AC-4: ordinary work in the kit', () => {
  test.each(ORDINARY_ROWS)('guard-hard-core/AC-4: kit: %s', (_name, row) => {
    expect(ordinaryFaults(row, 'kit')).toStrictEqual([]);
  });
});

describe('guard-hard-core/AC-5: ordinary work in the app', () => {
  test.each(ORDINARY_ROWS)('guard-hard-core/AC-5: app: %s', (_name, row) => {
    expect(ordinaryFaults(row, 'app')).toStrictEqual([]);
  });
});

// ---------- AC-6: the texts ----------

const longestPiece = (text: string): string =>
  text
    .split('…')
    .reduce((longest, piece) => (piece.length > longest.length ? piece : longest), '')
    .trim();

const APP_EXAMPLES = tableRows(spec, 'App, for every role:', '### Ordinary work').map(
  (cells) => [codeAt(cells, 1), codeAt(cells, 2)] as const,
);

function appTextFaults(command: string, text: string): string[] {
  return WORKERS.flatMap((index) => {
    const role = ROLES[index];
    const { deny, reasons } = app({ command, role });
    const found = text === '#18' ? deny : reasons;
    const has = text === '#18' ? hasNumber(found, text) : found.some((reason) => reason.includes(text));
    return has ? [] : [`${command} | app | ${roleName(role)}: no "${text}"`];
  });
}

describe('guard-hard-core/AC-6: the texts of the spec', () => {
  test('guard-hard-core/AC-6: KIT_TEXTS holds the texts of the kit table', () => {
    const rows = tableRows(spec, '### What each guard refuses', 'App, for every role:');
    const table = Object.fromEntries(rows.map((cells) => [cellAt(cells, 0), longestPiece(codeAt(cells, 3))]));
    expect(rows).toHaveLength(25);
    expect(KIT_TEXTS).toStrictEqual(table);
  });

  test('guard-hard-core/AC-6: the app table has its eight examples', () => {
    expect(APP_EXAMPLES).toHaveLength(8);
  });

  test.each(APP_EXAMPLES)('guard-hard-core/AC-6: app: %s gives the text of its rule', (command, text) => {
    expect(appTextFaults(command, text)).toStrictEqual([]);
  });

  test('guard-hard-core/AC-6: app: git archive -o ../x HEAD gives #18', () => {
    expect(appTextFaults('git archive -o ../x HEAD', '#18')).toStrictEqual([]);
  });
});

// ---------- AC-8: nothing outside test/ leans on the list ----------

const NAME = 'hard-core-rows';

/** The files that name the list; `test/` and `docs/` may. */
const naming = (files: readonly string[], read: (file: string) => string): string[] =>
  files.filter((file) => !file.startsWith('test/') && !file.startsWith('docs/') && read(file).includes(NAME));

function trackedFiles(): string[] {
  const run = spawnSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`git ls-files failed: ${run.stderr}`);
  return run.stdout.split('\0').filter((file) => file !== '');
}

const readFile = (file: string): string =>
  statSync(path.resolve(file), { throwIfNoEntry: false })?.isFile() ? readFileSync(file, 'utf8') : '';

describe('guard-hard-core/AC-8: no file that an app gets needs the list', () => {
  test('guard-hard-core/AC-8: no tracked file outside test/ and docs/ names it', () => {
    const files = trackedFiles();
    expect(files).toContain('.kit/starter.json');
    expect(naming(files, readFile)).toStrictEqual([]);
  });

  test('guard-hard-core/AC-8: a file that names the list counts, .kit/starter.json too', () => {
    const files = ['.kit/starter.json', 'scripts/a.mjs', 'docs/a.md', 'test/a.ts', 'README.md'];
    const read = (file: string): string => (file === 'README.md' ? 'other' : `x ${NAME}.ts`);
    expect(naming(files, read)).toStrictEqual(['.kit/starter.json', 'scripts/a.mjs']);
  });
});
