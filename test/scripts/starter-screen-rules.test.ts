import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { OVERLAYS, derivedOverlays } from '../../scripts/kit/starter-overlays.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { expectAbsent } from '../support/absence.ts';
import { assembleApp, removeApps } from './helpers/assembled-app.ts';

// The screen rules of an app (docs/template/specs/component-search.md, factory only).
const REPO = path.join(import.meta.dirname, '../..');
const SOURCE = '.claude/rules/web.md';
const OVERLAY: string = 'starter/.claude/rules/web.md';
const SEARCH = 'node scripts/kit/code-map.mjs --components <words>';

const TAKEN = [
  ...['R-UI-01', 'R-UI-02', 'R-UI-03', 'R-UI-04', 'R-UI-05', 'R-UI-06', 'R-UI-07', 'R-UI-09'],
  ...['R-WEB-01', 'R-WEB-02', 'R-WEB-03', 'R-WEB-04', 'R-WEB-05', 'R-WEB-07', 'R-CODE-07'],
];
const HEAD = [
  '# Rules for screens',
  '',
  'Read before planning or editing `src/web`. This file is the kit\'s: an update replaces it. What this app adds goes in `CLAUDE.app.md`, "Screens and text".',
].join('\n');
// CHANGED (spec design-skill, AC-5): R-UI-03 in the new words.
const UI_03 = `Search first on what it must do, in English: \`${SEARCH}\`; extend the recipe; if nothing fits: make it once in \`src/web/ui\`, from tokens and existing parts, usable for a second screen (skill \`new-component\`), and call it new with its reason in the PR, where the owner decides; only a layout for the whole app is proposed first`;
// The table of the spec: what the template says and what the app says instead.
const CUTS = [
  ['; the account module imports the base kit directly', ''],
  [
    'a base component for every app through a PR in the template',
    'something every app needs: file a lesson (`.claude/skills/deliver/lessons.md`)',
  ],
  ['node scripts/kit/facts.mjs tokens', 'node scripts/tokens.mjs'],
  ['formatting only through `lib/format.ts`', 'formatting only through `useFormat()`'],
  // CHANGED (spec design-skill): an app has no rule ids.
  [' (for every app: R-UI-02)', ''],
] as const;

const read = (root: string, file: string) => readFileSync(path.join(root, file), 'utf8');

/** The text of a rule line without its id and without the source in brackets at the end, with the cuts of the table. */
function appLine(id: string): string {
  const line = read(REPO, SOURCE)
    .split('\n')
    .find((found) => found.startsWith(`- **${id}** `));
  if (line === undefined) return `no line of ${id} in ${SOURCE}`;
  if (id === 'R-UI-03') return `- ${UI_03}`;
  const body = line.slice(`- **${id}** `.length).replace(/ \([^()]*\)$/, '');
  return `- ${CUTS.reduce((text, [from, to]) => text.replace(from, () => to), body)}`;
}

function filesUnder(root: string, folder: string): string[] {
  return readdirSync(path.join(root, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)));
}

let app = '';
beforeAll(() => {
  if (inTemplate(REPO)) app = assembleApp();
}, 60_000);
afterAll(removeApps);

