import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// Spec cloud-zelfinstallatie, AC-1 through AC-5: the three routes to PATH in scripts/cloud-setup.sh, the final check
// and the non-fatal apt-get. Own setup next to test/scripts/cloud-setup.test.ts: PATH holds only stubs, a
// system node (v22.0.0) and links to the real utilities, so that no node or bwrap of the machine takes part.
// `mise which <tool>` gives MISE_WHICH_<TOOL>; that points to a node stub with the version of `mise current` (9.9.9).
const SCRIPT = path.join(import.meta.dirname, '../../scripts/cloud-setup.sh');
const dirs: string[] = [];

const MISE = [
  'echo "mise $*" >> "$STUB_LOG"',
  '[[ " $* " != *" ${MISE_FAIL:-__nooit__} "* ]] || exit 3',
  'case "$1" in',
  '  current) echo 9.9.9 ;;',
  '  which) [[ -z "${MISE_WHICH_FAIL:-}" ]] || exit 4; v="MISE_WHICH_${2^^}"; printf \'%s\\n\' "${!v:-}" ;;',
  'esac',
].join('\n');

type Arrangement = {
  root: string;
  home: string;
  stubs: string;
  system: string;
  bin: string;
  log: string;
  installs: string;
};

function stub(dir: string, name: string, body: string) {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
}

function arrangement({ withSandbox = true }: { withSandbox?: boolean } = {}): Arrangement {
  const root = mkdtempSync(path.join(tmpdir(), 'cloud-zelf-'));
  dirs.push(root);
  const o: Arrangement = {
    root,
    home: path.join(root, 'home'),
    stubs: path.join(root, 'stubs'),
    system: path.join(root, 'systeem'),
    bin: path.join(root, 'bin'),
    log: path.join(root, 'log'),
    installs: path.join(root, 'installs'),
  };
  mkdirSync(o.home);
  mkdirSync(o.bin);
  writeFileSync(o.log, '');
  stub(o.stubs, 'mise', MISE);
  stub(o.stubs, 'apt-get', 'echo "apt-get $*" >> "$STUB_LOG"; [[ "$1" != "${APT_FAIL:-}" ]] || exit 100');
  stub(o.stubs, 'sudo', 'exec "$@"');
  if (withSandbox) {
    stub(o.stubs, 'bwrap', 'true');
    stub(o.stubs, 'socat', 'true');
  }
  // The preinstalled Node of the VM (D7) and two installations of mise with the pinned version.
  stub(o.system, 'node', 'echo v22.0.0');
  for (const version of ['a', 'b']) {
    stub(path.join(o.installs, version), 'node', 'echo v9.9.9');
    stub(path.join(o.installs, version), 'pnpm', 'echo 9.9.9');
  }
  for (const tool of ['bash', 'uname', 'id', 'mkdir', 'grep', 'dirname', 'rm', 'ln', 'readlink', 'mktemp'])
    // From the system directories, not from the caller's PATH: an agent environment can put a wrapper first there
    // (such as an rm safeguard) that does not work outside that environment.
    symlinkSync(
      execFileSync('which', [tool], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } }).trim(),
      path.join(o.bin, tool),
    );
  return o;
}

// .bashrc as a link to a path in a directory that does not exist: not writable, not even as root (F3).
function bashrcUnwritable(o: Arrangement) {
  symlinkSync(path.join(o.root, 'does-not-exist', 'bashrc'), path.join(o.home, '.bashrc'));
}

type Run = { localBinFirst?: boolean; env?: Record<string, string> };

