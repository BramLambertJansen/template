import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// docs/template/specs/roadmap-removed.md (AC-3): the known gaps of the role gate stand on the page of limits and no
// longer in the roadmap, and R-ROLE-10 names that page and that section.
const ROOT = path.join(import.meta.dirname, '../..');
const PAGE = 'docs/operations/gate-limits.md';
const SECTION = 'Known gaps in the role gate';
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

/** Frozen on purpose: a gap leaves this list only with the gap itself. */
const GAPS = [
  '--arg-file F',
  'gh pr -b x review 1 --comment',
  'sed -n',
  String.raw`\u000a`,
  'git restore <directory>',
  '`awk` with `-f`',
  'node -e',
  'curl -K',
  'curl -d @file',
  'node_modules/.bin',
  '-execdir',
  'cp -l',
  '`git checkout <ref> <path>` without `--`',
  'core.pager',
  'git -C <directory>',
  '--dump-variables',
  'coreutils --coreutils-prog',
  'CLAUDE_CODE_REMOTE=',
];

/** The text of every `## <SECTION>` of the page, each up to the next level-2 heading, with the line breaks as spaces. */
function sections(): string[] {
  return read(PAGE)
    .split(/^## /m)
    .filter((part) => part.startsWith(`${SECTION}\n`))
    .map((part) => part.replaceAll(/\s+/g, ' '));
}

describe('roadmap-removed/AC-3: the known gaps of the role gate', () => {
  test(`roadmap-removed/AC-3 ${PAGE} has one section "${SECTION}"`, () => {
    expect(sections()).toHaveLength(1);
  });

  test('roadmap-removed/AC-3 R-ROLE-10 names that page and that section', () => {
    const rule =
      read('docs/framework.md')
        .split('\n')
        .find((line) => line.startsWith('- **R-ROLE-10**')) ?? '';
    expect(rule).toContain(PAGE);
    expect(rule).toContain(SECTION);
  });

  test.each(GAPS)('roadmap-removed/AC-3 the section names the gap %s', (gap) => {
    expect(sections().join(' ')).toContain(gap);
  });
});
