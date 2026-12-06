// Tests for deel A of docs/template/specs/english-conversion-rulebook.md: the strict ratchet channel `doc-refs`
// (AC-1 to AC-6; AC-7 lives in ratchet-modules-los.test.ts).
//
// API pinned here (the module does not exist yet; it is loaded dynamically, so a missing module or export is a failed
// assertion and not an import error):
//   scripts/kit/doc-refs.mjs
//     headingAnchors(markdown: string): string[]
//       the anchors of one file in document order: the GitHub slug of every ATX heading outside fenced blocks (a repeated
//       slug gets -1, -2, ...) and every `<a id="...">` / `<a name="...">`.
//     docRefsViolations(root: string): Violation[]
//       the strict channel. Violation = { key, message }, key non-empty and unique per violation. Compares the merge-base
//       (scripts/kit/basis.mjs, vergelijkingsbasis) with the working tree. Messages (the spec's literal texts):
//         `<file>:<line>: link <target>#<slug> resolved at the base and no longer resolves`   (<target>#<slug> as written)
//         `<file>:<line>: section "<name>" of <target> resolved at the base and no longer resolves`
//         `doc-refs: no merge-base, cannot compare`
//       <name> is the name of the reported (head) candidate; <target> is the repo-relative path of the target file.
//       Output sorted by file and line. The channel runs in the template and in apps (no gates.json needed).
//     Run on its own the module prints `doc-refs: run through pnpm ratchet` to stderr and exits 1.
//
// Decisions of the tester on points the spec left open (reported to the main session):
//   K2: exactly one hit per candidate line; when both rules fire, the key-rule message wins (same message text, so one hit).
//   K1: the lost-key rule fires when R(k) drops for some k AND the multiset difference of unresolved candidates (head
//       minus base, matched by name or fragment) is non-empty; "U rises" is not the condition.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/doc-refs.mjs');

interface Violation {
  key: string;
  message: string;
}
interface DocRefs {
  headingAnchors: (markdown: string) => string[];
  docRefsViolations: (root: string) => Violation[] | Promise<Violation[]>;
}

async function load(): Promise<DocRefs> {
  expect(
    existsSync(MODULE),
    'scripts/kit/doc-refs.mjs does not exist yet (spec english-conversion-rulebook, deel A)',
  ).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
  for (const name of ['headingAnchors', 'docRefsViolations'])
    expect(typeof mod[name], `doc-refs.mjs does not export ${name}`).toBe('function');
  return unsafeCast<DocRefs>(mod, 'shape checked above');
}

// --- temporary repositories: a base commit (origin/main) and a head commit on top of it ---------------------------------

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.com',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.com',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_SYSTEM: '/dev/null',
};

function git(dir: string, ...args: string[]): void {
  const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: ENV });
  expect(result.status, `git ${args.join(' ')}: ${result.stderr}`).toBe(0);
}

type Files = Record<string, string | null>;

function write(dir: string, files: Files): void {
  for (const [file, content] of Object.entries(files)) {
    if (content === null) rmSync(path.join(dir, file), { force: true });
    else {
      mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      writeFileSync(path.join(dir, file), content);
    }
  }
}

interface Setup {
  base: Files;
  head: Files;
  /** No origin/main ref: there is no merge-base. */
  withoutOrigin?: boolean;
  /** Stage the head files but do not commit them (the working tree differs from HEAD). */
  uncommitted?: boolean;
}

function repo(setup: Setup): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'doc-refs-'));
  dirs.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  write(dir, setup.base);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  if (setup.withoutOrigin !== true) git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  write(dir, setup.head);
  git(dir, 'add', '-A');
  if (setup.uncommitted !== true) git(dir, 'commit', '-q', '--allow-empty', '-m', 'head');
  return dir;
}

async function hits(setup: Setup): Promise<Violation[]> {
  const dir = repo(setup);
  const mod = await load();
  const found = await mod.docRefsViolations(dir);
  expect(new Set(found.map((v) => v.key)).size, 'keys are unique').toBe(found.length);
  for (const violation of found) expect(violation.key, 'key is not empty').not.toBe('');
  return found;
}

async function messages(setup: Setup): Promise<string[]> {
  return (await hits(setup)).map((v) => v.message);
}

const LINK_TAIL = 'resolved at the base and no longer resolves';
const linkHit = (file: string, line: number, ref: string): string =>
  `${file}:${String(line)}: link ${ref} ${LINK_TAIL}`;
const sectionHit = (
  ...[file, line, name, target]: [file: string, line: number, name: string, target: string]
): string => `${file}:${String(line)}: section "${name}" of ${target} ${LINK_TAIL}`;

// --- AC-1: headingAnchors --------------------------------------------------------------------------------------------------

