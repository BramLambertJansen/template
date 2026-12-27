// Readers of the command tables in a spec of the hard core (spec guard-hard-core/AC-3, guard-package-launchers/AC-7):
// each takes the text of a spec and the headings of the section, and gives one line per command, comparable with a line
// of the list. A table that gives no command throws.
import type {
  AppVerdict,
  Category,
  HardCoreRow,
  KitVerdict,
  OrdinaryRow,
  PerRole,
  Verdict,
} from '../hooks/hard-core-rows.ts';

export const WORKERS = [0, 1, 2] as const;

export function forRole<T extends object>(value: PerRole<T>, index: 0 | 1 | 2): T {
  if (!isTriple(value)) return value;
  return value[index];
}

function isTriple<T>(value: PerRole<T>): value is readonly [T, T, T] {
  return Array.isArray(value);
}

/** The data rows of the first table between `from` and `to`, as cells. */
export function tableRows(text: string, from: string, to: string): string[][] {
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

export function cellAt(cells: readonly string[], index: number): string {
  const cell = cells[index];
  if (cell === undefined) throw new Error(`no cell ${String(index)} in: ${cells.join(' | ')}`);
  return cell;
}

export const codeAt = (cells: readonly string[], index: number): string => codes(cellAt(cells, index))[0] ?? '';

/** A table that gives no command is a fault of the table or of this reader. */
function nonEmpty<T>(rows: readonly T[], table: string): readonly T[] {
  if (rows.length === 0) throw new Error(`the table "${table}" gives no command`);
  return rows;
}

export const CATEGORIES: readonly Category[] = ['secrets', 'main', 'hooks', 'outside', 'unreadable'];

function categoryOf(cell: string): Category {
  const found = CATEGORIES.find((category) => category === codes(cell)[0]);
  if (found === undefined) throw new Error(`no category in: ${cell}`);
  return found;
}

/** One row as one line: what the comparison with the spec compares. */
export function line(row: HardCoreRow): string {
  const roles = (value: PerRole<{ readonly verdict: Verdict; readonly id?: string; readonly nr?: string }>) =>
    WORKERS.map((index) => {
      const one = forRole(value, index);
      return [one.verdict, one.id ?? one.nr ?? ''].join(' ').trim();
    }).join(', ');
  const head = `${row.commando} | on ${row.branch ?? 'feat/x'} | ${row.category}`;
  const inKit = `kit ${roles(row.kit)} | text ${row.text ?? '-'}`;
  return `${head} | ${inKit} | app ${roles(row.app)} | reason ${row.reason ?? '-'}`;
}

/** The table with the columns category, kit id, kit text, app rule and commands. */
export function listTable(text: string, from: string, to: string): readonly string[] {
  const rows = tableRows(text, from, to);
  const lines = rows.flatMap((cells) => {
    const branch = cellAt(cells, 0).includes('on the branch `main`') ? { branch: 'main' } : {};
    return codes(cellAt(cells, 4)).map((commando) =>
      line({
        commando,
        spec: '',
        ...branch,
        category: categoryOf(cellAt(cells, 0)),
        kit: { verdict: 'deny', id: codeAt(cells, 1) },
        text: cellAt(cells, 2),
        app: { verdict: 'deny', nr: cellAt(cells, 3) },
      }),
    );
  });
  return nonEmpty(lines, from.replace(/^#+ /, ''));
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

/** The table with the columns reason, category, kit, kit id, app, app rule and commands. */
export function differenceTable(text: string, from: string, to: string): readonly string[] {
  const rows = tableRows(text, from, to);
  const lines = rows.flatMap((cells) =>
    codes(cellAt(cells, 6)).map((commando) =>
      line({
        commando,
        spec: '',
        category: categoryOf(cellAt(cells, 1)),
        ...differenceVerdicts(cells),
        reason: codeAt(cells, 0),
      }),
    ),
  );
  return nonEmpty(lines, from.replace(/^#+ /, ''));
}

export const ordinaryLine = (row: OrdinaryRow): string =>
  `${row.commando} | kit ${row.kit.join(', ')} | app ${row.app.join(', ')}`;

/** The table with the columns kit, app and commands. */
export function ordinaryTable(text: string, from: string, to: string): readonly string[] {
  const rows = tableRows(text, from, to);
  const lines = rows.flatMap((cells) =>
    codes(cellAt(cells, 2)).map((commando) => {
      const inKit = letters(cellAt(cells, 0), 4).join(', ');
      return `${commando} | kit ${inKit} | app ${letters(cellAt(cells, 1), 4).join(', ')}`;
    }),
  );
  return nonEmpty(lines, from.replace(/^#+ /, ''));
}

/** What is in one list and not in the other, counted: a line that stands twice in one list differs too. */
export function differences(table: readonly string[], list: readonly string[]): string[] {
  const left = [...list];
  const missing = table.flatMap((one) => {
    const found = left.indexOf(one);
    if (found === -1) return [`missing from the list: ${one}`];
    left.splice(found, 1);
    return [];
  });
  return [...missing, ...left.map((one) => `not in the tables: ${one}`)];
}
