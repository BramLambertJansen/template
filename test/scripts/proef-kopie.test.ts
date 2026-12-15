import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence';
import { draaiNode, git, maakBron, MODULE, nieuweWerkmap, overgebleven, ROOT } from './proef-fixture';

// scripts/kit/proef-kopie.mjs (docs/template/specs/een-proefkopie.md): the core of
// check:new-resource.
// Contract for these tests:
//   kopie(bron: string, prefix: string): string          synchronous; directory directly under os.tmpdir(), name
//                                                          starts with prefix; content = git ls-files --cached
//                                                          --others --exclude-standard (files missing on disk
//                                                          skipped) + symlink node_modules to bron; git init -b
//                                                          main, commit `basis` with the HEAD of the source as
//                                                          parent (objects via alternates, shallow boundary along),
//                                                          refs/remotes/origin/main = HEAD
//   script(root: string, naam: string): void | Promise    package.json script without pnpm; `&&` steps via sh -c
//                                                          with cwd root; `pnpm <naam>` as a step runs internally;
//                                                          PATH starts with <root>/node_modules/.bin; GIT_* repo
//                                                          variables removed from the environment of the child;
//                                                          throws/rejects on a non-zero exit or an unknown script
//                                                          (message contains `geen script <naam>`)
//   ruimOp(pad: string, prefix: string): boolean          true = removed; false = refused (nothing removed,
//                                                          console.error `✗ check:new-resource: weigert <pad> te verwijderen: niet de eigen tijdelijke map`)
// On import: no process, no directory, no output.
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function kopieInKind(werkmap: ReturnType<typeof nieuweWerkmap>, prefix: string, env: Record<string, string> = {}) {
  const driver = path.join(werkmap.base, 'kopie.mjs');
  writeFileSync(
    driver,
    [
      `import { kopie } from ${JSON.stringify(MODULE)};`,
      'const [bron, prefix] = process.argv.slice(2);',
      'process.stdout.write(kopie(bron, prefix));',
      '',
    ].join('\n'),
  );
  return draaiNode([driver, werkmap.bron, prefix], werkmap.bron, { TMPDIR: werkmap.tmp, ...env });
}

describe('import', () => {
  test('een-proefkopie/AC-13: exports kopie, script and ruimOp and does nothing on import', () => {
    const werkmap = nieuweWerkmap(dirs);
    const leeg = path.join(werkmap.base, 'empty');
    mkdirSync(leeg);
    const result = draaiNode(
      [
        '--input-type=module',
        '-e',
        `const m = await import(${JSON.stringify(MODULE)}); console.log(['kopie','script','ruimOp','bijSignaal'].map((n) => typeof m[n]).join());`,
      ],
      leeg,
      { TMPDIR: werkmap.tmp },
    );
    expect(result.code, result.alles).toBe(0);
    expect(result.stdout.trim()).toBe('function,function,function,function');
    expect(result.stderr).toBe('');
    expect(readdirSync(werkmap.tmp)).toEqual([]);
  });
});

describe('een-proefkopie/AC-13: shared by both checks', () => {
  const lees = (naam: string) => readFileSync(path.join(ROOT, 'scripts/kit', naam), 'utf8');

  // CHANGED (spec een-proefkopie, ADR 0073): check-new-resource.mjs no longer makes a copy itself, but calls
  // draaiProef.
  test.each(['draai-proef.mjs'])(
    '%s imports kopie and script from ./proef-kopie.mjs and does not define them itself',
    (naam) => {
      const tekst = lees(naam);
      const importRegel = /import\s*\{([^}]*)\}\s*from\s*'\.\/proef-kopie\.mjs'/.exec(tekst);
      expect(importRegel, `${naam} does not import from ./proef-kopie.mjs`).not.toBeNull();
      const namen = (importRegel?.[1] ?? '').split(',').map((deel) => deel.trim().split(/\s+as\s+/)[0]);
      expect(namen).toContain('kopie');
      expect(namen).toContain('script');
      expect(tekst).not.toMatch(/function\s+(kopie|script)\b/);
      expect(tekst).not.toMatch(/(const|let)\s+(kopie|script)\s*=/);
    },
  );

  test('check-new-resource.mjs uses draaiProef from ./draai-proef.mjs and does not define kopie and script', () => {
    const tekst = lees('check-new-resource.mjs');
    expect(tekst).toMatch(/import\s*\{\s*draaiProef\s*\}\s*from\s*'\.\/draai-proef\.mjs'/);
    expectAbsent(tekst, /function\s+(kopie|script)\b/, { recognizes: ['function kopie(', 'function  script('] });
    expectAbsent(tekst, /(const|let)\s+(kopie|script)\s*=/, { recognizes: ['const kopie =', 'let script='] });
  });
});

