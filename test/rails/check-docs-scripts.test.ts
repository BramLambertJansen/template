import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// vereiste-checks/AC-4 (docs/template/specs/vereiste-checks.md): check-docs toetst `pnpm <script>` tegen package.json ook in
// docs/framework.md, docs/dod.md, docs/gouden-pad.md en elk getrackt .md-bestand onder docs/operations/. De padregel blijft
// beperkt tot AGENTS.md, CLAUDE.md en .claude/**.
const BRONNEN = ['docs/framework.md', 'docs/dod.md', 'docs/gouden-pad.md', 'docs/operations/recepten.md'];

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(bestand: string, tekst: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-scripts-'));
  dirs.push(root);
  const files = {
    'package.json': JSON.stringify({ scripts: { bestaat: 'node x.mjs' } }),
    'scripts/kit/bestaat.mjs': '',
    [bestand]: tekst,
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function sleutels(bestand: string, tekst: string): Promise<string[]> {
  const violations = await docsViolations(repo(bestand, tekst));
  return violations.map(({ key }) => key).filter((key) => key.startsWith(`docs:${bestand}:`));
}

describe.each([...BRONNEN, 'docs/operations/ander.md'])('vereiste-checks/AC-4: %s', (bestand) => {
  test('vereiste-checks/AC-4 een pnpm-script dat niet bestaat geeft docs:<bestand>:script:<naam>', async () => {
    expect(await sleutels(bestand, 'Draai `pnpm bestaat-niet` eerst.\n')).toStrictEqual([
      `docs:${bestand}:script:bestaat-niet`,
    ]);
  });

  test('vereiste-checks/AC-4 een script met dubbele punt en een script met argumenten wordt op de naam getoetst', async () => {
    expect(await sleutels(bestand, '`pnpm check:bestaat-niet --deel 1`\n')).toStrictEqual([
      `docs:${bestand}:script:check:bestaat-niet`,
    ]);
  });

  test('vereiste-checks/AC-4 een script dat bestaat of een pnpm-commando zoals pnpm install geeft niets', async () => {
    expect(await sleutels(bestand, 'Draai `pnpm bestaat`, `pnpm install` en `pnpm exec vitest`.\n')).toStrictEqual([]);
  });

  // Regel 9 (regelboekPadViolations) geeft in docs/framework.md al een :pad:-overtreding voor een dood pad zonder
  // "(nog niet gebouwd)"; de fixture heeft die markering, zodat alleen de nieuwe scriptregel wordt getoetst.
  test('vereiste-checks/AC-4 een pad dat niet bestaat tussen backticks geeft hier geen :pad:-overtreding', async () => {
    expect(
      await sleutels(bestand, 'Zie `scripts/kit/weg.mjs` (nog niet gebouwd) en `docs/weg.md` (nog niet gebouwd).\n'),
    ).toStrictEqual([]);
  });
});

test('vereiste-checks/AC-4 de padregel houdt haar bereik: AGENTS.md geeft nog wel een :pad:-overtreding', async () => {
  expect(await sleutels('AGENTS.md', 'Zie `scripts/kit/weg.mjs`.\n')).toStrictEqual([
    'docs:AGENTS.md:pad:scripts/kit/weg.mjs',
  ]);
});

test('vereiste-checks/AC-4 een bestand buiten de bronnen, zoals docs/roadmap.md, wordt niet op scripts getoetst', async () => {
  expect(await sleutels('docs/roadmap.md', '`pnpm bestaat-niet`\n')).toStrictEqual([]);
});
