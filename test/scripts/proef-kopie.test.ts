import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';
import { keptPath, runNode, git, MODULE, newWorktree, remaining, ROOT, type Worktree } from './proef-fixture';
import { makeSource, writeDriver } from './trial-fixture';

// scripts/kit/proef-kopie.mjs (docs/template/specs/een-proefkopie.md): the core of
// check:new-resource.
// Contract for these tests:
//   script(root: string, naam: string): void | Promise    package.json script without pnpm; `&&` steps via sh -c
//                                                          with cwd root; `pnpm <naam>` as a step runs internally;
//                                                          PATH starts with <root>/node_modules/.bin; GIT_* repo
//                                                          variables removed from the environment of the child;
//                                                          throws/rejects on a non-zero exit or an unknown script
//                                                          (message contains `geen script <naam>`)
//   ruimOp(pad: string, prefix: string): boolean          true = removed; false = refused (nothing removed,
//                                                          console.error `✗ check:new-resource: weigert <pad> te verwijderen: niet de eigen tijdelijke map`)
// On import: no process, no directory, no output.
// CHANGED (old-app-route-removed, ADR 0133): the copy is the assembled starter. The copy is tested through draaiProef
// (the spec names no new function for it), no longer through `kopie()`.
// REMOVED with owner approval (ADR 0133, 28 December 2026): the three cases for the history of the source in the copy
// (lesson #363: parent commit, alternates, shallow boundary). The only test that needed it was the one of app:init.
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('import', () => {
  test('een-proefkopie/AC-13: exports script, ruimOp and bijSignaal and does nothing on import', () => {
    const worktree = newWorktree(dirs);
    const empty = path.join(worktree.base, 'empty');
    mkdirSync(empty);
    const result = runNode(
      [
        '--input-type=module',
        '-e',
        `const m = await import(${JSON.stringify(MODULE)}); console.log(['script','ruimOp','bijSignaal'].map((n) => typeof m[n]).join());`,
      ],
      empty,
      { TMPDIR: worktree.tmp },
    );
    expect(result.code, result.all).toBe(0);
    expect(result.stdout.trim()).toBe('function,function,function');
    expect(result.stderr).toBe('');
    expect(readdirSync(worktree.tmp)).toEqual([]);
  });
});

describe('een-proefkopie/AC-13: shared by both checks', () => {
  const read = (name: string) => readFileSync(path.join(ROOT, 'scripts/kit', name), 'utf8');

  // CHANGED (spec een-proefkopie, ADR 0073): check-new-resource.mjs no longer makes a copy itself, but calls
  // draaiProef.
  // CHANGED (old-app-route-removed, ADR 0133): kopie() is no longer a required import.
  test.each(['draai-proef.mjs'])('%s imports script from ./proef-kopie.mjs and does not define it itself', (name) => {
    const text = read(name);
    const importLine = /import\s*\{([^}]*)\}\s*from\s*'\.\/proef-kopie\.mjs'/.exec(text);
    expect(importLine, `${name} does not import from ./proef-kopie.mjs`).not.toBeNull();
    const names = (importLine?.[1] ?? '').split(',').map((part) => part.trim().split(/\s+as\s+/)[0]);
    expect(names).toContain('script');
    expectAbsent(text, /function\s+(kopie|script)\b/, {
      recognizes: ['export function kopie(bron, prefix) {', 'export async function script(root, naam, args = []) {'],
    });
    expectAbsent(text, /(const|let)\s+(kopie|script)\s*=/, {
      recognizes: ['const kopie = (bron, prefix) => {', 'let script = async (root, naam, args = []) => {'],
    });
  });

  test('check-new-resource.mjs uses draaiProef from ./draai-proef.mjs and does not define kopie and script', () => {
    const text = read('check-new-resource.mjs');
    expect(text).toMatch(/import\s*\{\s*draaiProef\s*\}\s*from\s*'\.\/draai-proef\.mjs'/);
    expectAbsent(text, /function\s+(kopie|script)\b/, { recognizes: ['function kopie(', 'function  script('] });
    expectAbsent(text, /(const|let)\s+(kopie|script)\s*=/, { recognizes: ['const kopie =', 'let script='] });
  });
});

