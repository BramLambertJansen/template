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
    '.github/CODEOWNERS': '/src/core/ @eigenaar\n/package.json @eigenaar\n**/*.test.* @eigenaar\n',
    '.claude/settings.json': JSON.stringify({ permissions: { ask: ['Edit(src/core/**)', 'Edit(package.json)'] } }),
    '.claude/gates.json': JSON.stringify({
      voorReview: ['src/core/**', 'package.json'],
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
// these tests keep testing what they are about (CODEOWNERS and the old shape) and not `docs:gates:template`.
// CHANGED (spec padtabel AC-11, OV-1 ii): the fixtures are in the old shape; check-docs reports it as well (ADR 0079
// point 6).
const OUDE_VORM = {
  key: 'docs:paden:oude-vorm',
  message: '.claude/gates.json: oude vorm zonder paden; zet de lijsten om naar paden (ADR 0079)',
};

test('gelijk: geen overtredingen, behalve de oude vorm', async () => {
  const root = repo({ gates: ['src/core/**', '**/*.test.*'], jsonGates: { 'package.json': ['scripts'] } });

  expect(await docsViolations(root)).toStrictEqual([OUDE_VORM]);
});

// CHANGED (templateregime, ADR 0089 point 3): CODEOWNERS is no longer mirrored per gate but must equal the derivation
// from the path table; a fixture in the new shape with a differing CODEOWNERS (deploy/** missing, **/*.test.* too much)
// gives the single report `docs:spiegel:codeowners` instead of the two old keys per glob.
test('een gate die CODEOWNERS mist, en een CODEOWNERS-regel die geen gate is', async () => {
  const root = repo({
    voorReview: undefined,
    paden: { 'src/core/**': { schrijven: 'gate' }, 'deploy/**': { schrijven: 'gate' } },
    goedkeurders: ['eigenaar'],
    jsonGates: { 'package.json': ['scripts'] },
  });

  const spiegel = (await docsViolations(root)).filter((violation) =>
    violation.key.startsWith('docs:spiegel:codeowners'),
  );
  expect(spiegel.map((violation) => violation.key)).toStrictEqual(['docs:spiegel:codeowners']);
});
