import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// check-docs rule 12 (lesson #393): under "How (not a norm)" in `.claude/rules/*.md` there is no norm word. A norm
// belongs with an R-id in the rulebook (R-DOC-03); under a heading that calls itself non-binding, no check sees it.

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-hoe-'));
  for (const [file, content] of Object.entries({ 'package.json': '{}', ...files })) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function howNorm(rules: string, file = '.claude/rules/api.md'): Promise<string[]> {
  const violations = await docsViolations(repo({ [file]: rules }));
  return violations.filter(({ key }) => key.includes(':how-norm:')).map(({ key }) => key);
}

const line = (how: string, after = '## Decided, not yet built\n\n- Must still: x.\n') =>
  `# Rules\n\n- Always \`x\`; never \`y\`; only via \`z\`.\n\nHow (not a norm):\n\n${how}\n\n${after}`;

describe('positive control: every norm word under "How (not a norm)" stands out', () => {
  // The table proves that the recognition is broad enough (lesson from #402): every word, also with a
  // capital.
  test.each([
    ['never', '- `x` is never called.'],
    ['never', '- Never call `x`.'],
    ['must', '- Handlers must be thin.'],
    ['only', '- Only via `src/api/app.ts`.'],
    ['forbidden', '- `cors()` is forbidden.'],
    ['forbidden', '- The forbidden `cors()`.'],
    ['exclusively', '- Exclusively via `x`.'],
    ['always', '- Always via `x`.'],
    ['should', '- Handlers should be thin.'],
    ['shall', '- Handlers shall be thin.'],
    ['may-not', '- A handler may not search itself.'],
    ['may-not', '- Handlers may  not search themselves.'],
    ['mandatory', '- A race test is mandatory.'],
    ['mandatory', '- The mandatory race test.'],
  ])('%s in "%s"', async (word, sentence) => {
    expect(await howNorm(line(sentence))).toStrictEqual([`docs:.claude/rules/api.md:how-norm:${word}`]);
  });

  test('in every file under .claude/rules/, also with a second "How" section', async () => {
    const text = `${line('- Rate limit default.')}\nHow (not a norm):\n\n- Never without a test.\n`;

    expect(await howNorm(text, '.claude/rules/web.md')).toStrictEqual(['docs:.claude/rules/web.md:how-norm:never']);
  });

  test.each([
    ['without a colon', 'How (not a norm)'],
    ['as a Markdown heading', '### How (not a norm)'],
    ['bold', '**How (not a norm):**'],
  ])('the heading %s', async (_name, heading) => {
    const text = `# Rules\n\n${heading}\n\n- Never \`x\`.\n`;

    expect(await howNorm(text)).toStrictEqual(['docs:.claude/rules/api.md:how-norm:never']);
  });

  test('text on the line of the heading itself', async () => {
    expect(await howNorm('# Rules\n\nHow (not a norm): only via `x`.\n')).toStrictEqual([
      'docs:.claude/rules/api.md:how-norm:only',
    ]);
  });

  test('a # in a code block does not close the section', async () => {
    expect(await howNorm(line('```bash\n# comment\n```\n\n- Never `x`.'))).toStrictEqual([
      'docs:.claude/rules/api.md:how-norm:never',
    ]);
  });

  test('a phrase across a line break, not across a blank line', async () => {
    expect(await howNorm(line('- The handler may\n  not search itself.'))).toStrictEqual([
      'docs:.claude/rules/api.md:how-norm:may-not',
    ]);
    expect(await howNorm(line('- The handler may.\n\nnot related.'))).toStrictEqual([]);
  });

  test('a ~~~ block with a ``` line in it closes at ~~~', async () => {
    expect(await howNorm(line('~~~markdown\n```\n~~~\n\n- Never search yourself.'))).toStrictEqual([
      'docs:.claude/rules/api.md:how-norm:never',
    ]);
  });

  test('the report names file, line and word, and points to an R-id', async () => {
    const violations = await docsViolations(repo({ '.claude/rules/api.md': line('- Race test.\n- Must be thin.') }));
    const message = violations.find(({ key }) => key.includes(':how-norm:'))?.message ?? '';

    expect(message).toMatch(/^\.claude\/rules\/api\.md:8: "Must"/);
    expect(message).toContain('R-id');
  });
});

describe('allowed: outside the section or not a whole word', () => {
  test.each([
    ['a norm word in the rules above "How"', line('- Rate limit default GET `read`.')],
    ['a norm word after the next ## heading', line('- Race test: exactly one succeeds.')],
    ['a part of a word', line('- A nevertheless; mustard; onlyness; shallow.')],
    ['a norm word in a code span', line('- Run `pnpm test --only x` or `git log --never`.')],
    ['a double-backtick code span with a backtick in it', line('- Run ``pnpm test --only `x` `` locally.')],
    ['a norm word in a code block', line('```bash\npnpm test --only x # must\n```')],
    ['a descriptive word', line('- The check asks for a test and serves as a safety net; Vitest needs it.')],
    ['a section without "How (not a norm)"', '# Rules\n\n- Never `x`.\n\n## Decided\n\n- Only y.\n'],
  ])('%s', async (_name, text) => {
    expect(await howNorm(text)).toStrictEqual([]);
  });

  test('outside .claude/rules/ the heading does not count', async () => {
    expect(await howNorm(line('- Never `x`.'), 'docs/notes.md')).toStrictEqual([]);
  });
});

test('the real .claude/rules/* have no norm word under "How (not a norm)"', async () => {
  const violations = await docsViolations(path.resolve(import.meta.dirname, '../..'));

  expect(violations.filter(({ key }) => key.includes(':how-norm:'))).toStrictEqual([]);
});
