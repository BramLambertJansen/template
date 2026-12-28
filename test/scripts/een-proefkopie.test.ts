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
  bewaardPad,
  CHECK,
  draaiNode,
  git,
  MODULE,
  nieuweWerkmap,
  overgebleven,
  ROOT,
  type Werkmap,
} from './proef-fixture';
import { LOG_PROBE, maakBron, schrijfDriver, steps, type BronOptions } from './trial-fixture';

// check:new-resource as one trial copy (docs/template/specs/een-proefkopie.md, ADR 0073; the trial is the assembled
// starter since docs/template/specs/old-app-route-removed.md). The real generator takes minutes; here `genereer` is a
// step from the fixture that records itself and, per mode, writes a red file or fails.
// Contract of scripts/kit/draai-proef.mjs for these tests:
//   draaiProef(bron, scripts, { bewaar?, genereer }): Promise<number>
// CHANGED (old-app-route-removed, ADR 0133): the source is one that assembles (trial-fixture.ts), not one with the
// app:init input. The cases of AC-7, AC-8 and AC-13 of the deleted check-app-init.test.ts live here now.
// REMOVED with owner approval (ADR 0133, 28 December 2026): een-proefkopie/AC-1 to AC-6, AC-11 and AC-12, the cases for
// app:init in the copy, the app without app:init and the old closing lines. Their successors for the assembled starter
// are old-app-route-removed/AC-1 to AC-4 in trial-in-starter.test.ts.
// REMOVED with owner approval (ADR 0133, 28 December 2026): the AC-8 case "without .claude/gates.json"; the check no
// longer reads that file (the source here has none, so every green run shows it is not needed).
const PREFIX = 'new-resource-';
const NAAM = 'check:new-resource';
const RED = `✗ ${NAAM}: faal fails after new:resource in the starter`;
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
  werkmap: Werkmap;
  driver: string;
  log: string;
  scripts: readonly string[];
}

function opzet(scripts: readonly string[], options: BronOptions = {}): Setup {
  const werkmap = nieuweWerkmap(dirs);
  maakBron(werkmap, { scripts: SCRIPTS, probes: PROBES, ...options });
  return { werkmap, driver: schrijfDriver(werkmap), log: path.join(werkmap.base, 'log.jsonl'), scripts };
}

function draai(setup: Setup, extra: { vlaggen?: string[]; env?: Record<string, string> } = {}) {
  return draaiNode(
    [setup.driver, setup.werkmap.bron, JSON.stringify(setup.scripts), ...(extra.vlaggen ?? [])],
    setup.werkmap.bron,
    { TMPDIR: setup.werkmap.tmp, LOG: setup.log, ...extra.env },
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
    const setup = opzet(['teller']);
    const result = draai(setup, { env: { MODE: 'fail' }, vlaggen: ['--bewaar'] });
    expect(result.code, result.alles).not.toBe(0);
    expect(result.alles).toContain(`✗ ${NAAM}: node scripts/kit/new-resource.mjs time-entries faalde`);
    expect(steps(setup.log).map(({ step }) => step)).toEqual(['generator']);
    const pad = bewaardPad(result.stdout);
    expect(result.stdout).toContain(`${NAAM}: kopie bewaard in ${pad}`);
    expect(existsSync(pad)).toBe(true);
  });
});

