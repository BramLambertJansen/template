import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec agent-samenvoegen/AC-20: no rule promises the temporary landing exception. Specs, ADRs, plans and the changelog may
// name it as history and are not read here.
const ROOT = path.join(import.meta.dirname, '../..');
const RULE_FILES = ['AGENTS.md', 'docs/framework.md', 'docs/operations/agent-walkthrough.md'];
const PROMISES = ['temporary exception', 'TIJDELIJK_TOT', 'tijdelijkActief'];

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
/** Backticks, line breaks and runs of spaces do not count. */
const plain = (text: string): string => text.replaceAll('`', '').replace(/\s+/g, ' ');
/** The promises that a text holds, in any letter case. */
const promisedIn = (text: string): string[] => {
  const searched = plain(text).toLowerCase();
  return PROMISES.filter((promise) => searched.includes(promise.toLowerCase()));
};

describe('agent-samenvoegen/AC-20: no rule promises the exception', () => {
  test.each([
    ['over a line break', 'the temporary\nexception holds', ['temporary exception']],
    ['with a run of spaces and capitals', 'TEMPORARY    EXCEPTION', ['temporary exception']],
    ['with backticks', 'a `temporary` `exception`', ['temporary exception']],
    ['as the two names', 'see `TIJDELIJK_TOT` and `tijdelijkActief`', ['TIJDELIJK_TOT', 'tijdelijkActief']],
    ['not in other words', 'a temporary folder, one exception', []],
  ])('the search finds the words %s', (_name, text, found) => {
    expect(promisedIn(text)).toStrictEqual(found);
  });

  test.each(RULE_FILES)('%s names no temporary exception', (file) => {
    const text = read(file);

    expect(text, 'the file that was read is the rule on landing').toContain('pr:merge');
    expect(promisedIn(text)).toStrictEqual([]);
  });

  test('the "- Spec status:" line of AGENTS.md says who merges without an exception', () => {
    const lines = read('AGENTS.md')
      .split('\n')
      .filter((line) => line.startsWith('- Spec status:'));

    expect(lines).toHaveLength(1);
    expect(plain(lines.join(''))).toContain('Only the owner merges, except a PR without an owner path');
  });
});