describe('english-conversion-rulebook/AC-1: headingAnchors', () => {
  test('english-conversion-rulebook/AC-1: slugs, repeated slug, fenced heading skipped and an anchor tag, in order', async () => {
    const { headingAnchors } = await load();
    const markdown = [
      '# Title',
      '## 8. Werkstraat',
      '',
      '## Begin met `pnpm new:resource <naam>`',
      '',
      '## Één — twee',
      '',
      '## Doel',
      '',
      '```md',
      '## Not a heading',
      '```',
      '',
      '## Doel',
      '',
      '<a id="x"></a>',
    ].join('\n');
    expect(headingAnchors(markdown)).toEqual([
      'title',
      '8-werkstraat',
      'begin-met-pnpm-newresource-naam',
      'één--twee',
      'doel',
      'doel-1',
      'x',
    ]);
  });

  test('english-conversion-rulebook/AC-1: emphasis and inline HTML are removed from the heading text', async () => {
    const { headingAnchors } = await load();
    expect(headingAnchors('## **Vet** en <kbd>Esc</kbd>')).toEqual(['vet-en-esc']);
  });

  test('english-conversion-rulebook/AC-1: an underscore inside a word is kept', async () => {
    const { headingAnchors } = await load();
    expect(headingAnchors('## gate_pad')).toEqual(['gate_pad']);
    expect(headingAnchors('## a _b_ c snake_case')).toEqual(['a-b-c-snake_case']);
  });

  test('english-conversion-rulebook/AC-1: link text is kept and its target dropped', async () => {
    const { headingAnchors } = await load();
    expect(headingAnchors('## See [the guide](docs/guide.md) now')).toEqual(['see-the-guide-now']);
  });

  test('english-conversion-rulebook/AC-1: <a name> counts like <a id>, a tilde fence hides its headings, # to ###### count', async () => {
    const { headingAnchors } = await load();
    const markdown = ['<a name="y"></a>', '~~~', '# hidden', '~~~', '###### Deep', '####### seven hashes'].join('\n');
    expect(headingAnchors(markdown)).toEqual(['y', 'deep']);
  });

  test('english-conversion-rulebook/AC-1: a repeated slug counts up in document order (-1, -2)', async () => {
    const { headingAnchors } = await load();
    expect(headingAnchors('## A\n## A\n## A')).toEqual(['a', 'a-1', 'a-2']);
  });
});

// --- AC-2: links --------------------------------------------------------------------------------------------------------------

const AGENTS_BASE = '# AGENTS\n\n## Werkafspraken\n\ntext\n';
const AGENTS_RENAMED = '# AGENTS\n\n## Working agreements\n\ntext\n';
const A_BASE = '# A\n\nSee [the agreements](../AGENTS.md#werkafspraken) for details.\n';

