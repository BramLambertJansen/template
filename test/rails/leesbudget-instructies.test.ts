import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { ruleId } from '../support/rule-ids.ts';

// Spec leesbudget, instruction criterion leesbudget/AC-8 (ADR 0064 point 2, 4, 6 and 7; ADR 0065). Text tests test
// structure (headings, R-ids, origin and the mirror between rules and rulebook), never whole sentences (ADR 0064
// point 6).
// CHANGED (refactor plan step 3b, R-TEST-02): the tests that only pinned words in R rules, the skill opleveren or the
// agent instructions are gone.
const root = process.cwd();
const lees = (pad: string): string => readFileSync(path.join(root, pad), 'utf8');

/** Chapter `n` of the rulebook: from the heading `## <n>.` up to the next `## ` heading, without preamble. */
function hoofdstuk(n: string): string {
  const regels = lees('docs/framework.md').split('\n');
  const start = regels.findIndex((r) => r.startsWith(`## ${n}. `));
  if (start === -1) return '';
  const eind = regels.findIndex((r, i) => i > start && r.startsWith('## '));
  return regels.slice(start, eind === -1 ? undefined : eind).join('\n');
}

/** The definition line of an R-id in the whole rulebook (`- **R-…** …`), or '' if it is missing. */
function rRegel(id: string): string {
  return (
    lees('docs/framework.md')
      .split('\n')
      .find((r) => r.startsWith(`- **${id}** `)) ?? ''
  );
}

/** All R-DOC definition lines in §9. */
const docRegels = (): string[] =>
  hoofdstuk('9')
    .split('\n')
    .filter((r) => /^- \*\*R-DOC-\d+\*\* /.test(r));

/** The origin in parentheses at the end of a line, or undefined. */
const herkomst = (regel: string): string | undefined => /\(([^()]+)\)\s*$/.exec(regel)?.[1];

describe('leesbudget/AC-8: framework §9 en de instructies volgen ADR 0064 en 0065', () => {
  test('leesbudget/AC-8 §9 heeft de kop "Documentation and token budget" en R-DOC-regels (english-conversion-rulebook/AC-8)', () => {
    // CHANGED (english-conversion-rulebook/AC-8): the heading of §9 is translated; was '## 9. Documentatie en tokenbudget'
    expect(hoofdstuk('9').split('\n')[0]).toBe('## 9. Documentation and token budget');
    expect(docRegels().length).toBeGreaterThan(0);
  });

  test('leesbudget/AC-8 elke R-DOC-regel in §9 eindigt met een herkomst tussen haakjes', () => {
    const zonder = docRegels().filter((r) => herkomst(r) === undefined);
    expect(zonder).toStrictEqual([]);
  });

  test('leesbudget/AC-8 R-WERK-07 staat in §8 en noemt geen grens van 10 KB meer', () => {
    // CHANGED (english-conversion-expand/AC-30): the rulebook id is resolved through ruleId
    const id = ruleId('R-WERK-07');
    const r = rRegel(id);
    expect(hoofdstuk('8')).toContain(`- **${id}** `);
    expect(r).not.toMatch(/≤\s*10\s*KB/);
  });

  // R-DOC-03: `.claude/rules/*` holds rules literally. check-docs rule 10 only tests that the R-id exists.
  test('leesbudget/AC-8 elke R-regel in .claude/rules/* staat letterlijk als regel in het regelboek', () => {
    const boek = new Set(lees('docs/framework.md').split('\n'));
    const afwijkend = readdirSync(path.join(root, '.claude/rules'))
      .filter((f) => f.endsWith('.md'))
      .flatMap((f) =>
        lees(`.claude/rules/${f}`)
          .split('\n')
          .filter((r) => /^- \*\*R-[A-Z]+-\d+\*\* /.test(r) && !boek.has(r))
          .map((r) => `${f}: ${r.slice(0, 40)}`),
      );
    expect(afwijkend).toStrictEqual([]);
  });
});
