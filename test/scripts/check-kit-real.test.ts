import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { assemble } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as fx from './check-kit-fixture.ts';

// Spec check-kit: the check over the real assembly of this repository. An app has files of its own, so the test returns
// at once there (starter-release/AC-25).

const ROOT = path.join(import.meta.dirname, '../..');
const TAG = 'template-v9.9.9';

afterAll(fx.removeApps);

/** The assembly as a tagged release in a bare starter behind the name of its card, and an app that is a clone of it. */
function realApp() {
  const at = fx.harness();
  const source = path.join(at.base, 'assembly');
  assemble(source, { repo: ROOT, tag: TAG, commit: 'b'.repeat(40) });
  const card = fx.parseCard(readFileSync(path.join(source, fx.CARD), 'utf8'));
  const starter = path.join(at.base, 'remotes', `${card.starter}.git`);
  fx.git(at, at.base, ['init', '-q', '--bare', '-b', 'main', starter]);
  const into = [`--git-dir=${starter}`, `--work-tree=${source}`, '-c', 'core.bare=false'];
  fx.git(at, source, [...into, 'add', '-A', '-f', '.']);
  fx.git(at, source, [...into, 'commit', '-q', '--no-verify', '-m', `chore: release ${TAG}`]);
  fx.git(at, starter, ['tag', TAG]);
  const app = path.join(at.base, 'app');
  fx.git(at, at.base, ['clone', '-q', starter, app]);
  fx.git(at, app, ['update-ref', fx.PR, 'HEAD']);
  return { ...at, app, starter, card };
}

/** The release hash as the spec gives it, from the git objects of the tag. */
function hashFromGit(at: fx.Harness, gitDir: string): string {
  const entries = fx
    .git(at, gitDir, ['ls-tree', '-r', '-z', TAG])
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const [head = '', name = ''] = line.split('\t');
      const [mode, , oid = ''] = head.split(' ');
      return { mode, oid, name };
    })
    .filter(({ name }) => name !== fx.CARD);
  const output = execFileSync('git', ['--git-dir', gitDir, 'cat-file', '--batch'], {
    input: entries.map(({ oid }) => `${oid}\n`).join(''),
    maxBuffer: 1 << 28,
  });
  const values = new Map<string, string>();
  let offset = 0;
  for (const { mode, name } of entries) {
    const end = output.indexOf('\n', offset);
    const size = Number(output.subarray(offset, end).toString().split(' ')[2]);
    const bytes = output.subarray(end + 1, end + 1 + size);
    values.set(name, `sha256:${createHash('sha256').update(bytes).digest('hex')}${mode === '100755' ? '+x' : ''}`);
    offset = end + size + 2;
  }
  const text = [...values.keys()].sort().map((name) => `${name}\0${values.get(name) ?? ''}\n`);
  return `sha256:${createHash('sha256').update(text.join('')).digest('hex')}`;
}

describe('the real assembly', () => {
  test('check-kit/AC-32: a copy of the real release is green, with the release hash from git', () => {
    if (!inTemplate(ROOT)) return;
    const at = realApp();

    expect(Object.keys(at.card.kitFiles)).toEqual(
      expect.arrayContaining([
        'scripts/kit/check-kit.mjs',
        'scripts/kit/kit-compare.mjs',
        'scripts/kit/kit-card.mjs',
        '.github/workflows/kit.yml',
      ]),
    );
    expect(hashFromGit(at, at.starter)).toBe(at.card.releaseHash);
    const names = [
      '.github/ruleset.json',
      'osv-scanner.toml',
      'package.json',
      'pnpm-workspace.yaml',
      'db/schema.snapshot.sql',
      'pnpm-lock.yaml',
      'src/api/db/schema.ts',
      'src/web/routeTree.gen.ts',
    ];
    const count = Object.keys(at.card.kitFiles).length;
    const { output, ...result } = fx.run(at);
    const lines = [
      `check:kit: every kit file is the same as in kit release ${TAG} (${String(count)} files).`,
      fx.notCompared([...names].sort().join(', ')),
    ];
    expect(result, output).toEqual({
      status: 0,
      log: lines,
      annotations: [{ command: '::notice title=check%3Akit::', lines }],
    });
  }, 180_000);
});
