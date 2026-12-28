import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';

// gebouwd-zonder-nummer/AC-14 (ADR 0062): spec, tests, code, docs and `gebouwd` in one PR; only work on a path of
// R-WORK-05 first asks for a separate decision PR.
// REMOVED (roadmap-removed, ADR 0134): the AC-13 case ran on the roadmap gate, which is gone; AC-13 was already
// withdrawn by ADR 0104.

/** From the heading `## <titel>` to the next level-2 heading, or the end. */
function sectie(tekst: string, kop: string): string {
  const regels = tekst.split('\n');
  const start = regels.indexOf(kop);
  if (start === -1) return '';
  const rest = regels.slice(start + 1);
  const einde = rest.findIndex((regel) => regel.startsWith('## '));
  return rest.slice(0, einde === -1 ? rest.length : einde).join('\n');
}

describe('gebouwd-zonder-nummer/AC-14: reviewer and PR template', () => {
  const reviewer = readFileSync('.claude/agents/reviewer.md', 'utf8');

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the reviewer instruction is English; heading and key word English,
  // with an English absence assertion beside the Dutch one.
  test('gebouwd-zonder-nummer/AC-14 english-conversion-rulebook/AC-14 the spec review mode applies to every spec in the PR', () => {
    const modus = sectie(reviewer, '## Spec review mode');
    expect(modus).toMatch(/every spec/i);
    expect(modus).not.toMatch(/^Bij een spec met een migratie, route of permissie/m);
    expectAbsent(modus, /^For a spec with a migration, route or permission/m, {
      recognizes: ['For a spec with a migration, route or permission'],
      allows: ['For every spec with an owner status'],
    });
  });

  // GEWIJZIGD (english-conversion-rulebook/AC-14): the reviewer instruction is English.
  // CHANGED (ADR 0126, ticket 65): critical work is no longer a kind of work, the reviewer judges whether the work is on a
  // path of R-WORK-05.
  test('gebouwd-zonder-nummer/AC-14 english-conversion-rulebook/AC-14 the spec review mode asks for a verdict on a path of R-WORK-05', () => {
    expect(sectie(reviewer, '## Spec review mode')).toContain('R-WORK-05');
  });

  test('gebouwd-zonder-nummer/AC-14 .github/pull_request_template.md opens with "## In plain words", "## What and why", "## Tested", then "## Spec"', () => {
    const sjabloon = readFileSync('.github/pull_request_template.md', 'utf8');
    // CHANGED (spec guard-shrink): the three opening lines stand above the first heading; was the first non-empty line.
    const eerste = sjabloon.split('\n').find((regel) => regel.startsWith('## '));
    // CHANGED (gebouwd-zonder-nummer/AC-14): the first heading is English (spec english-conversion-strings, part Z); was '## In gewone taal'.
    expect(eerste).toBe('## In plain words');
    const koppen = sjabloon.split('\n').filter((regel) => regel.startsWith('## '));
    // CHANGED (spec pr-text, R-TEST-02): a short part to read stands above Spec; was only In plain words and Spec.
    expect(koppen.slice(0, 4)).toStrictEqual(['## In plain words', '## What and why', '## Tested', '## Spec']);
  });
});
