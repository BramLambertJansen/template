import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { roleGateContext } from '../../rails/hooks/lib/role-gate-context.mjs';
import { APP_PAYMENTS } from '../rails/app-path-table-kit.ts';
import { fresh } from '../rails/path-table-kit.ts';
import { GIT_ENV } from '../support/git-env.ts';

// Spec app-padtabel, Design "Readers": a base object without `readOptional` (older callers, test stubs) counts outside
// a hook as "geen app-bestand"; in a hook the role gate fails closed with
// `geen gecontroleerde .claude/gates.app.json in het anker (ADR 0045)`.
// Here `trustedBase` delivers a base object without `readOptional`.
vi.mock('../../rails/hooks/lib/authority-context.mjs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../rails/hooks/lib/authority-context.mjs')>();
  return {
    ...real,
    trustedBase: (root: string, base: string | undefined) => {
      const baseRef = real.trustedBase(root, base);
      return baseRef === null ? null : { sha: baseRef.sha, read: baseRef.read };
    },
  };
});

const APP = '.claude/gates.app.json';
const GATES_TEXT = `${JSON.stringify(fresh())}\n`;
const dirs: string[] = [];

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

/** A repo with origin/main on the first commit (gates.json and an app file), github url and branch feat/x. */
function repoWithApp(): { dir: string; sha: string } {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'app-padtabel-stub-')));
  dirs.push(dir);
  git(dir, 'init', '-q', '-b', 'main');
  for (const [rel, content] of Object.entries({
    '.claude/gates.json': GATES_TEXT,
    [APP]: JSON.stringify(APP_PAYMENTS),
  })) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'base');
  const sha = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'update-ref', 'refs/remotes/origin/main', sha);
  git(dir, 'remote', 'add', 'origin', 'https://github.com/acme/app.git');
  git(dir, 'switch', '-q', '-c', 'feat/x');
  return { dir, sha };
}

beforeEach(() => {
  Reflect.deleteProperty(process.env, 'RAILS_ANCHOR');
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('app-padtabel/AC-8 a base object without readOptional', () => {
  test('app-padtabel/AC-8: in a hook the role gate fails closed with the message about the anchor', () => {
    const { dir, sha } = repoWithApp();
    vi.stubEnv('RAILS_ANCHOR', sha);

    expect(() => roleGateContext(dir, dir)).toThrow(/no checked \.claude\/gates\.app\.json in the anchor \(ADR 0045\)/);
  });

  test('app-padtabel/AC-8: outside a hook the app file counts as absent (no throw, no app rows)', () => {
    const { dir } = repoWithApp();

    const list = roleGateContext(dir, dir).config.voorReview ?? [];

    expect(list).toContain('.claude/**');
    expect(list).not.toContain('payments/**');
  });
});
