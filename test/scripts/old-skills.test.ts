import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, assert, describe, expect, test } from 'vitest';
import { oldSkillsViolations } from '../../scripts/kit/old-rids.mjs';
import { readRenameMap } from '../../scripts/kit/rename-map.mjs';
import { GATES_APP, GATES_TEMPLATE, git } from '../rails/repo-kit.ts';

// Spec deliver/AC-22 to AC-26: a skill that was renamed (a `skill` row of the rename map in state `new-only`) is refused
// under its old name in every tracked file outside the history.
const ROOT = path.resolve(import.meta.dirname, '../..');
const OLD_LINES = path.join(ROOT, 'test/rails/fixtures/deliver/old-lines.txt');

interface Row {
  kind: 'skill';
  old: string;
  new: string;
  state: 'planned' | 'both' | 'new-only';
}
const row = (old: string, next: string, state: Row['state'] = 'new-only'): Row => ({
  kind: 'skill',
  old,
  new: next,
  state,
});
const RENAMED = row('opleveren', 'deliver');

const message = (file: string, line: number, { old, new: next }: Row = RENAMED) =>
  `${file}:${String(line)}: the skill \`${old}\` is now \`${next}\``;

/** Where the history keeps the old name (spec, "The old name is refused"). */
const HISTORY = [
  'docs/template/specs/x.md',
  'docs/plans/x.md',
  'docs/template-changelog.md',
  'docs/template-changelog.d/x.md',
  // CHANGED (roadmap-removed, ADR 0134): the roadmap and its archive are removed and left the list.
  'docs/english-conversion.md',
  'docs/glossary.md',
  'docs/normen-vervallen.md',
  'test/x.test.ts',
];

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A repository with these files tracked, plus gates.json and the rename map. */
function repo(files: Record<string, string>, rows: Row[] = [RENAMED], gates: string | null = GATES_TEMPLATE): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'old-skills-'));
  dirs.push(dir);
  const all = {
    ...(gates === null ? {} : { '.claude/gates.json': gates }),
    '.kit/rename-map.json': `${JSON.stringify({ version: 1, entries: rows }, null, 2)}\n`,
    ...files,
  };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  git(dir, undefined, 'init', '-q');
  git(dir, undefined, 'add', '-A');
  git(dir, undefined, 'commit', '-qm', 'files');
  return dir;
}

/** The sorted messages; a throw (the skeleton) is a failed assertion. */
function messages(root: string): string[] {
  try {
    return oldSkillsViolations(root)
      .map((violation) => violation.message)
      .sort();
  } catch (error) {
    return assert.fail(`oldSkillsViolations threw: ${String(error)}`);
  }
}

/** One hit per line, in each of the four forms. */
const FORMS = [
  'see .claude/skills/opleveren/SKILL.md',
  'run `opleveren` now',
  'type `/opleveren` now',
  String.raw`const a = 'x \`opleveren\` y';`,
  String.raw`const b = 'x \`/opleveren\` y';`,
  'the skill opleveren does it',
  'the skills opleveren and debug',
  'Skill opleveren does it',
  'Skills opleveren and debug',
  "const names = ['opleveren'];",
  '{ "name": "opleveren" }',
];

describe('deliver: the old name of a skill', () => {
  test('deliver/AC-22: each of the four forms is reported with file and line', () => {
    const file = 'docs/operations/x.md';
    const found = messages(repo({ [file]: `${FORMS.join('\n')}\n` }));

    expect(found).toStrictEqual(FORMS.map((_, index) => message(file, index + 1)).sort());
  });

  test('deliver/AC-22: a second row works without a change of code, also in a new folder', () => {
    const second = row('verzenden', 'send');
    const files = { 'brand-new/a.json': '\n["verzenden"]\n', 'src/b.ts': "// 'opleveren'\n" };
    const found = messages(repo(files, [RENAMED, second]));

    expect(found).toStrictEqual([message('brand-new/a.json', 2, second), message('src/b.ts', 1)].sort());
  });

  test('deliver/AC-23: a longer name and the bare word give nothing', () => {
    const lines = [
      '.claude/skills/opleveren-x/SKILL.md',
      '`opleveren-x` and `/opleveren-x`',
      'the skill opleveren-x',
      '\'opleveren-x\' "opleveren-x"',
      'we gaan opleveren',
      'the hit: `opleveren`',
    ];
    const found = messages(repo({ 'docs/x.md': `${lines.join('\n')}\n` }));

    expect(found).toStrictEqual([message('docs/x.md', 6)]);
  });

  test('deliver/AC-23: a row in state planned or both gives nothing', () => {
    const rows = [row('gepland', 'planned', 'planned'), row('beide', 'two', 'both'), RENAMED];
    const found = messages(repo({ 'docs/x.md': 'skill `gepland`\nskill `beide`\nskill `opleveren`\n' }, rows));

    expect(found).toStrictEqual([message('docs/x.md', 3)]);
  });

  test('deliver/AC-23: every place of the history gives nothing', () => {
    const files = Object.fromEntries([...HISTORY, 'docs/control.md'].map((file) => [file, 'the skill `opleveren`\n']));

    expect(messages(repo(files))).toStrictEqual([message('docs/control.md', 1)]);
  });

  test('deliver/AC-24: outside the template a hit gives nothing', () => {
    const files = { 'docs/x.md': 'the skill `opleveren`\n' };

    expect(messages(repo(files))).toStrictEqual([message('docs/x.md', 1)]);
    expect(messages(repo(files, [RENAMED], GATES_APP))).toStrictEqual([]);
    expect(messages(repo(files, [RENAMED], null))).toStrictEqual([]);
  });

  test('deliver/AC-25: each of the 17 lines as it stood at 3a04186e is reported', () => {
    const lines = [...readFileSync(OLD_LINES, 'utf8').matchAll(/^3a04186e:([^:]+):(\d+):(.*)$/gm)].map(
      ([, file = '', line = '', text = '']) => ({ file, line: Number(line), text }),
    );
    const files: Record<string, string[]> = {};
    for (const { file, line, text } of lines) {
      const content = (files[file] ??= []);
      while (content.length < line) content.push('');
      content[line - 1] = text;
    }
    const found = messages(
      repo(Object.fromEntries(Object.entries(files).map(([file, content]) => [file, `${content.join('\n')}\n`]))),
    );

    expect(lines).toHaveLength(17);
    expect([...new Set(found)]).toStrictEqual(lines.map(({ file, line }) => message(file, line)).sort());
  });

  test('deliver/AC-26: the real repository has the row and no old name', () => {
    const map = readRenameMap(ROOT);

    expect('entries' in map ? map.entries : []).toContainEqual(RENAMED);
    expect(messages(ROOT)).toStrictEqual([]);
  });
});
