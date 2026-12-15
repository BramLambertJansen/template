import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// check-docs (framework §10): per kind of error a fixture that fails, plus a clean repo that is green.
const SETTINGS = JSON.stringify({
  permissions: { deny: ['Edit(!.env.example)'], ask: ['Edit(AGENTS.md)', 'Edit(src/core/**)'] },
});
const OWNERS = '/AGENTS.md @eigenaar\n/src/core/ @eigenaar\n**/*.test.* @eigenaar\n/docs/specs/ @eigenaar\n';
const SPEC_OK = 'status: goedgekeurd\n\n## Hergebruik en UX\n\n- Button\n';

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-'));
  const all: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: { 'gate:fast': 'x' } }),
    'AGENTS.md': 'See `src/core/a.ts`, `a.ts`, `/login` and `pnpm gate:fast` or `pnpm add`.',
    'src/core/a.ts': '',
    '.github/CODEOWNERS': OWNERS,
    '.claude/settings.json': SETTINGS,
    'docs/adr/0001-x.md': '# 0001 — X\n\nStatus: geaccepteerd (2026-10-10)\n',
    'docs/specs/a.md': SPEC_OK,
    'docs/specs/_template.md': 'status: voorstel\n',
    'docs/b.md': '[ADR](adr/0001-x.md) [extern](https://example.test) [kop](#kop)',
    ...files,
  };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function keys(root: string): Promise<string[]> {
  return (await docsViolations(root)).map((violation) => violation.key);
}

test('a clean repo: no violations', async () => {
  expect(await keys(repo({}))).toStrictEqual([]);
});

test('a path or script between backticks that does not exist', async () => {
  const root = repo({ 'CLAUDE.md': 'Use `src/api/weg.ts` and `pnpm check:weg`.' });

  expect(await keys(root)).toStrictEqual(['docs:CLAUDE.md:pad:src/api/weg.ts', 'docs:CLAUDE.md:script:check:weg']);
});

test('a relative link in docs/ that points nowhere', async () => {
  expect(await keys(repo({ 'docs/c.md': '[weg](adr/9999-weg.md)' }))).toStrictEqual([
    'docs:docs/c.md:link:adr/9999-weg.md',
  ]);
});

test('an ADR or spec status outside the word list, and an approved spec without a Reuse and UX section', async () => {
  const root = repo({
    'docs/adr/0002-y.md': '# 0002 — Y\n\nStatus: decided\n',
    'docs/specs/b.md': 'status: done\n',
    'docs/specs/c.md': 'status: goedgekeurd\n\n## Hergebruik en UX\n\n## Volgende\n',
  });

  expect(await keys(root)).toStrictEqual([
    'docs:docs/adr/0002-y.md:status',
    'docs:docs/specs/b.md:status',
    'docs:docs/specs/c.md:hergebruik',
  ]);
});

// ADR 0046 point 28: the mirror is now `ask` (Edit rules) = `voorReview` in .claude/gates.json; CODEOWNERS = gates +
// jsonGates.
test('`ask` and `voorReview` drift apart (tests and specs are not in `ask`)', async () => {
  const root = repo({
    '.claude/gates.json': JSON.stringify({
      gates: ['AGENTS.md', 'src/core/**', 'scripts/**', '**/*.test.*', 'docs/specs/**'],
      voorReview: ['AGENTS.md', 'scripts/**'],
      jsonGates: {},
      template: { repository: 'BramLambertJansen/template' },
    }),
    '.github/CODEOWNERS': `${OWNERS}/scripts/ @eigenaar\n`,
    '.claude/settings.json': JSON.stringify({
      permissions: { ask: ['Edit(AGENTS.md)', 'Edit(src/core/**)'] },
    }),
  });

  // CHANGED (spec template-repo, AC-2): the fixture gets `template`, because check-docs demands that key (otherwise
  // `docs:gates:template`).
  // CHANGED (spec padtabel AC-11, OV-1 ii): the fixture is in the old shape; check-docs reports it as well (ADR 0079
  // point 6).
  expect(await keys(root)).toStrictEqual([
    'docs:spiegel:ask:scripts/**',
    'docs:spiegel:voorreview:src/core/**',
    'docs:paden:oude-vorm',
  ]);
});

test('two ADR files with the same number', async () => {
  const root = repo({ 'docs/adr/0001-andere.md': '# 0001 — Andere\n\nStatus: voorgesteld\n' });

  expect(await keys(root)).toStrictEqual(['docs:adr:0001:dubbel']);
});
