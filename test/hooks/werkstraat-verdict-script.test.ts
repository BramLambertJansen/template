import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec reviewer-verdict AC-10: the real hook `node rails/hooks/werkstraat.mjs subagent-stop` on a temporary repository.
const root = process.cwd();
const PACKAGE = '# Review package\n\n## Signals\n\n- tests changed: 0\n';
const HASH = createHash('sha256').update(PACKAGE).digest('hex');

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function addPackage(dir: string, slug: string) {
  mkdirSync(path.join(dir, '.reviewpakket'), { recursive: true });
  writeFileSync(path.join(dir, '.reviewpakket', `${slug}-${git(dir, 'rev-parse', 'HEAD').slice(0, 7)}.md`), PACKAGE);
}

/** A repository on feat/x with `origin/main`, a clean worktree and the package of its head. */
function repository() {
  const dir = mkdtempSync(path.join(tmpdir(), 'werkstraat-verdict-'));
  git(dir, 'init', '-b', 'feat/x');
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'tmp' }));
  writeFileSync(path.join(dir, '.gitignore'), '.reviewpakket/\n.linked/\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'init');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  addPackage(dir, 'feat-x');
  return { dir, head: git(dir, 'rev-parse', 'HEAD') };
}

/** A linked worktree on feat/y with one commit more, with the package of its head. */
function linked(main: string) {
  const dir = path.join(main, '.linked');
  git(main, 'worktree', 'add', '-b', 'feat/y', dir);
  writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-m', 'more');
  addPackage(dir, 'feat-y');
  return { dir, head: git(dir, 'rev-parse', 'HEAD') };
}

type Stop = { cwd: string; line: string; agent?: string | undefined; event?: string };

function stop({ cwd, line, agent = 'reviewer', event = 'subagent-stop' }: Stop) {
  const payload = {
    ...(agent === '' ? {} : { agent_type: agent }),
    agent_id: 'a1',
    cwd,
    session_id: 'sess-verdict',
    last_assistant_message: `## Findings\nNo blocking findings.\n${line}\n`,
  };
  const result = spawnSync('node', [path.join(root, 'rails/hooks/werkstraat.mjs'), event], {
    cwd: root,
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, METING_DIR: mkdtempSync(path.join(tmpdir(), 'verdict-meting-')) },
  });
  return { status: result.status, stdout: result.stdout };
}

const verdicts = (main: string) => path.join(main, '.git', 'werkstraat', 'verdicts');
const records = (main: string) => (existsSync(verdicts(main)) ? readdirSync(verdicts(main)).toSorted() : []);
const recordOf = (main: string, head: string): unknown =>
  JSON.parse(readFileSync(path.join(verdicts(main), `${head}-a1.json`), 'utf8'));

describe('reviewer-verdict/AC-10: the real subagent-stop hook', () => {
  test('reviewer-verdict/AC-10: a reviewer approval writes the file of the head', () => {
    const { dir, head } = repository();

    const result = stop({ cwd: dir, line: `Verdict: approved ${head}` });

    expect(result).toStrictEqual({ status: 0, stdout: '' });
    expect(records(dir)).toStrictEqual([`${head}-a1.json`]);
    expect(recordOf(dir, head)).toStrictEqual({ verdict: 'approved', package: HASH });
  });

  test('reviewer-verdict/AC-10: from a linked worktree the file is in the folder of the main checkout', () => {
    const main = repository();
    const work = linked(main.dir);

    stop({ cwd: work.dir, line: `Verdict: approved ${work.head.slice(0, 7)}` });

    expect(records(main.dir)).toStrictEqual([`${work.head}-a1.json`]);
    expect(recordOf(main.dir, work.head)).toStrictEqual({ verdict: 'approved', package: HASH });
  });

  test('reviewer-verdict/AC-10: with a file where the folder belongs it exits 0 with "writing failed"', () => {
    const { dir, head } = repository();
    mkdirSync(path.join(dir, '.git', 'werkstraat'), { recursive: true });
    writeFileSync(verdicts(dir), '');

    const result = stop({ cwd: dir, line: `Verdict: approved ${head}` });

    expect(result.status).toBe(0);
    const output: unknown = result.stdout === '' ? {} : JSON.parse(result.stdout);
    const entries: [string, unknown][] = typeof output === 'object' && output !== null ? Object.entries(output) : [];
    expect(entries.map(([key]) => key)).toStrictEqual(['systemMessage']);
    expect(String(entries[0]?.[1])).toMatch(
      /^Reviewer: verdict "approved" not recorded: writing failed \(.+\)\. An unrecorded verdict is never an approval\.$/,
    );
  });

  test('reviewer-verdict/AC-10: from the main checkout a blocked head of a linked worktree is recorded, an approval not', () => {
    const main = repository();
    const work = linked(main.dir);

    const approval = stop({ cwd: main.dir, line: `Verdict: approved ${work.head}` });

    expect(approval.stdout).toContain(`not recorded: it names ${work.head.slice(0, 7)} and HEAD`);
    expect(records(main.dir)).toStrictEqual([]);

    stop({ cwd: main.dir, line: `Verdict: blocked ${work.head.slice(0, 7)}` });

    expect(records(main.dir)).toStrictEqual([`${work.head}-a1.json`]);
    expect(recordOf(main.dir, work.head)).toStrictEqual({ verdict: 'blocked', package: null });
  });

  test.each([
    ['developer', 'subagent-stop'],
    ['general-purpose', 'subagent-stop'],
    ['Reviewer', 'subagent-stop'],
    ['x:reviewer', 'subagent-stop'],
    ['', 'subagent-stop'],
    ['reviewer', 'stop'],
  ])('reviewer-verdict/AC-10: agent_type "%s" on event %s writes nothing', (agent, event) => {
    const { dir, head } = repository();
    const line = `Verdict: blocked ${head}`;

    stop({ cwd: dir, line, agent, event });

    expect(records(dir)).toStrictEqual([]);
    stop({ cwd: dir, line });
    expect(records(dir)).toStrictEqual([`${head}-a1.json`]);
  });
});
