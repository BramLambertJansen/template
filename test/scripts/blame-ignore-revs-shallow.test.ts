// blame-ignore-revs/shallow (lesson #1558): in a shallow clone an unreachable SHA names the real fix, not only the symptom.
// The non-shallow message is pinned by english-conversion-contract/AC-23 in test/scripts/blame-ignore-revs.test.ts.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { blameIgnoreViolations } from '../../scripts/kit/blame-ignore-revs.mjs';
import { GATES_TEMPLATE, git } from '../rails/repo-kit.ts';

const FILE = '.git-blame-ignore-revs';
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function revParse(dir: string, rev: string): string {
  const r = spawnSync('git', ['rev-parse', rev], { cwd: dir, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
}

/** A source repo with two commits (gates.json committed so it is a template), cloned with `--depth 1` via file://. */
function shallowClone(): { clone: string; old: string } {
  const parent = mkdtempSync(path.join(tmpdir(), 'blame-shallow-'));
  dirs.push(parent);
  const source = path.join(parent, 'bron');
  mkdirSync(path.join(source, '.claude'), { recursive: true });
  git(source, undefined, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(source, '.claude/gates.json'), GATES_TEMPLATE);
  writeFileSync(path.join(source, 'a.txt'), 'a\n');
  git(source, undefined, 'add', '-A');
  git(source, undefined, 'commit', '-qm', 'a');
  const old = revParse(source, 'HEAD');
  writeFileSync(path.join(source, 'b.txt'), 'b\n');
  git(source, undefined, 'add', '-A');
  git(source, undefined, 'commit', '-qm', 'b');
  git(parent, undefined, 'clone', '-q', '--depth', '1', `file://${source}`, 'kloon');
  const clone = path.join(parent, 'kloon');
  expect(revParse(clone, '--is-shallow-repository')).toBe('true');
  // A tracked change makes HEAD the comparison base (no HEAD^1 needed), so the SHA check itself is what runs.
  writeFileSync(path.join(clone, 'a.txt'), 'changed\n');
  return { clone, old };
}

describe('blame-ignore-revs/shallow', () => {
  test('blame-ignore-revs/shallow: an unreachable SHA in a shallow clone names git fetch --unshallow origin main', () => {
    const { clone, old } = shallowClone();
    writeFileSync(path.join(clone, FILE), `# header\n# #1 rename\n${old}\n`);

    const messages = blameIgnoreViolations(clone).map((v) => v.message);

    expect(messages).toStrictEqual([
      `${FILE}:3: SHA not reachable from the comparison base: the clone is shallow (git fetch --unshallow origin main)`,
    ]);
  });

  test('blame-ignore-revs/shallow: the same SHA in a full clone keeps the plain message', () => {
    const { clone, old } = shallowClone();
    git(clone, undefined, 'fetch', '-q', '--unshallow', 'origin');
    expect(revParse(clone, '--is-shallow-repository')).toBe('false');
    // Full history: the SHA is reachable now, so use a made-up one for the plain not-reachable message.
    expect(old).not.toBe('');
    writeFileSync(path.join(clone, FILE), `# header\n# #1 rename\n${'0123456789abcdef'.repeat(2)}01234567\n`);

    const messages = blameIgnoreViolations(clone).map((v) => v.message);

    expect(messages).toStrictEqual([`${FILE}:3: SHA not reachable from the comparison base`]);
  });
});
