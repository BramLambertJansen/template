import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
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

// Spec production-database-guard, AC-7 and AC-9, written before the build. scripts/db-migrate.sh runs as a copy in a
// temporary folder; PATH holds only fake `mise` and `dbmate` (both record what they get) and links to bash, dirname
// and node, so no real dbmate, mise or database is reached. Other hosts end in `.invalid`.

const ROOT = path.join(import.meta.dirname, '../..');
const REMOTE = 'db.example.invalid';
const PASSWORD = 'zq-'.repeat(6);
const url = (host: string, rest = '/app') => `postgres://zanzibar-owner:${PASSWORD}@${host}:5432${rest}`;
const LOCAL = url('127.0.0.1', '/app?sslmode=disable');

const POINTER =
  '; a person can run this in their own terminal, outside an agent session (docs/operations/eerste-admin.md)';
const refusal = (command: string, host = REMOTE) =>
  `✗ db-migrate ${command} refuses: database on '${host}' is not local or test`;

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

// The fake mise only runs what stands after `exec --`; the fake dbmate records its arguments and the variable.
const FAKE_MISE = `#!/bin/bash
printf '%s\\n' "$*" >> "$STUB/mise.log"
[[ "$1" == exec && "$2" == -- ]] || exit 97
shift 2
exec "$@"
`;
const FAKE_DBMATE = `#!/bin/bash
printf '%s\\n' "$@" > "$STUB/dbmate.args"
if [[ -v MIGRATOR_DATABASE_URL ]]; then printf '%s' "$MIGRATOR_DATABASE_URL" > "$STUB/dbmate.url"; fi
if [[ -n "\${FAKE_SIGNAL:-}" ]]; then kill -"$FAKE_SIGNAL" $$; fi
exit "\${FAKE_EXIT:-0}"
`;

type Run = {
  file?: string | null;
  fileName?: string;
  args?: string[];
  env?: Record<string, string>;
  /** `false`: no `dbmate` on PATH. */
  withDbmate?: boolean;
};

const line = (value: string) => `MIGRATOR_DATABASE_URL=${value}\n`;

function migrate({ file = line(LOCAL), fileName = 'db.env', args, env = {}, withDbmate = true }: Run) {
  const root = mkdtempSync(path.join(tmpdir(), 'db-migrate-'));
  folders.push(root);
  const bin = path.join(root, 'bin');
  mkdirSync(path.join(root, 'scripts/db'), { recursive: true });
  mkdirSync(bin);
  for (const name of ['scripts/db-migrate.sh', 'scripts/db/migrate.mjs', 'scripts/db/database-guard.mjs'])
    cpSync(path.join(ROOT, name), path.join(root, name));
  for (const [name, source] of [
    ['mise', FAKE_MISE],
    ['dbmate', FAKE_DBMATE],
  ] as const) {
    writeFileSync(path.join(bin, name), source);
    chmodSync(path.join(bin, name), 0o755);
  }
  if (!withDbmate) rmSync(path.join(bin, 'dbmate'));
  symlinkSync('/bin/bash', path.join(bin, 'bash'));
  symlinkSync('/usr/bin/dirname', path.join(bin, 'dirname'));
  symlinkSync(process.execPath, path.join(bin, 'node'));
  if (file !== null) writeFileSync(path.join(root, fileName), file);

  const run = spawnSync('/bin/bash', ['scripts/db-migrate.sh', ...(args ?? [fileName, 'up'])], {
    cwd: root,
    encoding: 'utf8',
    input: '',
    timeout: 20_000,
    env: { PATH: bin, HOME: root, STUB: root, CLAUDECODE: '', AI_AGENT: '', PGHOSTADDR: '', PGSERVICE: '', ...env },
  });
  const read = (name: string) => {
    const full = path.join(root, name);
    return existsSync(full) ? readFileSync(full, 'utf8') : null;
  };
  return {
    status: run.status,
    stdout: run.stdout,
    stderr: run.stderr,
    mise: (read('mise.log') ?? '').split('\n').filter(Boolean),
    // `null`: dbmate never started.
    dbmate: read('dbmate.args')?.split('\n').filter(Boolean) ?? null,
    url: read('dbmate.url'),
  };
}

