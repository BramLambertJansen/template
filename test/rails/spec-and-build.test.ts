import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

// gebouwd-zonder-nummer/AC-14 (ADR 0062): spec, tests, code, docs and `built` in one PR; only work on a path of
// R-WORK-05 first asks for a separate decision PR.
// REMOVED (roadmap-removed, ADR 0134): the AC-13 case ran on the roadmap gate, which is gone; AC-13 was already
// withdrawn by ADR 0104.

/** From the heading `## <title>` to the next level-2 heading, or the end. */
function section(text: string, heading: string): string {
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return rest.slice(0, end === -1 ? rest.length : end).join('\n');
}

describe('gebouwd-zonder-nummer/AC-14: reviewer and PR template', () => {
  const reviewer = readFileSync('.claude/agents/reviewer.md', 'utf8');

  // CHANGED (english-conversion-rulebook/AC-14, AC text holds): the reviewer instruction is English; heading and key word English,
  // with an English absence assertion beside the Dutch one.
  test('gebouwd-zonder-nummer/AC-14 english-conversion-rulebook/AC-14 the spec review mode applies to every spec in the PR', () => {
    const mode = section(reviewer, '## Spec review mode');
    expect(mode).toMatch(/every spec/i);
    expect(mode).not.toMatch(/^Bij een spec met een migratie, route of permissie/m);
    expectAbsent(mode, /^For a spec with a migration, route or permission/m, {
      recognizes: ['For a spec with a migration, route or permission'],
      allows: ['For every spec with an owner status'],
    });
  });

  // CHANGED (english-conversion-rulebook/AC-14, AC text holds): the reviewer instruction is English.
  // CHANGED (ADR 0126, ticket 65): critical work is no longer a kind of work, the reviewer judges whether the work is on a
  // path of R-WORK-05.
  test('gebouwd-zonder-nummer/AC-14 english-conversion-rulebook/AC-14 the spec review mode asks for a verdict on a path of R-WORK-05', () => {
    expect(section(reviewer, '## Spec review mode')).toContain('R-WORK-05');
  });

  test('gebouwd-zonder-nummer/AC-14 .github/pull_request_template.md opens with "## In plain words", "## What and why", "## Tested", then "## Spec"', () => {
    const template = readFileSync('.github/pull_request_template.md', 'utf8');
    // CHANGED (spec guard-shrink): the three opening lines stand above the first heading; was the first non-empty line.
    const first = template.split('\n').find((line) => line.startsWith('## '));
    // CHANGED (gebouwd-zonder-nummer/AC-14, AC text holds): the first heading is English (ADR 0116); was '## In gewone taal'.
    expect(first).toBe('## In plain words');
    const headings = template.split('\n').filter((line) => line.startsWith('## '));
    // CHANGED (spec pr-text, R-TEST-02): a short part to read stands above Spec; was only In plain words and Spec.
    expect(headings.slice(0, 4)).toStrictEqual(['## In plain words', '## What and why', '## Tested', '## Spec']);
  });
});
