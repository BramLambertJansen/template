import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, test, vi } from 'vitest';
import { kitRepository, STARTER } from '../../scripts/kit/kit-card.mjs';
import { assemble } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import * as fx from './check-kit-fixture.ts';
import * as sr from './starter-release-kit.ts';

// Spec check-kit-starter, "With the real files": the check against what the release command pushes, and against the
// assembly of this repository. An app has files of its own, so the second returns at once there (starter-release/AC-25).

const ROOT = path.join(import.meta.dirname, '../..');
const NEXT = 'template-v0.6.0';
const TAG = 'template-v9.9.9';

vi.setConfig({ testTimeout: 180_000 });
afterAll(() => {
  fx.removeApps();
  sr.removeKits();
});

/** check-kit.mjs of `script` in a checkout of `main` of the starter, with the PR already at its ref. */
function checked(at: { app: string; env: Record<string, string> }, script: string) {
  const env = { ...at.env, REPO: STARTER };
  const result = spawnSync(process.execPath, [script], { cwd: at.app, env, encoding: 'utf8', timeout: 90_000 });
  const output = `${result.stdout}\n${result.stderr}`;
  return { verdict: fx.outcome(result.status, output), output };
}

const greenWith = (tag: string, files: number): fx.Outcome => {
  const lines = [`check:kit: every file is the same as in kit release ${tag} (${String(files)} files).`];
  return { status: 0, log: lines, annotations: [{ command: '::notice title=check%3Akit::', lines }] };
};

/** Releases 0.6.0 in the kit of the release fixture: a new version file and changelog, and another README. */
function nextKitRelease(kit: sr.Kit): void {
  const parent = sr.revision(kit.kit, 'refs/heads/main');
  const files = {
    [sr.VERSION_FILE]: sr.version('0.6.0'),
    [sr.CHANGELOG_FILE]: sr.changelog('0.6.0', '0.5.0', '0.4.0'),
    'README.md': 'the kit, second\n',
  };
  const sha = sr.commitOn(kit, kit.kit, { parent, files });
  sr.setRef(kit.kit, 'refs/heads/main', sha);
  sr.setRef(kit.kit, `refs/tags/${NEXT}`, sha);
}

/** The first release landed, the second pushed: a checkout of `main` of the starter with that branch as the PR. */
function secondRelease() {
  const kit = sr.newKit();
  expect(sr.release(kit, [sr.TAG]).status).toBe(0);
  sr.setRef(kit.starter, 'refs/heads/main', sr.revision(kit.starter, `refs/heads/${sr.BRANCH}`));
  nextKitRelease(kit);
  const second = sr.release(kit, [NEXT]);
  expect(second.status, second.stderr).toBe(0);
  const app = path.join(kit.base, 'checkout');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: kit.base, env: kit.env, encoding: 'utf8' });
  git('clone', '-q', kit.starter, app);
  git('-C', app, 'fetch', '-q', 'origin', `refs/heads/release/${NEXT}:${fx.PR}`);
  const files = git('-C', app, 'ls-tree', '-r', '--name-only', fx.PR).trim().split('\n');
  return { at: { app, env: kit.env }, files };
}

describe('the branch of starter:release', () => {
  test('check-kit-starter/AC-18: for a second release over a landed first one the check is green', () => {
    const { at, files } = secondRelease();

    const { verdict, output } = checked(at, path.join(ROOT, 'scripts/kit/check-kit.mjs'));

    expect(verdict, output).toEqual(greenWith(NEXT, files.length));
  });
});

/** The tracked files of this repository, as they stand in the worktree, as the one commit of a tagged kit. */
function realKit(at: fx.Harness): { kit: string; commit: string; source: string } {
  const source = path.join(at.base, 'source');
  const listed = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
  for (const file of listed.split('\0').filter(Boolean)) {
    cpSync(path.join(ROOT, file), path.join(source, file), { verbatimSymlinks: true });
  }
  fx.git(at, source, ['init', '-q', '-b', 'main']);
  fx.git(at, source, ['add', '-A', '-f', '.']);
  fx.git(at, source, ['commit', '-q', '--no-verify', '-m', `chore: release ${TAG}`]);
  fx.git(at, source, ['tag', TAG]);
  const kit = path.join(at.base, 'remotes', `${kitRepository()}.git`);
  fx.git(at, at.base, ['clone', '-q', '--bare', source, kit]);
  return { kit, commit: fx.git(at, source, ['rev-parse', 'HEAD']), source };
}

/** A starter with the assembly of that commit on `main`. */
function realStarter() {
  const at = fx.harness();
  const { commit, source } = realKit(at);
  const app = path.join(at.base, 'starter');
  const { total } = assemble(app, { repo: source, tag: TAG, commit });
  fx.git(at, app, ['init', '-q', '-b', 'main']);
  fx.git(at, app, ['add', '-A', '-f', '.']);
  fx.git(at, app, ['commit', '-q', '--no-verify', '-m', `chore: release ${TAG}`]);
  fx.git(at, app, ['update-ref', fx.PR, 'HEAD']);
  return { ...at, app, total };
}

describe('the real files', () => {
  test('check-kit-starter/AC-19: the assembly of this repository is green, and one changed byte is red', () => {
    if (!inTemplate(ROOT)) return;
    const at = realStarter();
    const script = path.join(at.app, 'scripts/kit/check-kit.mjs');
    const green = checked(at, script);
    expect(green.verdict, green.output).toEqual(greenWith(TAG, at.total));

    const readme = path.join(at.app, 'README.md');
    fx.git(at, at.app, ['checkout', '-q', '-b', 'pr']);
    writeFileSync(readme, readFileSync(readme, 'utf8').replace(/.$/s, '!'));
    fx.git(at, at.app, ['commit', '-q', '-a', '--no-verify', '-m', 'test: one byte']);
    fx.git(at, at.app, ['update-ref', fx.PR, 'HEAD']);
    fx.git(at, at.app, ['checkout', '-q', 'main']);

    const { verdict, output } = checked(at, script);

    expect(verdict.status, output).toBe(1);
    expect(verdict.log.filter((line) => line.startsWith('- '))).toEqual(['- README.md: edited']);
    expect(verdict.log[0]).toBe(`check:kit: 1 differences from kit release ${TAG}`);
  });
});
