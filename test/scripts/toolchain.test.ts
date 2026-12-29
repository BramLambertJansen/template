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
import { toolchainProblem, toolchainProblemIn } from '../../scripts/kit/toolchain.mjs';
import { afterEach, describe, expect, test, vi } from 'vitest';

// scripts/kit/toolchain.mjs and the precheck in scripts/kit/feiten.mjs: one readable line instead of a stack trace.
const REPO = path.join(import.meta.dirname, '../..');
const MISE = '[tools]\nnode = "26.11.1"\npnpm = "11"\n';
const dirs: string[] = [];
const segments = (line: string | null) => (line ?? '').split('; ');

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('toolchainProbleem', () => {
  test('right version and node_modules present: null', () => {
    expect(toolchainProblem({ node: 'v26.11.1', miseToml: MISE, nodeModules: true })).toBeNull();
  });

  test.each(['v26.12.0', 'v26.11.2'])('%s falls within the engines range with node_modules: null', (node) => {
    expect(toolchainProblem({ node, miseToml: MISE, nodeModules: true })).toBeNull();
  });

  test.each(['v26.10.9', 'v27.0.0'])('%s falls outside the engines range: one line that names the version', (node) => {
    const line = toolchainProblem({ node, miseToml: MISE, nodeModules: true });

    expect(line).not.toBeNull();
    expect(line).not.toContain('\n');
    expect(line).toMatch(/^✗ toolchain missing:/);
    expect(line).toContain(node);
  });

  test.each([
    {
      name: 'other version',
      node: 'v22.22.0',
      toml: MISE,
      nm: true,
      contains: ['v22.22.0', '26.11.1'],
      mist: ['node_modules is missing'],
    },
    {
      name: 'no node_modules',
      node: 'v26.11.1',
      toml: MISE,
      nm: false,
      contains: ['node_modules is missing'],
      mist: ['v22.22.0'],
    },
    {
      name: 'both',
      node: 'v22.22.0',
      toml: MISE,
      nm: false,
      contains: ['v22.22.0', '26.11.1', 'node_modules is missing'],
      mist: [],
    },
    {
      name: 'no node line, but node_modules',
      node: 'v22.22.0',
      toml: '[tools]\npnpm = "11"\n',
      nm: true,
      contains: [],
      mist: [],
      nul: true,
    },
    {
      name: 'no node line, no node_modules',
      node: 'v22.22.0',
      toml: '[tools]\npnpm = "11"\n',
      nm: false,
      contains: ['node_modules is missing'],
      mist: ['v22.22.0'],
    },
  ])('$naam', ({ node, toml, nm, contains, mist, nul }) => {
    const line = toolchainProblem({ node, miseToml: toml, nodeModules: nm });

    if (nul) {
      expect(line).toBeNull();
      return;
    }
    expect(line).not.toBeNull();
    expect(line).not.toContain('\n');
    expect(line).toMatch(/^✗ toolchain missing:/);
    expect(line).toContain('bash scripts/cloud-setup.sh');
    expect(line).toContain('docs/ENVIRONMENT.md');
    for (const text of contains) expect(line).toContain(text);
    for (const text of mist) expect(line).not.toContain(text);
  });
});

