import { spawn } from 'node:child_process';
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
import {
  bewaardPad,
  CHECK,
  draaiNode,
  git,
  maakBron,
  MODULE,
  nieuweWerkmap,
  overgebleven,
  schrijfDriver,
  type Werkmap,
} from './proef-fixture';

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

// The app:init side of the trial copy (docs/template/specs/een-proefkopie.md, ADR 0073; the ids are those of that spec):
// app:init on a temporary copy, then the fast suite in that copy.
// Contract of scripts/kit/draai-proef.mjs for these tests:
//   export async function draaiProef(bron: string, scripts: readonly string[],
//     opties: { bewaar?: boolean, genereer: (root: string) => Promise<void> }): Promise<number>
//   - returns the exit code (0 = succeeded), writes the texts from the spec to stdout (✗ lines may go to stderr);
//   - on SIGINT/SIGTERM it cleans up and does process.exit(130/143);
//   - on import nothing happens; the module no longer has a CLI (spec een-proefkopie AC-10).
// CHANGED (spec een-proefkopie, build PR 2): name, prefix and messages are those of check:new-resource; the driver passes
// a generator step that does nothing.
const PREFIX = 'new-resource-';
const SUCCES = 'check:new-resource: time-entries passes gate:fast after app:init';
const NA = 'fails after app:init and new:resource (see lesson #334)';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const PROBES: Record<string, string> = {
  'ok.mjs': 'process.exit(0);\n',
  'faal.mjs': 'process.exit(1);\n',
  // Succeeds in the template, fails in an app: reads `onderhoud` from .claude/gates.json (lesson #334).
  'onderhoud.mjs': [
    "import { readFileSync } from 'node:fs';",
    "const gates = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));",
    "if (gates.onderhoud === undefined) { console.error('onderhoud is missing'); process.exit(1); }",
    '',
  ].join('\n'),
  // Calls planAppInit without a guard: fails as soon as package.json is no longer named app-template.
  'plan.mjs': [
    "import { planAppInit } from '../scripts/kit/app-init.mjs';",
    "planAppInit(process.cwd(), { slug: 'x', name: 'X', sha: 'abc1234' });",
    '',
  ].join('\n'),
};
const SCRIPTS: Record<string, string> = {
  ok: 'node probe/ok.mjs',
  faal: 'node probe/faal.mjs',
  'eist-onderhoud': 'node probe/onderhoud.mjs',
  'eist-plan': 'node probe/plan.mjs',
  samen: 'pnpm ok && node probe/ok.mjs',
};

function opzet(scripts: readonly string[], options: Parameters<typeof maakBron>[1] = {}) {
  const werkmap = nieuweWerkmap(dirs);
  maakBron(werkmap, { scripts: SCRIPTS, probes: PROBES, ...options });
  return { werkmap, driver: schrijfDriver(werkmap), scripts };
}

function draai(
  setup: { werkmap: Werkmap; driver: string; scripts: readonly string[] },
  extra: { vlaggen?: string[]; env?: Record<string, string> } = {},
) {
  return draaiNode(
    [setup.driver, setup.werkmap.bron, JSON.stringify(setup.scripts), ...(extra.vlaggen ?? [])],
    setup.werkmap.bron,
    { TMPDIR: setup.werkmap.tmp, ...extra.env },
  );
}

function laatsteRegel(uitvoer: string): string | undefined {
  return uitvoer.split('\n').findLast((regel) => regel.trim() !== '');
}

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

describe('the success line', () => {
  test('een-proefkopie/AC-1 (text): a successful run ends with exit 0 and the literal final line', () => {
    const setup = opzet(['ok']);
    const result = draai(setup);
    expect(result.code, result.alles).toBe(0);
    expect(laatsteRegel(result.stdout)).toBe(SUCCES);
  });

  test('een-proefkopie/AC-1 (suite): every given script runs, also a script that calls another through "pnpm <naam>"', () => {
    const setup = opzet(['samen', 'ok']);
    const result = draai(setup);
    expect(result.code, result.alles).toBe(0);
    expect(laatsteRegel(result.stdout)).toBe(SUCCES);
  });
});

