import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { docsShrink } from '../../scripts/kit/check-docs.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence.ts';

// Every session loads AGENTS.md (#1182: 9215 of 9216 bytes, three days after it was trimmed): in the template it may
// not grow against the merge-base (R-DOC-06), and what only one folder needs stands in the path rules.
const PREFIX = 'docs:AGENTS.md:growth:';
const TEMPLATE = '{ "maintenance": { "repository": "owner/template" } }\n';
const APP = '{}\n';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(root: string, ...args: string[]): string {
  const out = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    cwd: root,
    encoding: 'utf8',
  });
  expect(out.status, out.stderr).toBe(0);
  return out.stdout.trim();
}

function write(root: string, name: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  writeFileSync(path.join(root, name), text);
}

function commit(root: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'change');
}

/** A repo whose base commit is origin/main; the test changes it afterwards. */
function repo(agents: string | null, gates = TEMPLATE, withOrigin = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'agents-growth-'));
  roots.push(root);
  git(root, 'init', '-q');
  write(root, '.claude/gates.json', gates);
  if (agents !== null) write(root, 'AGENTS.md', agents);
  commit(root);
  if (withOrigin) git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return root;
}

async function growth(root: string) {
  const all = await docsShrink(root);
  return all.filter(({ key }) => key.startsWith(PREFIX));
}

const keys = async (root: string) => (await growth(root)).map(({ key }) => key);

const violation = (before: number, after: number) => ({
  key: `${PREFIX}${String(after)}`,
  message: `AGENTS.md: ${String(after)} bytes, ${String(before)} on the merge-base; it may not grow (R-DOC-06): take out at least as much, or put it in a lower layer (type, check, golden path, path rules)`,
});

describe('the growth check on AGENTS.md', () => {
  test('in the template, `AGENTS.md` larger in bytes than on the merge-base with main is a strict violation that names both sizes and the way out', async () => {
    const uncommitted = repo('abc\n');
    write(uncommitted, 'AGENTS.md', 'abcd\n');
    expect(await growth(uncommitted)).toStrictEqual([violation(4, 5)]);

    const committed = repo('abc\n');
    write(committed, 'AGENTS.md', 'abc\nmore\n');
    commit(committed);
    expect(await growth(committed)).toStrictEqual([violation(4, 9)]);

    // Bytes, not characters: as many characters as before, one byte more.
    const multibyte = repo('abc\n');
    write(multibyte, 'AGENTS.md', 'abé\n');
    expect(await growth(multibyte)).toStrictEqual([violation(4, 5)]);
  });

  test('equal or smaller gives no violation, also when the file on main is over 85 %', async () => {
    const before = `${'a'.repeat(8000)}\n`;
    const root = repo(before);
    write(root, 'AGENTS.md', before.replace('a', 'b'));
    expect(await keys(root)).toStrictEqual([]);

    write(root, 'AGENTS.md', before.slice(1));
    expect(await keys(root)).toStrictEqual([]);

    write(root, 'AGENTS.md', `a${before}`);
    expect(await keys(root)).toStrictEqual([`${PREFIX}8002`]);

    // Both sizes in bytes: other multibyte text of the same size is not larger than it was.
    const multibyte = repo('é\n');
    write(multibyte, 'AGENTS.md', 'è\n');
    expect(await keys(multibyte)).toStrictEqual([]);
  });

  test('an app (not the template) gives no such violation when the file grows', async () => {
    const root = repo('abc\n', APP);
    write(root, 'AGENTS.md', 'abc\nmore\n');
    expect(await keys(root)).toStrictEqual([]);

    write(root, '.claude/gates.json', TEMPLATE);
    expect(await keys(root)).toStrictEqual([`${PREFIX}9`]);
  });

  test('without the file on the merge-base, in the worktree or without a base this check says nothing', async () => {
    const added = repo(null);
    write(added, 'AGENTS.md', 'abc\n');
    commit(added);
    expect(await keys(added)).toStrictEqual([]);

    const removed = repo('abc\n');
    rmSync(path.join(removed, 'AGENTS.md'));
    expect(await keys(removed)).toStrictEqual([]);

    const noBase = repo('abc\n', TEMPLATE, false);
    write(noBase, 'AGENTS.md', 'abc\nmore\n');
    expect(await keys(noBase)).toStrictEqual([]);
  });

  test('a file on the merge-base that cannot be read is a violation, not silence', async () => {
    const root = repo('abc\n');
    const blob = git(root, 'rev-parse', 'HEAD:AGENTS.md');
    write(root, 'AGENTS.md', 'abc\nmore\n');
    // Committed, so the merge-base stays readable and only the blob of AGENTS.md on it is gone.
    commit(root);
    rmSync(path.join(root, '.git/objects', blob.slice(0, 2), blob.slice(2)));

    const found = await growth(root);
    expect(found.map(({ key }) => key)).toStrictEqual([`${PREFIX}unreadable-base`]);
    expect(found[0]?.message).toContain('AGENTS.md: the growth check cannot read the merge-base; git show ');
  });
});

