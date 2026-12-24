// Spec docs/template/specs/external-plugins.md: one list of the plugins from others, and settings that agree with it.
// Pure functions fed with made-up samples first, then the real files.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

const ROOT = path.resolve(import.meta.dirname, '../..');
const DOC = 'docs/ENVIRONMENT.md';
const PAGE = '.claude/skills/deliver/pull-request.md';
const HEADING = '## Plugins from others';
const ANCHOR = 'plugins-from-others';
const STATUSES = ['stays', 'off', 'not taken'];

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

const Settings = z.object({
  env: z.record(z.string(), z.string()).optional(),
  enabledPlugins: z.record(z.string(), z.boolean()),
});
const settings = (): z.infer<typeof Settings> => Settings.parse(JSON.parse(read('.claude/settings.json')));

type Row = { name: string; status: string; why: string };

/** The rows of the one table under the heading, and what is wrong with the table or a row. */
function parseList(text: string): { rows: Row[]; problems: string[] } {
  const lines = text.split('\n').map((line) => line.trim());
  const start = lines.indexOf(HEADING);
  if (start === -1) return { rows: [], problems: [`missing heading: ${HEADING}`] };
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^##? /.test(line));
  const section = end === -1 ? rest : rest.slice(0, end);
  const starts = section.filter((line, i) => line.startsWith('|') && !section[i - 1]?.startsWith('|'));
  if (starts.length !== 1) return { rows: [], problems: [`expected one table, found ${String(starts.length)}`] };
  const [header = [], separator = [], ...body] = section
    .filter((line) => line.startsWith('|'))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
  if (header.join(',') !== 'Plugin,Status,Why') return { rows: [], problems: [`wrong header: ${header.join(',')}`] };
  if (!separator.every((cell) => /^-+$/.test(cell))) return { rows: [], problems: ['no separator line'] };
  const rows = body.map(([name = '', status = '', why = '']) => ({ name: name.replace(/^`(.*)`$/, '$1'), status, why }));
  const problems = rows.length === 0 ? ['the table has no rows'] : [];
  for (const [index, { name, status, why }] of rows.entries()) {
    if (name === '') problems.push(`row ${String(index + 1)}: no name`);
    if (!STATUSES.includes(status)) problems.push(`${name}: unknown status "${status}"`);
    if (why === '') problems.push(`${name}: no reason`);
    if (rows.findIndex((row) => row.name === name) !== index) problems.push(`${name}: occurs twice`);
  }
  return { rows, problems };
}

/** Every difference between the `off` rows and the plugin keys, by name. */
function compare(rows: readonly Row[], enabled: Record<string, boolean>): string[] {
  const off = rows.filter((row) => row.status === 'off').map((row) => `${row.name}@synced`);
  return [
    ...off.filter((key) => enabled[key] !== false).map((key) => `off without a false key: ${key}`),
    ...Object.entries(enabled)
      .filter(([key, value]) => value || !off.includes(key))
      .map(([key, value]) => `key without an off row: ${key} (${String(value)})`),
  ];
}

/** Whether a link in the page, resolved from the page's folder, leads to the list. */
function linksToList(page: string, pagePath: string): boolean {
  return [...page.matchAll(/\]\(([^)\s]+)\)/g)].some(([, target = '']) => {
    const [file = '', anchor] = target.split('#');
    return anchor === ANCHOR && path.posix.join(path.posix.dirname(pagePath), file) === DOC;
  });
}

const STAYS = ['adhd-ste100-eli5', 'claude-security', 'context7'];

const table = (...rows: string[]): string =>
  ['# Doc', HEADING, '', '| Plugin | Status | Why |', '|---|---|---|', ...rows, '', '## Next'].join('\n');

const GOOD = ['| `alpha` | stays | used |', '| `beta` | off | load |', '| Gamma Kit | not taken | licence |'];

describe('plugins from others', () => {
  test('external-plugins/AC-1: a made-up table with an unknown status, an empty reason or a double name fails', () => {
    expect(parseList(table(...GOOD)).problems).toEqual([]);
    expect(parseList(table(...GOOD)).rows.map((row) => row.name)).toEqual(['alpha', 'beta', 'Gamma Kit']);
    expect(parseList(table('| `alpha` | maybe | used |')).problems).toEqual(['alpha: unknown status "maybe"']);
    expect(parseList(table('| `alpha` | off |  |')).problems).toEqual(['alpha: no reason']);
    expect(parseList(table('|  | off | load |')).problems).toEqual(['row 1: no name']);
    expect(parseList(table('| `alpha` | off | load |', '| alpha | stays | used |')).problems).toEqual(['alpha: occurs twice']);
  });

  test('external-plugins/AC-1: a made-up page without the heading, header or separator line, or with two tables, fails', () => {
    const good = table(...GOOD);
    expect(parseList(good.replace(HEADING, '## Other')).problems).toEqual([`missing heading: ${HEADING}`]);
    expect(parseList(good.replace('| Why |', '| Reason |')).problems).toEqual(['wrong header: Plugin,Status,Reason']);
    expect(parseList(good.replace('|---|---|---|\n', '')).problems).toEqual(['no separator line']);
    expect(parseList(good.replace('\n## Next', '\n| A |\n')).problems).toEqual(['expected one table, found 2']);
  });

  test(`external-plugins/AC-1: every row of the table in ${DOC} has a name, a status and a reason, once, and three stay`, () => {
    const { rows, problems } = parseList(read(DOC));
    expect(problems).toEqual([]);
    const stays = rows.filter((row) => row.status === 'stays').map((row) => row.name);
    expect(stays.toSorted()).toEqual(STAYS);
  });

  test('external-plugins/AC-2: a made-up difference between the table and the keys is reported by name', () => {
    const { rows } = parseList(table(...GOOD));
    expect(compare(rows, { 'beta@synced': false })).toEqual([]);
    expect(compare(rows, {})).toEqual(['off without a false key: beta@synced']);
    expect(compare(rows, { 'beta@synced': false, 'delta@synced': false })).toEqual([
      'key without an off row: delta@synced (false)',
    ]);
    for (const value of [true, false]) {
      expect(compare(rows, { 'beta@synced': false, 'alpha@synced': value })).toEqual([
        `key without an off row: alpha@synced (${String(value)})`,
      ]);
    }
  });

  test('external-plugins/AC-2: the false keys in enabledPlugins are exactly the off rows of the table', () => {
    expect(compare(parseList(read(DOC)).rows, settings().enabledPlugins)).toEqual([]);
  });

  test('external-plugins/AC-3: the settings turn the scan tip of claude-security off', () => {
    expect(settings().env?.['CLAUDE_SECURITY_SCAN_TIP']).toBe('off');
  });

  test('external-plugins/AC-4: a made-up link counts only with the right file and anchor, from the page folder', () => {
    const link = (target: string): boolean => linksToList(`see [it](${target}).`, PAGE);
    expect(link(`../../../${DOC}#${ANCHOR}`)).toBe(true);
    expect(link(`../../${DOC}#${ANCHOR}`)).toBe(false);
    expect(link(`../../../${DOC}`)).toBe(false);
    expect(link(`../../../${DOC}#opzetten`)).toBe(false);
  });

  test(`external-plugins/AC-4: ${PAGE} links to the existing heading of the list`, () => {
    expect(linksToList(read(PAGE), PAGE), `no link to ${DOC}#${ANCHOR}`).toBe(true);
    expect(read(DOC).split('\n')).toContain(HEADING);
  });
});
