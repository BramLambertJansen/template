import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expandAliases } from '../rails/workflow-text.ts';
import { expectAbsent } from '../support/absence';
import {
  keptPath,
  CHECK,
  runNode,
  git,
  MODULE,
  newWorktree,
  remaining,
  ROOT,
  type Worktree,
} from './trial-base-fixture.ts';
import { LOG_PROBE, makeSource, writeDriver, steps, type SourceOptions } from './trial-fixture';

// check:new-resource as one trial copy (docs/template/specs/een-proefkopie.md, ADR 0073; the trial is the assembled
// starter since docs/template/specs/old-app-route-removed.md). The real generator takes minutes; here `generate` is a
// step from the fixture that records itself and, per mode, writes a red file or fails.
// Contract of scripts/kit/draai-proef.mjs for these tests:
//   draaiProef(bron, scripts, { bewaar?, genereer }): Promise<number>
// CHANGED (old-app-route-removed, ADR 0133): the source is one that assembles (trial-fixture.ts), not one with the
// app:init input. The cases of AC-7, AC-8 and AC-13 of the deleted check-app-init.test.ts live here now.
// REMOVED with owner approval (ADR 0133, 28 December 2026): een-proefkopie/AC-1 to AC-6, AC-11 and AC-12, the cases for
// app:init in the copy, the app without app:init and the old closing lines. Their successors for the assembled starter
// are old-app-route-removed/AC-1 to AC-4 in trial-in-starter.test.ts.
// REMOVED with owner approval (ADR 0133, 28 December 2026): the AC-8 case "without .claude/gates.json"; the trial no
// longer reads that file to choose between the template and an app.
const PREFIX = 'new-resource-';
const NAME = 'check:new-resource';
const RED = `✗ ${NAME}: faal fails after new:resource in the starter`;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const PROBES: Record<string, string> = {
  'ok.mjs': 'process.exit(0);\n',
  'faal.mjs': 'process.exit(1);\n',
  'log.mjs': LOG_PROBE,
};
const SCRIPTS: Record<string, string> = {
  ok: 'node probe/ok.mjs',
  faal: 'node probe/faal.mjs',
  teller: 'node probe/log.mjs teller',
  samen: 'pnpm ok && node probe/ok.mjs',
};

interface Setup {
  worktree: Worktree;
  driver: string;
  log: string;
  scripts: readonly string[];
}

function arrange(scripts: readonly string[], options: SourceOptions = {}): Setup {
  const worktree = newWorktree(dirs);
  makeSource(worktree, { scripts: SCRIPTS, probes: PROBES, ...options });
  return { worktree, driver: writeDriver(worktree), log: path.join(worktree.base, 'log.jsonl'), scripts };
}

function run(setup: Setup, extra: { flags?: string[]; env?: Record<string, string> } = {}) {
  return runNode(
    [setup.driver, setup.worktree.source, JSON.stringify(setup.scripts), ...(extra.flags ?? [])],
    setup.worktree.source,
    { TMPDIR: setup.worktree.tmp, LOG: setup.log, ...extra.env },
  );
}

const escapeUnsafeJsLiteral = (str: string): string =>
  str.replace(/[</>\u2028\u2029]/g, (ch) => {
    switch (ch) {
      case '<':
        return '\\u003C';
      case '>':
        return '\\u003E';
      case '/':
        return '\\u002F';
      case '\u2028':
        return '\\u2028';
      case '\u2029':
        return '\\u2029';
      default:
        return ch;
    }
  });

describe('a failing generator step', () => {
  test('een-proefkopie/AC-7: the generator fails: the message, no gate; with --bewaar the copy stays', () => {
    const setup = arrange(['teller']);
    const result = run(setup, { env: { MODE: 'fail' }, flags: ['--bewaar'] });
    expect(result.code, result.all).not.toBe(0);
    expect(result.all).toContain(`✗ ${NAME}: node scripts/kit/new-resource.mjs time-entries faalde`);
    expect(steps(setup.log).map(({ step }) => step)).toEqual(['generator']);
    const filePath = keptPath(result.stdout);
    expect(result.stdout).toContain(`${NAME}: kopie bewaard in ${filePath}`);
    expect(existsSync(filePath)).toBe(true);
  });
});