describe('english-conversion-rulebook/AC-2: link candidates', () => {
  test('english-conversion-rulebook/AC-2: a renamed target heading with the link left alone is reported', async () => {
    const found = await messages({
      base: { 'AGENTS.md': AGENTS_BASE, 'docs/a.md': A_BASE },
      head: { 'AGENTS.md': AGENTS_RENAMED },
    });
    expect(found).toEqual([linkHit('docs/a.md', 3, '../AGENTS.md#werkafspraken')]);
  });

  test('english-conversion-rulebook/AC-2: changing the link to the new slug is green', async () => {
    const found = await messages({
      base: { 'AGENTS.md': AGENTS_BASE, 'docs/a.md': A_BASE },
      head: {
        'AGENTS.md': AGENTS_RENAMED,
        'docs/a.md': '# A\n\nSee [the agreements](../AGENTS.md#working-agreements) for details.\n',
      },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-2: deleting the link is green', async () => {
    const found = await messages({
      base: { 'AGENTS.md': AGENTS_BASE, 'docs/a.md': A_BASE },
      head: { 'AGENTS.md': AGENTS_RENAMED, 'docs/a.md': '# A\n\nNo link any more.\n' },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-2: a link to #slug alone into the source itself behaves the same', async () => {
    const base = '# B\n\n## Kop\n\nSee [above](#kop).\n';
    const renamed = '# B\n\n## Heading\n\nSee [above](#kop).\n';
    expect(await messages({ base: { 'docs/b.md': base }, head: { 'docs/b.md': renamed } })).toEqual([
      linkHit('docs/b.md', 5, '#kop'),
    ]);
    const relinked = '# B\n\n## Heading\n\nSee [above](#heading).\n';
    expect(await messages({ base: { 'docs/b.md': base }, head: { 'docs/b.md': relinked } })).toEqual([]);
    const deleted = '# B\n\n## Heading\n\nNothing.\n';
    expect(await messages({ base: { 'docs/b.md': base }, head: { 'docs/b.md': deleted } })).toEqual([]);
  });

  test('english-conversion-rulebook/AC-2: the fragment is percent-decoded before it is compared', async () => {
    const target = '# T\n\n## Één — twee\n';
    const source = '# S\n\n[x](t.md#%C3%A9%C3%A9n--twee)\n';
    const found = await messages({
      base: { 'docs/t.md': target, 'docs/s.md': source },
      head: { 'docs/t.md': '# T\n\n## One — two\n' },
    });
    expect(found).toEqual([linkHit('docs/s.md', 3, 't.md#%C3%A9%C3%A9n--twee')]);
  });

  test('english-conversion-rulebook/AC-2: the fragment is compared case-sensitively', async () => {
    // At the base `#Werkafspraken` does not resolve (the slug is lowercase), so it is already broken and never blocks.
    const found = await messages({
      base: { 'AGENTS.md': AGENTS_BASE, 'docs/a.md': '# A\n\n[x](../AGENTS.md#Werkafspraken)\n' },
      head: { 'AGENTS.md': AGENTS_RENAMED },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-2: a link to a non-markdown target or an external URL is no candidate', async () => {
    const source = '# S\n\n[a](https://example.com/x.md#kop) and [b](../src/x.ts#kop) and [c](mailto:a@b.c)\n';
    const found = await messages({
      base: { 'docs/s.md': source, 'AGENTS.md': AGENTS_BASE },
      head: { 'AGENTS.md': AGENTS_RENAMED },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-2: an anchor tag in the target resolves a link', async () => {
    const target = '# T\n\n<a id="vast"></a>\n\ntext\n';
    const source = '# S\n\n[x](t.md#vast)\n';
    expect(
      await messages({ base: { 'docs/t.md': target, 'docs/s.md': source }, head: { 'docs/t.md': '# T\n\ntext\n' } }),
    ).toEqual([linkHit('docs/s.md', 3, 't.md#vast')]);
  });

  test('english-conversion-rulebook/AC-2: a nested HTML tag in a heading is removed completely (no tag left behind)', async () => {
    const { headingAnchors } = await load();
    // One pass leaves `<b>` behind (slug `gate-bpad`); removing until the text is stable gives `Gate pad`.
    expect(headingAnchors('## Gate <<b>b>pad')).toEqual(['gate-pad']);
  });
});

// --- AC-3: quotes ---------------------------------------------------------------------------------------------------------------

interface QuoteCase {
  title: string;
  sourceFile: string;
  /** The source with `{name}` where the quoted name stands (a quote line, possibly with more text). */
  line: string;
  targetFile: string;
  /** The target with `{section}` where the section name stands. */
  target: string;
  name: string;
  translated: string;
}

const QUOTE_CASES: QuoteCase[] = [
  {
    title: 'a quote before a path in a code span',
    sourceFile: 'CLAUDE.md',
    line: 'Read "{name}" (`docs/ENVIRONMENT.md`).',
    targetFile: 'docs/ENVIRONMENT.md',
    target: '# Environment\n\n## {section}\n\ntext\n',
    name: 'Grens van de sandbox',
    translated: 'Sandbox boundary',
  },
  {
    title: 'a path then a quote in one parenthesis, in a skill',
    sourceFile: '.claude/skills/x/SKILL.md',
    line: 'See (`docs/gouden-pad.md`, "{name}").',
    targetFile: 'docs/gouden-pad.md',
    target: '# Golden path\n\n### {section}\n\ntext\n',
    name: 'Een tweede schil',
    translated: 'A second shell',
  },
  {
    title: 'a bold list-item label ending in a colon',
    sourceFile: 'docs/q.md',
    line: 'The order is in "{name}" in `docs/p.md`.',
    targetFile: 'docs/p.md',
    target: '# P\n\n- **{section}:** first the guard, then the check\n',
    name: 'Foutvolgorde',
    translated: 'Error order',
  },
  {
    title: 'the first cell of a table row',
    sourceFile: 'docs/q.md',
    line: 'Run "{name}" with `docs/recepten.md`.',
    targetFile: 'docs/recepten.md',
    target: '# Recipes\n\n| Recipe | Command |\n|---|---|\n| {section} | `gh issue list` |\n',
    name: 'Leerpunten zoeken',
    translated: 'Finding lessons',
  },
  {
    title: 'a numbered heading whose number is stripped',
    sourceFile: 'docs/q.md',
    line: 'See "{name}" in `docs/framework.md`.',
    targetFile: 'docs/framework.md',
    target: '# Framework\n\n## 8. {section}\n\ntext\n',
    name: 'Werkstraat',
    translated: 'Workflow',
  },
  {
    title: 'a bold label at the start of a line',
    sourceFile: 'docs/q.md',
    line: 'See "{name}" in `docs/p.md`.',
    targetFile: 'docs/p.md',
    target: '# P\n\n**{section}**\n\ntext\n',
    name: 'Foutvolgorde',
    translated: 'Error order',
  },
];

const fill = (text: string, key: string, value: string): string => text.replaceAll(`{${key}}`, value);
const sourceText = (c: QuoteCase, name: string): string => `# Source\n\n${fill(c.line, 'name', name)}\n`;
const targetText = (c: QuoteCase, section: string): string => fill(c.target, 'section', section);

describe('english-conversion-rulebook/AC-3: quote candidates', () => {
  test.each(QUOTE_CASES)(
    'english-conversion-rulebook/AC-3: translating the quote while the target stays is reported: $title',
    async (c) => {
      const found = await messages({
        base: { [c.sourceFile]: sourceText(c, c.name), [c.targetFile]: targetText(c, c.name) },
        head: { [c.sourceFile]: sourceText(c, c.translated) },
      });
      expect(found).toEqual([sectionHit(c.sourceFile, 3, c.translated, c.targetFile)]);
    },
  );

  test.each(QUOTE_CASES)(
    'english-conversion-rulebook/AC-3: translating the target heading and the quote together is green: $title',
    async (c) => {
      const found = await messages({
        base: { [c.sourceFile]: sourceText(c, c.name), [c.targetFile]: targetText(c, c.name) },
        head: { [c.sourceFile]: sourceText(c, c.translated), [c.targetFile]: targetText(c, c.translated) },
      });
      expect(found).toEqual([]);
    },
  );

  test.each(QUOTE_CASES)(
    'english-conversion-rulebook/AC-3: renaming the target while the quote stays is reported: $title',
    async (c) => {
      const found = await messages({
        base: { [c.sourceFile]: sourceText(c, c.name), [c.targetFile]: targetText(c, c.name) },
        head: { [c.targetFile]: targetText(c, c.translated) },
      });
      expect(found).toEqual([sectionHit(c.sourceFile, 3, c.name, c.targetFile)]);
    },
  );

  test('english-conversion-rulebook/AC-3: a quote resolves when whitespace is collapsed', async () => {
    const source = '# S\n\nSee "Een   tweede  schil" in `docs/t.md`.\n';
    const found = await messages({
      base: { 'docs/s.md': source, 'docs/t.md': '# T\n\n## Een tweede schil\n' },
      head: { 'docs/t.md': '# T\n\n## A second shell\n' },
    });
    expect(found).toEqual([sectionHit('docs/s.md', 3, 'Een   tweede  schil', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-3: curly quotes make a candidate too', async () => {
    const found = await messages({
      base: { 'docs/s.md': '# S\n\nSee “Oude kop” in `docs/t.md`.\n', 'docs/t.md': '# T\n\n## Oude kop\n' },
      head: { 'docs/t.md': '# T\n\n## New heading\n' },
    });
    expect(found).toEqual([sectionHit('docs/s.md', 3, 'Oude kop', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-3: a quoted name longer than 100 characters is no candidate', async () => {
    const long = 'x'.repeat(101);
    const found = await messages({
      base: { 'docs/s.md': `# S\n\nSee "${long}" in \`docs/t.md\`.\n`, 'docs/t.md': `# T\n\n## ${long}\n` },
      head: { 'docs/t.md': '# T\n\n## Short\n' },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-3: a quoted name of exactly 100 characters is a candidate, 101 is not (1 to 100)', async () => {
    const exact = 'x'.repeat(100);
    const over = 'y'.repeat(101);
    const found = await messages({
      base: {
        'docs/s.md': `# S\n\nSee "${exact}" in \`docs/t.md\`.\n\nSee "${over}" in \`docs/t.md\`.\n`,
        'docs/t.md': `# T\n\n## ${exact}\n\n## ${over}\n`,
      },
      head: { 'docs/t.md': '# T\n\n## Short\n' },
    });
    expect(found).toEqual([sectionHit('docs/s.md', 3, exact, 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-3: a quote with no .md path on its line is no candidate', async () => {
    const found = await messages({
      base: { 'docs/s.md': '# S\n\nSee "Oude kop" and `src/x.ts`.\n', 'docs/t.md': '# T\n\n## Oude kop\n' },
      head: { 'docs/t.md': '# T\n\n## New heading\n' },
    });
    expect(found).toEqual([]);
  });

  test.each([':19', ':63-83', '#some-slug'])(
    'english-conversion-rulebook/AC-3: a line suffix %s after the path is dropped before resolving',
    async (suffix) => {
      const source = `# S\n\nSee "Oude kop" in \`docs/t.md${suffix}\`.\n`;
      const found = await messages({
        base: { 'docs/s.md': source, 'docs/t.md': '# T\n\n## Oude kop\n' },
        head: { 'docs/t.md': '# T\n\n## New heading\n' },
      });
      expect(found).toEqual([sectionHit('docs/s.md', 3, 'Oude kop', 'docs/t.md')]);
    },
  );

  test('english-conversion-rulebook/AC-3: a bare path (no backticks) is a target path', async () => {
    const found = await messages({
      base: { 'docs/s.md': '# S\n\nSee "Oude kop" in CLAUDE.md.\n', 'CLAUDE.md': '# C\n\n## Oude kop\n' },
      head: { 'CLAUDE.md': '# C\n\n## New heading\n' },
    });
    expect(found).toEqual([sectionHit('docs/s.md', 3, 'Oude kop', 'CLAUDE.md')]);
  });

  test('english-conversion-rulebook/AC-3: a path resolves from the repository root, then the source directory, then a unique base name', async () => {
    const heading = (title: string): string => `# T\n\n## ${title}\n`;
    const quote = (p: string): string => `# S\n\nSee "Oude kop" in \`${p}\`.\n`;
    // From the source's directory: docs/deep/s.md names `t.md`, which is docs/deep/t.md.
    expect(
      await messages({
        base: { 'docs/deep/s.md': quote('t.md'), 'docs/deep/t.md': heading('Oude kop') },
        head: { 'docs/deep/t.md': heading('New heading') },
      }),
    ).toEqual([sectionHit('docs/deep/s.md', 3, 'Oude kop', 'docs/deep/t.md')]);
    // The unique tracked file with that base name: `ENVIRONMENT.md` is docs/ENVIRONMENT.md.
    expect(
      await messages({
        base: { 'docs/s.md': quote('ENVIRONMENT.md'), 'docs/ENVIRONMENT.md': heading('Oude kop') },
        head: { 'docs/ENVIRONMENT.md': heading('New heading') },
      }),
    ).toEqual([sectionHit('docs/s.md', 3, 'Oude kop', 'docs/ENVIRONMENT.md')]);
  });

  test('english-conversion-rulebook/AC-3: a base name shared by two tracked files names no target, and a missing path none either', async () => {
    const quote = (p: string): string => `# S\n\nSee "Oude kop" in \`${p}\`.\n`;
    const heading = (title: string): string => `# T\n\n## ${title}\n`;
    expect(
      await messages({
        base: { 'docs/s.md': quote('twin.md'), 'docs/a/twin.md': heading('Oude kop'), 'docs/b/twin.md': heading('x') },
        head: { 'docs/a/twin.md': heading('New heading') },
      }),
    ).toEqual([]);
    expect(
      await messages({
        base: { 'docs/s.md': quote('docs/missing.md') },
        head: { 'docs/s.md': `# S\n\nSee "Other name" in \`docs/missing.md\`.\n` },
      }),
    ).toEqual([]);
  });

  test('english-conversion-rulebook/AC-3: a quoted name inside a code span is no candidate, but its path still counts', async () => {
    const source = '# S\n\nUse `"Oude kop"` with `docs/t.md`.\n';
    const found = await messages({
      base: { 'docs/s.md': source, 'docs/t.md': '# T\n\n## Oude kop\n' },
      head: { 'docs/t.md': '# T\n\n## New heading\n' },
    });
    expect(found).toEqual([]);
    // The path of a code span is a target for a quote outside the span on the same line.
    const outside = '# S\n\nUse "Oude kop" with `docs/t.md`.\n';
    expect(
      await messages({
        base: { 'docs/s.md': outside, 'docs/t.md': '# T\n\n## Oude kop\n' },
        head: { 'docs/t.md': '# T\n\n## New heading\n' },
      }),
    ).toEqual([sectionHit('docs/s.md', 3, 'Oude kop', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-3: a link written inside a code span is no link candidate', async () => {
    const source = '# S\n\nExample: `[x](../AGENTS.md#werkafspraken)`.\n';
    const found = await messages({
      base: { 'AGENTS.md': AGENTS_BASE, 'docs/s.md': source },
      head: { 'AGENTS.md': AGENTS_RENAMED },
    });
    expect(found).toEqual([]);
  });

  describe('a code span can wrap across lines of one paragraph', () => {
    const T_BASE = '# T\n\n## Old\n';
    const T_HEAD = '# T\n\n## New\n';
    const run = (source: string): Promise<string[]> =>
      messages({ base: { 'docs/s.md': source, 'docs/t.md': T_BASE }, head: { 'docs/t.md': T_HEAD } });

    test('english-conversion-rulebook/AC-3: a link inside a code span that wraps lines is no link candidate', async () => {
      expect(await run('# S\n\nSee `\n[Old](t.md#old)\n` for the old form.\n')).toEqual([]);
    });

    test('english-conversion-rulebook/AC-3: a quote inside a code span that wraps lines is no quote candidate', async () => {
      expect(await run('# S\n\nSee `\n"Old" in docs/t.md\n` for the old form.\n')).toEqual([]);
    });

    test('english-conversion-rulebook/AC-3: a link after a span that closes on its line and opens another is still reported', async () => {
      const source = '# S\n\ntext `code\nmore` and [Old](t.md#old) and `x` end\n';
      expect(await run(source)).toEqual([linkHit('docs/s.md', 4, 't.md#old')]);
    });

    test('english-conversion-rulebook/AC-3: a quote after a span that closes on its line and opens another is still reported', async () => {
      const source = '# S\n\ntext `code\nmore` and "Old" and `x` in docs/t.md\n';
      expect(await run(source)).toEqual([sectionHit('docs/s.md', 4, 'Old', 'docs/t.md')]);
    });

    test('english-conversion-rulebook/AC-3: the line number of a hit after a multi-line span is the line of the link', async () => {
      const source = '# S\n\nA `span\nacross\nthree lines` ends,\nthen [Old](t.md#old) follows.\n';
      expect(await run(source)).toEqual([linkHit('docs/s.md', 6, 't.md#old')]);
    });

    test('english-conversion-rulebook/AC-3: a lone backtick before a blank line does not swallow the link of the next paragraph', async () => {
      expect(await run('# S\n\nA lone ` tick\n\n[Old](t.md#old) and `x`\n')).toEqual([
        linkHit('docs/s.md', 5, 't.md#old'),
      ]);
    });
  });

  describe('a quote belongs to every target path on its line (the shape of .claude/agents/reviewer.md:22)', () => {
    const LINE = '# R\n\nRead `docs/s.md:12` and "Padparameters en foutvolgorde" in `docs/gouden-pad.md`.\n';
    const GOLDEN = (title: string): string => `# Golden path\n\n## ${title}\n`;
    const S = '# S\n\n## Something else\n';

    test('english-conversion-rulebook/AC-3: translating the quote only is reported once, for docs/gouden-pad.md and not docs/s.md', async () => {
      const found = await messages({
        base: {
          '.claude/agents/r.md': LINE,
          'docs/s.md': S,
          'docs/gouden-pad.md': GOLDEN('Padparameters en foutvolgorde'),
        },
        head: {
          '.claude/agents/r.md': LINE.replace('Padparameters en foutvolgorde', 'Path parameters and error order'),
        },
      });
      expect(found).toEqual([
        sectionHit('.claude/agents/r.md', 3, 'Path parameters and error order', 'docs/gouden-pad.md'),
      ]);
    });

    test('english-conversion-rulebook/AC-3: renaming the heading in docs/gouden-pad.md only is reported too', async () => {
      const found = await messages({
        base: {
          '.claude/agents/r.md': LINE,
          'docs/s.md': S,
          'docs/gouden-pad.md': GOLDEN('Padparameters en foutvolgorde'),
        },
        head: { 'docs/gouden-pad.md': GOLDEN('Path parameters and error order') },
      });
      expect(found).toEqual([
        sectionHit('.claude/agents/r.md', 3, 'Padparameters en foutvolgorde', 'docs/gouden-pad.md'),
      ]);
    });

    test('english-conversion-rulebook/AC-3: a quote that resolves at any one target on its line is not unresolved', async () => {
      // Both targets exist; the quote resolves only at gouden-pad.md. Renaming a section of docs/s.md changes nothing.
      const found = await messages({
        base: {
          '.claude/agents/r.md': LINE,
          'docs/s.md': S,
          'docs/gouden-pad.md': GOLDEN('Padparameters en foutvolgorde'),
        },
        head: { 'docs/s.md': '# S\n\n## Renamed\n' },
      });
      expect(found).toEqual([]);
    });
  });
});

// --- AC-4: relative verdicts, the key rule and the lost-key rule -----------------------------------------------------

const T = (...names: string[]): string => `# T\n\n${names.map((n) => `## ${n}\n\ntext\n`).join('\n')}`;
const quoteLine = (name: string): string => `See "${name}" in \`docs/t.md\`.`;
/** A source of `docs/a.md` with the given lines on lines 3, 5, 7, ... */
const SRC = (...lines: string[]): string => `# A\n\n${lines.join('\n\n')}\n`;

describe('english-conversion-rulebook/AC-4: relative verdicts', () => {
  test('english-conversion-rulebook/AC-4: a base that is already broken stays green, also with a new quote naming no section', async () => {
    const base = {
      'docs/gouden-pad.md': '# Golden path\n\n## Something\n',
      'docs/a.md':
        '# A\n\nSee "Nieuwe resource" in `docs/gouden-pad.md`.\n\nSee [x](gouden-pad.md#no-such-fragment).\n',
      'docs/other.md': '# O\n\n',
    };
    const head = {
      'docs/other.md': '# O\n\nAlso "Nobody home" in `docs/gouden-pad.md`.\n',
    };
    expect(await messages({ base, head })).toEqual([]);
  });

  test('english-conversion-rulebook/AC-4: deleting one resolving reference and breaking another of the same pair reports the broken one', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha', 'Beta'),
        'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Beta')),
      },
      head: {
        'docs/t.md': T('Alpha', 'Gamma'),
        'docs/a.md': SRC(quoteLine('Beta')),
      },
    });
    expect(found).toEqual([sectionHit('docs/a.md', 3, 'Beta', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-4: key rule: a renamed heading, the link kept and a second working link added is reported', async () => {
    const found = await messages({
      base: {
        'AGENTS.md': AGENTS_BASE,
        'docs/a.md': '# A\n\n[old](../AGENTS.md#werkafspraken)\n',
      },
      head: {
        'AGENTS.md': AGENTS_RENAMED,
        'docs/a.md': '# A\n\n[old](../AGENTS.md#werkafspraken)\n\n[new](../AGENTS.md#working-agreements)\n',
      },
    });
    expect(found).toEqual([linkHit('docs/a.md', 3, '../AGENTS.md#werkafspraken')]);
  });

  test('english-conversion-rulebook/AC-4: lost-key rule: a translated quote while the target stays, plus a working quote of another section, is reported', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha', 'Beta'),
        'docs/a.md': SRC(quoteLine('Alpha')),
      },
      head: {
        'docs/a.md': SRC(quoteLine('Alfa'), quoteLine('Beta')),
      },
    });
    expect(found).toEqual([sectionHit('docs/a.md', 3, 'Alfa', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-4: lost-key rule: two quotes of one section, one translated (R(k) from 2 to 1), reports that line', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha'),
        'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Alpha')),
      },
      head: {
        'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Alfa')),
      },
    });
    expect(found).toEqual([sectionHit('docs/a.md', 5, 'Alfa', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-4: K1: an already broken name once more at the head, while a key loses a candidate, is reported (multiset, not set)', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha'),
        'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Ghost')),
      },
      head: {
        'docs/a.md': SRC(quoteLine('Ghost'), quoteLine('Ghost')),
      },
    });
    expect(found).toEqual([sectionHit('docs/a.md', 5, 'Ghost', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-4: K1: the already broken name at the same count while a key loses a candidate stays green', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha'),
        'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Ghost')),
      },
      head: {
        'docs/a.md': SRC(quoteLine('Ghost')),
      },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-4: two quotes of one section, one deleted, reports nothing', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha'),
        'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Alpha')),
      },
      head: { 'docs/a.md': SRC(quoteLine('Alpha')) },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-4: known limit k-a: deleting a resolving quote and adding a quote naming no section in the same pair is red', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha', 'Beta'),
        'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Beta')),
      },
      head: { 'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Nowhere')) },
    });
    expect(found).toEqual([sectionHit('docs/a.md', 5, 'Nowhere', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-4: known limit k-b: translating a quote and adding a working quote of the same section in the same source is green', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha'),
        'docs/a.md': SRC(quoteLine('Alpha')),
      },
      head: { 'docs/a.md': SRC(quoteLine('Alfa'), quoteLine('Alpha')) },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-4: a new quote naming no section while no key loses a candidate is green', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha'),
        'docs/a.md': SRC(quoteLine('Alpha')),
      },
      head: { 'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Nowhere')) },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-4: K1: the lost-key rule needs a non-empty multiset difference, not a rising U', async () => {
    // U is 1 at the base ("Zzz", already broken) and 1 at the head ("Alfa"); R(Alpha) drops from 1 to 0 and the
    // unresolved candidate "Alfa" is new, so the pair is red although U did not rise.
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha'),
        'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Zzz')),
      },
      head: { 'docs/a.md': SRC(quoteLine('Alfa')) },
    });
    expect(found).toEqual([sectionHit('docs/a.md', 3, 'Alfa', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-4: an unresolved candidate that is in the base too is not reported again after a deletion', async () => {
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha'),
        'docs/a.md': SRC(quoteLine('Alpha'), quoteLine('Zzz')),
      },
      head: { 'docs/a.md': SRC(quoteLine('Zzz')) },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-4: K2: when both rules fire, the candidate line is reported once', async () => {
    // The heading is renamed and the quote stays: the key rule fires (same name, no longer resolves) and the lost-key
    // rule fires too (R(k) drops, the multiset difference holds the quote). One hit for the line.
    const quoteOnly = await hits({
      base: { 'docs/t.md': T('Alpha'), 'docs/a.md': SRC(quoteLine('Alpha')) },
      head: { 'docs/t.md': T('Renamed') },
    });
    expect(quoteOnly.map((v) => v.message)).toEqual([sectionHit('docs/a.md', 3, 'Alpha', 'docs/t.md')]);
    // The same for a link.
    const link = await hits({
      base: { 'AGENTS.md': AGENTS_BASE, 'docs/a.md': A_BASE },
      head: { 'AGENTS.md': AGENTS_RENAMED },
    });
    expect(link.map((v) => v.message)).toEqual([linkHit('docs/a.md', 3, '../AGENTS.md#werkafspraken')]);
  });

  test('english-conversion-rulebook/AC-4: links and quotes are judged separately', async () => {
    // A deleted link must not excuse a broken quote of the same pair, and the reverse.
    const found = await messages({
      base: {
        'docs/t.md': '# T\n\n## Alpha\n\n## Beta\n',
        'docs/a.md': '# A\n\n[x](t.md#alpha)\n\nSee "Beta" in `docs/t.md`.\n',
      },
      head: {
        'docs/t.md': '# T\n\n## Alpha\n\n## Gamma\n',
        'docs/a.md': '# A\n\nSee "Beta" in `docs/t.md`.\n',
      },
    });
    expect(found).toEqual([sectionHit('docs/a.md', 3, 'Beta', 'docs/t.md')]);
  });

  test('english-conversion-rulebook/AC-4: the verdict is per pair of source and target', async () => {
    // docs/a.md loses a resolving reference to docs/t.md; the new unresolved quote names docs/u.md, another pair.
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha'),
        'docs/u.md': T('Other'),
        'docs/a.md': SRC(quoteLine('Alpha')),
      },
      head: { 'docs/a.md': SRC('See "Nowhere" in `docs/u.md`.') },
    });
    expect(found).toEqual([]);
  });
});

