import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { derived } from '../../rails/hooks/lib/padtabel.mjs';
import { docsShrink, docsMessages } from '../../scripts/kit/check-docs.mjs';
import { definitions, readList, normMessages, normViolations } from '../../scripts/kit/normen.mjs';

// Spec krimp-op-normen (ADR 0067): every R-id that disappears from the rulebook is on docs/normen-vervallen.md.
const root = process.cwd();
const HEADING = '# Dropped norms\n\nExplanation.\n';
const BOOK =
  '# Framework\n\n## 9. Docs\n\n- **R-DOC-01** A rule.\n- **R-DOC-02** Another rule.\n- **R-DOC-03a** With a letter.\n';
const without = (id: string) =>
  BOOK.split('\n')
    .filter((r) => !r.includes(`**${id}**`))
    .join('\n');
const list = (lines: string, filePath = 'docs/framework.md') => `${HEADING}\n## ${filePath}\n\n${lines}`;

function check(now: { book?: string | null; list?: string | null; oldList?: string | null }) {
  return normViolations({
    book: { old: BOOK, fresh: now.book === undefined ? BOOK : now.book },
    list: {
      old: now.oldList === undefined ? HEADING : now.oldList,
      fresh: now.list === undefined ? HEADING : now.list,
    },
    bytes: { old: {}, fresh: {} },
  }).map(({ message }) => message);
}

describe('krimp-op-normen/AC-1: every disappeared R-id is on the list', () => {
  test('krimp-op-normen/AC-1 a dropped R-id without a line is red, also when the book grows', () => {
    const out = check({ book: `${without('R-DOC-02')}\n${'x'.repeat(5000)}\n` });
    expect(out.join('\n')).toContain('R-DOC-02 disappeared');
  });

  test.each([
    ['moved', '- R-DOC-02 → R-DOC-01\n'],
    ['dropped with a reason', '- R-DOC-02 → geschrapt: duplicate of the lint\n'],
  ])('krimp-op-normen/AC-1 %s: green', (_name, line) => {
    expect(check({ book: without('R-DOC-02'), list: list(line) })).toStrictEqual([]);
  });

  test('krimp-op-normen/AC-1 a letter R-id counts as a definition', () => {
    expect(check({ book: without('R-DOC-03a') }).join('\n')).toContain('R-DOC-03a disappeared');
  });

  test.each([
    ['in a code block', '```\n- **R-DOC-09** X\n```\n'],
    ['in a tilde code block', '~~~\n- **R-DOC-09** X\n~~~\n'],
    ['in an HTML comment', '<!--\n- **R-DOC-09** X\n-->\n'],
  ])('krimp-op-normen/AC-1 a definition %s does not count', (_name, block) => {
    expect([...definitions(`${BOOK}${block}`).ids.keys()]).not.toContain('R-DOC-09');
    expect(check({ book: `${without('R-DOC-02')}${block.replace('R-DOC-09', 'R-DOC-02')}` }).join('\n')).toContain(
      'R-DOC-02 disappeared',
    );
  });

  test.each([
    ['star as bullet', '* **R-DOC-07** X\n'],
    ['space inside the bold', '- ** R-DOC-07** X\n'],
    ['indented', '  - **R-DOC-07** X\n'],
    ['space before the closing bold', '- **R-DOC-07 ** X\n'],
    ['without a bullet', '**R-DOC-07** X\n'],
    ['numbered', '1. **R-DOC-07** X\n'],
  ])('krimp-op-normen/AC-1 a line that looks like a definition (%s): red', (_name, line) => {
    expect(check({ book: `${BOOK}${line}` }).join('\n')).toContain('looks like a definition');
  });

  test('krimp-op-normen/AC-1 a duplicate definition and a continuation line: red', () => {
    expect(check({ book: `${BOOK}- **R-DOC-01** Again.\n` }).join('\n')).toContain('more than once');
    expect(check({ book: `${BOOK}- **R-DOC-04** X\n  continued\n` }).join('\n')).toContain('continuation line');
  });

  test('krimp-op-normen/AC-1 a comment inside the line leaves the definition standing', () => {
    expect([...definitions('- **R-DOC-09** Rule <!-- note -->\n').ids.keys()]).toStrictEqual(['R-DOC-09']);
  });

  test('krimp-op-normen/AC-1 comments are read from left to right, not replaced away', () => {
    // `<!<!---->--` shows `<!--` as text; that opens no comment, so the next line stays visible.
    expect([...definitions('<!<!---->--\n- **R-DOC-09** Rule\n').ids.keys()]).toStrictEqual(['R-DOC-09']);
    expect([...definitions('<!-- a --> x <!-- b\n- **R-DOC-09** Rule\n-->\n').ids.keys()]).toStrictEqual([]);
  });

  test('krimp-op-normen/AC-1 a longer code fence does not close on a shorter fence', () => {
    const block = '````\n```\n- **R-DOC-09** X\n````\n';
    expect([...definitions(block).ids.keys()]).not.toContain('R-DOC-09');
  });

  test('krimp-op-normen/AC-1 a fence with text after it does not close a code block', () => {
    const block = '```markdown\n```example\n- **R-DOC-09** X\n```\n';
    expect([...definitions(block).ids.keys()]).not.toContain('R-DOC-09');
  });

  test('krimp-op-normen/AC-1 an indented code block directly under a definition is a continuation line', () => {
    expect(definitions('- **R-DOC-04** X\n    ```\n    y\n    ```\n').errors.join('\n')).toContain('continuation line');
  });

  test('krimp-op-normen/AC-1 rulebook removed: every R-id disappeared', () => {
    expect(check({ book: null }).filter((m) => m.includes('disappeared'))).toHaveLength(3);
  });

  test('krimp-op-normen/AC-1 an R-id that comes back elsewhere in the book has not disappeared', () => {
    const moved = `${without('R-DOC-01')}\n## 10. Elsewhere\n\n- **R-DOC-01** A rule.\n`;
    expect(check({ book: moved })).toStrictEqual([]);
  });
});

