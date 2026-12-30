// Tests for docs/template/specs/english-conversion-contract.md (AC-23): the `blame-ignore-revs` strict channel.
// The module is loaded dynamically so a missing module or export is a failed assertion with a clear message.
//
// API pinned here (scripts/kit/blame-ignore-revs.mjs):
//   blameIgnoreViolations(root)   Violation[] | Promise<Violation[]>, strict channel `blame-ignore-revs`.
//     Reads the WORKING TREE file `<root>/.git-blame-ignore-revs`. Violation = { key, message }; the key is a non-empty
//     string, unique per violation. Message: `.git-blame-ignore-revs:<line>: <reason>` (line is 1-based) with reasons
//       short SHA                                    a non-comment, non-blank line that is not 40 lowercase hex digits
//       duplicate SHA                                the second and later occurrence of a SHA
//       missing "# #<PR> <kind>" comment             the line directly above is not `# #<digits> <word>` (a blank line
//                                                    or another comment in between counts as missing)
//       SHA not reachable from the comparison base   `git merge-base --is-ancestor <sha> <base>` fails, with the basis
//                                                    from `comparisonBase(root)` (scripts/kit/base.mjs)
//     A short SHA is reported as `short SHA` only (no reachability or duplicate message for the same line).
//     Without a comparison base (no origin/main, shallow): at least one violation, each message starting
//     `.git-blame-ignore-revs:`, never a skip and never an exception, when the file holds a SHA.
//     Comment lines and blank lines that are not above a SHA are free (the header). Not the template
//     (`inTemplate` of scripts/kit/template-release.mjs): [] and no exception, also without git.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { strict } from '../../scripts/kit/ratchet.mjs';
import { GATES_APP, GATES_TEMPLATE, git } from '../rails/repo-kit.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/blame-ignore-revs.mjs');
const FIXTURES = path.join(import.meta.dirname, 'fixtures/blame-ignore');
const FILE = '.git-blame-ignore-revs';
const GHOST = '0123456789abcdef0123456789abcdef01234567';

interface Violation {
  key: string;
  message: string;
}
interface BlameIgnoreModule {
  blameIgnoreViolations: (root: string) => Violation[] | Promise<Violation[]>;
}