// --- AC-5: excluded sources, code spans and fenced blocks --------------------------------------------------------------

describe('english-conversion-rulebook/AC-5: sources', () => {
  const link = (up: string): string => `# H\n\n[x](${up}AGENTS.md#werkafspraken)\n`;
  const EXCLUDED: [string, string][] = [
    ['docs/reviews/r.md', '../../'],
    ['docs/roadmap-archief.md', '../'],
    ['docs/template-changelog.md', '../'],
    ['docs/template-changelog.d/entry.md', '../../'],
    ['CHANGELOG.md', ''],
  ];

  test.each(EXCLUDED)(
    'english-conversion-rulebook/AC-5: a broken reference in %s is not reported',
    async (file, up) => {
      const found = await messages({
        base: { 'AGENTS.md': AGENTS_BASE, [file]: link(up) },
        head: { 'AGENTS.md': AGENTS_RENAMED },
      });
      expect(found).toEqual([]);
    },
  );

  test.each([
    ['docs/template/specs/s.md', '../../../'],
    ['docs/template/adr/0001-x.md', '../../../'],
  ])('english-conversion-rulebook/AC-5: the same break in %s is reported', async (file, up) => {
    const found = await messages({
      base: { 'AGENTS.md': AGENTS_BASE, [file]: link(up) },
      head: { 'AGENTS.md': AGENTS_RENAMED },
    });
    expect(found).toEqual([linkHit(file, 3, `${up}AGENTS.md#werkafspraken`)]);
  });

  test('english-conversion-rulebook/AC-5: a reference inside a fenced block is not read', async () => {
    const fenced = '# A\n\n```md\n[x](../AGENTS.md#werkafspraken)\nSee "Werkafspraken" in `AGENTS.md`.\n```\n';
    const found = await messages({
      base: { 'AGENTS.md': AGENTS_BASE, 'docs/a.md': fenced },
      head: { 'AGENTS.md': AGENTS_RENAMED },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-5: a heading inside a fenced block of the target is no anchor', async () => {
    // At the base the only `## Werkafspraken` is in a fence, so the link is already broken and never blocks.
    const fencedTarget = '# AGENTS\n\n```md\n## Werkafspraken\n```\n';
    const found = await messages({
      base: { 'AGENTS.md': fencedTarget, 'docs/a.md': A_BASE },
      head: { 'AGENTS.md': '# AGENTS\n\n```md\n## Other\n```\n' },
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-5: the output is sorted by file and line', async () => {
    const quote = (name: string): string => `See "${name}" in \`docs/t.md\`.`;
    const found = await messages({
      base: {
        'docs/t.md': T('Alpha', 'Beta'),
        'docs/z.md': SRC(quote('Alpha')),
        'docs/b.md': SRC(quote('Alpha'), quote('Beta')),
      },
      head: { 'docs/t.md': T('Gamma') },
    });
    expect(found).toEqual([
      sectionHit('docs/b.md', 3, 'Alpha', 'docs/t.md'),
      sectionHit('docs/b.md', 5, 'Beta', 'docs/t.md'),
      sectionHit('docs/z.md', 3, 'Alpha', 'docs/t.md'),
    ]);
  });

  test('english-conversion-rulebook/AC-5: only tracked files count: an untracked source is not read', async () => {
    const mod = await load();
    const dir = repo({ base: { 'AGENTS.md': AGENTS_BASE }, head: { 'AGENTS.md': AGENTS_RENAMED } });
    write(dir, { 'docs/untracked.md': A_BASE });
    expect(await mod.docRefsViolations(dir)).toEqual([]);
  });

  test('english-conversion-rulebook/AC-5: the working tree is compared, not only the head commit', async () => {
    const found = await messages({
      base: { 'AGENTS.md': AGENTS_BASE, 'docs/a.md': A_BASE },
      head: { 'AGENTS.md': AGENTS_RENAMED },
      uncommitted: true,
    });
    expect(found).toEqual([linkHit('docs/a.md', 3, '../AGENTS.md#werkafspraken')]);
  });
});

// --- AC-6: no merge-base, the committed repository, run on its own -----------------------------------------------------

describe('english-conversion-rulebook/AC-6: base and entry point', () => {
  test('english-conversion-rulebook/AC-6: without a merge-base the channel returns the hit `doc-refs: no merge-base, cannot compare`', async () => {
    const found = await hits({
      base: { 'AGENTS.md': AGENTS_BASE, 'docs/a.md': A_BASE },
      head: {},
      withoutOrigin: true,
    });
    expect(found.map((v) => v.message)).toEqual(['doc-refs: no merge-base, cannot compare']);
  });

  test('english-conversion-rulebook/AC-6: a committed repository where head equals the base returns nothing, also with a broken reference', async () => {
    const found = await messages({
      base: { 'AGENTS.md': AGENTS_RENAMED, 'docs/a.md': A_BASE },
      head: {},
    });
    expect(found).toEqual([]);
  });

  test('english-conversion-rulebook/AC-6: the committed repository is green', async () => {
    const mod = await load();
    expect(await mod.docRefsViolations(ROOT)).toEqual([]);
  });

  describe('an unreadable git read is red, never green (the channel fails closed)', () => {
    const base = { 'docs/t.md': '# T\n\n## Alpha\n', 'docs/a.md': '# A\n\nSee "Alpha" in `docs/t.md`.\n\nbase only\n' };
    const head = { 'docs/a.md': '# A\n\nSee "Alpha" in `docs/t.md`.\n\nhead\n' };

    function gitOut(dir: string, ...args: string[]): string {
      const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', env: ENV });
      expect(r.status, `git ${args.join(' ')}: ${r.stderr}`).toBe(0);
      return r.stdout.trim();
    }
    /** Delete a loose object (the repositories here have no packs). */
    function removeObject(dir: string, id: string): void {
      const file = path.join(dir, '.git/objects', id.slice(0, 2), id.slice(2));
      expect(existsSync(file), `loose object ${id} exists`).toBe(true);
      rmSync(file, { force: true });
    }
    async function run(dir: string): Promise<Violation[]> {
      const found = await (await load()).docRefsViolations(dir);
      expect(new Set(found.map((v) => v.key)).size, 'keys are unique').toBe(found.length);
      return found;
    }

    test('english-conversion-rulebook/AC-6: a base blob that is missing (cat-file reports missing) gives `doc-refs: cannot read the base`', async () => {
      const dir = repo({ base, head });
      removeObject(dir, gitOut(dir, 'rev-parse', 'refs/remotes/origin/main:docs/a.md'));
      const found = await run(dir);
      expect(found.map((v) => v.message)).toEqual([expect.stringMatching(/^doc-refs: cannot read the base/)]);
      expect(found[0]?.key).not.toBe('');
    });

    test('english-conversion-rulebook/AC-6: a base tree that is missing (ls-tree fails) gives `doc-refs: cannot read the base`', async () => {
      const dir = repo({ base, head });
      removeObject(dir, gitOut(dir, 'rev-parse', 'refs/remotes/origin/main^{tree}'));
      const found = await run(dir);
      expect(found.map((v) => v.message)).toEqual([expect.stringMatching(/^doc-refs: cannot read the base/)]);
    });

    test('english-conversion-rulebook/AC-6: a corrupt index (ls-files fails) gives `doc-refs: cannot read the head`', async () => {
      const dir = repo({ base, head });
      writeFileSync(path.join(dir, '.git/index'), 'not an index');
      const found = await run(dir);
      expect(found.length, 'red, not green').toBeGreaterThan(0);
      expect(found.some((v) => /^doc-refs: cannot read the head/.test(v.message))).toBe(true);
    });
  });

  test('english-conversion-rulebook/AC-6: run on its own the module prints `doc-refs: run through pnpm ratchet` and exits 1', () => {
    expect(existsSync(MODULE), 'scripts/kit/doc-refs.mjs does not exist yet').toBe(true);
    const result = spawnSync(process.execPath, [MODULE], { cwd: ROOT, encoding: 'utf8' });
    expect(result.stderr).toContain('doc-refs: run through pnpm ratchet');
    expect(result.status).toBe(1);
  });
});
