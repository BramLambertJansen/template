import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec reviewer-verdict AC-16: the texts name the verdict line and the spec. A claim about the texts themselves.
const read = (file: string) => readFileSync(path.join(import.meta.dirname, '../..', file), 'utf8');

/** The text from the first line that matches `start` up to the next heading of the same or a higher level. */
function section(file: string, start: RegExp): string {
  const lines = read(file).split('\n');
  const from = lines.findIndex((line) => start.test(line));
  if (from === -1) return '';
  const level = /^#+/.exec(lines[from] ?? '')?.[0].length ?? 6;
  const rest = lines.slice(from + 1);
  const end = rest.findIndex((line) => new RegExp(`^#{1,${String(level)}} `).test(line));
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

const line = (file: string, start: string) =>
  read(file)
    .split('\n')
    .find((item) => item.startsWith(start)) ?? '';
const REVIEWER = '.claude/agents/reviewer.md';
const LANDING = '.claude/skills/deliver/landing.md';

describe('reviewer-verdict/AC-16: the texts', () => {
  test.each(['Verdict:', '`approved`', '`approved subject to runner checks`', '`blocked`', 'Verdict: spec only'])(
    'reviewer-verdict/AC-16: section "Report" of reviewer.md names %s',
    (part) => {
      expect(section(REVIEWER, /^## Report$/)).toContain(part);
    },
  );

  test('reviewer-verdict/AC-16: reviewer.md stays within 3900 bytes and names the verdict', () => {
    expect(read(REVIEWER)).toContain('Verdict: <v> <sha>');
    expect(Buffer.byteLength(read(REVIEWER))).toBeLessThanOrEqual(3900);
  });

  test('reviewer-verdict/AC-16: landing.md no longer says the script does not check the approval', () => {
    expect(read(LANDING)).not.toContain('agreement; the script does not check this');
  });

  test.each([
    ['landing.md of deliver', () => section(LANDING, /^## Merging$/)],
    ['R-REPO-01', () => line('docs/framework.md', '- **R-REPO-01**')],
    ['R-ROLE-05', () => line('docs/framework.md', '- **R-ROLE-05**')],
  ])('reviewer-verdict/AC-16: %s names the spec', (_name, text) => {
    expect(text()).toContain('reviewer-verdict');
  });

  test('reviewer-verdict/AC-16: the review package section of agent-walkthrough.md names the spec', () => {
    const doc = read('docs/operations/agent-walkthrough.md');
    // That section has no heading of its own: it runs from the package command up to the next heading.
    const from = doc.indexOf('Before every review the main session runs `node scripts/kit/review-package.mjs`');
    expect(from).toBeGreaterThan(-1);
    const end = doc.indexOf('\n#', from);

    expect(doc.slice(from, end)).toContain('reviewer-verdict');
  });
});