describe('cleanup', () => {
  test.each([
    ['successful', ['ok']],
    ['failed (red gate)', ['faal']],
  ])('een-proefkopie/AC-8: after a %s run the temporary directory no longer exists', (_name, scripts) => {
    const setup = arrange(scripts);
    const result = run(setup);
    if (scripts[0] === 'ok') expect(result.code, result.all).toBe(0);
    else expect(result.all).toContain(RED);
    expect(remaining(setup.worktree, PREFIX)).toEqual([]);
  });

  test('een-proefkopie/AC-8: --bewaar keeps the copy under TMPDIR, reports the path, origin/main is its HEAD', () => {
    const setup = arrange(['ok']);
    const result = run(setup, { flags: ['--bewaar'] });
    expect(result.code, result.all).toBe(0);
    const copy = keptPath(result.stdout);
    expect(path.dirname(copy)).toBe(setup.worktree.tmp);
    expect(remaining(setup.worktree, PREFIX)).toEqual([path.basename(copy)]);
    // check:migrations compares with origin/main (CHANGED: from the old AC-12 case).
    expect(git(copy, ['rev-parse', 'origin/main'])).toBe(git(copy, ['rev-parse', 'HEAD']));
    expect(git(copy, ['status', '--porcelain'])).toBe('');
  });

  test.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
  ] as const)(
    'een-proefkopie/AC-8: %s during a running gate cleans up and ends with exit %i',
    async (signal, expected) => {
      const worktree = newWorktree(dirs);
      const marker = path.join(worktree.base, 'gate-running');
      const leave = path.join(worktree.base, 'gate-still-alive');
      makeSource(worktree, {
        scripts: { hang: 'node probe/hang.mjs' },
        probes: {
          'hang.mjs': [
            "import { writeFileSync } from 'node:fs';",
            `writeFileSync(${escapeUnsafeJsLiteral(JSON.stringify(marker))}, 'x');`,
            `setTimeout(() => { writeFileSync(${escapeUnsafeJsLiteral(JSON.stringify(leave))}, 'x'); }, 2_000);`,
            'setTimeout(() => {}, 15_000);',
            '',
          ].join('\n'),
        },
      });
      const child = spawn(process.execPath, [writeDriver(worktree), worktree.source, JSON.stringify(['hang'])], {
        cwd: worktree.source,
        env: { ...process.env, TMPDIR: worktree.tmp },
        stdio: 'ignore',
      });
      const done = new Promise<number | null>((resolve) =>
        child.on('close', (code) => {
          resolve(code);
        }),
      );
      for (let attempt = 0; attempt < 200 && !existsSync(marker); attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(existsSync(marker), 'the gate never started').toBe(true);
      expect(remaining(worktree, PREFIX)).toHaveLength(1);
      child.kill(signal);
      const code = await Promise.race([
        done,
        new Promise<'too-late'>((resolve) =>
          setTimeout(() => {
            resolve('too-late');
          }, 10_000),
        ),
      ]);
      if (code === 'too-late') child.kill('SIGKILL');
      expect(code).toBe(expected);
      expect(remaining(worktree, PREFIX)).toEqual([]);
      // The detached gate has really stopped too: it no longer reaches its second marker (after 2 s).
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      expect(readdirSync(worktree.base), 'the gate keeps running after the signal').not.toContain(path.basename(leave));
    },
    30_000,
  );
});

