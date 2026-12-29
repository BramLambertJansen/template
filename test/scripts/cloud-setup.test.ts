import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  statSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// scripts/cloud-setup.sh (README, Cloud): the setup script of a cloud environment, with mise and curl as stubs on PATH.
// The stubs write their call to a log; nothing really installs and nothing goes over the network.
// Fallback (docs/ENVIRONMENT.md): MISE_ONTBREEKT names tools for which `mise where` fails, MISE_BLIJFT_ONTBREKEN is the
// output of `mise ls --missing`; `mise current` gives 9.9.9 for every tool.
const SCRIPT = path.join(import.meta.dirname, '../../scripts/cloud-setup.sh');
const dirs: string[] = [];

type Opstelling = { home: string; stubs: string; log: string; systeem: boolean };

function stub(dir: string, name: string, body: string) {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
}

// mise stub: logs the arguments; fails when MISE_FAIL occurs in the arguments or with MISE_INSTALL_FAIL on
// `mise install`. Without single quotes: the
// curl stub writes it out between single quotes.
const MISE = [
  'echo "mise $*" >> "$STUB_LOG"; [[ " $* " != *" $MISE_FAIL "* ]] || exit 3',
  // Only the bare `mise install`, not pnpm install or lefthook install.
  '[[ -z "${MISE_INSTALL_FAIL:-}" || "$*" != install ]] || exit 3',
  'case "$1" in',
  '  current) echo 9.9.9 ;;',
  '  where) [[ " ${MISE_ONTBREEKT:-} " != *" $2 "* ]] || exit 1 ;;',
  '  ls) echo -n "${MISE_BLIJFT_ONTBREKEN:-}" ;;',
  'esac',
].join('\n');

// Content of every stub download that is not mise or a checksum file, and the hash the checksum file names for it.
const PAYLOAD = 'payload';
const PAYLOAD_SHA = createHash('sha256').update(PAYLOAD).digest('hex');

// Options: metMise (mise already present) and metSandbox (bwrap and socat already present); without sandbox they need
// not exist on PATH.
function opstelling({ metMise, metSandbox = true }: { metMise: boolean; metSandbox?: boolean }): Opstelling {
  const root = mkdtempSync(path.join(tmpdir(), 'cloud-setup-'));
  dirs.push(root);
  const home = path.join(root, 'home');
  const stubs = path.join(root, 'stubs');
  const log = path.join(root, 'log');
  mkdirSync(home);
  mkdirSync(stubs);
  writeFileSync(log, '');
  if (metMise) stub(stubs, 'mise', MISE);
  // curl stub: for the mise release a mise stub, as the real one gives the release binary; for a checksum file a line
  // with CURL_HASH (by default the hash of PAYLOAD) and the name of the previous download; otherwise PAYLOAD.
  stub(
    stubs,
    'curl',
    [
      'echo "curl $*" >> "$STUB_LOG"',
      '[[ -z "${CURL_FAIL:-}" ]] || exit 22',
      'url="${!#}"',
      'while [[ $# -gt 0 ]]; do [[ "$1" == -o ]] && { doel="$2"; shift; }; shift; done',
      'case "$url" in',
      `  */jdx/mise/*) printf '%s\\n' '#!/usr/bin/env bash' '${MISE}' > "$doel" ;;`,
      `  *SHASUMS256.txt | *checksums.txt | *_SHA256SUMS) printf '%s  %s\\n' "$CURL_HASH" "$(cat "$STUB_LOG.asset")" > "$doel" ;;`,
      `  *) printf '${PAYLOAD}' > "$doel"; echo -n "\${url##*/}" > "$STUB_LOG.asset" ;;`,
      'esac',
    ].join('\n'),
  );
  stub(stubs, 'tar', 'echo "tar $*" >> "$STUB_LOG"');
  stub(stubs, 'apt-get', 'echo "apt-get $*" >> "$STUB_LOG"');
  stub(stubs, 'sudo', 'exec "$@"');
  if (metSandbox) {
    stub(stubs, 'bwrap', 'true');
    stub(stubs, 'socat', 'true');
    return { home, stubs, log, systeem: true };
  }
  // Without sandbox packages: PATH gets only symlinks to the tools the script uses, not /usr/bin itself.
  const bin = path.join(root, 'bin');
  mkdirSync(bin);
  for (const tool of ['bash', 'uname', 'mkdir', 'chmod', 'grep', 'touch', 'dirname', 'id', 'rm', 'mktemp'])
    // From the system directories, not from the caller's PATH: an agent environment can put a wrapper first there
    // (such as an rm safeguard) that does not work outside that environment.
    symlinkSync(
      execFileSync('which', [tool], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } }).trim(),
      path.join(bin, tool),
    );
  return { home, stubs, log, systeem: false };
}

