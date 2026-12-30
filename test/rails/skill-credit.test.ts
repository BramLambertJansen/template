import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, assert, describe, expect, test } from 'vitest';
import { pathLevel } from '../../rails/hooks/lib/path-table.mjs';
import * as checkDocs from '../../scripts/kit/check-docs.mjs';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { GIT_ENV } from '../support/git-env.ts';
import { expectNegativeTable } from '../support/negative-table';

// Spec skill-size-credit/AC-4 to AC-8, AC-11 and AC-12 (docs/template/specs/skill-size-credit.md): the credit of a skill.
// The rule is `creditViolations(files, read)` of check-docs.mjs; every table starts from one good set of files.
const ROOT = path.join(import.meta.dirname, '../..');
const SOURCES = 'plugins/sources.json';
const NOTICES = 'plugins/THIRD-PARTY-NOTICES.md';
const INTAKE = '.claude/skills/intake/SKILL.md';
const STARTER_INTAKE = 'starter/.claude/skills/intake/SKILL.md';
const FORMS = 'starter/.claude/skills/forms/SKILL.md';
const PLAIN = '.claude/skills/plain/SKILL.md';
const COMMIT = '6e83db0481765b6afbe7e855fd4d9e2281c8fd9e';
const MIT_PHRASE = 'Permission is hereby granted, free of charge';

type Files = Record<string, string>;
type Source = Record<string, unknown>;

const useOf = (use: string, paths: string[] = ['skills/a']) => ({ use, paths });
const SUPERMATT: Source = {
  id: 'supermatt',
  repository: 'https://github.com/example/one',
  version: '0.22.0',
  commit: COMMIT,
  licence: 'MIT',
  copyright: ['Copyright (c) 2026 Ada', 'Copyright (c) 2026 Bo'],
  skills: { intake: useOf('pattern') },
};
const POCOCK: Source = {
  id: 'mattpocock-skills',
  repository: 'https://github.com/example/two',
  commit: COMMIT,
  licence: 'MIT',
  copyright: ['Copyright (c) 2026 Cy'],
  skills: { intake: useOf('text') },
};
// The same repository as supermatt under a second id.
const DESIGN: Source = {
  id: 'design',
  repository: 'https://github.com/example/one',
  commit: COMMIT,
  licence: 'Apache-2.0',
  copyright: [],
  skills: { forms: useOf('pattern') },
};
const ENTRIES = [SUPERMATT, POCOCK, DESIGN];

const json = (sources: Source[]) => JSON.stringify({ sources });
const block = (id: string, lines: string[]) => `## ${id}\n\nAbout ${id}.\n\n\`\`\`text\n${lines.join('\n')}\n\`\`\`\n`;
const SUPERMATT_LINES = [
  'MIT License',
  'Copyright (c) 2026 Ada',
  'Copyright (c) 2026 Bo',
  `${MIT_PHRASE}, to any person`,
];
const POCOCK_LINES = ['MIT License', 'Copyright (c) 2026 Cy', `${MIT_PHRASE}, to any person`];
const DESIGN_LINES = ['Apache License', 'Version 2.0'];
const BLOCKS = [
  block('supermatt', SUPERMATT_LINES),
  block('mattpocock-skills', POCOCK_LINES),
  block('design', DESIGN_LINES),
];
const notices = (blocks: string[]) => `# Third-party notices\n\nThe sources of the skills.\n\n${blocks.join('\n')}`;

const skillText = (section?: string) =>
  `---\nname: x\n---\n\n# X\n\nText.\n${section === undefined ? '' : `\n## Sources\n\n${section}\n`}`;
const credit = (ids: string) => `${ids}. Licences: \`${NOTICES}\`.`;
const BOTH = '`supermatt`, `mattpocock-skills`';

const GOOD: Files = {
  [INTAKE]: skillText(credit(BOTH)),
  [STARTER_INTAKE]: skillText(credit('`supermatt`')),
  [FORMS]: skillText(credit('`design`')),
  [PLAIN]: skillText(),
  [SOURCES]: json(ENTRIES),
  [NOTICES]: notices(BLOCKS),
};

/** The keys of the refusals; a missing export fails the assertion of the test that calls it. */
function refusals(set: Files): string[] {
  const exported: Record<string, unknown> = checkDocs;
  const rule = exported['creditViolations'];
  if (typeof rule !== 'function') return assert.fail('check-docs.mjs does not export creditViolations');
  const read = (file: string): string => set[file] ?? assert.fail(`read of a file that is not in the list: ${file}`);
  const found: unknown = Reflect.apply(rule, null, [Object.keys(set), read]);
  if (!Array.isArray(found)) return assert.fail('creditViolations returns no list');
  return found.map((violation: unknown) => {
    const key = typeof violation === 'object' && violation !== null && 'key' in violation ? violation.key : undefined;
    expect(key).toMatch(/^docs:credit:/);
    return String(key);
  });
}

const passes = (set: Files) => refusals(set).length === 0;

