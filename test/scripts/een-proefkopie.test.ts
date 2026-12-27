import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  maakBron,
  nieuweWerkmap,
  overgebleven,
  ROOT,
  type Werkmap,
} from './proef-fixture';

// check:new-resource as one trial copy (docs/specs/een-proefkopie.md, ADR 0073). The real generator takes minutes; here
// `genereer` is a step from the fixture that records what it sees and, per mode, writes a red file or fails.
// Contract of scripts/kit/draai-proef.mjs for these tests:
//   draaiProef(bron, scripts, { bewaar?, genereer, naam?, onderwerp? }): Promise<number>
const PREFIX = 'new-resource-';
const NAAM = 'check:new-resource';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const PROBES: Record<string, string> = {
  'ok.mjs': 'process.exit(0);\n',
  'teller.mjs': "import { appendFileSync } from 'node:fs';\nappendFileSync(process.env.TELLER, 'x');\n",
  'onderhoud.mjs': [
    "import { readFileSync } from 'node:fs';",
    "const gates = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));",
    "if (gates.onderhoud === undefined) { console.error('onderhoud missing'); process.exit(1); }",
    '',
  ].join('\n'),
  // Red as soon as the generator has written its file.
  'gegenereerd.mjs': "import { existsSync } from 'node:fs';\nif (existsSync('gegenereerd.txt')) process.exit(1);\n",
};
const SCRIPTS: Record<string, string> = {
  ok: 'node probe/ok.mjs',
  teller: 'node probe/teller.mjs',
  'eist-onderhoud': 'node probe/onderhoud.mjs',
  'without-generator': 'node probe/gegenereerd.mjs',
};

/** The driver calls draaiProef with a generator step; MODUS chooses: ok, schrijf (red file) or faal. */
function schrijfDriver(werkmap: Werkmap): string {
  const driver = path.join(werkmap.base, 'driver.mjs');
  writeFileSync(
    driver,
    [
      "import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';",
      "import path from 'node:path';",
      `import { draaiProef } from ${JSON.stringify(CHECK)};`,
      'const [bron, scripts, ...vlaggen] = process.argv.slice(2);',
      'async function genereer(root) {',
      "  const gates = JSON.parse(readFileSync(path.join(root, '.claude/gates.json'), 'utf8'));",
      "  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));",
      "  appendFileSync(process.env.ZICHT, JSON.stringify({ onderhoud: 'onderhoud' in gates, naam: pkg.name }) + '\\n');",
      "  if (process.env.MODUS === 'schrijf') writeFileSync(path.join(root, 'gegenereerd.txt'), 'x');",
      "  if (process.env.MODUS === 'faal') throw new Error('node scripts/kit/new-resource.mjs time-entries faalde');",
      '}',
      'process.exitCode = await draaiProef(bron, JSON.parse(scripts), {',
      '  bewaar: vlaggen.includes("--bewaar"),',
      '  genereer,',
      `  naam: ${JSON.stringify(NAAM)},`,
      "  onderwerp: 'time-entries',",
      '});',
      '',
    ].join('\n'),
  );
  return driver;
}

interface Opzet {
  werkmap: Werkmap;
  driver: string;
  zicht: string;
  teller: string;
}

function opzet(options: Parameters<typeof maakBron>[1] = {}): Opzet {
  const werkmap = nieuweWerkmap(dirs);
  maakBron(werkmap, { scripts: SCRIPTS, probes: PROBES, ...options });
  return {
    werkmap,
    driver: schrijfDriver(werkmap),
    zicht: path.join(werkmap.base, 'zicht.jsonl'),
    teller: path.join(werkmap.base, 'teller'),
  };
}

function draai(setup: Opzet, scripts: readonly string[], extra: { modus?: string; vlaggen?: string[] } = {}) {
  return draaiNode(
    [setup.driver, setup.werkmap.bron, JSON.stringify(scripts), ...(extra.vlaggen ?? [])],
    setup.werkmap.bron,
    { TMPDIR: setup.werkmap.tmp, ZICHT: setup.zicht, TELLER: setup.teller, MODUS: extra.modus ?? 'ok' },
  );
}

function laatsteRegel(uitvoer: string): string | undefined {
  return uitvoer.split('\n').findLast((regel) => regel.trim() !== '');
}

