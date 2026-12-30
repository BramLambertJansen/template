import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Spec cloud-zelfinstallatie, AC-6: scripts/cloud-environment.sh is the text for the field "Setup script" of a cloud
// environment. It runs in the directory above the clone(s) (F1) and looks there for scripts/cloud-setup.sh. The
// scripts found are stubs here that log their name and exit with SETUP_EXIT_<name>.
const SCRIPT = path.join(import.meta.dirname, '../../scripts/cloud-environment.sh');
const dirs: string[] = [];

function map(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'cloud-omgeving-'));
  dirs.push(root);
  return root;
}

function setupScript(dir: string, name: string) {
  const scripts = path.join(dir, 'scripts');
  mkdirSync(scripts, { recursive: true });
  const file = path.join(scripts, 'cloud-setup.sh');
  writeFileSync(file, `#!/usr/bin/env bash\necho "setup ${name}"\nexit "\${SETUP_EXIT_${name}:-0}"\n`);
  chmodSync(file, 0o755);
}

// With sh, not bash: which shell the field uses has not been measured; the file must work in both.
function run(cwd: string, env: Record<string, string> = {}) {
  const result = spawnSync('sh', [SCRIPT], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('scripts/cloud-environment.sh (spec cloud-zelfinstallatie)', () => {
  test('cloud-zelfinstallatie/AC-6: runs every <name>/scripts/cloud-setup.sh, sorted with LC_ALL=C, preceded by → <path>', () => {
    const root = map();
    // LC_ALL=C: uppercase letters before lowercase letters.
    setupScript(path.join(root, 'b'), 'b');
    setupScript(path.join(root, 'A'), 'A');
    // Does not count: in node_modules and deeper than <name>/scripts/.
    setupScript(path.join(root, 'node_modules'), 'nm');
    setupScript(path.join(root, 'b', 'node_modules', 'x'), 'nmdiep');
    setupScript(path.join(root, 'b', 'sub'), 'diep');

    const { status, stdout } = run(root);

    expect(status).toBe(0);
    expect(stdout.trim().split('\n')).toStrictEqual([
      `→ ${root}/A/scripts/cloud-setup.sh`,
      'setup A',
      `→ ${root}/b/scripts/cloud-setup.sh`,
      'setup b',
    ]);
  });

  test('cloud-zelfinstallatie/AC-6: exit code of the first script that fails; the rest still runs', () => {
    const root = map();
    for (const name of ['a', 'b', 'c']) setupScript(path.join(root, name), name);

    const { status, stdout } = run(root, { SETUP_EXIT_b: '5', SETUP_EXIT_c: '7' });

    expect(status).toBe(5);
    expect(stdout).toContain('setup c');
  });

  test('cloud-zelfinstallatie/AC-6: in the root of a repo it runs the ./scripts/cloud-setup.sh of that repo', () => {
    const root = map();
    setupScript(root, 'repo');

    const { status, stdout } = run(root);

    expect(status).toBe(0);
    expect(stdout.trim().split('\n')).toStrictEqual([`→ ${root}/scripts/cloud-setup.sh`, 'setup repo']);
  });

  test('cloud-zelfinstallatie/AC-6: nothing found → exit 1 with the directory', () => {
    const root = map();
    setupScript(path.join(root, 'node_modules'), 'nm');

    const { status, stderr } = run(root);

    expect(status).toBe(1);
    expect(stderr).toContain(`✗ scripts/cloud-setup.sh not found under ${root}`);
  });

  test('cloud-zelfinstallatie/AC-6: no repo name in the file and smaller than 64 KB (field "Setup script")', () => {
    const source = readFileSync(SCRIPT, 'utf8');

    expect(statSync(SCRIPT).size).toBeLessThan(64 * 1024);
    // A fixed repo or owner would bind the file to one repo; the directory comes only from $PWD.
    expectAbsent(source, /template|BramLambertJansen|github\.com\/|\/home\/|\/root\//i, {
      recognizes: ['template', 'Template', 'BramLambertJansen/template', 'https://github.com/x', '/home/u', '/root/x'],
      allows: ['scripts/cloud-setup.sh', '$PWD', 'node_modules'],
    });
  });
});
