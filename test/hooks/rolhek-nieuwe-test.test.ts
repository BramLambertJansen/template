import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import * as context from '../../rails/hooks/lib/rolhek-context.mjs';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// Lesson #887: a test file is only "existing" when it is on origin/main (ctx.bestaand), not as soon as it is on disk.
// So the developer may edit and delete a new, unmerged test file, even when it is already committed on the branch.
const ROOT = '/repo';
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const PAD = 'test/scripts/x.test.ts';
const FILES: Record<string, string> = { [PAD]: "test('a', () => {});\ntest('b', () => {});\n" };

type Committed = boolean | 'zonder-origin';

function beslis(payload: unknown, committed: Committed) {
  return decide(payload, {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => FILES[rel] ?? null,
    committed: () => false,
    bestaand: () => committed,
    isDir: () => false,
    branch: 'feat/x',
  });
}

const alleMeldingen = (d: ReturnType<typeof decide>) => [...d.deny, ...d.ask, ...d.context];
const bestaandeTest = (d: ReturnType<typeof decide>) => alleMeldingen(d).filter((m) => m.includes('existing test'));

const edit = (agent?: string) => ({
  tool_name: 'Edit',
  tool_input: {
    file_path: `${ROOT}/${PAD}`,
    old_string: "test('a', () => {});",
    new_string: "test('a', () => { expect(1).toBe(1); });",
  },
  ...(agent === undefined ? {} : { agent_type: agent }),
});
const write = (agent?: string) => ({
  tool_name: 'Write',
  tool_input: {
    file_path: `${ROOT}/${PAD}`,
    content: "test('a', () => {});\ntest('b', () => {});\ntest('c', () => {});\n",
  },
  ...(agent === undefined ? {} : { agent_type: agent }),
});
const rm = (agent?: string) => ({
  tool_name: 'Bash',
  tool_input: { command: `rm ${PAD}` },
  ...(agent === undefined ? {} : { agent_type: agent }),
});

describe('new test file (not on origin/main): developer may edit and delete', () => {
  test('developer Edit on a new test file: no "existing test"', () => {
    expect(bestaandeTest(beslis(edit('developer'), false))).toEqual([]);
    expect(beslis(edit('developer'), false).deny).toEqual([]);
  });

  test('developer Write on a new test file: no "existing test"', () => {
    expect(bestaandeTest(beslis(write('developer'), false))).toEqual([]);
    expect(beslis(write('developer'), false).deny).toEqual([]);
  });

  test('developer rm on a new test file: no deny or ask about an existing test', () => {
    const d = beslis(rm('developer'), false);
    expect(bestaandeTest(d)).toEqual([]);
    expect(d.deny).toEqual([]);
    expect(d.ask).toEqual([]);
  });

  test('main session Edit on a new test file: no context "is an existing test"', () => {
    expect(bestaandeTest(beslis(edit(), false))).toEqual([]);
  });
});

const BESTAAND: { naam: string; committed: Committed }[] = [
  { naam: 'on origin/main (true)', committed: true },
  { naam: 'without origin (fails closed)', committed: 'zonder-origin' },
];

describe.each(BESTAAND)('existing test file $naam: developer stays locked', ({ committed }) => {
  test('developer Edit stays a deny with "is an existing test"', () => {
    const d = beslis(edit('developer'), committed);
    expect(d.deny.some((m) => m.includes('is an existing test'))).toBe(true);
  });

  test('developer rm stays a gate (delete only with approval of the owner)', () => {
    const d = beslis(rm('developer'), committed);
    const gates = [...d.deny, ...d.ask];
    expect(gates.some((m) => m.includes('delete it only with approval of the owner'))).toBe(true);
  });
});

// Spec rolhek-leerpunten/AC-10 (#960): with `bestaand` 'zonder-origin' the refusal points to `git fetch origin`.
describe('rolhek-leerpunten/AC-10 the refusal without origin names git fetch origin', () => {
  const FETCHTEKST =
    '; (origin/main and the anchor unreadable, so every test file counts as existing: run git fetch origin) (spec rolhek-leerpunten/AC-10)';
  const NIEUW_PAD = `${ROOT}/test/x/nieuw.test.ts`;
  const editNieuw = {
    tool_name: 'Edit',
    tool_input: { file_path: NIEUW_PAD, old_string: 'a', new_string: 'b' },
    agent_type: 'developer',
  };
  const beslisNieuw = (bestaand: Committed) =>
    decide(editNieuw, {
      root: ROOT,
      cwd: ROOT,
      config,
      read: () => 'a',
      committed: () => false,
      bestaand: () => bestaand,
      isDir: () => false,
      branch: 'feat/x',
    });

  test('rolhek-leerpunten/AC-10 zonder-origin: deny with "is an existing test" and the fetch text after it', () => {
    const deny = beslisNieuw('zonder-origin').deny.join('\n');
    expect(deny).toContain('is an existing test');
    expect(deny).toContain(FETCHTEKST);
  });

  test('rolhek-leerpunten/AC-10 regression: bestaand false gives no "is an existing test"', () => {
    expect(bestaandeTest(beslisNieuw(false))).toEqual([]);
  });

  test('rolhek-leerpunten/AC-10 regression: bestaand true stays a deny, without the fetch text', () => {
    const deny = beslisNieuw(true).deny.join('\n');
    expect(deny).toContain('is an existing test');
    expect(deny).not.toContain('git fetch origin');
  });
});