function gezien(setup: Opzet): unknown[] {
  if (!existsSync(setup.zicht)) return [];
  return readFileSync(setup.zicht, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((regel): unknown => JSON.parse(regel));
}

const APP_GATES = '{\n  "altijdVragen": []\n}\n';

describe('the order in the one copy', () => {
  test('een-proefkopie/AC-1 (text) and een-proefkopie/AC-6: init before the generator, the suite once, exactly one copy, and the closing line', () => {
    const setup = opzet();
    const result = draai(setup, ['teller'], { vlaggen: ['--bewaar'] });
    expect(result.code, result.alles).toBe(0);
    expect(gezien(setup)).toEqual([{ onderhoud: false, naam: 'proef-app' }]);
    expect(readFileSync(setup.teller, 'utf8')).toBe('x');
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([path.basename(bewaardPad(result.stdout))]);
    expect(overgebleven(setup.werkmap, 'app-init-proef-')).toEqual([]);
    const regels = result.stdout.split('\n').filter((regel) => regel.includes('passes gate:fast'));
    expect(regels).toEqual([`${NAAM}: time-entries passes gate:fast after app:init`]);
  });

  test('een-proefkopie/AC-5: in an app no app:init, but the generator and the suite, and the closing line without "after app:init"', () => {
    const setup = opzet({ gates: APP_GATES });
    const result = draai(setup, ['teller']);
    expect(result.code, result.alles).toBe(0);
    expect(gezien(setup)).toEqual([{ onderhoud: false, naam: 'app-template' }]);
    expect(readFileSync(setup.teller, 'utf8')).toBe('x');
    expect(laatsteRegel(result.stdout)).toBe(`${NAAM}: time-entries passes gate:fast`);
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([]);
  });
});

describe('red, with the steps in the message', () => {
  test('een-proefkopie/AC-2: a test that passes only in the template fails after app:init and new:resource', () => {
    const setup = opzet();
    const result = draai(setup, ['eist-onderhoud']);
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain('onderhoud missing');
    expect(result.alles).toContain(`✗ ${NAAM}: eist-onderhoud fails after app:init and new:resource (see lesson #334)`);
    expect(result.alles.indexOf('eist-onderhoud: "node probe/onderhoud.mjs" faalde')).toBeLessThan(
      result.alles.indexOf(`✗ ${NAAM}: eist-onderhoud fails`),
    );
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([]);
  });

  test('een-proefkopie/AC-2: the same fixture without that dependency passes', () => {
    const setup = opzet();
    expect(draai(setup, ['ok']).code).toBe(0);
  });

  test('een-proefkopie/AC-3: generated code that turns a gate red fails even when app:init passes', () => {
    const setup = opzet();
    expect(draai(setup, ['without-generator']).code, 'without a generator file the gate is green').toBe(0);
    const result = draai(setup, ['without-generator'], { modus: 'schrijf' });
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain(
      `✗ ${NAAM}: without-generator fails after app:init and new:resource (see lesson #334)`,
    );
  });

  test('een-proefkopie/AC-3 (app): in an app the message names only new:resource', () => {
    const setup = opzet({ gates: APP_GATES });
    const result = draai(setup, ['without-generator'], { modus: 'schrijf' });
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain(`✗ ${NAAM}: without-generator fails after new:resource`);
    expect(result.alles).not.toContain('lesson #334');
  });

  test('een-proefkopie/AC-4: app:init fails: the message, and no generator and no gate', () => {
    const setup = opzet({ readme: '# Something else\n\nNo template.\n' });
    const result = draai(setup, ['teller']);
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain(`✗ ${NAAM}: app:init failed in the copy`);
    expect(gezien(setup)).toEqual([]);
    expect(existsSync(setup.teller)).toBe(false);
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([]);
  });

  test('een-proefkopie/AC-7: the generator fails: the message, no gate; with --bewaar the copy stays', () => {
    const setup = opzet();
    const result = draai(setup, ['teller'], { modus: 'faal', vlaggen: ['--bewaar'] });
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain(`✗ ${NAAM}: node scripts/kit/new-resource.mjs time-entries faalde`);
    expect(existsSync(setup.teller)).toBe(false);
    const pad = bewaardPad(result.stdout);
    expect(result.stdout).toContain(`${NAAM}: kopie bewaard in ${pad}`);
    expect(existsSync(pad)).toBe(true);
  });
});

describe('een-proefkopie/AC-8: the safeguards of step 1 and 9, with the new name and the one prefix', () => {
  test('after a passed and a failed run the copy is gone; the source is unchanged', () => {
    const setup = opzet();
    const status = git(setup.werkmap.bron, ['status', '--porcelain']);
    const head = git(setup.werkmap.bron, ['rev-parse', 'HEAD']);
    expect(draai(setup, ['ok']).code).toBe(0);
    expect(draai(setup, ['eist-onderhoud']).code).not.toBe(0);
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([]);
    expect(git(setup.werkmap.bron, ['status', '--porcelain'])).toBe(status);
    expect(git(setup.werkmap.bron, ['rev-parse', 'HEAD'])).toBe(head);
  });

  test('without node_modules: the message and no temporary directory', () => {
    const setup = opzet({ nodeModules: false });
    const result = draai(setup, ['ok']);
    expect(result.code).not.toBe(0);
    expect(result.alles).toContain(`✗ ${NAAM}: node_modules is missing; run pnpm install first`);
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([]);
  });

  test('without .claude/gates.json: exit 1, the message and no temporary directory', () => {
    const setup = opzet({ gates: null });
    const result = draai(setup, ['ok']);
    expect(result.code).toBe(1);
    expect(result.alles).toContain(`✗ ${NAAM}: .claude/gates.json is missing`);
    expect(overgebleven(setup.werkmap, PREFIX)).toEqual([]);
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
