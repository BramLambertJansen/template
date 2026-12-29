import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { PLUS_TEN, ROOT, envLocalFor, git, cleanUp, temporary, findCommand } from './nieuwe-app-kit.ts';

// Tests for the result file of scripts/doctor.sh (spec nieuwe-app-script, AC-13), written before the build. Addition
// to test/scripts/doctor.test.ts (everything there stays unchanged); the same fake commands, but the fixture is a real
// git repo so that `head` can be a sha. The abort before the count comes from a sysctl stub that gives a nonsense
// value: `((watches
// >= 524288))` with `set -u` then stops the script in the middle of the checks, outside any ok/fail.
afterEach(cleanUp);

const Result = z.object({
  schema: z.literal(1),
  tijd: z.string(),
  head: z.string().nullable(),
  uitslag: z.enum(['ok', 'fout']),
  stappen: z.array(z.unknown()),
});

function stub(root: string, name: string, body: string): void {
  const file = path.join(root, 'bin', name);
  writeFileSync(file, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(file, 0o755);
}

function fixture(): string {
  const root = temporary('doctor-resultaat-');
  for (const map of ['bin', 'scripts', '.template']) mkdirSync(path.join(root, map), { recursive: true });
  for (const file of ['mise.toml', 'package.json', 'scripts/doctor.sh'])
    cpSync(path.join(ROOT, file), path.join(root, file));
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'fixture');
  writeFileSync(path.join(root, '.git/hooks/pre-commit'), '#!/bin/sh\nlefthook run pre-commit\n');
  chmodSync(path.join(root, '.git/hooks/pre-commit'), 0o755);
  writeFileSync(path.join(root, 'os-release'), 'ID=ubuntu\nVERSION_ID="24.04"\n');
  symlinkSync(findCommand('git'), path.join(root, 'bin/git'));
  stub(
    root,
    'mise',
    `if [[ "\${1:-}" != exec || "\${4:-}" != --version && "\${4:-}" != version ]]; then exit 0; fi
tool="$3"
if [[ "$tool" == pnpm ]]; then sed -nE 's/.*"packageManager": "pnpm@([^"]+)".*/\\1/p' package.json
else
  version=$(sed -nE 's/^'"$tool"' = "([^"]+)"/\\1/p' mise.toml)
  [[ "$tool" == node ]] && printf v
  printf '%s\\n' "$version"
fi`,
  );
  stub(root, 'sysctl', '[[ "$*" == *max_user_watches* ]] && echo "${STUB_WATCHES:-524288}" || echo 0');
  stub(root, 'timeout', '[[ "$STUB_STACK" == up ]]');
  for (const tool of ['bwrap', 'docker', 'gh', 'jq', 'socat']) stub(root, tool, 'true');
  return root;
}

interface Options {
  stack?: boolean;
  watches?: string;
}