// claude-sandbox-werkstraat/AC-12: a separate fix per problem. New optional fact `worktree` (boolean, default
// false = main checkout), so that the existing assertions above still hold unchanged. Segments are separated
// by '; ' and each segment is "<probleem> → <herstel>".
describe('toolchainProbleem the repair per problem (AC-12)', () => {
  const WORKTREE_REPAIR = 'node scripts/kit/worktree-install.mjs';
  // The fact goes via a variable, so that the typecheck also fails on the assertion before the implementation.
  const withWorktree = (base: { node: string; miseToml: string; nodeModules: boolean }, worktree: boolean) => {
    const facts = { ...base, worktree };
    return toolchainProblem(facts);
  };

  test('worktree without node_modules: the repair is literally the worktree script, not bootstrap', () => {
    const line = withWorktree({ node: 'v26.11.1', miseToml: MISE, nodeModules: false }, true);

    expect(line).not.toBeNull();
    expect(line).not.toContain('\n');
    expect(line).toMatch(/^✗ toolchain missing:/);
    expect(line).toContain(WORKTREE_REPAIR);
    expect(line).not.toContain('bootstrap.sh');
    expect(line).not.toContain('cloud-setup.sh');
  });

  test('worktree with a different Node and node_modules present: still bootstrap, no worktree script', () => {
    const line = withWorktree({ node: 'v22.22.0', miseToml: MISE, nodeModules: true }, true);

    expect(line).toContain('scripts/bootstrap.sh');
    expect(line).not.toContain(WORKTREE_REPAIR);
  });

  test('worktree with a different Node and missing node_modules: both, each with its own repair', () => {
    const line = withWorktree({ node: 'v22.22.0', miseToml: MISE, nodeModules: false }, true);
    const parts = segments(line);
    const nodePart = parts.find((d) => d.includes('v22.22.0'));
    const modulesPart = parts.find((d) => d.includes('node_modules is missing'));

    expect(line).not.toContain('\n');
    expect(nodePart).toContain('scripts/bootstrap.sh');
    expect(nodePart).not.toContain(WORKTREE_REPAIR);
    expect(modulesPart).toContain(WORKTREE_REPAIR);
    expect(modulesPart).not.toContain('bootstrap.sh');
  });

  test.each([
    { name: 'only node_modules gone', node: 'v26.11.1', nm: false },
    { name: 'different Node and node_modules gone', node: 'v22.22.0', nm: false },
    { name: 'different Node', node: 'v22.22.0', nm: true },
  ])('main checkout ($naam): every repair stays bootstrap/cloud-setup, never the worktree script', ({ node, nm }) => {
    const line = withWorktree({ node, miseToml: MISE, nodeModules: nm }, false);

    expect(line).toContain('scripts/bootstrap.sh');
    expect(line).toContain('bash scripts/cloud-setup.sh');
    expect(line).not.toContain(WORKTREE_REPAIR);
    for (const part of segments(line)) expect(part).toContain('scripts/bootstrap.sh');
  });

  test('no worktree fact given counts as the main checkout', () => {
    const line = toolchainProblem({ node: 'v26.11.1', miseToml: MISE, nodeModules: false });

    expect(line).not.toContain(WORKTREE_REPAIR);
    expect(line).toContain('scripts/bootstrap.sh');
  });

  test('worktree with everything in order: null', () => {
    expect(withWorktree({ node: 'v26.11.1', miseToml: MISE, nodeModules: true }, true)).toBeNull();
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

    const line = toolchainProblemIn(root);
    const parts = segments(line);
    const pnpmPart = parts.find((d) => d.includes('11.28.5'));
    const modulesPart = parts.find((d) => d.includes('node_modules is missing'));

    expect(line).not.toContain('\n');
    expect(pnpmPart).toContain('scripts/bootstrap.sh');
    expect(pnpmPart).not.toContain(WORKTREE_REPAIR);
    expect(modulesPart).toContain(WORKTREE_REPAIR);
    expect(modulesPart).not.toContain('bootstrap.sh');
  });

  // I4: a missing or invalid packageManager pin is always reported, also next to another problem,
  // with the fix scripts/bootstrap.sh (the owner manages pnpm, not the worktree script).
  test.each([
    { name: 'linked worktree', git: 'file' },
    { name: 'main checkout', git: 'directory' },
  ])('pin missing next to missing node_modules ($naam): both reported, pin with bootstrap', ({ git }) => {
    const root = mkdtempSync(path.join(tmpdir(), 'toolchain-pin-'));
    dirs.push(root);
    if (git === 'file') writeFileSync(path.join(root, '.git'), 'gitdir: /nowhere/.git/worktrees/wt\n');
    else mkdirSync(path.join(root, '.git'));
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'x' }));
    writeFileSync(path.join(root, 'mise.toml'), MISE.replace('26.11.1', process.version.replace(/^v/, '')));
    vi.stubEnv('PATH', path.join(root, 'bin'));

    const line = toolchainProblemIn(root);
    const parts = segments(line);
    const pinPart = parts.find((d) => d.includes('packageManager'));
    const modulesPart = parts.find((d) => d.includes('node_modules is missing'));

    expect(line).not.toContain('\n');
    expect(pinPart).toContain('scripts/bootstrap.sh');
    expect(pinPart).not.toContain(WORKTREE_REPAIR);
    expect(modulesPart).toBeDefined();
    expect(modulesPart).toContain(git === 'file' ? WORKTREE_REPAIR : 'scripts/bootstrap.sh');
  });
});