describe('krimp-op-normen/AC-2: targets on the list', () => {
  test.each([
    ['a reason of one word', '- R-DOC-02 → geschrapt: gone\n', 'three words'],
    ['everything → geschrapt: .', '- everything → geschrapt: .\n', 'three words'],
    ['a reason of only punctuation', '- R-DOC-02 → geschrapt: . . .\n', 'three words'],
    ['an unknown target', '- R-DOC-02 → R-DOC-99\n', 'R-DOC-99'],
    ['no R-id and no drop keyword', '- R-DOC-02 → elsewhere\n', 'no R-id'],
  ])('krimp-op-normen/AC-2 %s: red', (_name, line, named) => {
    expect(check({ book: without('R-DOC-02'), list: list(line) }).join('\n')).toContain(named);
  });

  test('krimp-op-normen/AC-2 an R-id that still exists, or stands on the left twice: red', () => {
    expect(check({ list: list('- R-DOC-01 → geschrapt: really no longer needed\n') }).join('\n')).toContain(
      'still defined',
    );
    const double = list('- R-DOC-02 → R-DOC-01\n- R-DOC-02 → geschrapt: away with it anyway\n');
    expect(check({ book: without('R-DOC-02'), list: double }).join('\n')).toContain('twice');
  });

  test('krimp-op-normen/AC-2 a chain of renumberings stays valid; a cycle does not', () => {
    const book = without('R-DOC-02').replace('R-DOC-01', 'R-DOC-12');
    const chain = list('- R-DOC-02 → R-DOC-01\n- R-DOC-01 → R-DOC-12\n');
    expect(check({ book, list: chain })).toStrictEqual([]);
    const toDropped = list('- R-DOC-02 → R-DOC-05\n- R-DOC-05 → geschrapt: later proved redundant after all\n');
    expect(check({ book: without('R-DOC-02'), list: toDropped })).toStrictEqual([]);
    const circle = list('- R-DOC-02 → R-DOC-05\n- R-DOC-05 → R-DOC-02\n');
    expect(check({ book: without('R-DOC-02'), list: circle }).join('\n')).toContain('circular reference');
  });
});

describe('krimp-op-normen/AC-3: byte threshold with the list as the only place', () => {
  const shrink = (listText: string, old = HEADING) =>
    normViolations({
      book: { old: BOOK, fresh: BOOK },
      list: { old, fresh: listText },
      bytes: { old: { 'AGENTS.md': 8000 }, fresh: { 'AGENTS.md': 5000 } },
    });

  test('krimp-op-normen/AC-3 without a new line red, with a new line under an existing heading green', () => {
    expect(shrink(HEADING)).toHaveLength(1);
    const earlier = list('- old line → geschrapt: was already there before\n', 'AGENTS.md');
    expect(shrink(earlier, earlier)).toHaveLength(1);
    expect(shrink(`${earlier}- second line → R-DOC-01\n`, earlier)).toStrictEqual([]);
  });

  test('krimp-op-normen/AC-3 a line with an empty old entry does not count as inventory', () => {
    expect(shrink(list('-   → R-DOC-01\n', 'AGENTS.md')).length).toBeGreaterThan(0);
  });
});

