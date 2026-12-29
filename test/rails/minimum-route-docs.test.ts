import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { routeLine } from '../../scripts/kit/route.mjs';
import { expectAbsent } from '../support/absence';

// Spec minimum-route/AC-5 (PR 1): the PR template asks for the route line, and the texts say that `pr:merge` checks it.
// AC-12 (PR 2): the texts on `--route` and the minimum.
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
    ['the paragraph on who merges', 'docs/operations/agent-walkthrough.md', /^reviewer; no check tests them/, /^$/],
    ['the skill deliver', '.claude/skills/deliver/landing.md', /^## Merging$/, /^## /],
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

const flat = (text: string) => text.replace(/\s+/g, ' ');
// CHANGED (deliver/AC-9, R-TEST-02): the skill is `deliver`, with a file per part.
const SKILL = '.claude/skills/deliver/';
const rule = (id: string) => flat(part('docs/framework.md', new RegExp(`^- \\*\\*${id}\\*\\*`), /^(- \*\*R-|## )/));

describe('minimum-route/AC-12: the texts on the chosen route and the minimum', () => {
  test.each([
    ['reviewer.md', () => flat(read('.claude/agents/reviewer.md'))],
    ['the review checklists', () => flat(read('docs/operations/review-checklists.md'))],
    ['R-WORK-02', () => rule('R-WORK-02')],
  ])('minimum-route/AC-12: %s: no --route or below the minimum blocks, up and never down', (_name, source) => {
    const text = source();

    expect(text).toContain('--route');
    expect(text).toMatch(/\btoo low for the work\b/i);
    expect(text).toMatch(/below[^.;]*\bminimum\b/i);
    expect(text).toMatch(/\bblocking\b/i);
    expect(text).toMatch(/\bway down\b/i);
    expect(text).toMatch(/\bdoubt\b/i);
    expect(text).toMatch(/\bnever down\b/i);
  });

  test.each([
    ['the skill deliver', () => read(`${SKILL}pull-request.md`)],
    ['R-WORK-11', () => rule('R-WORK-11')],
  ])('minimum-route/AC-12: %s names --route', (_name, source) => {
    expect(source()).toContain('--route');
  });

  test.each([
    ['the "Merging" part of the skill', () => flat(part(`${SKILL}landing.md`, /^## Merging$/, /^## /))],
    ['R-REPO-01', () => rule('R-REPO-01')],
  ])('minimum-route/AC-12: %s says that pr:merge refuses an ultra minimum', (_name, source) => {
    const sentences = source()
      .split(/(?<=[.;]) /)
      // The spec name "minimum-route" does not count.
      .filter(
        (sentence) => /refus/i.test(sentence) && /\bultra\b/i.test(sentence) && /\bminimum\b(?!-route)/i.test(sentence),
      );

    expect(sentences).not.toHaveLength(0);
  });

  test('minimum-route/AC-12: "Cleanup" of the skill removes the packages of the branch', () => {
    const cleanup = flat(part(`${SKILL}cleanup.md`, /^## Cleanup$/, /^## /));

    expect(cleanup).toMatch(/\.reviewpakket|review packages?/i);
    expect(cleanup).toMatch(
      /(remove|delete|\brm\b)[^.;]*(\.reviewpakket|review packages?)|(\.reviewpakket|review packages?)[^.;]*(removed|deleted)/i,
    );
  });
});

describe('minimum-route/AC-15: the two ways down in the routes', () => {
  test('minimum-route/AC-15: R-WORK-03 names both cases, with the conditions on pins', () => {
    const text = rule('R-WORK-03');
    expect(text).toMatch(/\bsmall text change\b/i);
    const from = text.search(/\bpins?\b/i);
    expect(from, 'R-WORK-03 names pins').toBeGreaterThanOrEqual(0);
    const pins = text.slice(from);

    expect(pins).toMatch(/\bto a newer (one|version)\b/i);
    expect(pins).toMatch(/\bsame name\b[^.;]*\bsource\b/i);
    expect(pins).toMatch(/\bno (a )?range\b/i);
    expect(pins).toMatch(/\bno (a )?major\b/i);
    expect(pins).toMatch(/\bno new digest or SHA under an unchanged version\b/i);
    expect(pins).toMatch(/\bwhat runs is at least (7|seven) days\b/i);
    expect(pins).toMatch(/\bno\b[^.;]*\bcode\b[^.;]*\bconfiguration\b[^.;]*\btests?\b/i);
    expect(pins).toMatch(/\bowner\b[^.;]*\b(lands|merges)\b/i);
  });

  test('minimum-route/AC-15: R-WORK-04 excepts a pins-only PR from its whole ultra list', () => {
    const text = rule('R-WORK-04');
    const ultra = text.slice(text.search(/\bUltra\b/));
    const exception = /\b(except|unless|apart from|other than)\b[^.:;]*\b(pins[- ]only|only (moves )?pins)\b/i;
    // Either before the list starts, or in a sentence of its own that speaks about the whole list.
    const head = ultra.slice(0, Math.max(0, ultra.indexOf('risk work')));
    const whole = /\b(whole|entire|this|the) (ultra )?list\b|\b(none|nothing|whatever|any) (of|in|on)\b/i;
    const own = ultra.split(/(?<=\.) /).filter((sentence) => exception.test(sentence) && whole.test(sentence));

    expect(exception.test(head) || own.length > 0, ultra).toBe(true);
  });
});