describe('a test that only succeeds in the template', () => {
  test('een-proefkopie/AC-2: reads onderhoud from .claude/gates.json: exit ≠ 0 with the literal message', () => {
    const setup = opzet(['ok', 'eist-onderhoud']);
    const result = draai(setup);
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain(`✗ check:new-resource: eist-onderhoud ${NA}`);
    expect(result.alles).not.toContain(SUCCES);
  });

  test('een-proefkopie/AC-2: the same fixture without that dependency succeeds', () => {
    const setup = opzet(['ok']);
    expect(draai(setup).code).toBe(0);
  });

  test('een-proefkopie/AC-2: the script does succeed in the source itself (the template)', () => {
    const setup = opzet(['eist-onderhoud']);
    const result = draaiNode(['probe/onderhoud.mjs'], setup.werkmap.bron, {});
    expect(result.code, result.alles).toBe(0);
  });

  test('een-proefkopie/AC-2: the first red gate stops the check: the later one does not run', () => {
    const werkmap = nieuweWerkmap(dirs);
    const marker = path.join(werkmap.base, 'last-gate');
    maakBron(werkmap, {
      scripts: { ...SCRIPTS, laatste: 'node probe/marker.mjs' },
      probes: {
        ...PROBES,
        'marker.mjs': `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'x');\n`,
      },
    });
    const result = draaiNode(
      [schrijfDriver(werkmap), werkmap.bron, JSON.stringify(['faal', 'laatste'])],
      werkmap.bron,
      { TMPDIR: werkmap.tmp },
    );
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain(`✗ check:new-resource: faal ${NA}`);
    expect(existsSync(marker)).toBe(false);
  });

  test('een-proefkopie/AC-11: planAppInit without a guard: exit ≠ 0 in the copy, but succeeds in the source without init', () => {
    const setup = opzet(['eist-plan']);
    expect(draaiNode(['probe/plan.mjs'], setup.werkmap.bron, {}).code).toBe(0);
    const result = draai(setup);
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain(`✗ check:new-resource: eist-plan ${NA}`);
  });
});