describe('krimp-op-normen/AC-4: the form of the list, and it never shrinks', () => {
  test.each([
    ['a code block', `${HEADING}\n## AGENTS.md\n\n\`\`\`\n- a → R-DOC-01\n\`\`\`\n`],
    ['an HTML comment', `${HEADING}\n<!-- x -->\n`],
    ['an indented line', `${HEADING}\n## AGENTS.md\n\n  - a → R-DOC-01\n`],
    ['other text after the explanation', `${HEADING}\n## AGENTS.md\n\nJust some text.\n`],
    ['a list line in the explanation', `# Dropped norms\n\n- a → R-DOC-01\n`],
    ['an empty old entry', `${HEADING}\n## AGENTS.md\n\n-   → R-DOC-01\n`],
  ])('krimp-op-normen/AC-4 %s: red', (_name, text) => {
    expect(readList(text).errors.length).toBeGreaterThan(0);
  });

  test('krimp-op-normen/AC-4 a disappeared or changed line or heading: red', () => {
    const old = list('- R-DOC-02 → geschrapt: duplicate of the lint\n');
    expect(check({ book: without('R-DOC-02'), oldList: old, list: HEADING }).join('\n')).toContain('disappeared');
    const otherwise = list('- R-DOC-02 → geschrapt: duplicate of the typecheck\n');
    expect(check({ book: without('R-DOC-02'), oldList: old, list: otherwise }).join('\n')).toContain('changed');
  });

  test('krimp-op-normen/AC-4 docs/normen-vervallen.md exists, is valid and protected', () => {
    const text = readFileSync('docs/normen-vervallen.md', 'utf8');
    expect(readList(text).errors).toStrictEqual([]);
    // The lists come from the path table (ADR 0079): the path is in the derived gates and voorReview.
    const lists = derived(JSON.parse(readFileSync('.claude/gates.json', 'utf8')));
    expect(lists.gates).toContain('docs/normen-vervallen.md');
    expect(lists.voorReview).toContain('docs/normen-vervallen.md');
    expect(readFileSync('.github/CODEOWNERS', 'utf8')).toMatch(/^\/docs\/normen-vervallen\.md\s/m);
  });
});

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'krimp-op-normen-'));
  dirs.push(dir);
  for (const [filePath, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, filePath)), { recursive: true });
    writeFileSync(path.join(dir, filePath), content);
  }
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  return dir;
}

describe('krimp-op-normen/AC-5: without a base red, locally and in CI', { timeout: 60_000 }, () => {
  // CHANGED (gate-basis/AC-5): without origin/main docs:normen:geen-basis is red locally too (`<wat>: no base: …`; AC text holds);
  // there is no "let op" message in docsMeldingen any more.
  test('krimp-op-normen/AC-5 without origin/main', async () => {
    const dir = repo({ 'docs/framework.md': BOOK });
    const ci = spawnSync(
      process.execPath,
      [
        '-e',
        `import('${path.join(root, 'scripts/kit/check-docs.mjs')}').then(async (m) => console.log(JSON.stringify(await m.docsShrink('.'))))`,
      ],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } },
    );
    expect(ci.stdout).toContain('docs:normen:geen-basis');
    expect(ci.stdout).toContain('no base: ');
    const previous = process.env['GITHUB_ACTIONS'];
    process.env['GITHUB_ACTIONS'] = '';
    try {
      const local = await docsShrink(dir);
      expect(local.map(({ key }) => key)).toStrictEqual(['docs:normen:geen-basis']);
      expect(local[0]?.message).toContain('no base: ');
      expect((await docsMessages(dir)).join('\n')).not.toContain('geen merge-base');
      expect((await docsMessages(dir)).join('\n')).not.toContain('no base:');
    } finally {
      process.env['GITHUB_ACTIONS'] = previous;
    }
  });

  test('krimp-op-normen/AC-5 without a base it does check the form of definitions and list', async () => {
    const dir = repo({
      'docs/framework.md': `${BOOK}- **R-DOC-01** Duplicate.\n`,
      'docs/normen-vervallen.md': `${HEADING}<!-- x -->\n`,
    });
    const out = (await docsShrink(dir)).map(({ message }) => message).join('\n');
    expect(out).toContain('more than once');
    expect(out).toContain('HTML comment');
  });

  test('krimp-op-normen/AC-5 a disappeared R-id stays red after ratchet --update (never in the baseline)', () => {
    const dir = repo({
      'docs/framework.md': BOOK,
      'docs/normen-vervallen.md': HEADING,
      'package.json': JSON.stringify({ scripts: {} }),
      'src/leeg.ts': 'export {};\n',
      '.kit/baseline.json': '{}\n',
    });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(path.join(dir, 'docs/framework.md'), without('R-DOC-02'));
    git(dir, 'commit', '-qam', 'drop');
    const ratchet = (...args: string[]) =>
      spawnSync(process.execPath, [path.join(root, 'scripts/kit/ratchet.mjs'), ...args], {
        cwd: dir,
        encoding: 'utf8',
      });
    expect(ratchet('--update').status).toBe(0);
    const r = ratchet();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('R-DOC-02');
  });

  test('krimp-op-normen/AC-5 against the merge base: a dropped R-id is red', async () => {
    const dir = repo({ 'docs/framework.md': BOOK, 'docs/normen-vervallen.md': HEADING });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(path.join(dir, 'docs/framework.md'), without('R-DOC-02'));
    git(dir, 'commit', '-qam', 'drop');
    expect((await docsShrink(dir)).map(({ message }) => message).join('\n')).toContain('R-DOC-02 disappeared');
  });
});

describe('krimp-op-normen/AC-6: notice on a changed definition and the reviewer checks it', () => {
  test('krimp-op-normen/AC-6 a changed definition line gives a notice, not a violation', () => {
    const hollowed = BOOK.replace('A rule.', 'Something.');
    expect(normMessages({ old: BOOK, fresh: hollowed }).join('\n')).toContain('R-DOC-01');
    expect(check({ book: hollowed })).toStrictEqual([]);
    expect(normMessages({ old: BOOK, fresh: BOOK })).toStrictEqual([]);
  });
});