function run({ home, stubs, log, systeem }: Opstelling, extra: Record<string, string> = {}) {
  const basis = systeem ? '/usr/bin:/bin' : path.join(path.dirname(stubs), 'bin');
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      HOME: home,
      // Pass TMPDIR along: without it mktemp writes in /tmp,
      // which is not writable everywhere (tests-naar-vermogen AC-4).
      TMPDIR: tmpdir(),
      PATH: `${stubs}:${basis}`,
      STUB_LOG: log,
      MISE_FAIL: '__nooit__',
      CURL_HASH: PAYLOAD_SHA,
      ...extra,
    },
  });
  return { status: result.status, aanroepen: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) };
}

// Like run, with stderr as well, for the messages on a failed step.
function runMetStderr({ home, stubs, log }: Opstelling, extra: Record<string, string>) {
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      HOME: home,
      TMPDIR: tmpdir(),
      PATH: `${stubs}:/usr/bin:/bin`,
      STUB_LOG: log,
      MISE_FAIL: '__nooit__',
      CURL_HASH: PAYLOAD_SHA,
      ...extra,
    },
  });
  return {
    status: result.status,
    stderr: result.stderr,
    aanroepen: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean),
  };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const TOOLS = ['node', 'pnpm', 'dbmate', 'betterleaks', 'osv-scanner'];
const NA_INSTALL: unknown[] = [
  ...TOOLS.map((tool) => `mise where ${tool}`),
  'mise ls --missing',
  // Route 1 to PATH and the pin for the final check (spec cloud-zelfinstallatie); this stub gives no path for which.
  'mise which node',
  'mise which pnpm',
  'mise current node',
  // pnpm-sandbox/AC-5: the installation runs through the module, without `netwerk` around it (the module reports
  // itself).
  'mise exec -- node scripts/kit/pnpm-installeer.mjs --modus setup --cloud',
  'mise exec -- pnpm exec lefthook install',
  // Evidence at the end: the precheck of scripts/kit/toolchain.mjs.
  expect.stringMatching(/^mise exec -- node --input-type=module -e .*scripts\/kit\/toolchain\.mjs/),
];
const STAPPEN: unknown[] = ['mise trust', 'mise install', ...NA_INSTALL];
const arch = process.arch === 'arm64' ? 'arm64' : 'x64';

