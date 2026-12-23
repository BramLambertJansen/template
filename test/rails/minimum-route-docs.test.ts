import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { routeLine } from '../../scripts/kit/route.mjs';
import { expectAbsent } from '../support/absence';

// Spec minimum-route/AC-5 (PR 1): the PR template asks for the route line, and the texts say that `pr:merge` checks it.
const ROOT = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');
const TEMPLATE_LINE = 'Route: <lite|full|ultra>: <reason>';
const NOT_SEEN = /(does not|doesn't|cannot) see (the route|that)/i;

/** The text from the line that matches `start` up to the next line that matches `end`. */
function part(file: string, start: RegExp, end: RegExp): string {
  const lines = read(file).split('\n');
  const from = lines.findIndex((line) => start.test(line));
  expect(from, `${file} has ${String(start)}`).toBeGreaterThanOrEqual(0);
  const length = lines.slice(from + 1).findIndex((line) => end.test(line));
  return lines.slice(from, length === -1 ? undefined : from + 1 + length).join('\n');
}

describe('minimum-route/AC-5: the PR template', () => {
  test('minimum-route/AC-5: the route line stands under "What and why", outside a comment', () => {
    const section = part('.github/pull_request_template.md', /^## What and why$/, /^## /);

    const outside = section.split(/<!--[\s\S]*?-->/).flatMap((text) => text.split('\n'));

    expect(outside).toContain(TEMPLATE_LINE);
  });

  test('minimum-route/AC-5: the unfilled template is refused, the filled one gives its route', () => {
    const template = read('.github/pull_request_template.md');

    expect(routeLine(template)).toStrictEqual({ problem: 'malformed' });
    expect(routeLine(template.replace(TEMPLATE_LINE, 'Route: full: a new page'))).toStrictEqual({
      route: 'full',
      reason: 'a new page',
    });
  });
});

describe('minimum-route/AC-5: the texts say that pr:merge refuses ultra and a missing line', () => {
  test.each([
    ['R-REPO-01', 'docs/framework.md', /^- \*\*R-REPO-01\*\*/, /^- \*\*R-REPO-02\*\*/],
    ['ADR 0126 point 5', 'docs/template/adr/0126-three-work-routes.md', /^5\. \*\*Ultra/, /^## /],
    ['the paragraph on who merges', 'docs/operations/agent-doorloop.md', /^reviewer; no check tests them/, /^$/],
    ['the skill opleveren', '.claude/skills/opleveren/SKILL.md', /^## Merging$/, /^## /],
  ] as const)('minimum-route/AC-5: %s', (...[, file, start, end]) => {
    const text = part(file, start, end).replace(/\s+/g, ' ');
    const sentences = text.split(/(?<=[.;]) /).filter((sentence) => /refus/i.test(sentence));

    expect(sentences.filter((sentence) => /\bultra\b/i.test(sentence))).not.toHaveLength(0);
    expect(sentences.filter((sentence) => /\bline\b/i.test(sentence))).not.toHaveLength(0);
    expectAbsent(text, NOT_SEEN, {
      recognizes: ['the script does not see the route', 'does not see that', 'does not see the route yet'],
    });
  });
});
