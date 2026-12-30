import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';

// vereiste-checks/AC-4 (docs/template/specs/vereiste-checks.md): check-docs tests `pnpm <script>` against package.json
// also in docs/framework.md, docs/dod.md, docs/golden-path.md and every tracked .md file under docs/operations/. The
// path rule stays limited to AGENTS.md, CLAUDE.md and .claude/**.
const SOURCES = ['docs/framework.md', 'docs/dod.md', 'docs/golden-path.md', 'docs/operations/recipes.md'];

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repo(file: string, text: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'check-docs-scripts-'));
  dirs.push(root);
  const files = {
    'package.json': JSON.stringify({ scripts: { exists: 'node x.mjs' } }),
    'scripts/kit/exists.mjs': '',
    [file]: text,
  };
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  return root;
}

async function keys(file: string, text: string): Promise<string[]> {
  const violations = await docsViolations(repo(file, text));
  return violations.map(({ key }) => key).filter((key) => key.startsWith(`docs:${file}:`));
}

describe.each([...SOURCES, 'docs/operations/ander.md'])('vereiste-checks/AC-4: %s', (file) => {
  test('vereiste-checks/AC-4 a pnpm script that does not exist gives docs:<file>:script:<name>', async () => {
    expect(await keys(file, 'Run `pnpm missing` first.\n')).toStrictEqual([`docs:${file}:script:missing`]);
  });

  test('vereiste-checks/AC-4 a script with a colon and a script with arguments are checked by name', async () => {
    expect(await keys(file, '`pnpm check:missing --shard 1`\n')).toStrictEqual([`docs:${file}:script:check:missing`]);
  });

  test('vereiste-checks/AC-4 a script that exists or a pnpm command such as pnpm install gives nothing', async () => {
    expect(await keys(file, 'Run `pnpm exists`, `pnpm install` and `pnpm exec vitest`.\n')).toStrictEqual([]);
  });

  // Rule 9 (rulebookPathViolations) already gives a :path: violation in docs/framework.md for a dead path without
  // "(not yet built)"; the fixture has that marker, so that only the new script rule is tested.
  test('vereiste-checks/AC-4 a path that does not exist between backticks gives no :path: violation here', async () => {
    expect(
      await keys(file, 'See `scripts/kit/gone.mjs` (not yet built) and `docs/gone.md` (not yet built).\n'),
    ).toStrictEqual([]);
  });
});

test('vereiste-checks/AC-4 the path rule keeps its scope: AGENTS.md still gives a :path: violation', async () => {
  expect(await keys('AGENTS.md', 'See `scripts/kit/gone.mjs`.\n')).toStrictEqual([
    'docs:AGENTS.md:path:scripts/kit/gone.mjs',
  ]);
});

// CHANGED (roadmap-removed, ADR 0134): the sample file outside the sources was docs/roadmap.md.
test('vereiste-checks/AC-4 a file outside the sources, such as docs/new-app.md, is not checked for scripts', async () => {
  expect(await keys('docs/new-app.md', '`pnpm missing`\n')).toStrictEqual([]);
});