type Row = [name: string, change: Files];

/** Every row is the good set with these files replaced, and each must be refused. */
function refused(rows: Row[]): void {
  expectNegativeTable<Files>({
    base: { ...GOOD },
    check: passes,
    cases: rows.map(([name, change]) => ({ name, change: (base) => ({ ...base, ...change }) })),
  });
}

const without = (set: Files, file: string): Files =>
  Object.fromEntries(Object.entries(set).filter(([f]) => f !== file));
const omit = (source: Source, key: string): Source =>
  Object.fromEntries(Object.entries(source).filter(([name]) => name !== key));
const replaced = (id: string, source: Source) => ENTRIES.map((entry) => (entry['id'] === id ? source : entry));

describe('skill-size-credit/AC-4: the section of a skill', () => {
  test('skill-size-credit/AC-4: a `## Sources` that is not the one line with known ids of this skill is refused', () => {
    const root = (section: string): Files => ({ [INTAKE]: skillText(section) });
    refused([
      ['a line of prose above', root(`Patterns only.\n${credit(BOTH)}`)],
      ['a second line', root(`${credit(BOTH)}\n\nMore.`)],
      ['no path of the notices', root(`${BOTH}.`)],
      ['another path', root(`${BOTH}. Licences: \`NOTICE.md\`.`)],
      ['ids without backticks', root(credit('supermatt, mattpocock-skills'))],
      ['ids joined by "and"', root(credit('`supermatt` and `mattpocock-skills`'))],
      ['an id twice', root(credit(`${BOTH}, \`supermatt\``))],
      ['an id without an entry', root(credit(`${BOTH}, \`ghost\``))],
      ['an entry that does not name this skill', root(credit(`${BOTH}, \`design\``))],
      ['the second tree of a skill name', { [STARTER_INTAKE]: skillText(`Prose.\n${credit('`supermatt`')}`) }],
      ['the heading twice', root(`${credit(BOTH)}\n\n## Sources\n\n${credit(BOTH)}`)],
    ]);
  });

  test('skill-size-credit/AC-4: `## Sources` inside a code fence is no heading', () => {
    expect(
      refusals({ ...GOOD, [PLAIN]: `${skillText()}\n\`\`\`md\n## Sources\n\nAn example.\n\`\`\`\n` }),
    ).toStrictEqual([]);
  });

  test('skill-size-credit/AC-4: the repository passes and intake names its sources', () => {
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
    const exported: Record<string, unknown> = checkDocs;
    const rule = exported['creditViolations'];
    if (typeof rule !== 'function') return assert.fail('check-docs.mjs does not export creditViolations');
    const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

    expect(Reflect.apply(rule, null, [files, read])).toStrictEqual([]);
    expect(files).toContain(SOURCES);
    expect(files).toContain(NOTICES);
    // CHANGED (brief intake-rounds): `agent-skills` is the third source of intake.
    expect(read(INTAKE)).toContain(`## Sources\n\n${credit(`${BOTH}, \`agent-skills\``)}`);
  });
});

describe('skill-size-credit/AC-5: the entry', () => {
  test('skill-size-credit/AC-5: an entry for a skill without a file with its id in `## Sources` is refused', () => {
    const named = (skill: string): Files => ({
      [SOURCES]: json(
        replaced('supermatt', { ...SUPERMATT, skills: { intake: useOf('pattern'), [skill]: useOf('pattern') } }),
      ),
    });
    refused([
      ['a skill that does not exist', named('ghost')],
      ['a skill without the heading', named('plain')],
      ['a section that dropped the id', { [INTAKE]: skillText(credit('`supermatt`')) }],
    ]);
  });
});

describe('skill-size-credit/AC-6: plugins/sources.json', () => {
  /** One more source with its notice; no skill section names it, so only the entry itself can be refused. */
  const spare = (entry: Source): Files => ({
    [SOURCES]: json([...ENTRIES, { ...SUPERMATT, id: 'spare', ...entry }]),
    [NOTICES]: notices([...BLOCKS, block('spare', SUPERMATT_LINES)]),
  });
  const supermatt = (entry: Source): Files => ({ [SOURCES]: json(replaced('supermatt', entry)) });
  const field = (key: string, value: unknown) => supermatt({ ...SUPERMATT, [key]: value });
  const missing = (key: string) => supermatt(omit(SUPERMATT, key));
  const intake = (entry: unknown) => field('skills', { intake: entry });

  test('skill-size-credit/AC-6: a missing or broken file and every bad entry is refused', () => {
    expect(passes({ [PLAIN]: skillText() })).toBe(true);
    expect(passes(without(GOOD, SOURCES))).toBe(false);
    refused([
      ['not JSON', { [SOURCES]: '{ not json' }],
      ['JSON without a sources list', { [SOURCES]: JSON.stringify({ entries: ENTRIES }) }],
      ['an array as licence', field('licence', ['MIT'])],
      ['an id that cannot become a string', field('id', { toString: 1 })],
      ['a double id', { [SOURCES]: json([...ENTRIES, SUPERMATT]) }],
      ...['id', 'repository', 'commit', 'licence'].flatMap((key): Row[] => [
        [`no ${key}`, missing(key)],
        [`an empty ${key}`, field(key, '')],
      ]),
      ['no copyright for MIT', missing('copyright')],
      ['an empty copyright for MIT', field('copyright', [])],
      ['no skills', spare({ skills: undefined })],
      ['"skills": {}', spare({ skills: {} })],
      ['no use', intake({ paths: ['skills/a'] })],
      ['an empty use', intake(useOf(''))],
      ['no paths', intake({ use: 'pattern' })],
      ['"paths": []', intake(useOf('pattern', []))],
      ['a commit of 39 characters', field('commit', COMMIT.slice(1))],
      ['a commit that is not hexadecimal', field('commit', `g${COMMIT.slice(1)}`)],
      ['a repository without https', field('repository', 'http://github.com/example/one')],
      ['a licence outside the list', field('licence', 'GPL-3.0')],
      ['a use other than pattern and text', intake(useOf('copy'))],
    ]);
  });
});