describe('kopie', () => {
  function bronMetWijzigingen() {
    const werkmap = nieuweWerkmap(dirs);
    maakBron(werkmap, { scripts: { ok: 'true' } });
    writeFileSync(path.join(werkmap.bron, 'new.txt'), 'untracked');
    rmSync(path.join(werkmap.bron, 'CHANGELOG.md'));
    return werkmap;
  }

  test('makes a directory directly under TMPDIR with the prefix, with tracked and new files, without deleted ones', () => {
    const werkmap = bronMetWijzigingen();
    // CHANGED (spec een-proefkopie AC-8): new-resource- is the only prefix.
    const result = kopieInKind(werkmap, 'new-resource-');
    expect(result.code, result.alles).toBe(0);
    const doel = result.stdout.trim();
    expect(path.dirname(doel)).toBe(realpathSync(werkmap.tmp));
    expect(overgebleven(werkmap, 'new-resource-')).toEqual([path.basename(doel)]);
    expect(readFileSync(path.join(doel, 'new.txt'), 'utf8')).toBe('untracked');
    expect(existsSync(path.join(doel, 'README.md'))).toBe(true);
    expect(existsSync(path.join(doel, 'CHANGELOG.md'))).toBe(false);
    expect(existsSync(path.join(doel, '.git'))).toBe(true);
  });

  test('node_modules is a symlink to that of the source; the git state is basis on main with origin/main on it', () => {
    const werkmap = bronMetWijzigingen();
    const doel = kopieInKind(werkmap, 'new-resource-').stdout.trim();
    expect(lstatSync(path.join(doel, 'node_modules')).isSymbolicLink()).toBe(true);
    expect(realpathSync(path.join(doel, 'node_modules'))).toBe(realpathSync(path.join(werkmap.bron, 'node_modules')));
    expect(git(doel, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(git(doel, ['log', '-1', '--format=%s'])).toBe('basis');
    // basis sits on the HEAD of the source (lesson #363): the source has one commit, so two in total.
    expect(git(doel, ['rev-list', '--count', 'HEAD'])).toBe('2');
    expect(git(doel, ['rev-parse', 'origin/main'])).toBe(git(doel, ['rev-parse', 'HEAD']));
    expect(git(doel, ['status', '--porcelain'])).toBe('');
  });

  test('een-proefkopie/AC-8: GIT_DIR and GIT_INDEX_FILE to the source: the source gets no commit and no changed index', () => {
    const werkmap = bronMetWijzigingen();
    const gitDir = path.join(werkmap.bron, '.git');
    const indexVoor = readFileSync(path.join(gitDir, 'index'));
    const headVoor = git(werkmap.bron, ['rev-parse', 'HEAD']);
    const refsVoor = git(werkmap.bron, ['for-each-ref']);
    const result = kopieInKind(werkmap, 'new-resource-', {
      GIT_DIR: gitDir,
      GIT_INDEX_FILE: path.join(gitDir, 'index'),
    });
    expect(result.code, result.alles).toBe(0);
    expect(readFileSync(path.join(gitDir, 'index')).equals(indexVoor)).toBe(true);
    expect(git(werkmap.bron, ['rev-parse', 'HEAD'])).toBe(headVoor);
    expect(git(werkmap.bron, ['for-each-ref'])).toBe(refsVoor);
    expect(git(werkmap.bron, ['rev-list', '--count', 'HEAD'])).toBe('1');
    // The copy itself does have its own base commit.
    expect(git(result.stdout.trim(), ['log', '-1', '--format=%s'])).toBe('basis');
  });
});

describe('kopie: history of the source (lesson #363)', () => {
  // The app-init test looks up the template state in the copy via `git log HEAD --full-history -- package.json`: then
  // the history of the source must be reachable from HEAD. `basis` gets the HEAD of the source as parent (objects via
  // git alternates, nothing copied); the content of `basis` stays the same.

  /** Git without throwing: a git error becomes `FOUT: …`, so the test fails on an assertion. */
  function probeer(cwd: string, args: string[]): string {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    return result.status === 0 ? result.stdout.trim() : `ERROR: ${result.stderr.trim()}`;
  }

  /** A source with two commits: the second changes the name in package.json, as app:init does. */
  function bronMetTweeCommits() {
    const werkmap = nieuweWerkmap(dirs);
    maakBron(werkmap, { scripts: { ok: 'true' } });
    const eerste = git(werkmap.bron, ['rev-parse', 'HEAD']);
    const pkgPad = path.join(werkmap.bron, 'package.json');
    writeFileSync(pkgPad, readFileSync(pkgPad, 'utf8').replace('"app-template"', '"my-app"'));
    git(werkmap.bron, ['commit', '-q', '-am', 'app:init']);
    return { werkmap, eerste, tweede: git(werkmap.bron, ['rev-parse', 'HEAD']) };
  }

  test('basis has the HEAD of the source as parent; the package.json history of the source is reachable', () => {
    const { werkmap, eerste, tweede } = bronMetTweeCommits();
    const result = kopieInKind(werkmap, 'new-resource-');
    expect(result.code, result.alles).toBe(0);
    const doel = result.stdout.trim();
    expect(git(doel, ['log', '-1', '--format=%s'])).toBe('basis');
    expect(probeer(doel, ['rev-parse', 'HEAD^'])).toBe(tweede);
    const log = probeer(doel, ['log', 'HEAD', '--full-history', '--format=%H', '--', 'package.json']).split('\n');
    expect(log).toContain(tweede);
    expect(log).toContain(eerste);
    expect(probeer(doel, ['show', `${eerste}:package.json`])).toContain('"name": "app-template"');
    // Content, refs and worktree as before.
    expect(readFileSync(path.join(doel, 'package.json'), 'utf8')).toContain('"name": "my-app"');
    expect(git(doel, ['rev-parse', 'origin/main'])).toBe(git(doel, ['rev-parse', 'HEAD']));
    expect(git(doel, ['rev-parse', '--abbrev-ref', 'HEAD'])).toBe('main');
    expect(git(doel, ['status', '--porcelain'])).toBe('');
  });

  test('the objects come from the source via alternates, not copied; the source stays untouched', () => {
    const { werkmap, tweede } = bronMetTweeCommits();
    const refsVoor = git(werkmap.bron, ['for-each-ref']);
    const doel = kopieInKind(werkmap, 'new-resource-').stdout.trim();
    const alternates = path.join(doel, '.git/objects/info/alternates');
    expect(existsSync(alternates), 'no .git/objects/info/alternates in the copy').toBe(true);
    const regels = existsSync(alternates) ? readFileSync(alternates, 'utf8').trim().split('\n') : [];
    expect(regels.map((regel) => realpathSync(regel))).toContain(realpathSync(path.join(werkmap.bron, '.git/objects')));
    expect(git(werkmap.bron, ['rev-parse', 'HEAD'])).toBe(tweede);
    expect(git(werkmap.bron, ['for-each-ref'])).toBe(refsVoor);
    expect(git(werkmap.bron, ['status', '--porcelain'])).toBe('');
  });

  test('shallow source: the copy succeeds, git log works and follows the same shallow boundary', () => {
    const { werkmap, tweede } = bronMetTweeCommits();
    const clone = path.join(werkmap.base, 'shallow');
    git(werkmap.base, ['clone', '-q', '--depth', '1', `file://${werkmap.bron}`, clone]);
    expect(git(clone, ['rev-parse', '--is-shallow-repository'])).toBe('true');
    mkdirSync(path.join(clone, 'node_modules/.bin'), { recursive: true });
    writeFileSync(path.join(clone, 'node_modules/.bin/tool'), '#!/bin/sh\n');
    const result = kopieInKind({ ...werkmap, bron: clone }, 'new-resource-');
    expect(result.code, result.alles).toBe(0);
    const doel = result.stdout.trim();
    const basis = git(doel, ['rev-parse', 'HEAD']);
    expect(probeer(doel, ['log', 'HEAD', '--format=%H'])).toBe(`${basis}\n${tweede}`);
    expect(probeer(doel, ['log', 'HEAD', '--full-history', '--format=%H', '--', 'package.json'])).not.toMatch(/^ERROR/);
    expect(git(doel, ['status', '--porcelain'])).toBe('');
  });
});

describe('script', () => {
  function root(scripts: Record<string, string>, probes: Record<string, string> = {}) {
    const werkmap = nieuweWerkmap(dirs);
    const dir = path.join(werkmap.base, 'root');
    mkdirSync(path.join(dir, 'node_modules/.bin'), { recursive: true });
    mkdirSync(path.join(dir, 'probe'), { recursive: true });
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts }));
    for (const [naam, inhoud] of Object.entries(probes)) writeFileSync(path.join(dir, 'probe', naam), inhoud);
    return { werkmap, dir };
  }

  /** Runs script(dir, naam) in a child; exit 0 = passed, 1 = thrown or rejected (message after "GEFAALD:"). */
  function loopt(setup: ReturnType<typeof root>, naam: string, env: Record<string, string> = {}) {
    const driver = path.join(setup.werkmap.base, 'script.mjs');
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
    return draaiNode([driver, setup.dir, naam], setup.werkmap.base, { TMPDIR: setup.werkmap.tmp, ...env });
  }

  test('runs the line with sh in root; && and nested "pnpm <name>" work without pnpm', () => {
    const setup = root({ a: 'echo a >> log && pnpm b', b: 'echo b >> log && echo c >> log' });
    const result = loopt(setup, 'a');
    expect(result.code, result.alles).toBe(0);
    expect(readFileSync(path.join(setup.dir, 'log'), 'utf8')).toBe('a\nb\nc\n');
  });

  test('a non-zero exit is an error and stops the later steps', () => {
    const setup = root({ kapot: 'false && echo never >> log' });
    const result = loopt(setup, 'kapot');
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('FAILED:');
    expect(existsSync(path.join(setup.dir, 'log'))).toBe(false);
  });

  test('an unknown script is a clear error', () => {
    const result = loopt(root({}), 'does-not-exist');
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
    const result = loopt(setup, 'sonde', {
      GIT_DIR: path.join(ROOT, '.git'),
      GIT_INDEX_FILE: path.join(ROOT, '.git/index'),
    });
    expect(result.code, result.alles).toBe(0);
    const uit: unknown = JSON.parse(readFileSync(path.join(setup.dir, 'out.json'), 'utf8'));
    expect(uit).toEqual({ eerste: path.join(setup.dir, 'node_modules/.bin'), dir: null, index: null });
  });
});