describe('the copy of the trial', () => {
  /** A source with a tracked, an edited, a new and a deleted file, none of them committed after the first commit. */
  function sourceWithChanges(): Worktree {
    const worktree = newWorktree(dirs);
    makeSource(worktree, { scripts: { ok: 'true' }, listed: { 'kept.md': 'before\n' } });
    writeFileSync(path.join(worktree.source, 'kept.md'), 'edited\n');
    writeFileSync(path.join(worktree.source, 'tree/new.txt'), 'untracked');
    rmSync(path.join(worktree.source, 'tree/old.txt'));
    return worktree;
  }

  function trialCopy(worktree: Worktree, env: Record<string, string> = {}): string {
    const result = runNode(
      [writeDriver(worktree), worktree.source, JSON.stringify(['ok']), '--bewaar'],
      worktree.source,
      {
        TMPDIR: worktree.tmp,
        ...env,
      },
    );
    expect(result.code, result.all).toBe(0);
    return keptPath(result.stdout);
  }

  test('a directory directly under TMPDIR with the prefix, with uncommitted and new files, without deleted ones', () => {
    const worktree = sourceWithChanges();
    // CHANGED (spec een-proefkopie AC-8): new-resource- is the only prefix.
    const target = trialCopy(worktree);
    expect(realpathSync(path.dirname(target))).toBe(realpathSync(worktree.tmp));
    expect(remaining(worktree, 'new-resource-')).toEqual([path.basename(target)]);
    expect(readFileSync(path.join(target, 'kept.md'), 'utf8')).toBe('edited\n');
    expect(readFileSync(path.join(target, 'tree/new.txt'), 'utf8')).toBe('untracked');
    expect(existsSync(path.join(target, 'tree/kept.txt'))).toBe(true);
    expect(existsSync(path.join(target, 'tree/old.txt'))).toBe(false);
  });

  test('node_modules is a symlink to that of the source; the copy is committed on main with origin/main on it', () => {
    const worktree = sourceWithChanges();
    const target = trialCopy(worktree);
    expect(lstatSync(path.join(target, 'node_modules')).isSymbolicLink()).toBe(true);
    expect(realpathSync(path.join(target, 'node_modules'))).toBe(
      realpathSync(path.join(worktree.source, 'node_modules')),
    );
    expect(git(target, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(git(target, ['rev-parse', 'origin/main'])).toBe(git(target, ['rev-parse', 'HEAD']));
    expect(git(target, ['status', '--porcelain'])).toBe('');
  });

  test('een-proefkopie/AC-8: GIT_DIR and GIT_INDEX_FILE to the source: the source gets no commit and no changed index', () => {
    const worktree = sourceWithChanges();
    const gitDir = path.join(worktree.source, '.git');
    const indexFor = readFileSync(path.join(gitDir, 'index'));
    const headFor = git(worktree.source, ['rev-parse', 'HEAD']);
    const refsFor = git(worktree.source, ['for-each-ref']);
    const target = trialCopy(worktree, { GIT_DIR: gitDir, GIT_INDEX_FILE: path.join(gitDir, 'index') });
    expect(readFileSync(path.join(gitDir, 'index')).equals(indexFor)).toBe(true);
    expect(git(worktree.source, ['rev-parse', 'HEAD'])).toBe(headFor);
    expect(git(worktree.source, ['for-each-ref'])).toBe(refsFor);
    expect(git(worktree.source, ['rev-list', '--count', 'HEAD'])).toBe('1');
    // The copy itself does have its own commit.
    expect(git(target, ['rev-parse', 'HEAD'])).not.toBe(headFor);
  });
});

describe('script', () => {
  function root(scripts: Record<string, string>, probes: Record<string, string> = {}) {
    const worktree = newWorktree(dirs);
    const dir = path.join(worktree.base, 'root');
    mkdirSync(path.join(dir, 'node_modules/.bin'), { recursive: true });
    mkdirSync(path.join(dir, 'probe'), { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts }));
    for (const [name, content] of Object.entries(probes)) writeFileSync(path.join(dir, 'probe', name), content);
    return { worktree, dir };
  }

  /** Runs script(dir, naam) in a child; exit 0 = passed, 1 = thrown or rejected (message after "GEFAALD:"). */
  function runs(setup: ReturnType<typeof root>, name: string, env: Record<string, string> = {}) {
    const driver = path.join(setup.worktree.base, 'script.mjs');
    writeFileSync(
      driver,
      [
        `import { script } from ${JSON.stringify(MODULE)};`,
        'try {',
        '  await script(process.argv[2], process.argv[3]);',
        '} catch (error) {',
        '  console.error("FAILED:" + (error instanceof Error ? error.message : String(error)));',
        '  process.exitCode = 1;',
        '}',
        '',
      ].join('\n'),
    );
    return runNode([driver, setup.dir, name], setup.worktree.base, { TMPDIR: setup.worktree.tmp, ...env });
  }

  test('runs the line with sh in root; && and nested "pnpm <name>" work without pnpm', () => {
    const setup = root({ a: 'echo a >> log && pnpm b', b: 'echo b >> log && echo c >> log' });
    const result = runs(setup, 'a');
    expect(result.code, result.all).toBe(0);
    expect(readFileSync(path.join(setup.dir, 'log'), 'utf8')).toBe('a\nb\nc\n');
  });

  test('a non-zero exit is an error and stops the later steps', () => {
    const setup = root({ broken: 'false && echo never >> log' });
    const result = runs(setup, 'kapot');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('FAILED:');
    expect(existsSync(path.join(setup.dir, 'log'))).toBe(false);
  });

  test('an unknown script is a clear error', () => {
    const result = runs(root({}), 'does-not-exist');
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/no script does-not-exist/);
  });

  test('PATH starts with <root>/node_modules/.bin and the repo variables of git are gone (git hook)', () => {
    const setup = root(
      { sonde: 'node probe/sonde.mjs' },
      {
        'sonde.mjs': [
          "import { writeFileSync } from 'node:fs';",
          "import path from 'node:path';",
          'writeFileSync("out.json", JSON.stringify({',
          '  eerste: (process.env.PATH ?? "").split(path.delimiter)[0],',
          '  dir: process.env.GIT_DIR ?? null,',
          '  index: process.env.GIT_INDEX_FILE ?? null,',
          '}));',
          '',
        ].join('\n'),
      },
    );
    const result = runs(setup, 'sonde', {
      GIT_DIR: path.join(ROOT, '.git'),
      GIT_INDEX_FILE: path.join(ROOT, '.git/index'),
    });
    expect(result.code, result.all).toBe(0);
    const out: unknown = JSON.parse(readFileSync(path.join(setup.dir, 'out.json'), 'utf8'));
    expect(out).toEqual({ first: path.join(setup.dir, 'node_modules/.bin'), dir: null, index: null });
  });
});