describe('the cleanup guard', () => {
  function clean(worktree: Worktree, filePath: string, prefix: string) {
    const driver = path.join(worktree.base, 'ruim.mjs');
    writeFileSync(
      driver,
      [
        `import { cleanUp } from ${JSON.stringify(MODULE)};`,
        'const [pad, prefix] = process.argv.slice(2);',
        'console.log(`RESULTAAT:${await cleanUp(pad, prefix)}`);',
        '',
      ].join('\n'),
    );
    return runNode([driver, filePath, prefix], worktree.base, { TMPDIR: worktree.tmp });
  }

  function victim(filePath: string): string {
    mkdirSync(filePath, { recursive: true });
    writeFileSync(path.join(filePath, 'bestand'), 'x');
    return filePath;
  }

  test.each([
    ['outside os.tmpdir()', (w: Worktree) => path.join(w.base, `${PREFIX}x`), undefined],
    ['without the prefix', (w: Worktree) => path.join(w.tmp, 'other-x'), undefined],
    ['deeper than directly under os.tmpdir()', (w: Worktree) => path.join(w.tmp, 'sub', `${PREFIX}x`), undefined],
    ['the old prefix of check:app-init', (w: Worktree) => path.join(w.tmp, 'app-init-proef-x'), undefined],
    [
      // Offered path contains .. and points to <base>/<prefix>esc: outside os.tmpdir(), but with prefix.
      'with .. that escapes os.tmpdir()',
      (w: Worktree) => [w.tmp, 'sub', '..', '..', `${PREFIX}esc`].join('/'),
      (w: Worktree) => path.join(w.base, `${PREFIX}esc`),
    ],
  ])('een-proefkopie/AC-8: refuses a path %s: nothing is removed and it is reported', (_name, make, exists) => {
    const worktree = newWorktree(dirs);
    const filePath = make(worktree);
    const target = victim(exists?.(worktree) ?? filePath);
    const result = clean(worktree, filePath, PREFIX);
    expect(result.code, result.all).toBe(0);
    expect(result.stdout).toContain('RESULTAAT:false');
    expect(result.all).toContain(
      `✗ check:new-resource: refuses to remove ${filePath}: not its own temporary directory`,
    );
    expect(existsSync(path.join(target, 'bestand'))).toBe(true);
  });

  test('een-proefkopie/AC-8: its own temporary directory (directly under TMPDIR, with the prefix) is removed', () => {
    const worktree = newWorktree(dirs);
    const filePath = victim(path.join(worktree.tmp, `${PREFIX}ok`));
    const result = clean(worktree, filePath, PREFIX);
    expect(result.stdout).toContain('RESULTAAT:true');
    expect(existsSync(filePath)).toBe(false);
  });
});

describe('the source stays untouched', () => {
  function condition(source: string) {
    return {
      status: git(source, ['status', '--porcelain']),
      head: git(source, ['rev-parse', 'HEAD']),
      bin: readdirSync(path.join(source, 'node_modules/.bin')).map((name) => [
        name,
        readFileSync(path.join(source, 'node_modules/.bin', name), 'utf8'),
      ]),
    };
  }

  test.each([
    ['successful', ['ok']],
    ['failed', ['faal']],
  ])('een-proefkopie/AC-8: after a %s run status, HEAD and node_modules/.bin are the same', (_name, scripts) => {
    const setup = arrange(scripts);
    const before = condition(setup.worktree.source);
    const result = run(setup);
    if (scripts[0] === 'ok') expect(result.code, result.all).toBe(0);
    else expect(result.all).toContain(RED);
    expect(condition(setup.worktree.source)).toEqual(before);
    expect(existsSync(path.join(setup.worktree.source, 'node_modules'))).toBe(true);
  });

  test('een-proefkopie/AC-8: GIT_DIR and GIT_INDEX_FILE pointing to the source (git hook): no commit, index unchanged, run succeeds', () => {
    const setup = arrange(['ok']);
    const gitDir = path.join(setup.worktree.source, '.git');
    const indexFor = readFileSync(path.join(gitDir, 'index'));
    const before = condition(setup.worktree.source);
    const result = run(setup, { env: { GIT_DIR: gitDir, GIT_INDEX_FILE: path.join(gitDir, 'index') } });
    expect(result.code, result.all).toBe(0);
    expect(readFileSync(path.join(gitDir, 'index')).equals(indexFor)).toBe(true);
    expect(condition(setup.worktree.source)).toEqual(before);
    expect(git(setup.worktree.source, ['rev-list', '--count', 'HEAD'])).toBe('1');
  });
});

