import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { docsKrimp, docsViolations } from '../../scripts/kit/check-docs.mjs';

// Lesson #940, check-docs rule 20 through the real merge base: a temporary git repo with `origin/main` on the base
// commit and then the worktree as head. The violation is in the strict channel (`docsKrimp`), never in `docsViolations`
// (the baseline). The cases of the pure core are in test/rails/ac-tekst.test.ts.
const dirs: string[] = [];
beforeEach(() => {
  vi.stubEnv('GITHUB_ACTIONS', 'false');
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
}

function schrijf(dir: string, bestanden: Record<string, string>) {
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    mkdirSync(path.dirname(path.join(dir, pad)), { recursive: true });
    writeFileSync(path.join(dir, pad), inhoud);
  }
}

const SPEC = 'docs/template/specs/x.md';
const TEST = 'test/x.test.ts';

const spec = (ac1: string) =>
  [
    '---',
    'status: goedgekeurd',
    'namespace: xn',
    '---',
    '',
    '# X',
    '',
    '## Hergebruik en UX',
    '',
    'No new UI.',
    '',
    '## Acceptatiecriteria',
    '',
    `- **xn/AC-1** — ${ac1}`,
    '',
  ].join('\n');

const testTekst = (...regels: string[]) => [...regels, "test('xn/AC-1: does something', () => {});", ''].join('\n');

/** A base with a built xn/AC-1 as origin/main, then `head` in the worktree, tracked. */
function repo(head: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ac-tekst-krimp-'));
  dirs.push(dir);
  schrijf(dir, {
    'package.json': JSON.stringify({ scripts: {} }),
    [SPEC]: spec('Only create.'),
    [TEST]: testTekst(),
  });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  schrijf(dir, head);
  git(dir, 'add', '-A');
  return dir;
}

const sleutels = (lijst: readonly { key: string }[]) => lijst.map((violation) => violation.key);

describe('check-docs rule 20 against the merge-base (lesson #940)', () => {
  test('changed test for a built AC with unchanged AC text: red in docsKrimp, not in the baseline', async () => {
    const dir = repo({ [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): also update.') });
    expect(sleutels(await docsKrimp(dir))).toContain('docs:ac-tekst:x:AC-1');
    expect(sleutels(await docsViolations(dir))).not.toContain('docs:ac-tekst:x:AC-1');
  });

  test('the same change with an updated AC text: green', async () => {
    const dir = repo({
      [SPEC]: spec('Create and update.'),
      [TEST]: testTekst('// GEWIJZIGD (xn/AC-1): also update.'),
    });
    expect(sleutels(await docsKrimp(dir)).filter((key) => key.startsWith('docs:ac-tekst:'))).toEqual([]);
  });
});