describe('cleanup', () => {
  test.each([
    ['successful', ['ok']],
    ['failed (red gate)', ['faal']],
  ])('een-proefkopie/AC-8: after a %s run the temporary directory no longer exists', (_naam, scripts) => {
    const setup = opzet(scripts);
    const result = draai(setup);
    if (scripts[0] === 'ok') expect(result.code, result.alles).toBe(0);
    else expect(result.alles).toContain(RED);
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([]);
  });

  test('een-proefkopie/AC-8: --bewaar keeps the copy under TMPDIR, reports the path, origin/main is its HEAD', () => {
    const setup = opzet(['ok']);
    const result = draai(setup, { vlaggen: ['--bewaar'] });
    expect(result.code, result.alles).toBe(0);
    const kopie = bewaardPad(result.stdout);
    expect(path.dirname(kopie)).toBe(setup.werkmap.tmp);
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([path.basename(kopie)]);
    // check:migrations compares with origin/main (CHANGED: from the old AC-12 case).
    expect(git(kopie, ['rev-parse', 'origin/main'])).toBe(git(kopie, ['rev-parse', 'HEAD']));
    expect(git(kopie, ['status', '--porcelain'])).toBe('');
  });

  test.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
  ] as const)(
    'een-proefkopie/AC-8: %s during a running gate cleans up and ends with exit %i',
    async (signal, verwacht) => {
      const werkmap = nieuweWerkmap(dirs);
      const marker = path.join(werkmap.base, 'gate-running');
      const laat = path.join(werkmap.base, 'gate-still-alive');
      maakBron(werkmap, {
        scripts: { hang: 'node probe/hang.mjs' },
        probes: {
          'hang.mjs': [
            "import { writeFileSync } from 'node:fs';",
            `writeFileSync(${escapeUnsafeJsLiteral(JSON.stringify(marker))}, 'x');`,
            `setTimeout(() => { writeFileSync(${escapeUnsafeJsLiteral(JSON.stringify(laat))}, 'x'); }, 2_000);`,
            'setTimeout(() => {}, 15_000);',
            '',
          ].join('\n'),
        },
      });
      const child = spawn(process.execPath, [schrijfDriver(werkmap), werkmap.bron, JSON.stringify(['hang'])], {
        cwd: werkmap.bron,
        env: { ...process.env, TMPDIR: werkmap.tmp },
        stdio: 'ignore',
      });
      const klaar = new Promise<number | null>((resolve) =>
        child.on('close', (code) => {
          resolve(code);
        }),
      );
      for (let poging = 0; poging < 200 && !existsSync(marker); poging += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(existsSync(marker), 'the gate never started').toBe(true);
      expect(overgebleven(werkmap, PREFIX)).toHaveLength(1);
      child.kill(signal);
      const code = await Promise.race([
        klaar,
        new Promise<'too-late'>((resolve) =>
          setTimeout(() => {
            resolve('too-late');
          }, 10_000),
        ),
      ]);
      if (code === 'too-late') child.kill('SIGKILL');
      expect(code).toBe(verwacht);
      expect(overgebleven(werkmap, PREFIX)).toEqual([]);
      // The detached gate has really stopped too: it no longer reaches its second marker (after 2 s).
      await new Promise((resolve) => setTimeout(resolve, 2_500));
      expect(readdirSync(werkmap.base), 'the gate keeps running after the signal').not.toContain(path.basename(laat));
    },
    30_000,
  );
});

describe('the cleanup guard', () => {
  function ruim(werkmap: Werkmap, pad: string, prefix: string) {
    const driver = path.join(werkmap.base, 'ruim.mjs');
    writeFileSync(
      driver,
      [
        `import { ruimOp } from ${JSON.stringify(MODULE)};`,
        'const [pad, prefix] = process.argv.slice(2);',
        'console.log(`RESULTAAT:${await ruimOp(pad, prefix)}`);',
        '',
      ].join('\n'),
    );
    return draaiNode([driver, pad, prefix], werkmap.base, { TMPDIR: werkmap.tmp });
  }

  function slachtoffer(pad: string): string {
    mkdirSync(pad, { recursive: true });
    writeFileSync(path.join(pad, 'bestand'), 'x');
    return pad;
  }

  test.each([
    ['outside os.tmpdir()', (w: Werkmap) => path.join(w.base, `${PREFIX}x`), undefined],
    ['without the prefix', (w: Werkmap) => path.join(w.tmp, 'other-x'), undefined],
    ['deeper than directly under os.tmpdir()', (w: Werkmap) => path.join(w.tmp, 'sub', `${PREFIX}x`), undefined],
    ['the old prefix of check:app-init', (w: Werkmap) => path.join(w.tmp, 'app-init-proef-x'), undefined],
    [
      // Offered path contains .. and points to <base>/<prefix>esc: outside os.tmpdir(), but with prefix.
      'with .. that escapes os.tmpdir()',
      (w: Werkmap) => [w.tmp, 'sub', '..', '..', `${PREFIX}esc`].join('/'),
      (w: Werkmap) => path.join(w.base, `${PREFIX}esc`),
    ],
  ])('een-proefkopie/AC-8: refuses a path %s: nothing is removed and it is reported', (_naam, maak, bestaat) => {
    const werkmap = nieuweWerkmap(dirs);
    const pad = maak(werkmap);
    const doel = slachtoffer(bestaat?.(werkmap) ?? pad);
    const result = ruim(werkmap, pad, PREFIX);
    expect(result.code, result.alles).toBe(0);
    expect(result.stdout).toContain('RESULTAAT:false');
    expect(result.alles).toContain(`✗ check:new-resource: refuses to remove ${pad}: not its own temporary directory`);
    expect(existsSync(path.join(doel, 'bestand'))).toBe(true);
  });

  test('een-proefkopie/AC-8: its own temporary directory (directly under TMPDIR, with the prefix) is removed', () => {
    const werkmap = nieuweWerkmap(dirs);
    const pad = slachtoffer(path.join(werkmap.tmp, `${PREFIX}ok`));
    const result = ruim(werkmap, pad, PREFIX);
    expect(result.stdout).toContain('RESULTAAT:true');
    expect(existsSync(pad)).toBe(false);
  });
});