describe('production-database-guard/AC-7: db-migrate.sh checks the value dbmate gets', () => {
  test('production-database-guard/AC-7 it runs migrate.mjs through mise, which starts dbmate itself', () => {
    const r = migrate({});
    expect(r.mise, r.stderr).toHaveLength(1);
    expect(r.mise[0]).toMatch(/^exec -- node scripts\/db\/migrate\.mjs /);
    expect(r.url, r.stderr).toBe(LOCAL);
    expect(r.status).toBe(0);
  });

  test('production-database-guard/AC-7 dbmate reads no env file itself and keeps its options', () => {
    const r = migrate({});
    const args = (r.dbmate ?? []).join(' ');
    expect(args, r.stderr).toMatch(/--env-file[ =]\/dev\/null( |$)/);
    expect(args).not.toContain('db.env');
    expect(args).toMatch(/--env[ =]MIGRATOR_DATABASE_URL /);
    expect(args).toMatch(/--migrations-dir[ =]db\/migrations /);
    for (const option of ['--no-dump-schema', '--wait']) expect(r.dbmate).toContain(option);
    expect(r.dbmate?.at(-1)).toBe('up');
    expect(args, 'the URL stays out of the arguments').not.toContain(PASSWORD);
  });

  test('production-database-guard/AC-7 without arguments: .env.local and up', () => {
    const r = migrate({ fileName: '.env.local', args: [] });
    expect(r.url, r.stderr).toBe(LOCAL);
    expect(r.dbmate?.at(-1)).toBe('up');
  });

  test('production-database-guard/AC-7 an exported value wins over the file', () => {
    const exported = url('localhost', '/other');
    const r = migrate({ file: line(url(REMOTE)), env: { MIGRATOR_DATABASE_URL: exported } });
    expect(r.url, r.stderr).toBe(exported);
    expect(r.status).toBe(0);
  });

  test('production-database-guard/AC-7 an exported remote value over a local file is refused', () => {
    const r = migrate({ env: { MIGRATOR_DATABASE_URL: url(REMOTE) } });
    expect(r.stderr).toBe(`${refusal('up')}${POINTER}\n`);
    expect(r.status).toBe(1);
    expect(r.dbmate).toBeNull();
  });

  test('production-database-guard/AC-7 ${VAR} in the file is not expanded', () => {
    const literal = 'postgres://app_migrator:${PW}@127.0.0.1:5432/app';
    const r = migrate({ file: line(literal), env: { PW: 'expanded' } });
    expect(r.url, r.stderr).toBe(literal);
  });

  test('production-database-guard/AC-7 quotes around the value in the file are not part of it', () => {
    const r = migrate({ file: line(`"${LOCAL}"`) });
    expect(r.url, r.stderr).toBe(LOCAL);
  });

  test.each([
    { label: 'another host', run: { file: line(url(REMOTE)) }, expected: `${refusal('up')}${POINTER}\n` },
    {
      label: 'a host parameter on a local URL',
      run: { file: line(url('127.0.0.1', `/app?host=${REMOTE}`)) },
      expected:
        '✗ db-migrate up refuses: MIGRATOR_DATABASE_URL is not a usable database URL (postgres://user:password@host:port/database; parameters only sslmode, sslrootcert, channel_binding, connect_timeout, application_name)\n',
    },
    {
      label: 'PGSERVICE set',
      run: { env: { PGSERVICE: 'somewhere' } },
      expected: '✗ db-migrate up refuses: PGHOSTADDR or PGSERVICE is set and can redirect the connection; unset it\n',
    },
    {
      label: 'an exported empty value',
      run: { env: { MIGRATOR_DATABASE_URL: '' } },
      expected: '✗ db-migrate up refuses: MIGRATOR_DATABASE_URL is missing\n',
    },
    {
      label: 'an exported empty value and no env file',
      run: { file: null, env: { MIGRATOR_DATABASE_URL: '' } },
      expected: '✗ db-migrate up refuses: MIGRATOR_DATABASE_URL is missing\n',
    },
    {
      label: 'no value anywhere',
      run: { file: 'OTHER=1\n' },
      expected: '✗ db-migrate up refuses: MIGRATOR_DATABASE_URL is missing\n',
    },
  ])('production-database-guard/AC-7 a refused value never starts dbmate: $label', ({ run, expected }) => {
    const r = migrate(run);
    expect(r.stderr).toBe(expected);
    expect(r.status).toBe(1);
    expect(r.dbmate).toBeNull();
  });

  test('production-database-guard/AC-7 a missing env file is no error when the variable is exported', () => {
    const r = migrate({ file: null, env: { MIGRATOR_DATABASE_URL: LOCAL } });
    expect(r.url, r.stderr).toBe(LOCAL);
    expect(r.status).toBe(0);
  });

  test('production-database-guard/AC-7 a missing env file without an exported variable is an error', () => {
    const r = migrate({ file: null, fileName: 'absent.env' });
    expect(r.stderr).toContain('absent.env');
    expect(r.status).toBe(1);
    expect(r.dbmate).toBeNull();
  });

  test.each(['--help', '--url=postgres://x@db.example.invalid/app', '-v'])(
    'production-database-guard/AC-7 a command that starts with - is refused: %s',
    (command) => {
      const r = migrate({ args: ['db.env', command] });
      expect(r.dbmate).toBeNull();
      expect(r.status).toBe(1);
    },
  );

  test('production-database-guard/AC-7 the exit code of dbmate is passed on', () => {
    const r = migrate({ env: { FAKE_EXIT: '7' } });
    expect(r.mise[0], r.stderr).toMatch(/^exec -- node scripts\/db\/migrate\.mjs /);
    expect(r.status).toBe(7);
  });

  test('production-database-guard/AC-7 a dbmate ended by a signal gives 128 plus its number', () => {
    const r = migrate({ env: { FAKE_SIGNAL: 'TERM' } });
    expect(r.dbmate, r.stderr).not.toBeNull();
    expect(r.status).toBe(143);
  });

  test('production-database-guard/AC-7 without dbmate on PATH it says dbmate did not start, without the URL', () => {
    const r = migrate({ withDbmate: false });
    expect(r.stderr).toContain('dbmate did not start');
    expect(r.status).toBe(1);
    for (const secret of [LOCAL, PASSWORD, 'zanzibar-owner']) expect(`${r.stdout}${r.stderr}`).not.toContain(secret);
  });

  test.each([
    { label: 'nothing exported', env: {} },
    { label: 'the variable exported', env: { MIGRATOR_DATABASE_URL: LOCAL } },
  ])('production-database-guard/AC-7 a URL as env file argument is refused without an echo: $label', ({ env }) => {
    const r = migrate({ file: null, args: [url(REMOTE), 'up'], env });
    expect(r.stderr).toBe('✗ db-migrate refuses: the first argument must be an env file, not a URL\n');
    expect(r.status).toBe(1);
    expect(r.dbmate).toBeNull();
    for (const secret of [REMOTE, PASSWORD, 'zanzibar-owner']) expect(`${r.stdout}${r.stderr}`).not.toContain(secret);
  });
});