describe('ruimOp', () => {
  test('een-proefkopie/AC-8: with prefix new-resource- it refuses a path with prefix app-init-proef- and removes nothing', () => {
    const werkmap = nieuweWerkmap(dirs);
    const pad = path.join(werkmap.tmp, 'app-init-proef-x');
    mkdirSync(pad);
    writeFileSync(path.join(pad, 'file'), 'x');
    const driver = path.join(werkmap.base, 'ruim.mjs');
    writeFileSync(
      driver,
      [
        `import { ruimOp } from ${JSON.stringify(MODULE)};`,
        'const [pad, prefix] = process.argv.slice(2);',
        'console.log("RESULT:" + (await ruimOp(pad, prefix)));',
        '',
      ].join('\n'),
    );
    const geweigerd = draaiNode([driver, pad, 'new-resource-'], werkmap.base, { TMPDIR: werkmap.tmp });
    expect(geweigerd.stdout).toContain('RESULT:false');
    // The message names the check at the prefix.
    expect(geweigerd.alles).toContain('✗ check:new-resource: refuses');
    expect(existsSync(path.join(pad, 'file'))).toBe(true);
    // With its own prefix the same directory is removed.
    const toegestaan = draaiNode([driver, pad, 'app-init-proef-'], werkmap.base, { TMPDIR: werkmap.tmp });
    expect(toegestaan.stdout).toContain('RESULT:true');
    expect(existsSync(pad)).toBe(false);
  });

  test('does not follow the node_modules link: the source stays intact', () => {
    const werkmap = nieuweWerkmap(dirs);
    maakBron(werkmap, { scripts: { ok: 'true' } });
    const doel = kopieInKind(werkmap, 'new-resource-').stdout.trim();
    const driver = path.join(werkmap.base, 'ruim2.mjs');
    writeFileSync(
      driver,
      `import { ruimOp } from ${JSON.stringify(MODULE)};\nconsole.log("RESULT:" + (await ruimOp(process.argv[2], "new-resource-")));\n`,
    );
    const result = draaiNode([driver, doel], werkmap.base, { TMPDIR: werkmap.tmp });
    expect(result.stdout).toContain('RESULT:true');
    expect(existsSync(doel)).toBe(false);
    expect(readFileSync(path.join(werkmap.bron, 'node_modules/.bin/tool'), 'utf8')).toBe('#!/bin/sh\n');
  });
});