describe('the source stays untouched', () => {
  function toestand(bron: string) {
    return {
      status: git(bron, ['status', '--porcelain']),
      head: git(bron, ['rev-parse', 'HEAD']),
      bin: readdirSync(path.join(bron, 'node_modules/.bin')).map((naam) => [
        naam,
        readFileSync(path.join(bron, 'node_modules/.bin', naam), 'utf8'),
      ]),
    };
  }

  test.each([
    ['successful', ['ok']],
    ['failed', ['faal']],
  ])('een-proefkopie/AC-8: after a %s run status, HEAD and node_modules/.bin are the same', (_naam, scripts) => {
    const setup = opzet(scripts);
    const voor = toestand(setup.werkmap.bron);
    const result = draai(setup);
    if (scripts[0] === 'ok') expect(result.code, result.alles).toBe(0);
    else expect(result.alles).toContain(RED);
    expect(toestand(setup.werkmap.bron)).toEqual(voor);
    expect(existsSync(path.join(setup.werkmap.bron, 'node_modules'))).toBe(true);
  });

  test('een-proefkopie/AC-8: GIT_DIR and GIT_INDEX_FILE pointing to the source (git hook): no commit, index unchanged, run succeeds', () => {
    const setup = opzet(['ok']);
    const gitDir = path.join(setup.werkmap.bron, '.git');
    const indexVoor = readFileSync(path.join(gitDir, 'index'));
    const voor = toestand(setup.werkmap.bron);
    const result = draai(setup, { env: { GIT_DIR: gitDir, GIT_INDEX_FILE: path.join(gitDir, 'index') } });
    expect(result.code, result.alles).toBe(0);
    expect(readFileSync(path.join(gitDir, 'index')).equals(indexVoor)).toBe(true);
    expect(toestand(setup.werkmap.bron)).toEqual(voor);
    expect(git(setup.werkmap.bron, ['rev-list', '--count', 'HEAD'])).toBe('1');
  });
});

describe('no pnpm, npm or docker', () => {
  test('een-proefkopie/AC-8: fake executables at the front of PATH are never called', () => {
    const setup = opzet(['samen']);
    const nep = mkdtempSync(path.join(tmpdir(), 'fake-bin-'));
    dirs.push(nep);
    const marker = path.join(nep, 'called');
    for (const naam of ['pnpm', 'npm', 'docker']) {
      writeFileSync(path.join(nep, naam), `#!/bin/sh\necho ${naam} >> ${marker}\nexit 0\n`);
      chmodSync(path.join(nep, naam), 0o755);
    }
    const result = draai(setup, { env: { PATH: `${nep}${path.delimiter}${process.env['PATH'] ?? ''}` } });
    expect(result.code, result.alles).toBe(0);
    expect(existsSync(marker)).toBe(false);
  });
});