describe('production-database-guard/AC-9: only up, migrate and status reach another database', () => {
  test.each(['drop', 'down', 'rollback', 'create', 'load', 'dump', 'new', 'wait'])(
    'production-database-guard/AC-9 %s on another host is refused without a question',
    (command) => {
      const r = migrate({ file: line(url(REMOTE)), args: ['db.env', command] });
      expect(r.stderr).toBe(`${refusal(command)}; there only up, migrate and status are allowed\n`);
      expect(r.status).toBe(1);
      expect(r.dbmate).toBeNull();
    },
  );

  test.each(['up', 'migrate', 'status'])(
    'production-database-guard/AC-9 %s on another host has the person route, closed without a terminal',
    (command) => {
      const r = migrate({ file: line(url(REMOTE)), args: ['db.env', command] });
      expect(r.stderr).toBe(`${refusal(command)}${POINTER}\n`);
      expect(r.status).toBe(1);
      expect(r.dbmate).toBeNull();
    },
  );

  test.each(
    ['127.0.0.1', 'localhost', '[::1]', 'test-db'].flatMap((host) =>
      ['drop', 'down', 'status'].map((command) => ({ host, command })),
    ),
  )('production-database-guard/AC-9 $command on $host goes to dbmate', ({ host, command }) => {
    const r = migrate({ file: line(url(host)), args: ['db.env', command] });
    expect(r.url, r.stderr).toBe(url(host));
    expect(r.dbmate?.at(-1)).toBe(command);
    expect(r.status).toBe(0);
  });
});