async function load(): Promise<BlameIgnoreModule> {
  expect(
    existsSync(MODULE),
    'scripts/kit/blame-ignore-revs.mjs does not exist yet (spec english-conversion-contract)',
  ).toBe(true);
  const mod = unsafeCast<Record<string, unknown>>(await import(pathToFileURL(MODULE).href), 'dynamic import');
  expect(typeof mod['blameIgnoreViolations'], 'blame-ignore-revs.mjs does not export blameIgnoreViolations').toBe(
    'function',
  );
  return unsafeCast<BlameIgnoreModule>(mod, 'shape checked above');
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Shas {
  a: string;
  b: string;
  head: string;
}

function revParse(dir: string, rev: string): string {
  const r = spawnSync('git', ['rev-parse', rev], { cwd: dir, encoding: 'utf8' });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
}

/**
 * Commits A and B, origin/main on B, then head commit C. A and B are reachable from the comparison base (B), C and a
 * made-up SHA are not. The blame-ignore file is written to the working tree afterwards (it cannot name the commit it is in).
 */
function repo(opts: { gates?: string; fixture?: string; withoutOrigin?: boolean } = {}): { dir: string; shas: Shas } {
  const { gates = GATES_TEMPLATE, withoutOrigin = false } = opts;
  const dir = mkdtempSync(path.join(tmpdir(), 'blame-ignore-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, '.claude'), { recursive: true });
  writeFileSync(path.join(dir, '.claude/gates.json'), gates);
  git(dir, undefined, 'init', '-q');
  writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  git(dir, '2026-10-01T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-01T12:00:00Z', 'commit', '-qm', 'a');
  const a = revParse(dir, 'HEAD');
  writeFileSync(path.join(dir, 'b.txt'), 'b\n');
  git(dir, '2026-10-02T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-02T12:00:00Z', 'commit', '-qm', 'b');
  const b = revParse(dir, 'HEAD');
  if (!withoutOrigin) git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  writeFileSync(path.join(dir, 'c.txt'), 'c\n');
  git(dir, '2026-10-03T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-03T12:00:00Z', 'commit', '-qm', 'c');
  const shas = { a, b, head: revParse(dir, 'HEAD') };
  if (opts.fixture !== undefined) writeFileSync(path.join(dir, FILE), fixture(opts.fixture, shas));
  return { dir, shas };
}

/** A fixture with `@A@`, `@B@` and `@HEAD@` replaced by the SHAs of the temporary repo. */
function fixture(name: string, shas: Shas): string {
  return readFileSync(path.join(FIXTURES, name), 'utf8')
    .replaceAll('@A@', shas.a)
    .replaceAll('@B@', shas.b)
    .replaceAll('@HEAD@', shas.head);
}

async function run(root: string): Promise<Violation[]> {
  const mod = await load();
  return await mod.blameIgnoreViolations(root);
}

const at = (line: number, reason: string): string => `${FILE}:${String(line)}: ${reason}`;

describe('english-conversion-contract/AC-23: blame-ignore-revs strict channel', () => {
  test('english-conversion-contract/AC-23: a file of commented reachable SHAs, with a header, is green', async () => {
    const { dir } = repo({ fixture: 'valid.txt' });
    expect(await run(dir)).toEqual([]);
  });

  test('english-conversion-contract/AC-23: a header comment without any SHA is green', async () => {
    const { dir } = repo({ fixture: 'header-only.txt' });
    expect(await run(dir)).toEqual([]);
  });

  // CHANGED: this test pinned "holds only comments", a snapshot of the empty start state. The R-id rename (#1186)
  // added the first entries, so it now checks what AC-15 asks: the committed file is green and keeps its header.
  test('english-conversion-contract/AC-23: the committed .git-blame-ignore-revs is green', async () => {
    expect(existsSync(path.join(ROOT, FILE)), `${FILE} is not committed yet`).toBe(true);
    const lines = readFileSync(path.join(ROOT, FILE), 'utf8').split('\n');
    expect(lines[0]?.startsWith('#')).toBe(true);
    expect(await run(ROOT)).toEqual([]);
  });

  test('english-conversion-contract/AC-23: a short SHA is red with its own message', async () => {
    const { dir } = repo({ fixture: 'short.txt' });
    const violations = await run(dir);
    expect(violations.map((v) => v.message)).toEqual([at(2, 'short SHA')]);
    expect(violations[0]?.key).not.toBe('');
  });

  test('english-conversion-contract/AC-23: a duplicate SHA is red on its second occurrence', async () => {
    const { dir } = repo({ fixture: 'duplicate.txt' });
    expect((await run(dir)).map((v) => v.message)).toEqual([at(4, 'duplicate SHA')]);
  });

  test('english-conversion-contract/AC-23: a SHA without a preceding "# #<PR> <kind>" comment is red', async () => {
    const { dir } = repo({ fixture: 'no-comment.txt' });
    expect((await run(dir)).map((v) => v.message)).toEqual([at(4, 'missing "# #<PR> <kind>" comment')]);
  });

  test('english-conversion-contract/AC-23: a blank line between the comment and the SHA counts as a missing comment', async () => {
    const { dir } = repo({ fixture: 'blank-between.txt' });
    expect((await run(dir)).map((v) => v.message)).toEqual([at(3, 'missing "# #<PR> <kind>" comment')]);
  });

  test('english-conversion-contract/AC-23: a SHA that is not reachable from the comparison base is red, a reachable one is not', async () => {
    const { dir, shas } = repo({ fixture: 'unreachable.txt' });
    expect(shas.head).not.toBe(GHOST);
    const violations = await run(dir);
    expect(violations.map((v) => v.message)).toEqual([
      at(2, 'SHA not reachable from the comparison base'),
      at(4, 'SHA not reachable from the comparison base'),
    ]);
    expect(new Set(violations.map((v) => v.key)).size).toBe(2);
  });

  test('english-conversion-contract/AC-23: the four reds give four different reasons', async () => {
    const reasons = new Set<string>();
    for (const name of ['short.txt', 'duplicate.txt', 'no-comment.txt', 'unreachable.txt']) {
      const { dir } = repo({ fixture: name });
      const first = (await run(dir))[0];
      expect(first, `${name} must give a violation`).toBeDefined();
      reasons.add(first?.message.replace(/^[^:]+:\d+: /, '') ?? '');
    }
    expect(reasons.size).toBe(4);
  });

  test('english-conversion-contract/AC-23: without a comparison base a file with a SHA is red, not skipped', async () => {
    const { dir } = repo({ fixture: 'valid.txt', withoutOrigin: true });
    const violations = await run(dir);
    expect(violations.length).toBeGreaterThan(0);
    for (const violation of violations) expect(violation.message).toMatch(/^\.git-blame-ignore-revs:/);
    expect(violations.map((v) => v.message).join('\n')).toContain('no comparison base');
  });

  test('english-conversion-contract/AC-23: in the template a repo without .git-blame-ignore-revs is red', async () => {
    const { dir } = repo();
    expect(existsSync(path.join(dir, FILE))).toBe(false);
    expect((await run(dir)).map((v) => v.message)).toEqual([`${FILE}: missing`]);
  });

  test('english-conversion-contract/AC-23: an uppercase SHA, a SHA with an inline comment and a non-hex line are not a full lowercase SHA', async () => {
    const { dir, shas } = repo();
    const nonHex = 'g'.repeat(40);
    writeFileSync(
      path.join(dir, FILE),
      [
        '# #1 rename',
        shas.a.toUpperCase(),
        '# #2 rename',
        `${shas.b} # inline comment`,
        '# #3 rename',
        nonHex,
        '',
      ].join('\n'),
    );
    const violations = await run(dir);
    const reason = 'not a full lowercase SHA';
    expect(violations.map((v) => v.message)).toEqual([at(2, reason), at(4, reason), at(6, reason)]);
    for (const violation of violations) expect(violation.message).not.toContain('short SHA');
  });

  test('english-conversion-contract/AC-23: a 7-hex line stays a short SHA', async () => {
    const { dir, shas } = repo();
    writeFileSync(path.join(dir, FILE), `# #1 rename\n${shas.a.slice(0, 7)}\n`);
    expect((await run(dir)).map((v) => v.message)).toEqual([at(2, 'short SHA')]);
  });

  test('english-conversion-contract/AC-23: CRLF line endings and an indented comment above a reachable SHA are green', async () => {
    const { dir, shas } = repo();
    writeFileSync(path.join(dir, FILE), `# header\r\n\r\n  # #12 rename\r\n${shas.a}\r\n`);
    expect(await run(dir)).toEqual([]);
  });

  test('english-conversion-contract/AC-23: blame-ignore-revs is a strict channel of the ratchet', () => {
    expect(Object.keys(strict)).toContain('blame-ignore-revs');
  });
});

describe('english-conversion-contract/AC-23: not the template', () => {
  test('english-conversion-contract/AC-23: an app with an unreachable SHA gives no hit and does not throw', async () => {
    const { dir } = repo({ gates: GATES_APP, fixture: 'unreachable.txt' });
    expect(existsSync(path.join(dir, FILE))).toBe(true);
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-contract/AC-23: an app with a short and a duplicate SHA gives no hit either', async () => {
    for (const name of ['short.txt', 'duplicate.txt']) {
      const { dir } = repo({ gates: GATES_APP, fixture: name });
      await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
    }
  });

  test('english-conversion-contract/AC-23: an app without the file gives no hit', async () => {
    const { dir } = repo({ gates: GATES_APP });
    expect(existsSync(path.join(dir, FILE))).toBe(false);
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-contract/AC-23: an app without a comparison base gives no hit', async () => {
    const { dir } = repo({ gates: GATES_APP, fixture: 'unreachable.txt', withoutOrigin: true });
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });

  test('english-conversion-contract/AC-23: a directory without git and without gates.json gives no hit and does not throw', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'blame-ignore-'));
    dirs.push(dir);
    writeFileSync(path.join(dir, FILE), `# #1201 comments\n${GHOST}\n`);
    await expect(Promise.resolve().then(() => run(dir))).resolves.toEqual([]);
  });
});