describe('no pnpm, npm or docker', () => {
  test('een-proefkopie/AC-8: fake executables at the front of PATH are never called', () => {
    const setup = arrange(['samen']);
    const fake = mkdtempSync(path.join(tmpdir(), 'fake-bin-'));
    dirs.push(fake);
    const marker = path.join(fake, 'called');
    for (const name of ['pnpm', 'npm', 'docker']) {
      writeFileSync(path.join(fake, name), `#!/bin/sh\necho ${name} >> ${marker}\nexit 0\n`);
      chmodSync(path.join(fake, name), 0o755);
    }
    const result = run(setup, { env: { PATH: `${fake}${path.delimiter}${process.env['PATH'] ?? ''}` } });
    expect(result.code, result.all).toBe(0);
    expect(existsSync(marker)).toBe(false);
  });
});

describe('stopping before the copy, and import', () => {
  test('een-proefkopie/AC-8: without node_modules: exit ≠ 0 with the message and no temporary directory', () => {
    const setup = arrange(['ok'], { nodeModules: false });
    const result = run(setup);
    expect(result.code, result.all).not.toBe(0);
    expect(result.all).toContain(`✗ ${NAME}: node_modules is missing; run pnpm install first`);
    expect(readdirSync(setup.worktree.tmp)).toEqual([]);
  });

  test('een-proefkopie/AC-13: importing the module does nothing: no output, no directory, exit 0', () => {
    const worktree = newWorktree(dirs);
    const empty = path.join(worktree.base, 'empty');
    mkdirSync(empty);
    const result = runNode(['--input-type=module', '-e', `await import(${JSON.stringify(CHECK)});`], empty, {
      TMPDIR: worktree.tmp,
    });
    expect(result.code, result.all).toBe(0);
    expect(result.stdout).toBe('');
    expect(readdirSync(worktree.tmp)).toEqual([]);
  });
});