describe('the screen rules in the assembled starter', () => {
  test('component-search/AC-18: the file is there, of the kit, for src/web, and equals the derivation', () => {
    if (!inTemplate(REPO)) return;
    const text = read(app, SOURCE);
    const derived = derivedOverlays(REPO).find(({ overlay }) => overlay === OVERLAY);
    expect(text).toBe(derived?.text);
    const { classes } = unsafeCast<{ classes: Record<string, string> }>(
      JSON.parse(read(app, '.kit/classes.json')),
      'the classes of the assembled app',
    );
    expect(classes[SOURCE]).toBe('kit');
    const [, frontmatter = '', body = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
    expect(frontmatter).toContain('paths:');
    expect([...frontmatter.matchAll(/["']([^"'\n]+)["']/g)].map((match) => match[1])).toStrictEqual(['src/web/**']);
    expect(body.trimStart().startsWith(`${HEAD}\n`), body).toBe(true);
  });

  test('component-search/AC-18: one line per taken rule, in the words of the app, within 4608 bytes', () => {
    if (!inTemplate(REPO)) return;
    const text = read(app, SOURCE);
    const bullets = text.split('\n').filter((line) => line.startsWith('- '));
    expect(bullets.sort()).toStrictEqual(TAKEN.map(appLine).sort());
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(4608);
  });

  test('design-skill/AC-5: the screen rules hold R-UI-03 in the new words, within 4608 bytes', () => {
    if (!inTemplate(REPO)) return;
    const text = read(app, SOURCE);
    expect(text.split('\n')).toContain(`- ${UI_03}`);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(4608);
  });

  test('component-search/AC-18: every path, pnpm script and node script that it names exists in the app', () => {
    if (!inTemplate(REPO)) return;
    const spans = [...read(app, SOURCE).matchAll(/`([^`\n]+)`/g)].map((match) => match[1] ?? '');
    const paths = spans.flatMap((span) => span.split(/\s+/)).filter((word) => /^(src|docs|\.claude)\//.test(word));
    const scripts = spans.flatMap((span) => [...span.matchAll(/\bnode\s+(\S+\.mjs)/g)].map((match) => match[1] ?? ''));
    const pnpm = spans.flatMap((span) => [...span.matchAll(/\bpnpm\s+([\w:.-]+)/g)].map((match) => match[1] ?? ''));
    expect(paths).toStrictEqual(expect.arrayContaining(['src/web/ui', 'docs/golden-path.md']));
    expect(scripts).toStrictEqual(expect.arrayContaining(['scripts/kit/code-map.mjs', 'scripts/tokens.mjs']));
    expect(pnpm).toContain('ui:check');
    expect([...paths, ...scripts].filter((file) => !existsSync(path.join(app, file)))).toStrictEqual([]);
    const manifest = unsafeCast<{ scripts: Record<string, string> }>(
      JSON.parse(read(app, 'package.json')),
      'the package.json of the app',
    );
    expect(pnpm.filter((name) => !['exec', 'install'].includes(name) && !(name in manifest.scripts))).toStrictEqual([]);
  });

  test('component-search/AC-19: no word of the rulebook or of the kit repository in it', () => {
    if (!inTemplate(REPO)) return;
    const text = read(app, SOURCE);
    expectAbsent(text, /\bR-[A-Z]+-\d+/, { recognizes: ['R-UI-01', 'R-CODE-07'] });
    expectAbsent(text, /\bADR[ -]?\d+|\(\d{4}[,)]/, { recognizes: ['ADR 0048', '(0040)', '(0049, 0124)'] });
    expectAbsent(text, /\(spec /, { recognizes: ['(spec schillen)'], allows: ['(the spec asks for it)'] });
    expectAbsent(text, /framework\s§/, { recognizes: ['framework §8'] });
    expectAbsent(text, /facts\.mjs/, { recognizes: ['node scripts/kit/facts.mjs tokens'] });
    // The source in brackets at the end of a rule line, in the other forms of the template.
    expectAbsent(text, /\((?:fw|dod|rules|AGENTS)\b[^()]*\)\s*$/m, {
      recognizes: ['- x (fw)', '- x (dod)', '- x (rules)', '- x (AGENTS, rules)', '- x (fw, 0124)'],
      allows: ['(lint rules rails/router)', '(375 and 1280 px, axe)', '(rules) and more'],
    });
  });
});

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A copy of what the derivation reads, with `web.md` changed. */
function sourcesWith(change: (text: string) => string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'starter-screen-rules-'));
  dirs.push(dir);
  const files = [SOURCE, ...OVERLAYS.flatMap(({ source, overlay }) => [source, overlay])];
  for (const file of files) {
    if (existsSync(path.join(REPO, file))) cpSync(path.join(REPO, file), path.join(dir, file));
  }
  writeFileSync(path.join(dir, SOURCE), change(read(REPO, SOURCE)));
  return dir;
}

describe('the derivation of the screen rules', () => {
  const overlaysOf = (dir: string) => derivedOverlays(dir).map(({ overlay }) => overlay);

  test('component-search/AC-19: a rule line whose id is in neither list stops it and is named', () => {
    expect(overlaysOf(sourcesWith((text) => text))).toContain(OVERLAY);
    const added = sourcesWith((text) => text.replace('- **R-UI-07**', '- **R-WEB-99** A new rule (fw)\n- **R-UI-07**'));
    expect(read(added, SOURCE)).toContain('R-WEB-99');
    expect(() => derivedOverlays(added)).toThrow(/R-WEB-99/);
  });

  test.each([
    ['R-UI-07', 'with another bullet', (text: string) => text.replace('- **R-UI-07**', '* **R-UI-07**')],
    [
      'R-WEB-99',
      'with a colon after the id',
      (text: string) => text.replace('- **R-UI-07**', '- **R-WEB-99**: x\n- **R-UI-07**'),
    ],
  ])('component-search/AC-19: the line of %s %s stops it and is named', (id, _form, change) => {
    const changed = sourcesWith(change);
    expect(read(changed, SOURCE)).not.toBe(read(REPO, SOURCE));
    expect(() => derivedOverlays(changed)).toThrow(id);
  });

  test.each(CUTS.map(([from]) => from))('component-search/AC-19: without the cut %s it stops and names it', (cut) => {
    expect(read(REPO, SOURCE)).toContain(cut);
    const changed = sourcesWith((text) => text.replace(cut, () => 'something else'));
    expect(() => derivedOverlays(changed)).toThrow(cut);
  });
});

describe('the instructions that change along', () => {
  const FACTS = `Components: search on what it must do, in English: \`${SEARCH}\`.`;

  test('component-search/AC-20: no text or message of the assembled starter names facts.mjs components', () => {
    if (!inTemplate(REPO)) return;
    const pattern = /facts\.mjs components/;
    expect(pattern.test('(list: `node scripts/kit/facts.mjs components`)')).toBe(true);
    const files = [...['.claude', 'docs', 'scripts'].flatMap((folder) => filesUnder(app, folder)), 'eslint.config.js'];
    expect(files).toStrictEqual(expect.arrayContaining(['.claude/repo.md', '.claude/skills/spec/SKILL.md']));
    expect(files.filter((file) => pattern.test(read(app, file)))).toStrictEqual([]);
  });

  test('component-search/AC-20: the repo file names the search and the rules file', () => {
    if (!inTemplate(REPO)) return;
    const text = read(app, '.claude/repo.md');
    expect(text).toContain(FACTS);
    expect(text).toContain('Screen rules: `.claude/rules/web.md`, before planning or editing `src/web`.');
    expect(read(REPO, '.claude/repo.md')).toContain(FACTS);
  });

  test('component-search/AC-20: the skill spec names the search, and the rule and message do too', () => {
    if (!inTemplate(REPO)) return;
    expect(read(app, '.claude/skills/spec/SKILL.md')).toContain(
      'name existing components, searched as "Facts" in `.claude/repo.md` says',
    );
    const search = 'node scripts/kit/code-map.mjs --components';
    expect(read(REPO, '.claude/skills/spec/SKILL.md')).toContain(search);
    for (const file of ['scripts/kit/templates/spec.md.tmpl', 'eslint.config.js']) {
      expect(read(app, file), file).toContain(search);
    }
  });

  test.each([
    // CHANGED (spec design-skill): the sentence on searching moved from `new-screen` to `design`, and moving a
    // component out of a screen is no longer proposed first.
    [
      '.claude/skills/design/SKILL.md',
      'Search a component for each part of the screen, on what it must do ("Facts" in the repo file), and take the first row that fits:',
    ],
    ['.claude/skills/new-component/SKILL.md', 'Search on what it must do, twice with other words'],
    [
      '.claude/skills/new-component/SKILL.md',
      'A hit under `in a screen` that fits: move that one, and let its screen use it from `src/web/ui`; never copy it.',
    ],
    [
      '.claude/skills/new-component/SKILL.md',
      'Directly above it one line: `/** @purpose <what it is for>. Also: <other words>. */`.',
    ],
    [
      '.claude/review/ux.md',
      'A new component: read its `@purpose` line and those of its neighbors (Grep in `src/web/ui` and `src/core/web/ui`). Is the line right, and could a neighbor have done it? Does another screen in `src/web/features` have the same (Grep)?',
    ],
  ])('component-search/AC-20: %s of the assembled starter holds the new text', (file, text) => {
    if (!inTemplate(REPO)) return;
    expect(read(app, file)).toContain(text);
  });
});
