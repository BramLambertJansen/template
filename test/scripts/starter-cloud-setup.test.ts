import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { plan } from '../../scripts/kit/starter-assemble.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// The cloud setup script of the starter, run in an app folder with stubs on PATH: `mise` and `curl` log their call, nothing
// installs and nothing goes over the network. The starter and rails/ exist only in the template.
const REPO = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(REPO, 'starter/scripts/cloud-setup.sh');
const SETUP_URL = 'https://github.com/BramLambertJansen/template/blob/main/scripts/cloud-omgeving.sh';
const TOOLS = ['node', 'pnpm', 'dbmate', 'betterleaks', 'osv-scanner'];
const INSTALL = 'mise exec -- pnpm install --frozen-lockfile --config.confirm-modules-purge=false';
const HOOKS = 'mise exec -- pnpm exec lefthook install';
const dirs: string[] = [];

// Without single quotes: the curl stub writes it out between single quotes. MISE_FAIL fails a call that holds that
// argument, MISE_INSTALL_FAIL the bare `mise install`, MISE_ONTBREEKT `mise where` of those tools.
const MISE = [
  'echo "mise $*" >> "$STUB_LOG"; [[ " $* " != *" ${MISE_FAIL:-__never__} "* ]] || exit 3',
  '[[ -z "${MISE_INSTALL_FAIL:-}" || "$*" != install ]] || exit 3',
  'case "$1" in',
  '  current) echo 9.9.9 ;;',
  '  where) [[ " ${MISE_ONTBREEKT:-} " != *" $2 "* ]] || exit 1 ;;',
  '  ls) echo -n "${MISE_STILL_MISSING:-}" ;;',
  'esac',
].join('\n');

function stub(dir: string, name: string, body: string) {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
}

/** A folder with the script as an app has it, run once; `metMise` puts mise on PATH, otherwise curl has to bring it. */
function run(extra: Record<string, string> = {}, { metMise = true } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'starter-cloud-setup-'));
  dirs.push(root);
  const [home, stubs, app] = ['home', 'stubs', 'app'].map((folder) => path.join(root, folder));
  if (home === undefined || stubs === undefined || app === undefined) throw new Error('no folders');
  for (const folder of [home, stubs, path.join(app, 'scripts')]) mkdirSync(folder, { recursive: true });
  cpSync(SCRIPT, path.join(app, 'scripts/cloud-setup.sh'));
  const log = path.join(root, 'log');
  writeFileSync(log, '');
  if (metMise) stub(stubs, 'mise', MISE);
  stub(
    stubs,
    'curl',
    [
      'echo "curl $*" >> "$STUB_LOG"',
      'url="${!#}"',
      'while [[ $# -gt 0 ]]; do [[ "$1" == -o ]] && { target="$2"; shift; }; shift; done',
      'case "$url" in',
      `  */jdx/mise/*) printf '%s\\n' '#!/usr/bin/env bash' '${MISE}' > "$target" ;;`,
      `  *) printf 'payload' > "$target" ;;`,
      'esac',
    ].join('\n'),
  );
  stub(stubs, 'apt-get', 'echo "apt-get $*" >> "$STUB_LOG"');
  stub(stubs, 'sudo', 'exec "$@"');
  stub(stubs, 'bwrap', 'true');
  stub(stubs, 'socat', 'true');
  const result = spawnSync('bash', [path.join(app, 'scripts/cloud-setup.sh')], {
    encoding: 'utf8',
    env: { HOME: home, TMPDIR: tmpdir(), PATH: `${stubs}:/usr/bin:/bin`, STUB_LOG: log, ...extra },
  });
  const calls = readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
  return { status: result.status, stderr: result.stderr, calls, home };
}

// Names with a slash that are no file of the repo: git refs and the GitHub action that pins the same mise.
const NOT_FILES = /^(origin|refs)\/|^jdx\/mise-action$/;