const ROOT = path.resolve(import.meta.dirname, '../..');
const text = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

/** The `paths:` of the front matter of a path rule file. */
function frontMatterPaths(file: string): string[] {
  const front = text(file).split('\n---\n')[0] ?? '';
  return [...front.matchAll(/^ {2}- "([^"]+)"$/gm)].map((match) => match[1] ?? '');
}

/** The paths that the `Per folder` line of AGENTS.md names behind each path rule file, up to the next one. */
function namedPaths(): Map<string, string[]> {
  const line = text('AGENTS.md')
    .split('\n')
    .find((l) => l.startsWith('**Per folder**'));
  const parts = (line ?? '').split(/`(\.claude\/rules\/[a-z]+\.md)`/).slice(1);
  const named = new Map<string, string[]>();
  for (let i = 0; i < parts.length; i += 2) {
    const paths = [...(parts[i + 1] ?? '').matchAll(/`([^`]+\/\*\*)`/g)].map((match) => match[1] ?? '');
    named.set(parts[i] ?? '', paths);
  }
  return named;
}

/** What left AGENTS.md, by the file that holds the rule. */
const MOVED = {
  '.claude/rules/database.md': ['R-DB-05', 'R-DB-07', 'R-DB-09'],
  '.claude/rules/api.md': ['R-CODE-03', 'R-SEC-02'],
  '.claude/rules/web.md': ['R-UI-03', 'R-UI-04', 'R-UI-05', 'R-WEB-01', 'R-WEB-02', 'R-WEB-03', 'R-WEB-04'],
};

describe('AGENTS.md points to the path rules', () => {
  test('`AGENTS.md` is under 90 % of its limit, and the paths it names per path rule file are in the `paths:` of that file', () => {
    if (!inTemplate(ROOT)) return; // An app may let its own file grow.

    // 90 % of 9 KB.
    expect(Buffer.byteLength(text('AGENTS.md'))).toBeLessThan(8295);
    const named = namedPaths();
    expect([...named.keys()]).toStrictEqual(Object.keys(MOVED));
    for (const [file, paths] of named) {
      expect(paths, file).not.toHaveLength(0);
      expect(frontMatterPaths(file), file).toStrictEqual(expect.arrayContaining(paths));
    }
  });

  test('the moved lines are gone from `AGENTS.md` and each of their R-ids stands as a rule in the path rule file that `AGENTS.md` points to', () => {
    if (!inTemplate(ROOT)) return;

    const agents = text('AGENTS.md');
    for (const [file, ids] of Object.entries(MOVED)) {
      expect(agents).toContain(`\`${file}\``);
      // Contracts are written in src/shared, so the rule on their form (R-CODE-03) loads there too.
      if (ids.includes('R-CODE-03')) expect(frontMatterPaths(file)).toContain('src/shared/contracts/**');
      for (const id of ids) {
        expectAbsent(agents, new RegExp(id), { recognizes: [id] });
        expect(text(file), `${id} in ${file}`).toContain(`\n- **${id}** `);
      }
    }
  });
});
