import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// check-docs: CODEOWNERS equals the derivation from the path table in .claude/gates.json (framework §10, ADR 0089
// point 3).
function repo(gates: Record<string, unknown>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-gates-'));
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': '/src/core/ @owner\n/package.json @owner\n**/*.test.* @owner\n',
    '.claude/settings.json': JSON.stringify({ permissions: { ask: ['Edit(src/core/**)', 'Edit(package.json)'] } }),
    '.claude/gates.json': JSON.stringify({
      template: { repository: 'BramLambertJansen/template' },
      ...gates,
    }),
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

// CHANGED (spec template-repo, AC-2): check-docs demands `template` in gates.json; the built fixtures get that key, so
// these tests keep testing what they are about (CODEOWNERS and the path table) and not `docs:gates:template`.
test('without paths: one violation that names it', async () => {
  const root = repo({ jsonGates: { 'package.json': ['scripts'] } });

  expect(await docsViolations(root)).toStrictEqual([
    { key: 'docs:paths:missing', message: '.claude/gates.json: "paths" is missing' },
  ]);
});

// CHANGED (templateregime, ADR 0089 point 3): CODEOWNERS is no longer mirrored per gate but must equal the derivation
// from the path table; a fixture in the new shape with a differing CODEOWNERS (deploy/** missing, **/*.test.* too much)
// gives the single report `docs:mirror:codeowners` instead of the two old keys per glob.
test('a gate that CODEOWNERS lacks, and a CODEOWNERS line that is no gate', async () => {
  const root = repo({
    paths: { 'src/core/**': { write: 'gate' }, 'deploy/**': { write: 'gate' } },
    approvers: ['owner'],
    jsonGates: { 'package.json': ['scripts'] },
  });

  const mirror = (await docsViolations(root)).filter((violation) => violation.key.startsWith('docs:mirror:codeowners'));
  expect(mirror.map((violation) => violation.key)).toStrictEqual(['docs:mirror:codeowners']);
});