/** The repo paths a script names: URLs, shell variables and paths outside the repo are left out. */
function repoPaths(source: string): string[] {
  const text = source
    .split('\n')
    .slice(1)
    .join('\n')
    .replace(/https?:\/\/[^\s"')]+|claude\.ai\/code/g, ' ')
    .replace(/(?:~|\$\{?\w+\}?)\/[^\s"'):;]*/g, ' ')
    .replace(/\$\{[^}]*\}/g, ' ')
    .replace(/(?<![\w.])\.\//g, '')
    .replace(/(?<=[\s"'=(>])\/[\w./-]+/g, ' ');
  const found = text.match(
    /(?<![\w./-])\.?[\w-]+(?:\/[\w.-]+)+\/?|(?<![\w./-])[\w-]+\.(?:md|sh|mjs|json|ts|toml|ya?ml)\b/g,
  );
  const words = (found ?? []).map((word) => word.replace(/\.$/, ''));
  return [...new Set(words.filter((word) => !NOT_FILES.test(word)))];
}

/** The ADR, spec, lesson and pnpm script names in a text, full URLs left out; `own` are the pnpm scripts an app has. */
function kitNames(source: string, own: Set<string>): string[] {
  const text = source.replace(/https?:\/\/[^\s"')]+/g, ' ');
  const scripts = z.object({ scripts: z.record(z.string(), z.string()) });
  const template = scripts.parse(JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'))).scripts;
  const commands = [...text.matchAll(/pnpm (?:run )?([a-z][\w:-]*)/g)]
    .map((match) => match[1] ?? '')
    .filter((word) => (word in template || word.includes(':')) && !own.has(word));
  return [...(text.match(/\bADR\b|\bspecs?\b|\blessons?\b|#\d+/gi) ?? []), ...commands];
}

afterEach(() => {
  for (const root of dirs.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('the cloud setup script of the starter', () => {
  test('the starter holds an executable scripts/cloud-setup.sh with its own header, derived from the template script; every path in it exists in the assembled app and it names no ADR, spec, lesson or pnpm script that an app does not have (a full URL may)', () => {
    if (!inTemplate(REPO)) return;
    const source = readFileSync(SCRIPT, 'utf8');
    expect(statSync(SCRIPT).mode & 0o111).toBe(0o111);
    expect(source.split('\n').slice(0, 2)).toStrictEqual([
      '#!/usr/bin/env bash',
      '# Setup of this app in a cloud session of Claude Code: what scripts/bootstrap.sh does on your own computer, without',
    ]);
    const { overlay, classes } = plan(REPO);
    expect(overlay).toContainEqual({ from: 'starter/scripts/cloud-setup.sh', to: 'scripts/cloud-setup.sh' });

    expect(repoPaths("#!x\nimport('./scripts/kit/x.mjs'); see docs/y.md")).toStrictEqual([
      'scripts/kit/x.mjs',
      'docs/y.md',
    ]);
    const named = repoPaths(source);
    expect(named).toEqual(
      expect.arrayContaining(['scripts/cloud-setup.sh', 'scripts/bootstrap.sh', 'mise.toml', 'scripts/kit/kooi.mjs']),
    );
    const files = [...classes.keys()];
    const ships = (target: string) =>
      target.endsWith('/') ? files.some((file) => file.startsWith(target)) : files.includes(target);
    expect(named.filter((target) => !ships(target))).toStrictEqual([]);

    const manifest = z.object({ scripts: z.record(z.string(), z.string()) });
    const own = new Set(
      Object.keys(manifest.parse(JSON.parse(readFileSync(path.join(REPO, 'starter/package.json'), 'utf8'))).scripts),
    );
    expect(kitNames('ADR 0110, spec x, lesson #1558, pnpm ratchet, pnpm dev', own)).toStrictEqual([
      'ADR',
      'spec',
      'lesson',
      '#1558',
      'ratchet',
    ]);
    expect(kitNames(source, own)).toStrictEqual([]);
  });

  test('in an app without mise the script fetches the pinned mise from github.com, then runs mise trust, mise install, pnpm install --frozen-lockfile and lefthook install, in that order, and ends with exit 0', () => {
    if (!inTemplate(REPO)) return;
    const { status, calls, home } = run({}, { metMise: false });
    const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
    const pin = /^MISE_VERSION=(v[\d.]+)$/m.exec(readFileSync(path.join(REPO, 'scripts/cloud-setup.sh'), 'utf8'))?.[1];

    expect(pin).toBeDefined();
    expect(status).toBe(0);
    expect(calls).toStrictEqual([
      `curl -fsSL -o ${home}/.local/bin/mise https://github.com/jdx/mise/releases/download/${String(pin)}/mise-${String(pin)}-linux-${arch}`,
      'mise trust',
      'mise install',
      ...TOOLS.map((tool) => `mise where ${tool}`),
      'mise ls --missing',
      'mise which node',
      'mise which pnpm',
      'mise current node',
      INSTALL,
      HOOKS,
    ]);
  });

  test('in an app a tool that mise install could not fetch is filled in by the fallback, and the script goes on to pnpm install', () => {
    if (!inTemplate(REPO)) return;
    const { status, calls, home } = run({ MISE_INSTALL_FAIL: '1', MISE_ONTBREEKT: 'dbmate' });
    const link = `mise link --force dbmate@9.9.9 ${home}/.local/share/mise-terugval/dbmate-9.9.9`;

    expect(status).toBe(0);
    expect(calls).toContain(link);
    expect(calls.indexOf(INSTALL)).toBeGreaterThan(calls.indexOf(link));
    expect(calls.at(-1)).toBe(HOOKS);
  });

  test('in an app a tool that is still missing after the fallback stops the script before pnpm install, with the tool named', () => {
    if (!inTemplate(REPO)) return;
    const { status, stderr, calls } = run({ MISE_STILL_MISSING: 'newtool 1.0.0 (missing)' });

    expect(status).toBe(1);
    expect(stderr).toContain('newtool');
    expect(stderr).toContain('see the top of scripts/cloud-setup.sh');
    expect(calls.at(-1)).toBe('mise ls --missing');
  });

  test('in an app a failed pnpm install stops the script with its status and a neutral message that also names the network setting Trusted, and no lefthook install follows', () => {
    if (!inTemplate(REPO)) return;
    const { status, stderr, calls } = run({ MISE_FAIL: '--frozen-lockfile' });

    expect(status).toBe(3);
    expect(stderr).toContain('✗ pnpm install failed (exit 3): see the pnpm error above.');
    expect(stderr).toContain('Trusted');
    expect(stderr).not.toContain('probably no network');
    expect(calls.at(-1)).toBe(INSTALL);
  });

  test('the script itself and the README of the starter say how to set up a cloud session: network Trusted, a full URL to scripts/cloud-omgeving.sh of the template for the field Setup script; the README adds one repository per session and that pnpm dev does not run there', () => {
    if (!inTemplate(REPO)) return;
    const source = readFileSync(SCRIPT, 'utf8');
    const header = source.slice(0, source.indexOf('set -euo pipefail'));
    const readme = readFileSync(path.join(REPO, 'starter/README.md'), 'utf8');

    for (const text of [header, readme]) {
      expect(text).toMatch(/network access[^\n]*Trusted/i);
      expect(text).toContain(SETUP_URL);
      expect(text).toContain('Setup script');
    }
    expect(readme).toMatch(/one repository per session/i);
    expect(readme).toContain('`pnpm dev` does not run there');
  });
});