// The contexts of the required_status_checks that scripts/github-ruleset.sh sends to GitHub; `gh` is a stub that
// keeps the payload of `--input -` (same shape as test/scripts/github-ruleset-template-regime.test.ts), nothing goes
// to GitHub.
function rulesetChecks(): string[] {
  const dir = mkdtempSync(path.join(tmpdir(), 'proefkopie-ruleset-'));
  dirs.push(dir);
  const stub = 'if [[ " $* " == *" --input - "* ]]; then cat > "$STUB_DIR/payload.json"; echo \'{"id":42}\'; fi\n';
  writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash\n${stub}`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  spawnSync('bash', [path.join(ROOT, 'scripts/github-ruleset.sh'), 'owner/app'], {
    encoding: 'utf8',
    env: { HOME: dir, PATH: `${dir}:/usr/bin:/bin`, STUB_DIR: dir },
  });
  const payload: unknown = JSON.parse(readFileSync(path.join(dir, 'payload.json'), 'utf8'));
  const rules: unknown = typeof payload === 'object' && payload !== null ? Reflect.get(payload, 'rules') : [];
  const line: unknown = Array.isArray(rules)
    ? rules.find(
        (candidate) => typeof candidate === 'object' && Reflect.get(candidate, 'type') === 'required_status_checks',
      )
    : undefined;
  const parameters: unknown = typeof line === 'object' && line !== null ? Reflect.get(line, 'parameters') : undefined;
  const list: unknown =
    typeof parameters === 'object' && parameters !== null ? Reflect.get(parameters, 'required_status_checks') : [];
  return Array.isArray(list) ? list.map((check) => String(Reflect.get(check, 'context'))) : [];
}

// CHANGED (build PR 2): AC-9 required that job and script still existed; AC-10 removes them.
describe('een-proefkopie/AC-9: check:app-init is no longer a required check', () => {
  test('requiredChecks and the ruleset name check:new-resource and not check:app-init', () => {
    const decisions: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/decisions.json'), 'utf8'));
    const required =
      typeof decisions === 'object' && decisions !== null && 'requiredChecks' in decisions
        ? decisions.requiredChecks
        : [];
    expect(required).toContain('check:new-resource');
    expect(required).not.toContain('check:app-init');
    // CHANGED (templateregime, ADR 0089 point 3): scripts/github-ruleset.sh no longer has a literal list `checks=(…)`
    // but reads `requiredChecks`; the payload of the ruleset (gh as a stub) therefore names check:new-resource and not
    // check:app-init.
    const list = rulesetChecks();
    expect(list).toContain('check:new-resource');
    expect(list).not.toContain('check:app-init');
  });
});

describe('een-proefkopie/AC-10: the job and the script check:app-init no longer exist (build PR 2)', () => {
  // CHANGED (workflow-shared-steps): the shared steps of ci.yml stand once, so read it with its aliases written out.
  const ci = expandAliases(readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8'));

  /** The lines of a job (key indented by two spaces) up to the next job. */
  function jobBlock(name: string): string {
    const lines = ci.split('\n');
    const nameIndex = lines.findIndex((line) => line === `    name: ${name}`);
    if (nameIndex === -1) return '';
    let start = nameIndex;
    while (start > 0 && !/^ {2}[\w-]+:\s*$/.test(lines[start] ?? '')) start -= 1;
    let end = nameIndex + 1;
    while (end < lines.length && !/^ {2}[\w-]+:\s*$/.test(lines[end] ?? '') && !/^\S/.test(lines[end] ?? 'x')) end += 1;
    return lines.slice(start, end).join('\n');
  }

  test('ci.yml has no job check:app-init; check:new-resource always runs and executes pnpm check:new-resource', () => {
    expect(jobBlock('check:app-init')).toBe('');
    expect(ci).not.toContain('pnpm check:app-init');
    // CHANGED (ADR 0076, ci-in-delen/AC-6): the run step is in the matrix job; `check:new-resource` is the summary.
    const job = jobBlock('check:new-resource (${{ matrix.deel }})');
    expect(job).toContain('- run: pnpm check:new-resource --deel "$DEEL"');
    const withoutComment = job
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    expectAbsent(withoutComment, /^\s+(if|paths|paths-ignore):/m, {
      recognizes: ['    if: github.event_name', '      paths:', '    paths-ignore:'],
      allows: ['      - run: pnpm check:new-resource --deel "$DEEL"'],
    });
    expect(ci).toMatch(/^on:\n {2}push:\n {4}branches: \[main\]\n {2}pull_request:/m);
    expectAbsent(ci.split(/^jobs:/m)[0] ?? '', /paths/, { recognizes: ['paths:', 'paths-ignore:'] });
  });

  test('package.json has no script check:app-init but does have check:new-resource', () => {
    const pkg: unknown = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const scripts = typeof pkg === 'object' && pkg !== null && 'scripts' in pkg ? pkg.scripts : undefined;
    expect(scripts).toMatchObject({ 'check:new-resource': 'node scripts/kit/check-new-resource.mjs' });
    expect(scripts).not.toHaveProperty(['check:app-init']);
  });

  test('draai-proef.mjs no longer has a CLI entry', () => {
    const text = readFileSync(path.join(ROOT, 'scripts/kit/draai-proef.mjs'), 'utf8');
    expectAbsent(text, /import\.meta\.main/, { recognizes: ['if (import.meta.main) {'] });
  });
});