describe('bijSignaal', () => {
  function metSignaal(werkmap: ReturnType<typeof nieuweWerkmap>, scriptTekst: string) {
    const driver = path.join(werkmap.base, 'signaal.mjs');
    writeFileSync(
      driver,
      [`import { bijSignaal, ruimOp } from ${JSON.stringify(MODULE)};`, 'void ruimOp;', scriptTekst, ''].join('\n'),
    );
    return draaiNode([driver], werkmap.base, { TMPDIR: werkmap.tmp });
  }

  test.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
  ] as const)('a %s during the synchronous copy cleans up the directory and ends with exit %i', (signaal, code) => {
    const werkmap = nieuweWerkmap(dirs);
    const result = metSignaal(
      werkmap,
      [
        "import { mkdtempSync, writeFileSync } from 'node:fs';",
        "import { tmpdir } from 'node:os';",
        "import path from 'node:path';",
        "const s = bijSignaal('new-resource-', false);",
        `process.kill(process.pid, '${signaal}');`,
        "const doel = mkdtempSync(path.join(tmpdir(), 'new-resource-'));",
        "writeFileSync(path.join(doel, 'file'), 'x');",
        's.zet(doel);',
        'await new Promise((resolve) => setTimeout(resolve, 5_000));',
      ].join('\n'),
    );
    expect(result.code, result.alles).toBe(code);
    expect(overgebleven(werkmap, 'new-resource-')).toEqual([]);
  });

  test('when keeping, the directory stays', () => {
    const werkmap = nieuweWerkmap(dirs);
    const result = metSignaal(
      werkmap,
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
    expect(result.code, result.alles).toBe(143);
    expect(overgebleven(werkmap, 'new-resource-')).toHaveLength(1);
  });

  test('check:new-resource uses it, and a red gate gives a ✗ line without a stack trace', () => {
    // CHANGED (ADR 0073): check:new-resource uses bijSignaal via draaiProef from draai-proef.mjs.
    expect(readFileSync(path.join(ROOT, 'scripts/kit/check-new-resource.mjs'), 'utf8')).toMatch(
      /import \{[^}]*\bdraaiProef\b[^}]*\} from '\.\/draai-proef\.mjs'/,
    );
    expect(readFileSync(path.join(ROOT, 'scripts/kit/draai-proef.mjs'), 'utf8')).toMatch(
      /import \{[^}]*\bbijSignaal\b[^}]*\} from '\.\/proef-kopie\.mjs'/,
    );
    const werkmap = nieuweWerkmap(dirs);
    // Without scripts/kit/new-resource.mjs in the copy the first step of genereer() fails.
    maakBron(werkmap, { scripts: { ok: 'true' } });
    const result = draaiNode([path.join(ROOT, 'scripts/kit/check-new-resource.mjs')], werkmap.bron, {
      TMPDIR: werkmap.tmp,
    });
    expect(result.code, result.alles).toBe(1);
    expect(result.stderr).toContain('✗ check:new-resource:');
    // The stack trace of the failing child process stays; the check itself ends with one ✗ line, without its own
    // stack trace.
    expect(result.stderr.trim().split('\n').at(-1)).toMatch(/^✗ check:new-resource: /);
    expect(result.stderr).not.toContain('check-new-resource.mjs');
    expect(overgebleven(werkmap, 'new-resource-')).toEqual([]);
  });
});
