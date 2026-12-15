import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { commitFout } from '../../scripts/kit/commit-msg.mjs';

// Developer convenience 6: the commit-msg hook enforces conventional commits (AGENTS.md, Repo and boundaries).

describe('commitFout', () => {
  test.each([
    'fix(hooks): x',
    'docs(st-09): x',
    'feat!: x',
    'feat(api)!: breaking',
    'chore: x',
    'test: x',
    'refactor(src/web): x',
    'perf: x',
    'build: x',
    'ci: x',
    'style: x',
    'revert: x',
    'feat(a.b-c/d): x',
    'Merge branch main into feat/x',
    'Revert "feat: x"',
    'fixup! feat: x',
    'squash! whatever',
    'amend! fix: y',
    '# comment from git\n\nfix(hooks): subject after comment\n\nwith body',
    '\n\nchore: empty lines before it\n',
  ])('valid: %j', (bericht) => {
    expect(commitFout(bericht)).toBeNull();
  });

  test.each([
    'update stuff',
    'Fix: x',
    'feat(Hooks): x',
    'feat:x',
    'feat: ',
    'feat(): x',
    'feature: x',
    '',
    '# only a comment\n',
    'fixup!feat: x',
  ])('invalid: %j', (bericht) => {
    const fout = commitFout(bericht);

    expect(fout).toContain('conventional commits');
    expect(fout).toContain('fix(hooks): ');
  });
});

const root = process.cwd();
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function script(bericht: string) {
  const dir = mkdtempSync(path.join(tmpdir(), 'commit-msg-'));
  dirs.push(dir);
  const bestand = path.join(dir, 'COMMIT_EDITMSG');
  writeFileSync(bestand, bericht);
  const result = spawnSync(process.execPath, [path.join(root, 'scripts/kit/commit-msg.mjs'), bestand], {
    cwd: root,
    encoding: 'utf8',
  });
  return { status: result.status, stderr: result.stderr };
}

describe('script scripts/kit/commit-msg.mjs', () => {
  test('valid message: exit 0 without a notice', () => {
    expect(script('feat(hooks): commit-msg-hook\n\nbody\n')).toStrictEqual({ status: 0, stderr: '' });
  });

  test('invalid message: exit 1 with the notice on stderr', () => {
    const result = script('update stuff\n');

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('conventional commits');
  });
});