describe('stopping before the copy, and import', () => {
  test('een-proefkopie/AC-8: without node_modules: exit ≠ 0 with the message and no temporary directory', () => {
    const setup = opzet(['ok'], { nodeModules: false });
    const result = draai(setup);
    expect(result.code, result.alles).not.toBe(0);
    expect(result.alles).toContain(`✗ ${NAAM}: node_modules is missing; run pnpm install first`);
    expect(readdirSync(setup.werkmap.tmp)).toEqual([]);
  });

  test('een-proefkopie/AC-13: importing the module does nothing: no output, no directory, exit 0', () => {
    const werkmap = nieuweWerkmap(dirs);
    const leeg = path.join(werkmap.base, 'empty');
    mkdirSync(leeg);
    const result = draaiNode(['--input-type=module', '-e', `await import(${JSON.stringify(CHECK)});`], leeg, {
      TMPDIR: werkmap.tmp,
    });
    expect(result.code, result.alles).toBe(0);
    expect(result.stdout).toBe('');
    expect(readdirSync(werkmap.tmp)).toEqual([]);
  });
});

// The contexts of the required_status_checks that scripts/github-ruleset.sh sends to GitHub; `gh` is a stub that
// keeps the payload of `--input -` (same shape as test/scripts/github-ruleset-templateregime.test.ts), nothing goes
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
  const regel: unknown = Array.isArray(rules)
    ? rules.find(
        (kandidaat) => typeof kandidaat === 'object' && Reflect.get(kandidaat, 'type') === 'required_status_checks',
      )
    : undefined;
  const parameters: unknown =
    typeof regel === 'object' && regel !== null ? Reflect.get(regel, 'parameters') : undefined;
  const lijst: unknown =
    typeof parameters === 'object' && parameters !== null ? Reflect.get(parameters, 'required_status_checks') : [];
  return Array.isArray(lijst) ? lijst.map((check) => String(Reflect.get(check, 'context'))) : [];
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
    const lijst = rulesetChecks();
    expect(lijst).toContain('check:new-resource');
    expect(lijst).not.toContain('check:app-init');
  });
});

describe('een-proefkopie/AC-10: the job and the script check:app-init no longer exist (build PR 2)', () => {
  // CHANGED (workflow-shared-steps): the shared steps of ci.yml stand once, so read it with its aliases written out.
  const ci = expandAliases(readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8'));

  /** The lines of a job (key indented by two spaces) up to the next job. */
  function jobBlok(naam: string): string {
    const regels = ci.split('\n');
    const naamIndex = regels.findIndex((regel) => regel === `    name: ${naam}`);
    if (naamIndex === -1) return '';
    let start = naamIndex;
    while (start > 0 && !/^ {2}[\w-]+:\s*$/.test(regels[start] ?? '')) start -= 1;
    let eind = naamIndex + 1;
    while (eind < regels.length && !/^ {2}[\w-]+:\s*$/.test(regels[eind] ?? '') && !/^\S/.test(regels[eind] ?? 'x'))
      eind += 1;
    return regels.slice(start, eind).join('\n');
  }

  test('ci.yml has no job check:app-init; check:new-resource always runs and executes pnpm check:new-resource', () => {
    expect(jobBlok('check:app-init')).toBe('');
    expect(ci).not.toContain('pnpm check:app-init');
    // CHANGED (ADR 0076, ci-in-delen/AC-6): the run step is in the matrix job; `check:new-resource` is the summary.
    const job = jobBlok('check:new-resource (${{ matrix.deel }})');
    expect(job).toContain('- run: pnpm check:new-resource --deel "$DEEL"');
    const zonderCommentaar = job
      .split('\n')
      .filter((regel) => !regel.trim().startsWith('#'))
      .join('\n');
    expectAbsent(zonderCommentaar, /^\s+(if|paths|paths-ignore):/m, {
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
    const tekst = readFileSync(path.join(ROOT, 'scripts/kit/draai-proef.mjs'), 'utf8');
    expectAbsent(tekst, /import\.meta\.main/, { recognizes: ['if (import.meta.main) {'] });
  });
});
