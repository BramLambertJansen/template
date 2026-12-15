import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { toolchainProbleem, toolchainProbleemIn } from '../../scripts/kit/toolchain.mjs';
import { afterEach, describe, expect, test, vi } from 'vitest';

// scripts/kit/toolchain.mjs and the precheck in scripts/kit/feiten.mjs: one readable line instead of a stack trace.
const REPO = path.join(import.meta.dirname, '../..');
const MISE = '[tools]\nnode = "26.11.1"\npnpm = "11"\n';
const dirs: string[] = [];
const segmenten = (regel: string | null) => (regel ?? '').split('; ');

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('toolchainProbleem', () => {
  test('right version and node_modules present: null', () => {
    expect(toolchainProbleem({ node: 'v26.11.1', miseToml: MISE, nodeModules: true })).toBeNull();
  });

  test.each(['v26.12.0', 'v26.11.2'])('%s falls within the engines range with node_modules: null', (node) => {
    expect(toolchainProbleem({ node, miseToml: MISE, nodeModules: true })).toBeNull();
  });

  test.each(['v26.10.9', 'v27.0.0'])('%s falls outside the engines range: one line that names the version', (node) => {
    const regel = toolchainProbleem({ node, miseToml: MISE, nodeModules: true });

    expect(regel).not.toBeNull();
    expect(regel).not.toContain('\n');
    expect(regel).toMatch(/^✗ toolchain missing:/);
    expect(regel).toContain(node);
  });

  test.each([
    {
      naam: 'other version',
      node: 'v22.22.0',
      toml: MISE,
      nm: true,
      bevat: ['v22.22.0', '26.11.1'],
      mist: ['node_modules is missing'],
    },
    {
      naam: 'no node_modules',
      node: 'v26.11.1',
      toml: MISE,
      nm: false,
      bevat: ['node_modules is missing'],
      mist: ['v22.22.0'],
    },
    {
      naam: 'both',
      node: 'v22.22.0',
      toml: MISE,
      nm: false,
      bevat: ['v22.22.0', '26.11.1', 'node_modules is missing'],
      mist: [],
    },
    {
      naam: 'no node line, but node_modules',
      node: 'v22.22.0',
      toml: '[tools]\npnpm = "11"\n',
      nm: true,
      bevat: [],
      mist: [],
      nul: true,
    },
    {
      naam: 'no node line, no node_modules',
      node: 'v22.22.0',
      toml: '[tools]\npnpm = "11"\n',
      nm: false,
      bevat: ['node_modules is missing'],
      mist: ['v22.22.0'],
    },
  ])('$naam', ({ node, toml, nm, bevat, mist, nul }) => {
    const regel = toolchainProbleem({ node, miseToml: toml, nodeModules: nm });

    if (nul) {
      expect(regel).toBeNull();
      return;
    }
    expect(regel).not.toBeNull();
    expect(regel).not.toContain('\n');
    expect(regel).toMatch(/^✗ toolchain missing:/);
    expect(regel).toContain('bash scripts/cloud-setup.sh');
    expect(regel).toContain('docs/ENVIRONMENT.md');
    for (const tekst of bevat) expect(regel).toContain(tekst);
    for (const tekst of mist) expect(regel).not.toContain(tekst);
  });
});

