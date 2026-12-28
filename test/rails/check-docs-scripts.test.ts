import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// vereiste-checks/AC-4 (docs/template/specs/vereiste-checks.md): check-docs tests `pnpm <script>` against package.json
// also in docs/framework.md, docs/dod.md, docs/gouden-pad.md and every tracked .md file under docs/operations/. The
// path rule stays limited to AGENTS.md, CLAUDE.md and .claude/**.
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
  test('vereiste-checks/AC-4 a pnpm script that does not exist gives docs:<bestand>:script:<naam>', async () => {
    expect(await sleutels(bestand, 'Run `pnpm bestaat-niet` first.\n')).toStrictEqual([
      `docs:${bestand}:script:bestaat-niet`,
    ]);
  });

  test('vereiste-checks/AC-4 a script with a colon and a script with arguments are checked by name', async () => {
    expect(await sleutels(bestand, '`pnpm check:bestaat-niet --deel 1`\n')).toStrictEqual([
      `docs:${bestand}:script:check:bestaat-niet`,
    ]);
  });

  test('vereiste-checks/AC-4 a script that exists or a pnpm command such as pnpm install gives nothing', async () => {
    expect(await sleutels(bestand, 'Run `pnpm bestaat`, `pnpm install` and `pnpm exec vitest`.\n')).toStrictEqual([]);
  });

  // Rule 9 (regelboekPadViolations) already gives a :pad: violation in docs/framework.md for a dead path without
  // "(nog niet gebouwd)"; the fixture has that marker, so that only the new script rule is tested.
  test('vereiste-checks/AC-4 a path that does not exist between backticks gives no :pad: violation here', async () => {
    expect(
      await sleutels(bestand, 'See `scripts/kit/weg.mjs` (nog niet gebouwd) and `docs/weg.md` (nog niet gebouwd).\n'),
    ).toStrictEqual([]);
  });
});

test('vereiste-checks/AC-4 the path rule keeps its scope: AGENTS.md still gives a :pad: violation', async () => {
  expect(await sleutels('AGENTS.md', 'See `scripts/kit/weg.mjs`.\n')).toStrictEqual([
    'docs:AGENTS.md:pad:scripts/kit/weg.mjs',
  ]);
});

// CHANGED (roadmap-removed, ADR 0134): the sample file outside the sources was docs/roadmap.md.
test('vereiste-checks/AC-4 a file outside the sources, such as docs/nieuwe-app.md, is not checked for scripts', async () => {
  expect(await sleutels('docs/nieuwe-app.md', '`pnpm bestaat-niet`\n')).toStrictEqual([]);
});