describe('the copy after init', () => {
  test('een-proefkopie/AC-12: name, gates, CODEOWNERS and the two refs; een-proefkopie/AC-8: --bewaar keeps the directory and reports the path', () => {
    const setup = opzet(['ok']);
    const result = draai(setup, { vlaggen: ['--bewaar'] });
    expect(result.code, result.alles).toBe(0);
    const kopie = bewaardPad(result.stdout);
    try {
      expect(path.dirname(kopie)).toBe(setup.werkmap.tmp);
      expect(path.basename(kopie).startsWith(PREFIX)).toBe(true);
      expect(existsSync(kopie)).toBe(true);
      expect(JSON.parse(readFileSync(path.join(kopie, 'package.json'), 'utf8'))).toMatchObject({ name: 'proef-app' });
      expect(readFileSync(path.join(kopie, '.claude/gates.json'), 'utf8')).not.toContain('onderhoud');
      expect(readFileSync(path.join(kopie, '.github/CODEOWNERS'), 'utf8')).toContain('@proef-eigenaar');
      expect(git(kopie, ['log', '-1', '--format=%s', 'origin/main'])).toBe('chore: rename to proef-app');
      expect(git(kopie, ['rev-parse', 'origin/main'])).toBe(git(kopie, ['rev-parse', 'HEAD']));
      expect(git(kopie, ['log', '-1', '--format=%s', 'template/main'])).toBe('basis');
      expect(git(kopie, ['status', '--porcelain'])).toBe('');
    } finally {
      rmSync(kopie, { recursive: true, force: true });
    }
  });

  test('een-proefkopie/AC-4: app:init fails (README without the heading): exit ≠ 0, the message, and no gate runs at all', () => {
    const werkmap = nieuweWerkmap(dirs);
    const marker = path.join(werkmap.base, 'gate-ran');
    maakBron(werkmap, {
      readme: '# Something else\n\nNo template.\n',
      scripts: { ...SCRIPTS, markeer: 'node probe/marker.mjs' },
      probes: {
        ...PROBES,
        'marker.mjs': `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'x');\n`,
      },
    });
    const result = draaiNode([schrijfDriver(werkmap), werkmap.bron, JSON.stringify(['markeer'])], werkmap.bron, {
      TMPDIR: werkmap.tmp,
    });
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain('✗ check:new-resource: app:init failed in the copy');
    expect(result.alles).toContain('✗ app:init: README.md: does not start with');
    expect(existsSync(marker)).toBe(false);
    expect(overgebleven(werkmap, PREFIX)).toEqual([]);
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
    else expect(result.alles).toContain(`✗ check:new-resource: faal ${NA}`);
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([]);
  });

  test('een-proefkopie/AC-8: the copy is made under TMPDIR during the run (so the test really sees a cleanup)', () => {
    const setup = opzet(['ok']);
    const result = draai(setup, { vlaggen: ['--bewaar'] });
    const kopie = bewaardPad(result.stdout);
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([path.basename(kopie)]);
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
      expect(existsSync(laat), 'the gate keeps running after the signal').toBe(false);
    },
    30_000,
  );

  test('een-proefkopie/AC-8: a source without .claude/gates.json fails instead of silently skipping', () => {
    const werkmap = nieuweWerkmap(dirs);
    maakBron(werkmap, {
      gates: null,
      scripts: { ok: 'node probe/ok.mjs' },
      probes: { 'ok.mjs': 'process.exit(0);\n' },
    });
    const result = draaiNode([schrijfDriver(werkmap), werkmap.bron, JSON.stringify(['ok'])], werkmap.bron, {
      TMPDIR: werkmap.tmp,
    });
    expect(result.code, result.alles).toBe(1);
    expect(result.alles).toContain('✗ check:new-resource: .claude/gates.json is missing');
    expect(overgebleven(werkmap, PREFIX)).toEqual([]);
  });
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
  test.each([
    ['successful', ['ok']],
    ['failed', ['faal']],
  ])('een-proefkopie/AC-8: after a %s run status, HEAD and node_modules/.bin are the same', (_naam, scripts) => {
    const setup = opzet(scripts);
    const voor = toestand(setup.werkmap.bron);
    const result = draai(setup);
    if (scripts[0] === 'ok') expect(result.code, result.alles).toBe(0);
    else expect(result.alles).toContain(`✗ check:new-resource: faal ${NA}`);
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

// CHANGED (spec een-proefkopie AC-9 and AC-10, ADR 0073): the job and the script check:app-init no longer exist and the
// check is no longer mandatory; the tests on ci.yml, package.json and the lists are in een-proefkopie.test.ts.

describe('stopping before the copy', () => {
  // CHANGED (spec een-proefkopie AC-5): an app no longer skips; check:new-resource runs the generator and the suite there
  // (test/scripts/een-proefkopie.test.ts).

  test('een-proefkopie/AC-8: without node_modules: exit ≠ 0 with the message and no temporary directory', () => {
    const werkmap = nieuweWerkmap(dirs);
    maakBron(werkmap, { nodeModules: false, scripts: SCRIPTS, probes: PROBES });
    const result = draaiNode([schrijfDriver(werkmap), werkmap.bron, JSON.stringify(['ok'])], werkmap.bron, {
      TMPDIR: werkmap.tmp,
    });
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain('✗ check:new-resource: node_modules is missing; run pnpm install first');
    expect(readdirSync(werkmap.tmp)).toEqual([]);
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