/**
 * `repo()` plus a two-parent merge commit M of the head commit and a side commit S. When `onBase` is set origin/main is
 * moved to M, so M and its parents are reachable from the comparison base; otherwise M is not on the base.
 */
function mergeRepo(opts: { onBase: boolean; withoutOrigin?: boolean }): { dir: string; merge: string; single: string } {
  const { dir, shas } = repo({ withoutOrigin: opts.withoutOrigin ?? false });
  git(dir, '2026-10-04T12:00:00Z', 'checkout', '-q', '--detach', shas.b);
  writeFileSync(path.join(dir, 's.txt'), 's\n');
  git(dir, '2026-10-04T12:00:00Z', 'add', '-A');
  git(dir, '2026-10-04T12:00:00Z', 'commit', '-qm', 's');
  const side = revParse(dir, 'HEAD');
  git(dir, '2026-10-05T12:00:00Z', 'checkout', '-q', '--detach', shas.head);
  git(dir, '2026-10-05T12:00:00Z', 'merge', '--no-ff', '-qm', 'merge side', side);
  const merge = revParse(dir, 'HEAD');
  if (opts.onBase) {
    git(dir, undefined, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    // A commit on top: on a clean HEAD that is in the base the comparison base is HEAD^1, which would exclude M itself.
    writeFileSync(path.join(dir, 'd.txt'), 'd\n');
    git(dir, '2026-10-06T12:00:00Z', 'add', '-A');
    git(dir, '2026-10-06T12:00:00Z', 'commit', '-qm', 'd');
  }
  return { dir, merge, single: shas.a };
}

describe('english-conversion-contract/AC-23: a merge commit is not a mechanical commit', () => {
  const mergeMessage = (line: number): string => at(line, 'merge commit: list the mechanical branch commits instead');

  test('english-conversion-contract/AC-23: a reachable, commented, full SHA of a merge commit is red with the merge message', async () => {
    const { dir, merge } = mergeRepo({ onBase: true });
    writeFileSync(path.join(dir, FILE), `# header\n# #1190 rename\n${merge}\n`);
    const violations = await run(dir);
    expect(violations.map((v) => v.message)).toEqual([mergeMessage(3)]);
    expect(violations[0]?.key).not.toBe('');
  });

  test('english-conversion-contract/AC-23: a single-parent commit beside a merge commit stays green, only the merge line is red', async () => {
    const { dir, merge, single } = mergeRepo({ onBase: true });
    writeFileSync(path.join(dir, FILE), `# #1 rename\n${single}\n# #1190 rename\n${merge}\n`);
    const messages = (await run(dir)).map((v) => v.message);
    expect(messages).toEqual([mergeMessage(4)]);
    expect(messages.join('\n')).not.toContain(':2:');
  });

  test('english-conversion-contract/AC-23: an unreachable merge commit gets only the unreachable message', async () => {
    const { dir, merge } = mergeRepo({ onBase: false });
    writeFileSync(path.join(dir, FILE), `# #1190 rename\n${merge}\n`);
    const messages = (await run(dir)).map((v) => v.message);
    expect(messages).toEqual([at(2, 'SHA not reachable from the comparison base')]);
    expect(messages.join('\n')).not.toContain('merge commit');
  });

  test('english-conversion-contract/AC-23: without a comparison base a merge commit gets only the no-base message', async () => {
    const { dir, merge } = mergeRepo({ onBase: false, withoutOrigin: true });
    writeFileSync(path.join(dir, FILE), `# #1190 rename\n${merge}\n`);
    const messages = (await run(dir)).map((v) => v.message);
    expect(messages).toEqual([at(2, 'no comparison base (git fetch origin main)')]);
    expect(messages.join('\n')).not.toContain('merge commit');
  });
});
