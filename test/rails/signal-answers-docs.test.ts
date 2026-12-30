import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec signal-answers AC-11: the PR template asks for the answers under `## Signals`, and agent-doorloop says who checks
// and copies them. Markdown text checks only (R-CODE-01: no regex over code).
const root = path.join(import.meta.dirname, '../..');
const read = (file: string): string => readFileSync(path.join(root, file), 'utf8');

/** The text under a heading, from the line after it to the next `## ` heading (or the end). */
function sectionOf(markdown: string, heading: string): string | null {
  const lines = markdown.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

describe('signal-answers/AC-11: the PR template', () => {
  const template = read('.github/pull_request_template.md');
  const headings = template.split('\n').filter((line) => line.startsWith('## '));

  test('signal-answers/AC-11: a ## Signals heading comes after ## Evidence', () => {
    expect(headings).toContain('## Signals');
    expect(headings.indexOf('## Signals')).toBeGreaterThan(headings.indexOf('## Evidence'));
  });

  test('signal-answers/AC-11: the heading carries a comment', () => {
    const body = sectionOf(template, '## Signals') ?? '';

    expect(body).toContain('<!--');
    expect(body).toContain('-->');
  });

  test('signal-answers/AC-11: the comment names both answer forms per non-zero line, one line each', () => {
    const body = sectionOf(template, '## Signals') ?? '';

    expect(body).toContain('`<label>: Circumvention: none`');
    expect(body).toContain('`<label>: signal <file>:<line>`');
    expect(body.toLowerCase()).toContain("copy the reviewer's answer");
    expect(body.toLowerCase()).toContain('non-zero line');
    expect(body.toLowerCase()).toContain('one line each');
  });

  test('signal-answers/AC-11: the comment names no Dutch form, because none is read', () => {
    expect((sectionOf(template, '## Signals') ?? '').toLowerCase()).not.toContain('dutch');
  });

  test("signal-answers/AC-11: the comment says a circumvention needs the owner's approving review on the head first", () => {
    const body = (sectionOf(template, '## Signals') ?? '').toLowerCase();

    expect(body).toContain('circumvention needs');
    expect(body).toContain("owner's approving review");
    expect(body).toContain('on the head');
  });
});

describe('signal-answers/AC-11: review-checklists', () => {
  const line =
    (sectionOf(read('docs/operations/review-checklists.md'), '## Way of working') ?? '')
      .split('\n')
      .find((text) => text.includes('`## Signals`')) ?? '';

  test('signal-answers/AC-11: the Way of working signals line is found', () => {
    expect(line).not.toBe('');
  });

  test('signal-answers/AC-11: a circumvention waits for the approving review on the head, not for a PR comment or review', () => {
    expect(line).toContain('approving review on the head');
    expect(line).not.toContain('PR comment or review');
  });
});

describe('signal-answers/AC-11: agent-doorloop', () => {
  const paragraph =
    read('docs/operations/agent-walkthrough.md')
      .split('\n\n')
      .find((block) =>
        block.includes('Before every review the main session runs `node scripts/kit/review-package.mjs`'),
      ) ?? '';

  test('signal-answers/AC-11: the review package paragraph is found and still names the Signals block', () => {
    expect(paragraph).toContain('`## Signals` heading after `## Spec`');
  });

  test('signal-answers/AC-11: it says the SubagentStop gate checks the answers', () => {
    expect(paragraph).toContain('SubagentStop');
    expect(paragraph.toLowerCase()).toContain('checks the answers');
  });

  test('signal-answers/AC-11: it says the main session copies them under ## Signals in the PR description, which pnpm pr:merge checks', () => {
    expect(paragraph).toContain('copies them under `## Signals` in the PR description');
    expect(paragraph).toContain('`pnpm pr:merge`');
  });
});