describe('ctx without bestaand, and fixtures', () => {
  test('a ctx without `bestaand` keeps every test file on disk locked (fails closed)', () => {
    const d = decide(edit('developer'), {
      root: ROOT,
      cwd: ROOT,
      config,
      read: (rel: string) => FILES[rel] ?? null,
      committed: () => false,
      isDir: () => false,
      branch: 'feat/x',
    });
    expect(d.deny.some((m) => m.includes('is an existing test'))).toBe(true);
  });

  const FIXTURE = 'test/rails/fixtures/x/a.json';
  const fixtureWrite = {
    tool_name: 'Write',
    tool_input: { file_path: `${ROOT}/${FIXTURE}`, content: '{}\n' },
    agent_type: 'developer',
  };
  const fixtureCtx = (bestaand: Committed) => ({
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => (rel === FIXTURE ? '[]\n' : null),
    committed: () => false,
    bestaand: () => bestaand,
    isDir: () => false,
    branch: 'feat/x',
  });
  const vergrendeld = (d: ReturnType<typeof decide>) =>
    [...d.deny, ...d.ask].some((m) => m.includes('is a fixture or setup'));

  test('a fixture of main stays locked; a new fixture on the branch does not', () => {
    expect(vergrendeld(decide(fixtureWrite, fixtureCtx(true)))).toBe(true);
    expect(vergrendeld(decide(fixtureWrite, fixtureCtx(false)))).toBe(false);
  });
});

// The real path: opMain looks in the tip of origin/main or the anchor, never in HEAD (review #887, B1).
describe('opMain against real git', () => {
  const GIT_ENV = {
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
  };
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function git(cwd: string, ...args: string[]) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  }

  function schrijf(root: string, rel: string) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), "test('a', () => {});\n");
    git(root, 'add', '--', rel);
    git(root, 'commit', '-q', '-m', rel);
  }

  // The export is new: first check that it exists, so the base fails on an assertion and not on loading (lesson #892).
  function opMain(root: string, basis: string | null): (rel: string) => unknown {
    expect(context).toHaveProperty('opMain');
    const functie: unknown = Reflect.get(context, 'opMain');
    if (typeof functie !== 'function') throw new Error('opMain is not a function');
    const toets: unknown = Reflect.apply(functie, undefined, [root, basis]);
    if (typeof toets !== 'function') throw new Error('opMain does not return a function');
    return (rel) => {
      const uitkomst: unknown = Reflect.apply(toets, undefined, [rel]);
      return uitkomst;
    };
  }

  /** main with test/a.test.ts (optionally also as origin/main), then branch feat with test/b.test.ts. */
  function repo(origin: boolean) {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'rolhek-opmain-')));
    dirs.push(root);
    git(root, 'init', '-q', '-b', 'main');
    schrijf(root, 'test/a.test.ts');
    const main = git(root, 'rev-parse', 'HEAD');
    if (origin) git(root, 'update-ref', 'refs/remotes/origin/main', main);
    git(root, 'switch', '-q', '-c', 'feat');
    schrijf(root, 'test/b.test.ts');
    return { root, main };
  }

  test('a test of origin/main is existing, a test that is committed only on the branch is not', () => {
    const { root } = repo(true);
    const bestaand = opMain(root, null);
    expect(bestaand('test/a.test.ts')).toBe(true);
    expect(bestaand('test/b.test.ts')).toBe(false);
  });

  test('moving HEAD (checkout --orphan) does not make a test of main new', () => {
    const { root } = repo(true);
    git(root, 'checkout', '-q', '--orphan', 'tmp');
    expect(opMain(root, null)('test/a.test.ts')).toBe(true);
  });

  test('without origin the anchor counts; without both it is zonder-origin, also for a new file', () => {
    const { root, main } = repo(false);
    expect(opMain(root, main)('test/a.test.ts')).toBe(true);
    expect(opMain(root, main)('test/b.test.ts')).toBe(false);
    expect(opMain(root, null)('test/b.test.ts')).toBe('zonder-origin');
    expect(opMain(root, null)('test/nieuw.test.ts')).toBe('zonder-origin');
  });
});