describe('scripts/kit/feiten.mjs precheck', () => {
  test.each([
    { name: 'linked worktree (.git is a file)', gitIsBestand: true },
    { name: 'main checkout (.git is a directory)', gitIsBestand: false },
  ])('without node_modules in $naam: the repair fits the checkout (AC-12)', ({ gitIsBestand }) => {
    const root = mkdtempSync(path.join(tmpdir(), 'feiten-'));
    dirs.push(root);
    const kit = path.join(root, 'scripts/kit');
    mkdirSync(kit, { recursive: true });
    for (const name of readdirSync(path.join(REPO, 'scripts/kit')))
      if (/^(feiten|toolchain|gates|catalogus|woordtabel)\.mjs$|^catalogus-.*\.ts$/.test(name))
        copyFileSync(path.join(REPO, 'scripts/kit', name), path.join(kit, name));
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
    const line = r.stderr.split('\n').find((l) => l.startsWith('✗ toolchain')) ?? '';
    const modulesPart = segments(line).find((d) => d.includes('node_modules is missing'));

    expect(r.status).toBe(1);
    expect(modulesPart).toBeDefined();
    if (gitIsBestand) {
      expect(modulesPart).toContain('node scripts/kit/worktree-install.mjs');
      expect(modulesPart).not.toContain('bootstrap.sh');
    } else {
      expect(modulesPart).toContain('scripts/bootstrap.sh');
      expect(line).not.toContain('worktree-install.mjs');
    }
  });

  test('without node_modules: status 1, readable line on stderr, no stack trace', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'feiten-'));
    dirs.push(root);
    const kit = path.join(root, 'scripts/kit');
    mkdirSync(kit, { recursive: true });
    for (const name of readdirSync(path.join(REPO, 'scripts/kit')))
      if (/^(feiten|toolchain|gates|catalogus|woordtabel)\.mjs$|^catalogus-.*\.ts$/.test(name))
        copyFileSync(path.join(REPO, 'scripts/kit', name), path.join(kit, name));
    copyFileSync(path.join(REPO, 'mise.toml'), path.join(root, 'mise.toml'));

    const r = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], { cwd: root, encoding: 'utf8' });

    expect(r.status).toBe(1);
    expect(r.stderr).toContain('node_modules is missing');
    expect(r.stdout + r.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
    expect(r.stdout + r.stderr).not.toContain('    at ');
  });

  test.each([
    { name: 'empty directory node_modules', files: [] },
    { name: 'node_modules with only .modules.yaml, without typescript', files: ['.modules.yaml'] },
    { name: 'node_modules with typescript but without .modules.yaml', files: ['typescript/package.json'] },
  ])('incomplete install ($naam): status 1, readable line, no stack trace', ({ files }) => {
    const root = mkdtempSync(path.join(tmpdir(), 'feiten-'));
    dirs.push(root);
    const kit = path.join(root, 'scripts/kit');
    mkdirSync(kit, { recursive: true });
    for (const name of readdirSync(path.join(REPO, 'scripts/kit')))
      if (/^(feiten|toolchain|gates|catalogus|woordtabel)\.mjs$|^catalogus-.*\.ts$/.test(name))
        copyFileSync(path.join(REPO, 'scripts/kit', name), path.join(kit, name));
    copyFileSync(path.join(REPO, 'mise.toml'), path.join(root, 'mise.toml'));
    mkdirSync(path.join(root, 'node_modules'));
    for (const name of files) {
      const target = path.join(root, 'node_modules', name);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, '{}');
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
