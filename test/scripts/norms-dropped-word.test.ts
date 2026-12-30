// english-conversion-contract/AC-17: in `docs/normen-vervallen.md` a new row says `dropped:`; the Dutch word is read
// only in a row that the merge-base already has.
import { afterEach, describe, expect, test } from 'vitest';
import { docsShrink } from '../../scripts/kit/check-docs.mjs';
import { normsFromGit } from '../../scripts/kit/reading-budget.mjs';
import { cleanup, makeRepo } from './check-language-kit.ts';

afterEach(cleanup);

const NORMS = 'docs/normen-vervallen.md';
const BOOK = 'docs/framework.md';
const RULES = '# Rules\n\n- **R-AAA-9** A rule.\n';
const list = (...rows: string[]): string => `# Dropped norms\n\n## ${BOOK}\n\n${rows.join('\n')}\n`;
const DUTCH = '- R-AAA-1 → geschrapt: niet meer nodig';
const NEW_DUTCH = '- R-AAA-2 → geschrapt: niet meer nodig';
const ENGLISH = '- R-AAA-3 → dropped: no longer needed';

const repo = (rows: readonly string[], origin = true): string =>
  makeRepo({
    origin,
    base: { [BOOK]: RULES, [NORMS]: list(DUTCH) },
    head: { write: { [NORMS]: list(...rows) } },
  });
const messages = (root: string): string[] => normsFromGit(root).map(({ message }) => message);

describe('english-conversion-contract/AC-17: the word for a dropped norm', () => {
  test('english-conversion-contract/AC-17: a new row with geschrapt: is red and names the row', () => {
    const found = messages(repo([DUTCH, NEW_DUTCH]));
    expect(found, 'new row with geschrapt: passes').toHaveLength(1);
    expect(found[0]).toContain('R-AAA-2');
    expect(found[0]).toContain('dropped:');
  });

  test('english-conversion-contract/AC-17: a new row with geschrapt: is also red beside a new row with dropped:', () => {
    expect(messages(repo([DUTCH, NEW_DUTCH, ENGLISH])).join('\n'), 'R-AAA-2 passes').toContain('R-AAA-2');
  });

  test('english-conversion-contract/AC-17: the row on the merge-base and a new dropped: row are read (floor)', () => {
    expect(messages(repo([DUTCH, ENGLISH]))).toStrictEqual([]);
  });

  test('english-conversion-contract/AC-17: without a merge-base the check is red, also on a new dropped: row alone', async () => {
    const keys = (await docsShrink(repo([ENGLISH], false))).map(({ key }) => key);
    expect(keys, 'green without a merge-base').toContain('docs:norms:no-base');
  });
});
