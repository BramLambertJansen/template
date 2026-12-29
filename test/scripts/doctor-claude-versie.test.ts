import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

// Spec rolhek-dicht AC-3: the doctor (full and --machine) checks Claude Code 2.1.314 or newer (`onFailure` arrived in
// 2.1.295). Fixture and stubs are an own copy of test/scripts/doctor.test.ts, with a stub `claude` that answers
// `--version`. Without a stub there is no `claude` on the path (CI).
const ROOT = path.join(import.meta.dirname, '../..');
const dirs: string[] = [];
type Options = { stack?: boolean; claude?: string | null };

function stub(root: string, name: string, body: string) {
  const file = path.join(root, 'bin', name);
  writeFileSync(file, `#!/usr/bin/env bash\nprintf '%s\\n' '${name}' >> "$STUB_LOG"\n${body}\n`);
  chmodSync(file, 0o755);
}

function fixture(options: Options) {
  const root = mkdtempSync(path.join(tmpdir(), 'doctor-claude-'));
  dirs.push(root);
  for (const folder of ['bin', 'scripts', '.git/hooks']) mkdirSync(path.join(root, folder), { recursive: true });
  for (const file of ['mise.toml', 'package.json', 'scripts/doctor.sh', 'scripts/bootstrap.sh'])
    cpSync(path.join(ROOT, file), path.join(root, file));
  writeFileSync(path.join(root, '.git/hooks/pre-commit'), '#!/bin/sh\nlefthook run pre-commit\n');
  chmodSync(path.join(root, '.git/hooks/pre-commit'), 0o755);
  writeFileSync(path.join(root, 'log'), '');
  writeFileSync(path.join(root, 'os-release'), 'NAME="Ubuntu"\nID=ubuntu\nVERSION_ID="24.04"\n');
  stub(
    root,
    'mise',
    `
if [[ "\${1:-}" != exec || "\${4:-}" != --version && "\${4:-}" != version ]]; then exit 0; fi
tool="$3"
if [[ "$tool" == pnpm ]]; then sed -nE 's/.*"packageManager": "pnpm@([^"]+)".*/\\1/p' package.json
else
  version=$(sed -nE 's/^'"$tool"' = "([^"]+)"/\\1/p' mise.toml)
  [[ "$tool" == node ]] && printf v
  printf '%s\\n' "$version"
fi`,
  );
  stub(root, 'sysctl', '[[ "$*" == *max_user_watches* ]] && echo 524288 || echo 0');
  stub(root, 'timeout', '[[ "$STUB_STACK" == up ]]');
  for (const tool of ['bwrap', 'docker', 'git', 'gh', 'jq', 'socat']) stub(root, tool, 'true');
  const claude = options.claude ?? null;
  if (claude !== null) stub(root, 'claude', `[[ "\${1:-}" == --version ]] && printf '%s\\n' '${claude}'`);
  return root;
}

function run(args: string[], options: Options = {}) {
  const root = fixture(options);
  const result = spawnSync('bash', [path.join(root, 'scripts', 'doctor.sh'), ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      HOME: root,
      PATH: `${root}/bin:/usr/bin:/bin`,
      STUB_LOG: path.join(root, 'log'),
      STUB_STACK: options.stack === true ? 'up' : 'down',
      STUB_FAIL: '',
      DOCTOR_OS_RELEASE: path.join(root, 'os-release'),
    },
  });
  return {
    ...result,
    lines: result.stdout.split('\n'),
    calls: readFileSync(path.join(root, 'log'), 'utf8').split('\n'),
  };
}

afterEach(() => {
  for (const root of dirs.splice(0)) rmSync(root, { recursive: true, force: true });
});

// Full with a running stack and --machine otherwise pass everywhere, so that only the Claude check decides the exit
// code.
const MODI = [
  { mode: 'full', args: [], stack: true },
  { mode: '--machine', args: ['--machine'], stack: false },
];

describe('rolhek-dicht/AC-3: doctor checks the Claude Code version', () => {
  test.each(MODI)('rolhek-dicht/AC-3: $modus fails at 2.1.294 with the too-old message', ({ args, stack }) => {
    const result = run(args, { stack, claude: '2.1.294 (Claude Code)' });
    const i = result.lines.indexOf('✗ Claude Code 2.1.294 is too old: the minimum is 2.1.314');

    expect(i, result.stdout).toBeGreaterThanOrEqual(0);
    expect(result.lines[i + 1]).toBe('  → update Claude Code');
    expect(result.status).toBe(1);
    expect(result.calls).toContain('claude');
  });

  test.each(MODI.flatMap((mode) => ['2.1.40', '2.1.295', '2.1.313'].map((version) => ({ ...mode, version }))))(
    'rolhek-dicht/AC-3: $modus refuses $versie, below the minimum',
    ({ args, stack, version }) => {
      const result = run(args, { stack, claude: `${version} (Claude Code)` });
      const i = result.lines.indexOf(`✗ Claude Code ${version} is too old: the minimum is 2.1.314`);

      expect(i, result.stdout).toBeGreaterThanOrEqual(0);
      expect(result.lines[i + 1]).toBe('  → update Claude Code');
      expect(result.status).toBe(1);
    },
  );

  test.each(MODI)('rolhek-dicht/AC-3: $modus fails on unreadable output', ({ args, stack }) => {
    const result = run(args, { stack, claude: 'banana' });
    const i = result.lines.indexOf('✗ Claude Code version unreadable: the minimum is 2.1.314');

    expect(i, result.stdout).toBeGreaterThanOrEqual(0);
    expect(result.lines[i + 1]).toBe('  → update Claude Code');
    expect(result.status).toBe(1);
  });

  test.each(MODI.flatMap((mode) => ['2.1.314', '2.1.317', '2.1.1000'].map((version) => ({ ...mode, version }))))(
    'rolhek-dicht/AC-3: $modus passes at $versie with a ✓ line',
    ({ args, stack, version }) => {
      const result = run(args, { stack, claude: `${version} (Claude Code)` });

      expect(result.lines, result.stdout).toContain(`✓ Claude Code ${version}`);
      expect(result.lines.filter((line) => line.startsWith('✗'))).toStrictEqual([]);
      expect(result.status).toBe(0);
    },
  );

  test.each(MODI)('rolhek-dicht/AC-3: $modus without claude on the path skips the check', ({ args, stack }) => {
    const result = run(args, { stack, claude: null });

    expect(result.lines, result.stdout).toContain('· Claude Code not found: version check skipped');
    expect(result.lines.filter((line) => line.startsWith('✗') && line.includes('Claude'))).toStrictEqual([]);
    expect(result.status).toBe(0);
  });

  test('rolhek-dicht/AC-3: --quick does not call claude', () => {
    const result = run(['--quick'], { claude: '2.1.294 (Claude Code)' });

    expect(result.calls).not.toContain('claude');
    expect(result.stdout).not.toContain('Claude Code');
    expect(result.status).toBe(0);
  });

  // Loaded dynamically: that way the process tests above do not depend on the JS module.
  test('rolhek-dicht/AC-3: the minimum version in doctor.sh equals MIN_CLAUDE_VERSION', async () => {
    const { MIN_CLAUDE_VERSION } = await import('../../rails/hooks/lib/claude-versie.mjs');
    const doctor = readFileSync(path.join(ROOT, 'scripts/doctor.sh'), 'utf8');

    expect(MIN_CLAUDE_VERSION).toBe('2.1.314');
    // A whole line: a mention in a comment or a message is not the limit the script compares with.
    expect(doctor.split('\n')).toContain(`min_claude=${MIN_CLAUDE_VERSION}`);
  });
});