describe('scripts/cloud-setup.sh', () => {
  test('with mise and sandbox packages: trust, install, pnpm-installeer (mode setup, cloud) and lefthook install, in that order; no curl', () => {
    const omgeving = opstelling({ metMise: true });

    expect(run(omgeving)).toStrictEqual({ status: 0, aanroepen: STAPPEN });
  });

  test('without mise: fetches the pinned release from github.com (not mise.run) and then continues', () => {
    const omgeving = opstelling({ metMise: false });

    const { status, aanroepen } = run(omgeving);

    expect(status).toBe(0);
    expect(aanroepen).toStrictEqual([
      // Same version as jdx/mise-action in .github/workflows/ci.yml; mise.run is not on the allowlist of the cloud.
      `curl -fsSL -o ${omgeving.home}/.local/bin/mise https://github.com/jdx/mise/releases/download/v2026.9.18/mise-v2026.9.18-linux-${arch}`,
      ...STAPPEN,
    ]);
    expect(existsSync(path.join(omgeving.home, '.local/bin/mise'))).toBe(true);
  });

  test('idempotent: running twice puts the PATH line in ~/.bashrc once and installs mise once', () => {
    const omgeving = opstelling({ metMise: false });

    run(omgeving);
    const tweede = run(omgeving);

    const bashrc = readFileSync(path.join(omgeving.home, '.bashrc'), 'utf8');
    expect(bashrc.match(/mise\/shims/g)).toHaveLength(1);
    expect(tweede.status).toBe(0);
    expect(tweede.aanroepen.filter((regel) => regel.startsWith('curl'))).toHaveLength(1);
  });

  test('without bubblewrap and socat: apt-get update and install before the rest; with both present no apt-get', () => {
    const omgeving = opstelling({ metMise: true, metSandbox: false });
    const { status, aanroepen } = run(omgeving);

    expect(status).toBe(0);
    expect(aanroepen).toStrictEqual(['apt-get update', 'apt-get install -y bubblewrap socat', ...STAPPEN]);
  });

  test('a failing step stops the script with an error', () => {
    const omgeving = opstelling({ metMise: true });

    const { status, aanroepen } = run(omgeving, { MISE_FAIL: 'lefthook' });

    expect(status).not.toBe(0);
    expect(aanroepen).toStrictEqual(STAPPEN.slice(0, -1));
  });

  test('failed mise install with all tools present anyway: notice, no fallback, continues as normal', () => {
    const omgeving = opstelling({ metMise: true });

    const { status, stderr, aanroepen } = runMetStderr(omgeving, { MISE_INSTALL_FAIL: '1' });

    expect(status).toBe(0);
    expect(stderr).toContain('fallback');
    expect(aanroepen).toStrictEqual(STAPPEN);
  });

  test('fallback: missing tools at exactly the version from mise.toml, with checksum, then mise link', () => {
    const omgeving = opstelling({ metMise: true });
    const doel = (tool: string) => `${omgeving.home}/.local/share/mise-terugval/${tool}-9.9.9`;
    const link = (tool: string) => `mise link --force ${tool}@9.9.9 ${doel(tool)}`;
    const npm = (tool: string) =>
      `mise exec node -- npm install --global --prefix ${doel(tool)} --no-fund --no-audit ${tool}@9.9.9`;
    const curl = (url: string): unknown =>
      expect.stringMatching(new RegExp(`^curl -fsSL -o \\S+ ${url.replaceAll('.', '\\.')}$`));
    const node = 'https://nodejs.org/dist/v9.9.9';
    const bl = 'https://github.com/betterleaks/betterleaks/releases/download/v9.9.9';
    const osv = 'https://github.com/google/osv-scanner/releases/download/v9.9.9';

    const { status, aanroepen } = run(omgeving, { MISE_INSTALL_FAIL: '1', MISE_ONTBREEKT: TOOLS.join(' ') });

    expect(status).toBe(0);
    expect(aanroepen).toStrictEqual([
      'mise trust',
      'mise install',
      'mise where node',
      'mise current node',
      curl(`${node}/node-v9.9.9-linux-${arch}.tar.gz`),
      curl(`${node}/SHASUMS256.txt`),
      expect.stringMatching(new RegExp(`^tar -xzf \\S+ -C ${doel('node')} --strip-components=1$`)),
      link('node'),
      'mise where pnpm',
      'mise current pnpm',
      npm('pnpm'),
      link('pnpm'),
      'mise where dbmate',
      'mise current dbmate',
      npm('dbmate'),
      link('dbmate'),
      'mise where betterleaks',
      'mise current betterleaks',
      curl(`${bl}/betterleaks_9.9.9_linux_${arch}.tar.gz`),
      curl(`${bl}/checksums.txt`),
      expect.stringMatching(new RegExp(`^tar -xzf \\S+ -C ${doel('betterleaks')} betterleaks$`)),
      link('betterleaks'),
      'mise where osv-scanner',
      'mise current osv-scanner',
      curl(`${osv}/osv-scanner_linux_${arch === 'x64' ? 'amd64' : 'arm64'}`),
      curl(`${osv}/osv-scanner_SHA256SUMS`),
      link('osv-scanner'),
      ...NA_INSTALL.slice(TOOLS.length),
    ]);
    expect(statSync(path.join(doel('osv-scanner'), 'osv-scanner')).mode & 0o111).not.toBe(0);
  });

  test('fallback: checksum does not match → status ≠ 0, notice, no mise link and no pnpm install', () => {
    const omgeving = opstelling({ metMise: true });

    const { status, stderr, aanroepen } = runMetStderr(omgeving, {
      MISE_ONTBREEKT: 'betterleaks',
      CURL_HASH: '0'.repeat(64),
    });

    expect(status).not.toBe(0);
    expect(stderr).toContain('checksum of betterleaks_9.9.9');
    expect(
      aanroepen.filter((regel) => regel.startsWith('mise link') || regel.includes('pnpm-installeer')),
    ).toStrictEqual([]);
  });

  test('fallback: download fails → status ≠ 0 and notice with Trusted and docs/ENVIRONMENT.md', () => {
    const omgeving = opstelling({ metMise: true });

    const { status, stderr } = runMetStderr(omgeving, { MISE_ONTBREEKT: 'node', CURL_FAIL: '1' });

    expect(status).not.toBe(0);
    expect(stderr).toContain('Trusted');
    expect(stderr).toContain('docs/ENVIRONMENT.md');
  });

  test('a tool from mise.toml still missing after the fallback: status ≠ 0, tool named, no pnpm install', () => {
    const omgeving = opstelling({ metMise: true });

    const { status, stderr, aanroepen } = runMetStderr(omgeving, {
      MISE_BLIJFT_ONTBREKEN: 'nieuwtool 1.0.0 (missing)',
    });

    expect(status).not.toBe(0);
    expect(stderr).toContain('nieuwtool');
    expect(aanroepen.filter((regel) => regel.includes('pnpm-installeer'))).toStrictEqual([]);
  });

  test('failed curl of mise: status ≠ 0, notice with Trusted and docs/ENVIRONMENT.md, then no mise call', () => {
    const omgeving = opstelling({ metMise: false });

    const { status, stderr, aanroepen } = runMetStderr(omgeving, { CURL_FAIL: '1' });

    expect(status).not.toBe(0);
    expect(stderr).toContain('Trusted');
    expect(stderr).toContain('docs/ENVIRONMENT.md');
    expect(aanroepen.filter((regel) => regel.startsWith('mise'))).toStrictEqual([]);
  });

  // pnpm-sandbox/AC-5: the message (network or not, with or without Trusted) comes from scripts/kit/pnpm-installeer.mjs
  // and is tested in test/scripts/pnpm-installeer.test.ts (AC-6); the script itself passes on the status of the module,
  // without a message of its own.
  test('failed pnpm-installeer: status of the module passed on, no lefthook after it and no network notice of its own', () => {
    const omgeving = opstelling({ metMise: true });

    const { status, stderr, aanroepen } = runMetStderr(omgeving, { MISE_FAIL: '--modus' });

    expect(status).toBe(3);
    expect(aanroepen.filter((regel) => regel.includes('lefthook'))).toStrictEqual([]);
    expectAbsent(stderr, /probably no network|Trusted/, {
      recognizes: ['✗ pnpm install failed (exit 1): probably no network', 'is the network access set to Trusted'],
      allows: ['✗ pnpm install failed (exit 1): see the pnpm error above'],
    });
  });

  test('contains no secrets or tokens and runs no doctor or docker', () => {
    const bron = readFileSync(SCRIPT, 'utf8');

    expectAbsent(bron, /token|secret|GH_|GITHUB_|docker|doctor\.sh/i, {
      recognizes: [
        'local token pad bron',
        'AUTH_SECRET="$secret"',
        '${GH_TOKEN+GH_TOKEN}',
        'GH_CONFIG_DIR',
        '${GITHUB_TOKEN+GITHUB_TOKEN}',
        '${GITHUB_ACTIONS:-}',
        'docker info',
        'scripts/doctor.sh --machine',
      ],
    });
  });
});