describe('ruimOp', () => {
  test('een-proefkopie/AC-8: with prefix new-resource- it refuses a path with prefix app-init-proef- and removes nothing', () => {
    const worktree = newWorktree(dirs);
    const filePath = path.join(worktree.tmp, 'app-init-proef-x');
    mkdirSync(filePath);
    writeFileSync(path.join(filePath, 'file'), 'x');
    const driver = path.join(worktree.base, 'ruim.mjs');
    writeFileSync(
      driver,
      [
        `import { ruimOp } from ${JSON.stringify(MODULE)};`,
        'const [pad, prefix] = process.argv.slice(2);',
        'console.log("RESULT:" + (await ruimOp(pad, prefix)));',
        '',
      ].join('\n'),
    );
    const refused = runNode([driver, filePath, 'new-resource-'], worktree.base, { TMPDIR: worktree.tmp });
    expect(refused.stdout).toContain('RESULT:false');
    // The message names the check at the prefix.
    expect(refused.all).toContain('✗ check:new-resource: refuses');
    expect(existsSync(path.join(filePath, 'file'))).toBe(true);
    // With its own prefix the same directory is removed.
    const permitted = runNode([driver, filePath, 'app-init-proef-'], worktree.base, { TMPDIR: worktree.tmp });
    expect(permitted.stdout).toContain('RESULT:true');
    expect(existsSync(filePath)).toBe(false);
  });

  test('does not follow the node_modules link: the source stays intact', () => {
    const worktree = newWorktree(dirs);
    makeSource(worktree, { scripts: { ok: 'true' } });
    const target = path.join(worktree.tmp, 'new-resource-link');
    mkdirSync(target);
    symlinkSync(path.join(worktree.source, 'node_modules'), path.join(target, 'node_modules'), 'dir');
    const driver = path.join(worktree.base, 'ruim2.mjs');
    writeFileSync(
      driver,
      `import { ruimOp } from ${JSON.stringify(MODULE)};\nconsole.log("RESULT:" + (await ruimOp(process.argv[2], "new-resource-")));\n`,
    );
    const result = runNode([driver, target], worktree.base, { TMPDIR: worktree.tmp });
    expect(result.stdout).toContain('RESULT:true');
    expect(existsSync(target)).toBe(false);
    expect(readFileSync(path.join(worktree.source, 'node_modules/.bin/tool'), 'utf8')).toBe('#!/bin/sh\n');
  });
});

