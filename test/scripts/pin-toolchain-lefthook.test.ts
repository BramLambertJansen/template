import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { haal } from '../../scripts/kit/pin-toolchain.mjs';
import { ARCH, DOEL, PLATFORM, PNPM_PIN, bouwBron, maakRoot, tar, tmp as maakTmp } from './helpers/pin-toolchain.ts';

// Spec pin-toolchain, AC-10 en AC-11. AC-10 draait de echte lefthook-binary uit node_modules in een tijdelijke repo, met het echte
// scripts/kit/hook-toolchain.sh en pin-toolchain.mjs, een echte `git commit` en `git push` naar een lokale bare remote. De
// geldige .toolchain bouwt `haal` met een geïnjecteerde download (geen netwerk). Git zet zijn exec-path voor PATH van een hook,
// dus "PATH van de aanroeper" is: PATH van de job eindigt op dat van de aanroeper en noemt .toolchain niet.
const REPO = path.join(import.meta.dirname, '../..');
const LEFTHOOK = path.join(REPO, 'node_modules/.bin/lefthook');
const dirs: string[] = [];
const tmp = (prefix: string) => maakTmp(dirs, prefix);

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const HOOKS = ['pre-commit', 'commit-msg', 'pre-push'] as const;
const LEFTHOOK_YML = `rc: scripts/kit/hook-toolchain.sh
${HOOKS.map(
  (hook) => `${hook}:
  jobs:
    - name: a
      run: sh scripts/probe.sh ${hook}-a
    - name: b
      run: sh scripts/probe.sh ${hook}-b
`,
).join('')}`;
const PROBE = `#!/bin/sh
printf '%s\\t%s\\t%s\\t%s\\t%s\\n' "$1" "$(command -v node)" "$(command -v pnpm)" "$(pwd)" "$PATH" >> "$PROBE_FILE"
`;

type Toolchain = 'geen' | 'geldig' | 'symlink' | 'pad-faalt';

interface Omgeving {
  repo: string;
  env: Record<string, string>;
  pad0: string;
  probe: string;
}

function git(o: Omgeving, args: string[]) {
  return spawnSync('git', args, { cwd: o.repo, encoding: 'utf8', env: { ...process.env, ...o.env } });
}

async function maakOmgeving(toolchain: Toolchain, metRc: boolean): Promise<Omgeving> {
  const map = tmp('pin-lefthook-');
  const repo = maakRoot(map, { modules: 'goed' });
  const stubs = path.join(map, 'stubs');
  mkdirSync(stubs);
  writeFileSync(path.join(stubs, 'pnpm'), `#!/bin/sh\necho ${PNPM_PIN}\n`);
  chmodSync(path.join(stubs, 'pnpm'), 0o755);
  const pad0 = `${stubs}:${path.dirname(process.execPath)}:/usr/bin:/bin`;
  const probe = path.join(map, 'probe.log');
  const o: Omgeving = { repo, env: { PATH: pad0, PROBE_FILE: probe }, pad0, probe };
  mkdirSync(path.join(repo, 'scripts/kit'), { recursive: true });
  for (const naam of ['pin-toolchain.mjs', 'toolchain.mjs', 'hook-toolchain.sh'])
    copyFileSync(path.join(REPO, 'scripts/kit', naam), path.join(repo, 'scripts/kit', naam));
  writeFileSync(path.join(repo, 'scripts/probe.sh'), PROBE);
  writeFileSync(path.join(repo, 'lefthook.yml'), LEFTHOOK_YML);
  expect(git(o, ['init', '-q', '-b', 'main']).status).toBe(0);
  expect(spawnSync('git', ['init', '-q', '--bare', path.join(map, 'remote.git')]).status).toBe(0);
  for (const [sleutel, waarde] of [
    ['user.name', 'Test'],
    ['user.email', 'test@example.test'],
    ['commit.gpgsign', 'false'],
  ] as const)
    expect(git(o, ['config', sleutel, waarde]).status).toBe(0);
  expect(git(o, ['remote', 'add', 'origin', path.join(map, 'remote.git')]).status).toBe(0);

  if (toolchain !== 'geen') {
    const bron = bouwBron(map);
    const uit = await haal({
      root: repo,
      download: bron.download,
      tar: (args: string[]) => tar(args),
      nodeVersion: 'v26.13.0',
      pnpmVersie: () => '12.22.0',
      platform: PLATFORM,
      arch: ARCH,
      pid: 1,
    });
    expect(uit.exit).toBe(0);
  }
  if (toolchain === 'symlink') {
    renameSync(path.join(repo, '.toolchain'), path.join(map, 'echte-toolchain'));
    symlinkSync(path.join(map, 'echte-toolchain'), path.join(repo, '.toolchain'));
  }
  if (toolchain === 'pad-faalt') writeFileSync(path.join(repo, 'scripts/kit/pin-toolchain.mjs'), 'process.exit(1);\n');

  const install = spawnSync(LEFTHOOK, ['install'], { cwd: repo, encoding: 'utf8', env: { ...process.env, ...o.env } });
  expect(install.status).toBe(0);
  if (!metRc) rmSync(path.join(repo, 'scripts/kit/hook-toolchain.sh'));
  return o;
}