function run(root: string, args: string[], options: Options = {}) {
  const r = spawnSync('bash', [path.join(root, 'scripts/doctor.sh'), ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      HOME: root,
      PATH: `${root}/bin:/usr/bin:/bin`,
      STUB_STACK: options.stack === true ? 'up' : 'down',
      STUB_WATCHES: options.watches ?? '524288',
      DOCTOR_OS_RELEASE: path.join(root, 'os-release'),
      GIT_CONFIG_GLOBAL: '/dev/null',
    },
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function readResult(root: string, name: string): z.infer<typeof Result> {
  const file = path.join(root, '.template', name);
  expect(existsSync(file), `${name} exists`).toBe(true);
  return Result.parse(JSON.parse(readFileSync(file, 'utf8')));
}

function writeEnvLocal(root: string, text: string): void {
  writeFileSync(path.join(root, '.env.local'), text);
}

const WITH_DIFFERENCE = envLocalFor(PLUS_TEN).replace(/^(DATABASE_URL=.*):54332\//m, '$1:54322/');

describe('nieuwe-app-script/AC-13: doctor checks the port consistency and writes a result file', () => {
  test.each([
    { args: ['--machine'], name: 'doctor-machine.json', options: {} },
    { args: [], name: 'doctor-full.json', options: { stack: true } },
  ])(
    'nieuwe-app-script/AC-13 a port in DATABASE_URL that does not match PG_PORT gives exit 1 ($name failed)',
    ({ args, name, options }) => {
      const root = fixture();
      writeEnvLocal(root, WITH_DIFFERENCE);
      expect(WITH_DIFFERENCE, 'the fixture really differs').not.toBe(envLocalFor(PLUS_TEN));
      const r = run(root, args, options);
      expect(r.status, r.stdout).toBe(1);
      expect(r.stdout).toContain('✗ .env.local: port in DATABASE_URL does not match PG_PORT');
      expect(r.stdout).toContain(
        "→ node scripts/kit/nieuwe-app.mjs poorten; change .env.local only with the owner's approval",
      );
      expect(readResult(root, name).uitslag).toBe('fout');
      for (const secret of ['api_user:api_user', 'local-demo-secret'])
        expect(`${r.stdout}${r.stderr}`, 'only ports, never values').not.toContain(secret);
    },
  );

  test.each([
    { args: ['--machine'], name: 'doctor-machine.json', options: {} },
    { args: [], name: 'doctor-full.json', options: { stack: true } },
  ])(
    'nieuwe-app-script/AC-13 a consistent .env.local gives exit 0 and result ok in $name',
    ({ args, name, options }) => {
      const root = fixture();
      writeEnvLocal(root, envLocalFor(PLUS_TEN));
      const r = run(root, args, options);
      expect(r.status, r.stdout).toBe(0);
      const uitslag = readResult(root, name);
      expect(uitslag.uitslag).toBe('ok');
      expect(uitslag.head).toBe(git(root, 'rev-parse', 'HEAD'));
      expect(Date.parse(uitslag.tijd)).not.toBeNaN();
    },
  );

  test('nieuwe-app-script/AC-13 without .env.local no port message and result ok', () => {
    const root = fixture();
    const r = run(root, ['--machine']);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).not.toContain('.env.local');
    expect(readResult(root, 'doctor-machine.json').uitslag).toBe('ok');
  });

  test('nieuwe-app-script/AC-13 the port check also names APP_ORIGIN when the web port does not match', () => {
    const root = fixture();
    writeEnvLocal(root, envLocalFor(PLUS_TEN).replace(/^APP_ORIGIN=.*$/m, 'APP_ORIGIN=http://localhost:5173'));
    const r = run(root, ['--machine']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('✗ .env.local: port in APP_ORIGIN does not match WEB_PORT');
  });

  test('nieuwe-app-script/AC-13 --quick writes no file and leaves an existing file in place', () => {
    const root = fixture();
    const file = path.join(root, '.template', 'doctor-full.json');
    writeFileSync(file, '{"old":true}');
    const before = readdirSync(path.join(root, '.template'));
    const r = run(root, ['--quick']);
    expect(r.status).toBe(0);
    expect(readdirSync(path.join(root, '.template'))).toStrictEqual(before);
    expect(readFileSync(file, 'utf8')).toBe('{"old":true}');
  });

  test('nieuwe-app-script/AC-13 a doctor that aborts before the count sets an old ok file to fout with a new time', () => {
    const root = fixture();
    const file = path.join(root, '.template', 'doctor-full.json');
    const oldTime = '2020-01-01T00:00:00.000Z';
    writeFileSync(
      file,
      JSON.stringify({
        schema: 1,
        commando: 'doctor-full',
        tijd: oldTime,
        head: null,
        dryRun: false,
        uitslag: 'ok',
        stappen: [],
      }),
    );
    const r = run(root, [], { stack: true, watches: 'abc' });
    expect(r.status, 'the doctor aborted').not.toBe(0);
    expect(r.stdout, 'the doctor aborted before the count').not.toContain('problem(s)');
    const uitslag = readResult(root, 'doctor-full.json');
    expect(uitslag.uitslag).toBe('fout');
    expect(Date.parse(uitslag.tijd)).toBeGreaterThan(Date.parse(oldTime));
  });

  test('nieuwe-app-script/AC-13 an abort in --machine also leaves doctor-machine.json at fout', () => {
    const root = fixture();
    writeFileSync(
      path.join(root, '.template', 'doctor-machine.json'),
      JSON.stringify({
        schema: 1,
        commando: 'doctor-machine',
        tijd: '2020-01-01T00:00:00.000Z',
        head: null,
        dryRun: false,
        uitslag: 'ok',
        stappen: [],
      }),
    );
    const r = run(root, ['--machine'], { watches: 'abc' });
    expect(r.status).not.toBe(0);
    expect(readResult(root, 'doctor-machine.json').uitslag).toBe('fout');
  });

  test.each([
    {
      name: 'doctor-machine.json after a successful run',
      args: ['--machine'],
      file: 'doctor-machine.json',
      options: {},
    },
    { name: 'doctor-full.json after a successful run', args: [], file: 'doctor-full.json', options: { stack: true } },
    {
      name: 'doctor-machine.json after an abort',
      args: ['--machine'],
      file: 'doctor-machine.json',
      options: { watches: 'abc' },
    },
  ])(
    'nieuwe-app-script/AC-13 $name has the same shape as the other results: gegevens is an empty object',
    ({ args, file, options }) => {
      const root = fixture();
      run(root, args, options);
      const raw = z.object({ gegevens: z.record(z.string(), z.unknown()) });
      const out = raw.parse(JSON.parse(readFileSync(path.join(root, '.template', file), 'utf8')));
      expect(out.gegevens).toStrictEqual({});
    },
  );
});