describe('skill-size-credit/AC-11: the notices', () => {
  test('skill-size-credit/AC-11: an entry without its heading, block, licence phrase or holders is refused', () => {
    const [, pocock = '', design = ''] = BLOCKS;
    const first = (text: string): Files => ({ [NOTICES]: notices([text, pocock, design]) });
    refused([
      ['no heading', first('')],
      ['a heading of another id', first(block('supermatt-old', SUPERMATT_LINES))],
      ['no code block', first(`## supermatt\n\n${SUPERMATT_LINES.join('\n')}\n`)],
      ['no MIT phrase', first(block('supermatt', SUPERMATT_LINES.slice(0, -1)))],
      ['a copyright line is missing', first(block('supermatt', ['MIT License', 'Copyright (c) 2026 Ada', MIT_PHRASE]))],
      [
        'a copyright line outside the block',
        first(`${block('supermatt', ['MIT License', 'Copyright (c) 2026 Ada', MIT_PHRASE])}\nCopyright (c) 2026 Bo\n`),
      ],
      [
        'a shortened copyright holder',
        { [SOURCES]: json(replaced('supermatt', { ...SUPERMATT, copyright: ['Copyright (c) 2026 Ad'] })) },
      ],
      ['no Apache phrase', { [NOTICES]: notices([...BLOCKS.slice(0, 2), block('design', ['Version 2.0'])]) }],
    ]);
    expect(passes(without(GOOD, NOTICES))).toBe(false);
  });
});

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A temporary git repository with these files tracked, as the template or as an app. */
function repo(files: Files, template: boolean): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'skill-credit-'));
  dirs.push(dir);
  const all = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.claude/gates.json': JSON.stringify(template ? { maintenance: { repository: 'x/y' } } : {}),
    ...files,
  };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  for (const args of [
    ['init', '-q', '-b', 'main'],
    ['add', '-A'],
  ]) {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: { ...GIT_ENV, PATH: process.env['PATH'] } });
    expect(r.status, r.stderr).toBe(0);
  }
  return dir;
}

async function reported(files: Files, template: boolean): Promise<string[]> {
  const violations = await checkDocs.docsShrink(repo(files, template));
  return violations.map(({ key }) => key).filter((key) => key.startsWith('docs:credit:'));
}

describe('skill-size-credit/AC-12: check:docs', () => {
  test('skill-size-credit/AC-12: docsShrink reports a violation in the template and none in an app', async () => {
    const bad = without(GOOD, SOURCES);

    expect(await reported(GOOD, true)).toStrictEqual([]);
    expect(await reported(bad, true)).not.toStrictEqual([]);
    expect(await reported(bad, false)).toStrictEqual([]);
  });
});

describe('skill-size-credit/AC-7: the starter', () => {
  test('skill-size-credit/AC-7: the notices ship as kit and sources.json does not ship', () => {
    if (!inTemplate(ROOT)) return;

    const { copy, overlay, classes } = plan(ROOT);
    const shipped = [...copy, ...overlay.flatMap(({ from, to }) => [from, to])];

    expect(copy).toContain(NOTICES);
    expect(classes.get(NOTICES)).toBe('kit');
    expect(shipped.filter((file) => file.endsWith(SOURCES))).toStrictEqual([]);
  });
});

describe('skill-size-credit/AC-8: the owner lands the two files', () => {
  test('skill-size-credit/AC-8: no file in plugins/ has the agent as its decider', () => {
    const made = { paths: { 'plugins/**': { decision: 'agent' } } };
    expect(pathLevel(SOURCES, made).decision).toBe('agent');

    const gates: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
    const byAgent = [SOURCES, NOTICES].filter((file) => pathLevel(file, gates).decision === 'agent');

    expect(byAgent).toStrictEqual([]);
  });
});