function run(o: Arrangement, { localBinFirst = true, env = {} }: Run = {}) {
  const base = `${o.stubs}:${o.system}:${o.bin}`;
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      HOME: o.home,
      TMPDIR: tmpdir(),
      PATH: localBinFirst ? `${path.join(o.home, '.local/bin')}:${base}` : base,
      STUB_LOG: o.log,
      MISE_WHICH_NODE: path.join(o.installs, 'a', 'node'),
      MISE_WHICH_PNPM: path.join(o.installs, 'a', 'pnpm'),
      ...env,
    },
  });
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`,
    calls: readFileSync(o.log, 'utf8').trim().split('\n').filter(Boolean),
  };
}

const integration = (o: Arrangement, tool: string) => path.join(o.home, '.local/bin', tool);
// pnpm-sandbox/AC-5: the installation runs through scripts/kit/pnpm-installeer.mjs (mode setup, cloud).
const AFTER_INSTALLING = [
  'mise exec -- node scripts/kit/pnpm-installeer.mjs --modus setup --cloud',
  'mise exec -- pnpm exec lefthook install',
];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('scripts/cloud-setup.sh: routes to PATH (spec cloud-zelfinstallatie)', () => {
  test('cloud-zelfinstallatie/AC-1: ~/.bashrc not writable and ~/.local/bin in front → exit 0 with the route that works', () => {
    const o = arrangement();
    bashrcUnwritable(o);

    const { status, output, calls } = run(o);

    expect(status, output).toBe(0);
    expect(output).toContain('! ~/.bashrc not writable; PATH goes through ~/.local/bin');
    expect(calls).toEqual(expect.arrayContaining(AFTER_INSTALLING));
  });

  test('cloud-zelfinstallatie/AC-1: without route 1 but with CLAUDE_ENV_FILE the line names CLAUDE_ENV_FILE', () => {
    const o = arrangement();
    bashrcUnwritable(o);

    const { status, output } = run(o, {
      localBinFirst: false,
      env: { CLAUDE_ENV_FILE: path.join(o.root, 'env') },
    });

    expect(status, output).toBe(0);
    expect(output).toContain('! ~/.bashrc not writable; PATH goes through CLAUDE_ENV_FILE');
  });

  test('cloud-zelfinstallatie/AC-2: links to exactly the path of mise which, not to a shim', () => {
    const o = arrangement();

    const { status, output } = run(o);

    expect(status, output).toBe(0);
    for (const tool of ['node', 'pnpm']) {
      expect(lstatSync(integration(o, tool)).isSymbolicLink()).toBe(true);
      expect(readlinkSync(integration(o, tool))).toBe(path.join(o.installs, 'a', tool));
      expect(readlinkSync(integration(o, tool))).not.toContain('mise/shims');
    }
  });

  test('cloud-zelfinstallatie/AC-2: a second run leaves the links alone; another path repoints them', () => {
    const o = arrangement();
    run(o);
    const before = lstatSync(integration(o, 'node')).ino;

    run(o);
    expect(lstatSync(integration(o, 'node')).ino).toBe(before);

    const { status } = run(o, {
      env: { MISE_WHICH_NODE: path.join(o.installs, 'b', 'node'), MISE_WHICH_PNPM: path.join(o.installs, 'b', 'pnpm') },
    });
    expect(status).toBe(0);
    expect(readlinkSync(integration(o, 'node'))).toBe(path.join(o.installs, 'b', 'node'));
    expect(readlinkSync(integration(o, 'pnpm'))).toBe(path.join(o.installs, 'b', 'pnpm'));
  });

  test('cloud-zelfinstallatie/AC-2: an existing regular file stays; the route counts as not written', () => {
    const o = arrangement();
    mkdirSync(path.join(o.home, '.local/bin'), { recursive: true });
    writeFileSync(integration(o, 'pnpm'), 'own file\n');

    const { status, output } = run(o);

    expect(readFileSync(integration(o, 'pnpm'), 'utf8')).toBe('own file\n');
    expect(output).toMatch(/^! .*~\/\.local\/bin\/pnpm/m);
    // Route 3 (~/.bashrc) is written, route 1 is not: exit 0 with the warning for hooks.
    expect(status, output).toBe(0);
    expect(output).toContain('! ~/.local/bin is not before the system node');
  });

  test('cloud-zelfinstallatie/AC-2: empty or failed mise which → no link, !-line, route not written', () => {
    for (const env of [{ MISE_WHICH_NODE: '' }, { MISE_WHICH_FAIL: '1' }]) {
      const o = arrangement();
      bashrcUnwritable(o);

      const { status, output } = run(o, { env });

      expect(existsSync(integration(o, 'node'))).toBe(false);
      expect(output).toMatch(/^! .*~\/\.local\/bin\/node/m);
      expect(status, output).toBe(1);
    }
  });

  test('cloud-zelfinstallatie/AC-3: CLAUDE_ENV_FILE gets exactly one PATH line, ~/.local/bin before the shims', () => {
    const o = arrangement();
    const envFile = path.join(o.root, 'env');
    writeFileSync(envFile, 'export OTHER=1\n');

    run(o, { env: { CLAUDE_ENV_FILE: envFile } });
    const { status } = run(o, { env: { CLAUDE_ENV_FILE: envFile } });

    expect(status).toBe(0);
    const lines = readFileSync(envFile, 'utf8').split('\n');
    expect(lines).toContain('export OTHER=1');
    const pathLines = lines.filter((line) => line.startsWith('export PATH='));
    expect(pathLines).toHaveLength(1);
    const [line = ''] = pathLines;
    expect(line.indexOf('$HOME/.local/bin')).toBeGreaterThan(-1);
    expect(line.indexOf('$HOME/.local/bin')).toBeLessThan(line.indexOf('mise/shims'));
    // ~/.bashrc gets the same line.
    expect(readFileSync(path.join(o.home, '.bashrc'), 'utf8').split('\n')).toContain(line);
  });

  test('cloud-zelfinstallatie/AC-3: without CLAUDE_ENV_FILE the script creates no environment file', () => {
    const o = arrangement();
    const before = readdirSync(o.root, { recursive: true }).map(String).sort();

    const { status } = run(o);

    // Something may be added only under home (links, ~/.bashrc) and in the log.
    const after = readdirSync(o.root, { recursive: true })
      .map(String)
      .filter((path) => !path.startsWith('home'))
      .sort();
    expect(status).toBe(0);
    expect(after).toStrictEqual(before.filter((path) => !path.startsWith('home')));
  });

  test('cloud-zelfinstallatie/AC-3: CLAUDE_ENV_FILE not writable → !-line, route 3 carries', () => {
    const o = arrangement();

    const { status, output } = run(o, {
      localBinFirst: false,
      env: { CLAUDE_ENV_FILE: path.join(o.root, 'does-not-exist', 'env') },
    });

    expect(output).toMatch(/^! CLAUDE_ENV_FILE .* not writable$/m);
    expect(status, output).toBe(0);
    expect(output).toContain('! ~/.local/bin is not before the system node');
  });

  test('cloud-zelfinstallatie/AC-4: no route at all → exit 1 after installing, with found and expected version', () => {
    const o = arrangement();
    bashrcUnwritable(o);

    const { status, output, calls } = run(o, { localBinFirst: false });

    expect(status).toBe(1);
    expect(output).toContain('✗ node on PATH is v22.0.0, expected 9.9.9');
    expect(output).toContain('docs/ENVIRONMENT.md, Problemen');
    expect(calls).toEqual(expect.arrayContaining(AFTER_INSTALLING));
  });

  test('cloud-zelfinstallatie/AC-4: without route 1 but with a writable ~/.bashrc → exit 0 with a warning for hooks', () => {
    const o = arrangement();

    const { status, output } = run(o, { localBinFirst: false });

    expect(status, output).toBe(0);
    expect(output).toContain('! ~/.local/bin is not before the system node: hooks and git hooks stay on v22.0.0');
  });

  test('cloud-zelfinstallatie/AC-5: apt-get update or install fails → !-line, the later steps run and determine the exit code', () => {
    for (const step of ['update', 'install']) {
      const o = arrangement({ withSandbox: false });

      const { status, output, calls } = run(o, { env: { APT_FAIL: step } });

      expect(output).toContain('! bubblewrap and socat not installed (apt-get exit 100); the cage cannot start');
      expect(calls).toEqual(expect.arrayContaining(AFTER_INSTALLING));
      expect(status, output).toBe(0);
    }

    const o = arrangement({ withSandbox: false });
    const { status } = run(o, { env: { APT_FAIL: 'update', MISE_FAIL: 'lefthook' } });
    expect(status).toBe(3);
  });
});
