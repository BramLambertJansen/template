// blame-ignore-revs/shallow (lesson #1558): in a shallow clone an unreachable SHA names the real fix, not only the symptom.
// The non-shallow message is pinned by english-conversion-tools/AC-15 in test/scripts/blame-ignore-revs.test.ts.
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
function ondiepeKloon(): { kloon: string; oud: string } {
  const ouder = mkdtempSync(path.join(tmpdir(), 'blame-shallow-'));
  dirs.push(ouder);
  const bron = path.join(ouder, 'bron');
  mkdirSync(path.join(bron, '.claude'), { recursive: true });
  git(bron, undefined, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(bron, '.claude/gates.json'), GATES_TEMPLATE);
  writeFileSync(path.join(bron, 'a.txt'), 'a\n');
  git(bron, undefined, 'add', '-A');
  git(bron, undefined, 'commit', '-qm', 'a');
  const oud = revParse(bron, 'HEAD');
  writeFileSync(path.join(bron, 'b.txt'), 'b\n');
  git(bron, undefined, 'add', '-A');
  git(bron, undefined, 'commit', '-qm', 'b');
  git(ouder, undefined, 'clone', '-q', '--depth', '1', `file://${bron}`, 'kloon');
  const kloon = path.join(ouder, 'kloon');
  expect(revParse(kloon, '--is-shallow-repository')).toBe('true');
  // A tracked change makes HEAD the comparison base (no HEAD^1 needed), so the SHA check itself is what runs.
  writeFileSync(path.join(kloon, 'a.txt'), 'changed\n');
  return { kloon, oud };
}

describe('blame-ignore-revs/shallow', () => {
  test('blame-ignore-revs/shallow: an unreachable SHA in a shallow clone names git fetch --unshallow origin main', () => {
    const { kloon, oud } = ondiepeKloon();
    writeFileSync(path.join(kloon, FILE), `# header\n# #1 rename\n${oud}\n`);

    const messages = blameIgnoreViolations(kloon).map((v) => v.message);

    expect(messages).toStrictEqual([
      `${FILE}:3: SHA not reachable from the comparison base: the clone is shallow (git fetch --unshallow origin main)`,
    ]);
  });

  test('blame-ignore-revs/shallow: the same SHA in a full clone keeps the plain message', () => {
    const { kloon, oud } = ondiepeKloon();
    git(kloon, undefined, 'fetch', '-q', '--unshallow', 'origin');
    expect(revParse(kloon, '--is-shallow-repository')).toBe('false');
    // Full history: the SHA is reachable now, so use a made-up one for the plain not-reachable message.
    expect(oud).not.toBe('');
    writeFileSync(path.join(kloon, FILE), `# header\n# #1 rename\n${'0123456789abcdef'.repeat(2)}01234567\n`);

    const messages = blameIgnoreViolations(kloon).map((v) => v.message);

    expect(messages).toStrictEqual([`${FILE}:3: SHA not reachable from the comparison base`]);
  });
});
