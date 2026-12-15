import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { planAppInit } from '../../scripts/kit/app-init.mjs';
import { ROOT, draai, git, nieuweMap, schrijf } from './app-padtabel-fixture';
import { STUB, TEMPLATE_BESTANDEN, skelet } from './app-agentregels-kit';

// app-agentregels/AC-1 (docs/template/specs/app-agentregels.md): `planAppInit` on a template copy yields a row for
// `docs/app.md` with exactly the skeleton from the "Design" and the given name in the heading; `--dry-run` names the path
// and writes nothing.
const dirs: string[] = [];
const options = { slug: 'urenregistratie', name: 'Urenregistratie', sha: 'abc1234' };
// The modules the script needs as a CLI.
const MODULES = [
  'scripts/kit/app-init.mjs',
  'scripts/kit/codeowners.mjs',
  'rails/hooks/lib/padtabel.mjs',
  // CHANGED (english-conversion-expand/AC-26): app-init imports rails/hooks/lib/bilingual.mjs (deel J); it goes along in the copy.
  'rails/hooks/lib/bilingual.mjs',
  'src/core/shared/template-version.ts',
];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function kopie(): string {
  const dir = nieuweMap('app-agentregels-init-', dirs);
  schrijf(dir, { ...TEMPLATE_BESTANDEN });
  return dir;
}

/** A linked app repo just before app:init: the template input, the script itself and the ref template/main. */
function repo(): string {
  const dir = kopie();
  for (const file of MODULES) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    cpSync(path.join(ROOT, file), path.join(dir, file));
  }
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'template');
  git(dir, 'update-ref', 'refs/remotes/template/main', 'HEAD');
  return dir;
}

function cli(dir: string, ...args: string[]) {
  return draai(dir, [process.execPath, 'scripts/kit/app-init.mjs', 'urenregistratie', 'Urenregistratie', ...args]);
}

const rij = (plan: { pad: string; inhoud: string }[]) => plan.filter((change) => change.pad === 'docs/app.md');

describe('app-agentregels/AC-1 app:init writes the skeleton of docs/app.md', () => {
  test('app-agentregels/AC-1: the plan has one row for docs/app.md with exactly the skeleton and the app name in the heading', () => {
    const plan = planAppInit(kopie(), options);

    expect(rij(plan)).toStrictEqual([{ pad: 'docs/app.md', inhoud: skelet('Urenregistratie') }]);
  });

  test('app-agentregels/AC-1: the given name is literally in the heading, also with a quote or an ampersand', () => {
    const plan = planAppInit(kopie(), { ...options, name: "Jan's Uren & Co" });

    expect(rij(plan).map((change) => change.inhoud.split('\n')[0])).toStrictEqual(["# Jan's Uren & Co"]);
    expect(rij(plan).map((change) => change.inhoud)).toStrictEqual([skelet("Jan's Uren & Co")]);
  });

  test('app-agentregels/AC-1: the skeleton does not depend on what is already in docs/app.md (also without the file)', () => {
    const dir = kopie();
    rmSync(path.join(dir, 'docs/app.md'));

    expect(rij(planAppInit(dir, options))).toStrictEqual([{ pad: 'docs/app.md', inhoud: skelet('Urenregistratie') }]);
  });

  test('app-agentregels/AC-1: --dry-run names docs/app.md in the form of the other files and writes nothing', () => {
    const dir = repo();

    const uit = cli(dir, '--dry-run');

    expect(uit.status, `${uit.stdout}\n${uit.stderr}`).toBe(0);
    expect(uit.stdout.split('\n')).toContain('(dry-run) ✓ docs/app.md');
    expect(uit.stdout.split('\n')).toContain('(dry-run) ✓ package.json');
    expect(git(dir, 'status', '--porcelain')).toBe('');
    expect(readFileSync(path.join(dir, 'docs/app.md'), 'utf8')).toBe(STUB);
  });

  test('app-agentregels/AC-1: without --dry-run the CLI rewrites the stub with the skeleton', () => {
    const dir = repo();

    const uit = cli(dir);

    expect(uit.status, `${uit.stdout}\n${uit.stderr}`).toBe(0);
    expect(uit.stdout.split('\n')).toContain('✓ docs/app.md');
    expect(readFileSync(path.join(dir, 'docs/app.md'), 'utf8')).toBe(skelet('Urenregistratie'));
  });
});