// claude-sandbox-werkstraat/AC-12: a separate fix per problem. New optional fact `worktree` (boolean, default
// false = main checkout), so that the existing assertions above still hold unchanged. Segments are separated
// by '; ' and each segment is "<probleem> → <herstel>".
describe('toolchainProbleem the repair per problem (AC-12)', () => {
  const WORKTREE_HERSTEL = 'node scripts/kit/worktree-install.mjs';
  // The fact goes via a variable, so that the typecheck also fails on the assertion before the implementation.
  const metWorktree = (basis: { node: string; miseToml: string; nodeModules: boolean }, worktree: boolean) => {
    const feiten = { ...basis, worktree };
    return toolchainProbleem(feiten);
  };

  test('worktree without node_modules: the repair is literally the worktree script, not bootstrap', () => {
    const regel = metWorktree({ node: 'v26.11.1', miseToml: MISE, nodeModules: false }, true);

    expect(regel).not.toBeNull();
    expect(regel).not.toContain('\n');
    expect(regel).toMatch(/^✗ toolchain missing:/);
    expect(regel).toContain(WORKTREE_HERSTEL);
    expect(regel).not.toContain('bootstrap.sh');
    expect(regel).not.toContain('cloud-setup.sh');
  });

  test('worktree with a different Node and node_modules present: still bootstrap, no worktree script', () => {
    const regel = metWorktree({ node: 'v22.22.0', miseToml: MISE, nodeModules: true }, true);

    expect(regel).toContain('scripts/bootstrap.sh');
    expect(regel).not.toContain(WORKTREE_HERSTEL);
  });

  test('worktree with a different Node and missing node_modules: both, each with its own repair', () => {
    const regel = metWorktree({ node: 'v22.22.0', miseToml: MISE, nodeModules: false }, true);
    const delen = segmenten(regel);
    const nodeDeel = delen.find((d) => d.includes('v22.22.0'));
    const modulesDeel = delen.find((d) => d.includes('node_modules is missing'));

    expect(regel).not.toContain('\n');
    expect(nodeDeel).toContain('scripts/bootstrap.sh');
    expect(nodeDeel).not.toContain(WORKTREE_HERSTEL);
    expect(modulesDeel).toContain(WORKTREE_HERSTEL);
    expect(modulesDeel).not.toContain('bootstrap.sh');
  });

  test.each([
    { naam: 'only node_modules gone', node: 'v26.11.1', nm: false },
    { naam: 'different Node and node_modules gone', node: 'v22.22.0', nm: false },
    { naam: 'different Node', node: 'v22.22.0', nm: true },
  ])('main checkout ($naam): every repair stays bootstrap/cloud-setup, never the worktree script', ({ node, nm }) => {
    const regel = metWorktree({ node, miseToml: MISE, nodeModules: nm }, false);

    expect(regel).toContain('scripts/bootstrap.sh');
    expect(regel).toContain('bash scripts/cloud-setup.sh');
    expect(regel).not.toContain(WORKTREE_HERSTEL);
    for (const deel of segmenten(regel)) expect(deel).toContain('scripts/bootstrap.sh');
  });

  test('no worktree fact given counts as the main checkout', () => {
    const regel = toolchainProbleem({ node: 'v26.11.1', miseToml: MISE, nodeModules: false });

    expect(regel).not.toContain(WORKTREE_HERSTEL);
    expect(regel).toContain('scripts/bootstrap.sh');
  });

  test('worktree with everything in order: null', () => {
    expect(metWorktree({ node: 'v26.11.1', miseToml: MISE, nodeModules: true }, true)).toBeNull();
  });

  // Review: the pnpm version also belongs among the messages; toolchainProbleemIn reports it together with a missing
  // node_modules, each with its own fix (pnpm → bootstrap, node_modules → worktree script in a worktree).
  test('worktree with a pnpm mismatch and without node_modules: both, each with its own repair', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'toolchain-wt-'));
    dirs.push(root);
    mkdirSync(path.join(root, 'bin'));
    writeFileSync(path.join(root, '.git'), 'gitdir: /nowhere/.git/worktrees/wt\n');
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@11.28.2' }));
    writeFileSync(path.join(root, 'mise.toml'), MISE.replace('26.11.1', process.version.replace(/^v/, '')));
    writeFileSync(path.join(root, 'bin/pnpm'), "#!/bin/sh\nprintf '%s\\n' '11.28.5'\n");
    chmodSync(path.join(root, 'bin/pnpm'), 0o755);
    vi.stubEnv('PATH', path.join(root, 'bin'));

    const regel = toolchainProbleemIn(root);
    const delen = segmenten(regel);
    const pnpmDeel = delen.find((d) => d.includes('11.28.5'));
    const modulesDeel = delen.find((d) => d.includes('node_modules is missing'));

    expect(regel).not.toContain('\n');
    expect(pnpmDeel).toContain('scripts/bootstrap.sh');
    expect(pnpmDeel).not.toContain(WORKTREE_HERSTEL);
    expect(modulesDeel).toContain(WORKTREE_HERSTEL);
    expect(modulesDeel).not.toContain('bootstrap.sh');
  });

  // I4: a missing or invalid packageManager pin is always reported, also next to another problem,
  // with the fix scripts/bootstrap.sh (the owner manages pnpm, not the worktree script).
  test.each([
    { naam: 'linked worktree', git: 'file' },
    { naam: 'main checkout', git: 'directory' },
  ])('pin missing next to missing node_modules ($naam): both reported, pin with bootstrap', ({ git }) => {
    const root = mkdtempSync(path.join(tmpdir(), 'toolchain-pin-'));
    dirs.push(root);
    if (git === 'file') writeFileSync(path.join(root, '.git'), 'gitdir: /nowhere/.git/worktrees/wt\n');
    else mkdirSync(path.join(root, '.git'));
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'x' }));
    writeFileSync(path.join(root, 'mise.toml'), MISE.replace('26.11.1', process.version.replace(/^v/, '')));
    vi.stubEnv('PATH', path.join(root, 'bin'));

    const regel = toolchainProbleemIn(root);
    const delen = segmenten(regel);
    const pinDeel = delen.find((d) => d.includes('packageManager'));
    const modulesDeel = delen.find((d) => d.includes('node_modules is missing'));

    expect(regel).not.toContain('\n');
    expect(pinDeel).toContain('scripts/bootstrap.sh');
    expect(pinDeel).not.toContain(WORKTREE_HERSTEL);
    expect(modulesDeel).toBeDefined();
    expect(modulesDeel).toContain(git === 'file' ? WORKTREE_HERSTEL : 'scripts/bootstrap.sh');
  });
});

