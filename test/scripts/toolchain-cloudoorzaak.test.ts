import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { toolchainProblem, toolchainProblemIn } from '../../scripts/kit/toolchain.mjs';

// Spec cloud-toolchain-zelfherstel, AC-11. Expected (still to be built): `toolchainProbleem(feiten)` gets the optional
// fact `cloud: boolean` (default false) and `toolchainProbleemIn(root, { pnpmTimeoutMs?, cloud? })` the option `cloud`.
// `scripts/kit/feiten.mjs` passes `cloud: true` only when `CLAUDE_CODE_REMOTE=true`.
const REPO = path.join(import.meta.dirname, '../..');
const MISE = '[tools]\nnode = "26.11.1"\npnpm = "11"\n';
// Lesson #1087: the tail also names the route for a pin bump on the branch itself (`mise exec --`).
const CLOUD_TAIL =
  '→ in the cloud probably an environment cache from before a pin bump: start a new session (the startup hook repairs it), or the owner changes the field "Setup script"; if this branch itself brings the higher pin (pin bump), a new session does not help: run `mise exec -- <commando>` (the pre-push does that itself), see docs/ENVIRONMENT.md';
const NODE_REASON = 'Node v22.22.0, expected 26.11.1 or newer within the same major (mise.toml)';
const MODULES_REASON = 'node_modules is missing or incomplete';
const OLD = (...reasons: string[]) =>
  `✗ toolchain missing: ${reasons.map((reason) => `${reason} → run \`scripts/bootstrap.sh\``).join('; ')}, in the cloud \`bash scripts/cloud-setup.sh\`, see docs/ENVIRONMENT.md`;
const dirs: string[] = [];

afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tmp(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

const facts = (node: string, nodeModules: boolean, cloud?: boolean) => ({
  node,
  miseToml: MISE,
  nodeModules,
  ...(cloud === undefined ? {} : { cloud }),
});

/** A project dir with pin pnpm@11.28.2, a pnpm stub that returns `versie` and (optionally) node_modules markers. */
function projectDir(pnpmVersion: string, withModules: boolean): string {
  const root = tmp('cloudoorzaak-');
  mkdirSync(path.join(root, '.git'));
  mkdirSync(path.join(root, 'bin'));
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@11.28.2' }));
  writeFileSync(path.join(root, 'mise.toml'), `[tools]\nnode = "${process.version.replace(/^v/, '')}"\n`);
  writeFileSync(path.join(root, 'bin/pnpm'), `#!/bin/sh\nprintf '%s\\n' '${pnpmVersion}'\n`);
  chmodSync(path.join(root, 'bin/pnpm'), 0o755);
  if (withModules) {
    mkdirSync(path.join(root, 'node_modules/typescript'), { recursive: true });
    writeFileSync(path.join(root, 'node_modules/.modules.yaml'), '{}');
    writeFileSync(path.join(root, 'node_modules/typescript/package.json'), '{}');
  }
  vi.stubEnv('PATH', path.join(root, 'bin'));
  return root;
}

describe('cloud-toolchain-zelfherstel/AC-11 toolchainProbleem', () => {
  test.each([
    { name: 'different Node', node: 'v22.22.0', nm: true, text: OLD(NODE_REASON) },
    { name: 'only node_modules gone', node: 'v26.11.1', nm: false, text: OLD(MODULES_REASON) },
    { name: 'both', node: 'v22.22.0', nm: false, text: OLD(NODE_REASON, MODULES_REASON) },
  ])('cloud-toolchain-zelfherstel/AC-11 without (or with cloud: false) the text from before the spec: $naam', (g) => {
    expect(toolchainProblem(facts(g.node, g.nm))).toBe(g.text);
    expect(toolchainProblem(facts(g.node, g.nm, false))).toBe(g.text);
  });

  test('cloud-toolchain-zelfherstel/AC-11 cloud: true with a different Node ends on the cloud cause, without another repair route', () => {
    const line = toolchainProblem(facts('v22.22.0', true, true));

    expect(line).toBe(`✗ toolchain missing: ${NODE_REASON} ${CLOUD_TAIL}`);
    expect(line).not.toContain('scripts/bootstrap.sh');
    expect(line).not.toContain('bash scripts/cloud-setup.sh');
  });

  test('cloud-toolchain-zelfherstel/AC-11 cloud: true with Node and node_modules: both reasons, one repair route', () => {
    const line = toolchainProblem(facts('v22.22.0', false, true)) ?? '';

    expect(line).toBe(`✗ toolchain missing: ${NODE_REASON}; ${MODULES_REASON} ${CLOUD_TAIL}`);
    expect(line.split('→')).toHaveLength(2);
  });

  test('cloud-toolchain-zelfherstel/AC-11 cloud: true and only node_modules is missing: equal to the text without cloud', () => {
    expect(toolchainProblem(facts('v26.11.1', false, true))).toBe(toolchainProblem(facts('v26.11.1', false)));
    expect(toolchainProblem(facts('v26.11.1', false, true))).toBe(OLD(MODULES_REASON));
  });
});

describe('lesson #1087: cloud message names the route for a pin bump on the branch', () => {
  test.each([
    { name: 'Node', line: () => toolchainProblem(facts('v26.11.0', true, true)) },
    {
      name: 'pnpm',
      line: () => toolchainProblemIn(projectDir('11.28.1', true), { cloud: true, pnpmTimeoutMs: 20_000 }),
    },
  ])('lesson #1087 a too old $naam in the cloud names mise exec next to the new session', ({ line }) => {
    const text = line() ?? '';

    expect(text).toContain('pin bump), a new session does not help: run `mise exec -- <commando>`');
    expect(text).toContain('start a new session');
  });

  test('lesson #1087 outside the cloud no mise exec route', () => {
    expect(toolchainProblem(facts('v26.11.0', true))).not.toContain('mise exec');
  });
});

describe('cloud-toolchain-zelfherstel/AC-11 toolchainProbleemIn', () => {
  test('cloud-toolchain-zelfherstel/AC-11 different pnpm with cloud: true: cause of the cache and no other route', () => {
    const root = projectDir('11.28.5', true);
    const options = { cloud: true, pnpmTimeoutMs: 20_000 };

    const line = toolchainProblemIn(root, options);

    expect(line).toBe(`✗ toolchain missing: pnpm 11.28.5, expected exactly 11.28.2 (packageManager) ${CLOUD_TAIL}`);
  });

  test('cloud-toolchain-zelfherstel/AC-11 without the option the old repair route stays', () => {
    const root = projectDir('11.28.5', true);

    const line = toolchainProblemIn(root);

    expect(line).toContain('scripts/bootstrap.sh');
    expect(line).toContain('bash scripts/cloud-setup.sh');
    expect(line).not.toContain('pin bump');
  });

  test('cloud-toolchain-zelfherstel/AC-11 cloud: true and only node_modules is missing: equal to the text without cloud', () => {
    const root = projectDir('11.28.2', false);
    const options = { cloud: true, pnpmTimeoutMs: 20_000 };

    expect(toolchainProblemIn(root, options)).toBe(toolchainProblemIn(root));
  });
});

describe('cloud-toolchain-zelfherstel/AC-11 feiten.mjs passes cloud from CLAUDE_CODE_REMOTE', () => {
  /** The ✗ line feiten.mjs gives in a dir with Node pin 99.0.0, `remote` as CLAUDE_CODE_REMOTE (undefined: unset). */
  function factsLine(remote: string | undefined): string {
    const root = tmp('feiten-cloud-');
    const kit = path.join(root, 'scripts/kit');
    mkdirSync(kit, { recursive: true });
    for (const name of readdirSync(path.join(REPO, 'scripts/kit')))
      if (/^(feiten|toolchain|gates|catalogus|woordtabel)\.mjs$|^catalogus-.*\.ts$/.test(name))
        copyFileSync(path.join(REPO, 'scripts/kit', name), path.join(kit, name));
    writeFileSync(path.join(root, 'mise.toml'), '[tools]\nnode = "99.0.0"\n');
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@11.28.2' }));
    mkdirSync(path.join(root, 'bin'));
    writeFileSync(path.join(root, 'bin/pnpm'), "#!/bin/sh\nprintf '%s\\n' '11.28.2'\n");
    chmodSync(path.join(root, 'bin/pnpm'), 0o755);
    mkdirSync(path.join(root, 'node_modules/typescript'), { recursive: true });
    writeFileSync(path.join(root, 'node_modules/.modules.yaml'), '{}');
    writeFileSync(path.join(root, 'node_modules/typescript/package.json'), '{}');
    const env: Record<string, string | undefined> = {
      ...process.env,
      PATH: [path.join(root, 'bin'), process.env['PATH'] ?? ''].join(path.delimiter),
    };
    if (remote === undefined) delete env['CLAUDE_CODE_REMOTE'];
    else env['CLAUDE_CODE_REMOTE'] = remote;
    const r = spawnSync('node', ['scripts/kit/feiten.mjs', 'specs'], { cwd: root, encoding: 'utf8', env });
    return r.stderr.split('\n').find((l) => l.startsWith('✗ toolchain')) ?? '';
  }

  test('cloud-toolchain-zelfherstel/AC-11 CLAUDE_CODE_REMOTE=true: the cloud cause', () => {
    const line = factsLine('true');

    expect(line).toContain('Node ');
    expect(line.endsWith(CLOUD_TAIL)).toBe(true);
    expect(line).not.toContain('bash scripts/cloud-setup.sh');
  });

  test.each([undefined, 'false', '', '1'])(
    'cloud-toolchain-zelfherstel/AC-11 CLAUDE_CODE_REMOTE=%s: the old text',
    (remote) => {
      const line = factsLine(remote);

      expect(line).toContain('bash scripts/cloud-setup.sh');
      expect(line).not.toContain('pin bump');
    },
  );
});