describe('bijSignaal', () => {
  function withSignal(worktree: ReturnType<typeof newWorktree>, scriptText: string) {
    const driver = path.join(worktree.base, 'signaal.mjs');
    writeFileSync(
      driver,
      [`import { bijSignaal, ruimOp } from ${JSON.stringify(MODULE)};`, 'void ruimOp;', scriptText, ''].join('\n'),
    );
    return runNode([driver], worktree.base, { TMPDIR: worktree.tmp });
  }

  test.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
  ] as const)('a %s during the synchronous copy cleans up the directory and ends with exit %i', (signal, code) => {
    const worktree = newWorktree(dirs);
    const result = withSignal(
      worktree,
      [
        "import { mkdtempSync, writeFileSync } from 'node:fs';",
        "import { tmpdir } from 'node:os';",
        "import path from 'node:path';",
        "const s = bijSignaal('new-resource-', false);",
        `process.kill(process.pid, '${signal}');`,
        "const doel = mkdtempSync(path.join(tmpdir(), 'new-resource-'));",
        "writeFileSync(path.join(doel, 'file'), 'x');",
        's.zet(doel);',
        'await new Promise((resolve) => setTimeout(resolve, 5_000));',
      ].join('\n'),
    );
    expect(result.code, result.all).toBe(code);
    expect(remaining(worktree, 'new-resource-')).toEqual([]);
  });

  test('when keeping, the directory stays', () => {
    const worktree = newWorktree(dirs);
    const result = withSignal(
      worktree,
      [
        "import { mkdtempSync } from 'node:fs';",
        "import { tmpdir } from 'node:os';",
        "import path from 'node:path';",
        "const s = bijSignaal('new-resource-', true);",
        "s.zet(mkdtempSync(path.join(tmpdir(), 'new-resource-')));",
        "process.kill(process.pid, 'SIGTERM');",
        'await new Promise((resolve) => setTimeout(resolve, 5_000));',
      ].join('\n'),
    );
    expect(result.code, result.all).toBe(143);
    expect(remaining(worktree, 'new-resource-')).toHaveLength(1);
  });

  test('check:new-resource uses it, and a red gate gives a ✗ line without a stack trace', () => {
    // CHANGED (ADR 0073): check:new-resource uses bijSignaal via draaiProef from draai-proef.mjs.
    expect(readFileSync(path.join(ROOT, 'scripts/kit/check-new-resource.mjs'), 'utf8')).toMatch(
      /import \{[^}]*\bdraaiProef\b[^}]*\} from '\.\/draai-proef\.mjs'/,
    );
    expect(readFileSync(path.join(ROOT, 'scripts/kit/draai-proef.mjs'), 'utf8')).toMatch(
      /import \{[^}]*\bbijSignaal\b[^}]*\} from '\.\/proef-kopie\.mjs'/,
    );
    const worktree = newWorktree(dirs);
    // Without scripts/kit/new-resource.mjs in the copy the first step of genereer() fails.
    makeSource(worktree, { scripts: { ok: 'true' } });
    const result = runNode([path.join(ROOT, 'scripts/kit/check-new-resource.mjs')], worktree.source, {
      TMPDIR: worktree.tmp,
    });
    expect(result.code, result.all).toBe(1);
    // The stack trace of the failing child process stays; the check itself ends with one ✗ line, without its own
    // stack trace. CHANGED (old-app-route-removed): the line names the generator, so another early stop is not green.
    expect(result.stderr.trim().split('\n').at(-1)).toBe(
      '✗ check:new-resource: node scripts/kit/new-resource.mjs time-entries faalde',
    );
    expect(result.stderr).not.toContain('check-new-resource.mjs');
    expect(remaining(worktree, 'new-resource-')).toEqual([]);
  });
});
