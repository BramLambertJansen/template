// english-conversion-contract/AC-16: `old-rids` reads its old prefixes from the alias lines of
// `docs/normen-vervallen.md` (old id to new id with another prefix), no longer from the rename map.
import { afterEach, describe, expect, test } from 'vitest';
import { oldRidsViolations } from '../../scripts/kit/old-rids.mjs';
import { cleanup, GATES_APP_MIN, makeRepo } from './check-language-kit.ts';

afterEach(cleanup);

const NORMS = 'docs/normen-vervallen.md';
const list = (...rows: string[]): string => `# Dropped norms\n\n## docs/framework.md\n\n${rows.join('\n')}\n`;
const ALIASES = list('- R-ZAAK-1 → R-CASE-1', '- R-TAAK-2 → R-TASK-2');
const ADDED = 'docs/notes.md';

const repo = (norms: string | null, line: string, gates?: string): string =>
  makeRepo({
    ...(gates === undefined ? {} : { gates }),
    base: norms === null ? {} : { [NORMS]: norms },
    head: { write: { [ADDED]: `${line}\n` } },
  });
const messages = (root: string): string[] => oldRidsViolations(root).map(({ message }) => message);

describe('english-conversion-contract/AC-16: an added line with an old prefix', () => {
  test.each([
    ['R-ZAAK-1', 'R-CASE-1'],
    ['R-ZAAK-3', 'R-CASE-3'],
    ['R-TAAK-7a', 'R-TASK-7a'],
  ])('english-conversion-contract/AC-16: %s is red and names %s', (old, next) => {
    const found = messages(repo(ALIASES, `See ${old} for the rule.`));
    expect(found, `old id ${old} passes`).toHaveLength(1);
    expect(found[0]).toContain(`${ADDED}:1`);
    expect(found[0]).toContain(old);
    expect(found[0]).toContain(next);
  });

  test('english-conversion-contract/AC-16: the new prefix passes (floor)', () => {
    expect(messages(repo(ALIASES, 'See R-CASE-1 for the rule.'))).toStrictEqual([]);
  });

  test('english-conversion-contract/AC-16: a line that drops an id or keeps its prefix makes no old prefix (floor)', () => {
    const norms = list('- R-ZAAK-1 → R-CASE-1', '- R-AAA-1 → R-AAA-2', '- R-BBB-1 → dropped: no longer in use');
    expect(messages(repo(norms, 'See R-AAA-2 and R-BBB-4.'))).toStrictEqual([]);
  });

  test.each([
    ['a missing file', null],
    ['a file without alias lines', list('- R-AAA-1 → dropped: no longer in use')],
  ])('english-conversion-contract/AC-16: in the template %s is red', (_case, norms) => {
    const found = messages(repo(norms, 'Nothing here.'));
    expect(found.join('\n'), 'no violation that names the list').toContain(NORMS);
  });

  test.each([
    ['with alias lines', ALIASES],
    ['without the file', null],
  ])('english-conversion-contract/AC-16: outside the template %s the check is silent (floor)', (_case, norms) => {
    expect(messages(repo(norms, 'See R-ZAAK-3.', GATES_APP_MIN))).toStrictEqual([]);
  });
});