interface Meting {
  job: string;
  node: string;
  pnpm: string;
  pwd: string;
  path: string;
}

function commitEnPush(o: Omgeving): Meting[] {
  writeFileSync(path.join(o.repo, 'nieuw.txt'), 'x\n');
  expect(git(o, ['add', '-A']).status).toBe(0);
  const commit = git(o, ['commit', '-q', '-m', 'chore: probe']);
  expect(commit.stderr + commit.stdout).not.toContain('Syntax error');
  expect(commit.status).toBe(0);
  const push = git(o, ['push', '-q', 'origin', 'HEAD:main']);
  expect(push.status).toBe(0);
  return readFileSync(o.probe, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((regel) => {
      const [job = '', node = '', pnpm = '', pwd = '', pad = ''] = regel.split('\t');
      return { job, node, pnpm, pwd, path: pad };
    });
}

const JOBS = HOOKS.flatMap((hook) => [`${hook}-a`, `${hook}-b`]).sort();

function verwachtAanroeper(o: Omgeving, records: Meting[]): void {
  expect(records.map((r) => r.job).sort()).toStrictEqual(JOBS);
  for (const r of records) {
    expect(r.node).toBe(path.join(path.dirname(process.execPath), 'node'));
    expect(r.pnpm).toBe(path.join(o.pad0.split(':')[0] ?? '', 'pnpm'));
    expect(r.pwd).toBe(o.repo);
    expect(r.path.endsWith(o.pad0)).toBe(true);
    expect(r.path).not.toContain('.toolchain');
  }
}

describe('pin-toolchain/AC-10 echte lefthook, echte git commit en push', () => {
  test('pin-toolchain/AC-10 (a) zonder .toolchain/ is PATH in elke job van pre-commit, commit-msg en pre-push dat van de aanroeper', async () => {
    const o = await maakOmgeving('geen', true);

    verwachtAanroeper(o, commitEnPush(o));
  }, 60_000);

  test('pin-toolchain/AC-10 (b) met een geldige .toolchain/ wijzen node en pnpm in elke job naar .toolchain/', async () => {
    const o = await maakOmgeving('geldig', true);

    const records = commitEnPush(o);

    expect(records.map((r) => r.job).sort()).toStrictEqual(JOBS);
    const bin = path.join(o.repo, '.toolchain', DOEL, 'bin');
    for (const r of records) {
      expect(r.node).toBe(path.join(bin, 'node'));
      expect(r.pnpm).toBe(path.join(bin, 'pnpm'));
      expect(r.pwd).toBe(o.repo);
    }
  }, 60_000);

  test('pin-toolchain/AC-10 (c) met een pad dat exit 1 geeft slagen commit en push met het PATH van de aanroeper', async () => {
    const o = await maakOmgeving('pad-faalt', true);

    verwachtAanroeper(o, commitEnPush(o));
  }, 60_000);

  test('pin-toolchain/AC-10 (c) met een symlinkte .toolchain slagen commit en push met het PATH van de aanroeper', async () => {
    const o = await maakOmgeving('symlink', true);

    verwachtAanroeper(o, commitEnPush(o));
  }, 60_000);

  test('pin-toolchain/AC-10 (d) zonder het rc-bestand in de werkmap slagen commit en push met ongewijzigde hooks', async () => {
    const o = await maakOmgeving('geldig', false);

    verwachtAanroeper(o, commitEnPush(o));
  }, 60_000);
});

describe('pin-toolchain/AC-11 lefthook.yml', () => {
  const yml = readFileSync(path.join(REPO, 'lefthook.yml'), 'utf8');
  const regels = yml.split('\n');

  test('pin-toolchain/AC-11 heeft rc: scripts/kit/hook-toolchain.sh als eigen toplevelregel', () => {
    expect(regels).toContain('rc: scripts/kit/hook-toolchain.sh');
  });

  test('pin-toolchain/AC-11 de jobs zijn ongewijzigd', () => {
    const runs = regels.filter((regel) => /^\s*(- )?run:/.test(regel)).map((regel) => regel.trim().replace(/^- /, ''));

    expect(runs).toStrictEqual([
      'run: pnpm exec prettier --ignore-unknown --check {staged_files}',
      'run: pnpm exec eslint --max-warnings 0 --no-warn-ignored {staged_files}',
      'run: mise exec -- betterleaks git -c scripts/kit/betterleaks.toml --pre-commit --staged --redact --no-banner --ignore-gitleaks-allow',
      'run: node scripts/kit/commit-msg.mjs {1}',
      'run: pnpm gate:fast',
      'run: node scripts/kit/main-achterstand.mjs || true',
    ]);
  });

  test('pin-toolchain/AC-11 geen job omzeilt een check (--no-verify, LEFTHOOK=0, || true) behalve main-achterstand', () => {
    const code = regels.filter((regel) => !regel.trimStart().startsWith('#') && !regel.includes('main-achterstand'));

    for (const regel of code) {
      expect(regel).not.toContain('--no-verify');
      expect(regel).not.toContain('LEFTHOOK=0');
      expect(regel).not.toContain('|| true');
    }
  });
});
