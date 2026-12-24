import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Ticket 41 (docs/plans/backlog/framework-refactor-tickets/41-starter-proof.md): `pnpm dev` in an assembled app started
// scripts/db-migrate.sh, which did not ship. Every script path that a shipped script, workflow, git hook, compose service
// or package script names outside a comment must be in the assembled starter; a message counts too, because a person runs it.
const REPO = path.join(import.meta.dirname, '../..');
const STARTS = /^(scripts\/.+\.(sh|mjs)|\.github\/workflows\/.+|package\.json|lefthook\.yml|compose\.yaml|Dockerfile)$/;
const COMMENT = /^\s*(\/\/|\/?\*|#)/;
const SCRIPT = /(?<![\w-]|\.\.\/|test\/)scripts\/[\w./-]+\.(?:sh|mjs|js|ts)\b/g;

/** The files of the assembled starter by their path in the app, each with the file it comes from; an overlay wins. */
function listFiles(): Map<string, string> {
  const { copy, overlay } = plan(REPO);
  return new Map([
    ...copy.map((rel) => [rel, path.join(REPO, rel)] as const),
    ...overlay.map(({ from, to }) => [to, path.join(REPO, from)] as const),
  ]);
}

/** The script paths that `source` names outside a comment line, when `rel` is a file that starts something. */
function startedScripts(rel: string, source: string): string[] {
  if (!STARTS.test(rel)) return [];
  const lines = source.split('\n').filter((line) => !COMMENT.test(line));
  return [...new Set(lines.flatMap((line) => line.match(SCRIPT) ?? []))];
}

const EXCEPTIONS = new Map([
  ['compose.yaml: scripts/kit/early-tests.mjs', 'the service early-runner starts only from the kit CI job early-tests'],
]);

describe('the scripts that the starter starts', () => {
  const files = inTemplate(REPO) ? listFiles() : new Map<string, string>();
  const missing = [...files].flatMap(([rel, source]) =>
    startedScripts(rel, readFileSync(source, 'utf8'))
      .filter((script) => !files.has(script))
      .map((script) => `${rel}: ${script}`),
  );

  test('every script path exists in the assembled starter', () => {
    if (!inTemplate(REPO)) return;

    expect(missing.filter((line) => !EXCEPTIONS.has(line))).toEqual([]);
  });

  test('every exception is still needed', () => {
    if (!inTemplate(REPO)) return;

    expect([...EXCEPTIONS.keys()].filter((line) => !missing.includes(line))).toEqual([]);
  });

  test('pnpm dev, the git hooks and the image check find what they start', () => {
    if (!inTemplate(REPO)) return;

    const scripts = [
      'scripts/db-migrate.sh',
      'scripts/db/migrate.mjs',
      'scripts/bootstrap.sh',
      'scripts/check-image.sh',
    ];
    for (const script of scripts) expect(files.has(script), script).toBe(true);
    expect(files.has('docs/app.md'), 'CLAUDE.md imports it').toBe(true);
  });
});

describe('the check itself', () => {
  test('it reads package scripts, spawn arguments, shell lines and messages, and skips comments', () => {
    const source = [
      '// see scripts/a.sh',
      ' * scripts/b.mjs',
      '# scripts/c.sh',
      "step('scripts/d.sh', [x]);",
      '  "dev": "node scripts/e.mjs",',
      '  exec node scripts/kit/f.mjs "$@"',
      "'→ run scripts/g.sh'",
      "import x from '../../scripts/h.mjs';",
      './scripts/i.sh && "$repo/scripts/j.sh"',
      "expect('test/scripts/k.mjs')",
    ].join('\n');

    expect(startedScripts('scripts/x.mjs', source)).toEqual([
      'scripts/d.sh',
      'scripts/e.mjs',
      'scripts/kit/f.mjs',
      'scripts/g.sh',
      'scripts/i.sh',
      'scripts/j.sh',
    ]);
  });

  test('it reads only files that start something, not tests or documents', () => {
    expect(startedScripts('docs/gouden-pad.md', 'scripts/a.sh')).toEqual([]);
    expect(startedScripts('test/scripts/a.test.ts', "'scripts/a.sh'")).toEqual([]);
  });
});
