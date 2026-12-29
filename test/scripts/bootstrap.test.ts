import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ROOT, cleanUp, temporary } from './nieuwe-app-kit.ts';

// Tests for the result file of scripts/bootstrap.sh (spec nieuwe-app-script, AC-17), written before the build. Fake `mise`,
// `pnpm` and doctor in a fixture copy (no git repo, so `head` is null). `node` and `jq` are marking stubs on PATH: with a
// failing `mise install` there is no Node, so the file must be written with printf in shell.
afterEach(cleanUp);

const STEPS = ['mise-trust', 'mise-install', 'pnpm-install', 'lefthook', 'doctor-machine'];
const Bootstrap = z.object({
  schema: z.literal(1),
  commando: z.string(),
  tijd: z.string(),
  head: z.string().nullable(),
  dryRun: z.boolean(),
  uitslag: z.enum(['ok', 'fout']),
  stappen: z.array(
    z.object({
      id: z.string(),
      status: z.enum(['ok', 'fout', 'overgeslagen']),
      melding: z.string(),
      herstel: z.string().nullable(),
    }),
  ),
});

function script(map: string, name: string, body: string): void {
  mkdirSync(path.dirname(path.join(map, name)), { recursive: true });
  writeFileSync(path.join(map, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path.join(map, name), 0o755);
}

interface Options {
  /** The mise command that exits with 1, for example `install`; empty: everything succeeds. */
  miseFails?: string;
  doctorFails?: boolean;
}

function fixture(options: Options): string {
  const root = temporary('bootstrap-');
  mkdirSync(path.join(root, '.template'), { recursive: true });
  mkdirSync(path.join(root, 'scripts'), { recursive: true });
  cpSync(path.join(ROOT, 'scripts/bootstrap.sh'), path.join(root, 'scripts/bootstrap.sh'));
  script(
    root,
    'scripts/doctor.sh',
    `printf 'doctor %s\\n' "$*" >> "$STUB_LOG"\n${options.doctorFails === true ? 'exit 1' : 'exit 0'}`,
  );
  script(
    root,
    'bin/mise',
    `printf 'mise %s\\n' "$*" >> "$STUB_LOG"
if [[ -n "\${MISE_FAALT:-}" && "$1" == "$MISE_FAALT" ]]; then exit 1; fi
if [[ "$1" == exec && -n "\${MISE_FAALT:-}" && " $* " == *" $MISE_FAALT "* ]]; then exit 1; fi
exit 0`,
  );
  script(root, 'bin/pnpm', 'printf "pnpm %s\\n" "$*" >> "$STUB_LOG"');
  for (const name of ['node', 'jq']) script(root, `bin/${name}`, `printf '${name}\\n' >> "$STUB_LOG"; exit 99`);
  writeFileSync(path.join(root, 'log'), '');
  // An old machine check that must go at the start of bootstrap.
  writeFileSync(
    path.join(root, '.template/doctor-machine.json'),
    JSON.stringify({
      schema: 1,
      command: 'doctor-machine',
      time: '2020-01-01T00:00:00.000Z',
      head: null,
      dryRun: false,
      result: 'ok',
      steps: [],
    }),
  );
  return root;
}

function run(root: string, options: Options) {
  const r = spawnSync('bash', [path.join(root, 'scripts/bootstrap.sh')], {
    cwd: root,
    encoding: 'utf8',
    env: {
      HOME: root,
      PATH: `${root}/bin:/usr/bin:/bin`,
      STUB_LOG: path.join(root, 'log'),
      MISE_FAALT: options.miseFails ?? '',
      GIT_CEILING_DIRECTORIES: path.dirname(root),
    },
  });
  return { ...r, log: readFileSync(path.join(root, 'log'), 'utf8') };
}

function readBootstrap(root: string): z.infer<typeof Bootstrap> {
  const file = path.join(root, '.template/bootstrap.json');
  expect(existsSync(file), '.template/bootstrap.json exists').toBe(true);
  return Bootstrap.parse(JSON.parse(readFileSync(file, 'utf8')));
}

describe('nieuwe-app-script/AC-17: bootstrap writes its result, also on an error', () => {
  test('nieuwe-app-script/AC-17 a failing mise install: exit ≠ 0, doctor-machine.json gone, install failed and the rest skipped', () => {
    const options = { miseFails: 'install' };
    const root = fixture(options);
    const r = run(root, options);
    expect(r.status, r.stdout + r.stderr).not.toBe(0);
    expect(readdirSync(path.join(root, '.template')), 'the old file is gone').not.toContain('doctor-machine.json');
    const out = readBootstrap(root);
    expect(out.commando).toBe('bootstrap');
    expect(out.uitslag).toBe('fout');
    expect(out.head, 'no git repo: head is null').toBeNull();
    expect(out.stappen.map((s) => s.id)).toStrictEqual(STEPS);
    expect(out.stappen.map((s) => s.status)).toStrictEqual([
      'ok',
      'fout',
      'overgeslagen',
      'overgeslagen',
      'overgeslagen',
    ]);
    expect(out.stappen[1]?.herstel, 'the failing step names a fix').not.toBeNull();
    expect(r.log, 'pnpm, doctor and lefthook did not start').not.toContain('doctor');
    expect(r.log).not.toContain('pnpm');
  });

  test('nieuwe-app-script/AC-17 bootstrap uses no Node or jq to write the file', () => {
    const options = { miseFails: 'install' };
    const root = fixture(options);
    const r = run(root, options);
    expect(r.log).not.toContain('node\n');
    expect(r.log).not.toContain('jq\n');
    expect(existsSync(path.join(root, '.template/bootstrap.json'))).toBe(true);
  });

  test('nieuwe-app-script/AC-17 a failing lefthook step sets only the doctor to skipped', () => {
    const options = { miseFails: 'lefthook' };
    const root = fixture(options);
    const r = run(root, options);
    expect(r.status).not.toBe(0);
    const out = readBootstrap(root);
    expect(out.stappen.map((s) => s.status)).toStrictEqual(['ok', 'ok', 'ok', 'fout', 'overgeslagen']);
    expect(out.uitslag).toBe('fout');
  });

  test('nieuwe-app-script/AC-17 a failing doctor --machine sets doctor-machine to failed and the result to failed', () => {
    const options = { doctorFails: true };
    const root = fixture(options);
    const r = run(root, options);
    expect(r.status).not.toBe(0);
    const out = readBootstrap(root);
    expect(out.stappen.map((s) => s.status)).toStrictEqual(['ok', 'ok', 'ok', 'ok', 'fout']);
    expect(out.uitslag).toBe('fout');
    expect(r.log).toContain('doctor --machine');
  });

  test('nieuwe-app-script/AC-17 a successful bootstrap gives exit 0 and all five steps ok', () => {
    const root = fixture({});
    const r = run(root, {});
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const out = readBootstrap(root);
    expect(out.uitslag).toBe('ok');
    expect(out.stappen.map((s) => [s.id, s.status])).toStrictEqual(STEPS.map((id) => [id, 'ok']));
    expect(readdirSync(path.join(root, '.template')), 'doctor-machine.json was removed at the start').not.toContain(
      'doctor-machine.json',
    );
  });

  const RUNS: { name: string; options: Options }[] = [
    { name: 'a successful run', options: {} },
    { name: 'a failing mise install', options: { miseFails: 'install' } },
  ];
  test.each(RUNS)(
    'nieuwe-app-script/AC-17 the file has the same shape as the other results: gegevens is an empty object for $name',
    ({ options }) => {
      const root = fixture(options);
      run(root, options);
      const raw = z.object({ gegevens: z.record(z.string(), z.unknown()) });
      const out = raw.parse(JSON.parse(readFileSync(path.join(root, '.template/bootstrap.json'), 'utf8')));
      expect(out.gegevens).toStrictEqual({});
    },
  );
});
