import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('D14 finds both frozen citations even when they omit the heading suffix', () => {
  const spec = readFileSync('docs/template/specs/english-conversion-docs.md', 'utf8');
  const rule = /^- D14 [^]*?(?=^- D15 )/m.exec(spec)?.[0] ?? '';
  const paths = /git grep -n -F -e '<heading name>' -- (docs\/[^\x60]+)/.exec(rule)?.[1];
  expect(paths?.split(' ')).toEqual(
    expect.arrayContaining([
      'docs/template/adr',
      'docs/adr',
      'docs/template-changelog.md',
      'docs/template-changelog.d',
    ]),
  );
  const source = readFileSync('docs/template/specs/ci-in-delen.md', 'utf8');
  const name = /^### (\S+) \(bindend\)$/m.exec(source)?.[1];
  expect(name).toBeTruthy();
  const hits = execFileSync('git', ['grep', '-n', '-F', '-e', name ?? '', '--', ...(paths ?? '').split(' ')], {
    encoding: 'utf8',
  });
  expect(hits).toMatch(/docs\/template\/adr\/0076-.*:Revised:.*ci-in-delen\.md/);
  expect(hits).toMatch(/docs\/template-changelog(?:\.d\/.*ci-delen)?\.md:.*ci-in-delen\.md/);
  expect(rule).toMatch(/citation must stay verbatim, keep the heading/i);
});