describe('scripts/kit/feiten.mjs precheck', () => {
  test.each([
    { naam: 'linked worktree (.git is a file)', gitIsBestand: true },
    { naam: 'main checkout (.git is a directory)', gitIsBestand: false },
  ])('without node_modules in $naam: the repair fits the checkout (AC-12)', ({ gitIsBestand }) => {
    const root = mkdtempSync(path.join(tmpdir(), 'feiten-'));
    dirs.push(root);
    const kit = path.join(root, 'scripts/kit');
    mkdirSync(kit, { recursive: true });
    for (const naam of readdirSync(path.join(REPO, 'scripts/kit')))
      if (/^(feiten|toolchain|gates|catalogus|woordtabel)\.mjs$|^catalogus-.*\.ts$/.test(naam))
        copyFileSync(path.join(REPO, 'scripts/kit', naam), path.join(kit, naam));
    copyFileSync(path.join(REPO, 'mise.toml'), path.join(root, 'mise.toml'));
    // Valid pin plus a fake pnpm with that version: the pnpm check then reports nothing and only node_modules remains.
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@11.28.2' }));
    mkdirSync(path.join(root, 'bin'));
    writeFileSync(path.join(root, 'bin/pnpm'), "#!/bin/sh\nprintf '%s\\n' '11.28.2'\n");
    chmodSync(path.join(root, 'bin/pnpm'), 0o755);
    if (gitIsBestand) writeFileSync(path.join(root, '.git'), 'gitdir: /nowhere/.git/worktrees/wt\n');
    else mkdirSync(path.join(root, '.git'));

    const r = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, PATH: [path.join(root, 'bin'), process.env['PATH'] ?? ''].join(path.delimiter) },
    });
    const regel = r.stderr.split('\n').find((l) => l.startsWith('✗ toolchain')) ?? '';
    const modulesDeel = segmenten(regel).find((d) => d.includes('node_modules is missing'));

    expect(r.status).toBe(1);
    expect(modulesDeel).toBeDefined();
    if (gitIsBestand) {
      expect(modulesDeel).toContain('node scripts/kit/worktree-install.mjs');
      expect(modulesDeel).not.toContain('bootstrap.sh');
    } else {
      expect(modulesDeel).toContain('scripts/bootstrap.sh');
      expect(regel).not.toContain('worktree-install.mjs');
    }
  });

  test('without node_modules: status 1, readable line on stderr, no stack trace', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'feiten-'));
    dirs.push(root);
    const kit = path.join(root, 'scripts/kit');
    mkdirSync(kit, { recursive: true });
    for (const naam of readdirSync(path.join(REPO, 'scripts/kit')))
      if (/^(feiten|toolchain|gates|catalogus|woordtabel)\.mjs$|^catalogus-.*\.ts$/.test(naam))
        copyFileSync(path.join(REPO, 'scripts/kit', naam), path.join(kit, naam));
    copyFileSync(path.join(REPO, 'mise.toml'), path.join(root, 'mise.toml'));

    const r = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], { cwd: root, encoding: 'utf8' });

    expect(r.status).toBe(1);
    expect(r.stderr).toContain('node_modules is missing');
    expect(r.stdout + r.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
    expect(r.stdout + r.stderr).not.toContain('    at ');
  });

  test.each([
    { naam: 'empty directory node_modules', bestanden: [] },
    { naam: 'node_modules with only .modules.yaml, without typescript', bestanden: ['.modules.yaml'] },
    { naam: 'node_modules with typescript but without .modules.yaml', bestanden: ['typescript/package.json'] },
  ])('incomplete install ($naam): status 1, readable line, no stack trace', ({ bestanden }) => {
    const root = mkdtempSync(path.join(tmpdir(), 'feiten-'));
    dirs.push(root);
    const kit = path.join(root, 'scripts/kit');
    mkdirSync(kit, { recursive: true });
    for (const naam of readdirSync(path.join(REPO, 'scripts/kit')))
      if (/^(feiten|toolchain|gates|catalogus|woordtabel)\.mjs$|^catalogus-.*\.ts$/.test(naam))
        copyFileSync(path.join(REPO, 'scripts/kit', naam), path.join(kit, naam));
    copyFileSync(path.join(REPO, 'mise.toml'), path.join(root, 'mise.toml'));
    mkdirSync(path.join(root, 'node_modules'));
    for (const naam of bestanden) {
      const doel = path.join(root, 'node_modules', naam);
      mkdirSync(path.dirname(doel), { recursive: true });
      writeFileSync(doel, '{}');
    }

    const r = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], { cwd: root, encoding: 'utf8' });

    expect(r.status).toBe(1);
    expect(r.stderr).toContain('node_modules is missing or incomplete');
    expect(r.stdout + r.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
    expect(r.stdout + r.stderr).not.toContain('    at ');
  });

  test('in the real repo: status 0 and no ✗ toolchain', () => {
    expect(existsSync(path.join(REPO, 'node_modules'))).toBe(true);

    const r = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], { cwd: REPO, encoding: 'utf8' });

    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).not.toContain('✗ toolchain');
  });
});
