import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// templateregime/AC-10 (docs/specs/templateregime.md): the write access of the architect covers `docs/template/adr/**`
// and `docs/template/specs/**`, also in SCHRIJFRECHT_VRIJ (scripts/kit/check-docs.mjs); check-docs is green on the
// coherence with the path table. The fixtures are in the old shape (`gates`), like check-docs-schrijfrecht.test.ts;
// that yields a report of its own `docs:paden:oude-vorm`, which is left out of account here (only keys with
// `schrijfrecht` count).
const ROOT = path.join(import.meta.dirname, '../..');
const TEMPLATE_DOCUMENTEN = ['docs/template/adr/**', 'docs/template/specs/**'];
const BASIS = ['docs/adr/**', 'docs/specs/**'];

function strings(waarde: unknown): string[] {
  return Array.isArray(waarde) ? waarde.map(String) : [];
}

function veld(waarde: unknown, sleutel: string): unknown {
  return typeof waarde === 'object' && waarde !== null ? Reflect.get(waarde, sleutel) : undefined;
}

// A git repo with `gates` in which the architect paths and the template documents are gates.
function repo(schrijfrecht: Record<string, string[]>): string {
  const gates = ['docs/framework.md', ...BASIS, ...TEMPLATE_DOCUMENTEN, 'scripts/**', 'test/**'];
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-schrijfrecht-template-'));
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ scripts: {} }),
    '.github/CODEOWNERS': gates.map((glob) => `/${glob.replace(/\*\*$/, '')} @e`).join('\n') + '\n',
    '.claude/settings.json': JSON.stringify({
      permissions: { ask: gates.filter((glob) => glob !== 'test/**').map((glob) => `Edit(${glob})`) },
    }),
    '.claude/gates.json': JSON.stringify({
      gates,
      jsonGates: {},
      testpaden: ['test/**'],
      schrijfrecht: { reviewer: [], developer: ['**'], ...schrijfrecht },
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

async function schrijfrechtMeldingen(root: string) {
  return (await docsViolations(root)).filter((violation) => violation.key.includes('schrijfrecht'));
}

describe('templateregime/AC-10 schrijfrecht of the architect on the template documents', () => {
  test('templateregime/AC-10 .claude/gates.json gives the architect docs/template/adr/** and docs/template/specs/** beside docs/adr/** and docs/specs/**', () => {
    const gates: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
    const architect = strings(veld(veld(gates, 'schrijfrecht'), 'architect'));

    expect(architect).toEqual(expect.arrayContaining([...BASIS, ...TEMPLATE_DOCUMENTEN]));
  });

  test('templateregime/AC-10 the architect may write the template documents without an overlap report with the gates', async () => {
    const root = repo({ architect: [...BASIS, ...TEMPLATE_DOCUMENTEN] });

    expect(await schrijfrechtMeldingen(root)).toStrictEqual([]);
  });

  test('templateregime/AC-10 another role stays reported on the template documents', async () => {
    const root = repo({ architect: [...BASIS, ...TEMPLATE_DOCUMENTEN], docs: ['docs/template/adr/**'] });
    const meldingen = await schrijfrechtMeldingen(root);

    // Only the role docs is reported; the architect is not (still is now: SCHRIJFRECHT_VRIJ does not know the template
    // documents).
    expect(meldingen.some((m) => m.message.includes('docs') && m.message.includes('docs/template/adr/**'))).toBe(true);
    expect(meldingen.some((m) => m.message.includes('architect'))).toBe(false);
  });

  test('templateregime/AC-10 the real gates.json is green on the coherence of the write access with the path table', async () => {
    const meldingen = (await docsViolations(ROOT)).filter((violation) => violation.key.includes('schrijfrecht'));

    expect(meldingen).toStrictEqual([]);
  });
});
