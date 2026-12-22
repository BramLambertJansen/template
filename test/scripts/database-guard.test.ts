import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { checkDatabase } from '../../scripts/db/database-guard.mjs';

// Spec production-database-guard, AC-1 to AC-6, written before the build. No test reaches a database: the pure
// function gets a fake `ask`, and every spawned script gets only hosts that end in `.invalid` (they never resolve),
// a full explicit environment and a temporary cwd. `dev` runs as a copy in a temporary folder with a fake `docker`.
// This file goes to the starter: no factory test helper.

const ROOT = path.join(import.meta.dirname, '../..');
const REMOTE = 'db.example.invalid';
const USER = 'zanzibar-owner';
const PASSWORD = 'zq-'.repeat(6);
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];

const POINTER =
  '; a person can run this in their own terminal, outside an agent session (docs/operations/eerste-admin.md)';
const UNUSABLE_TAIL =
  'is not a usable database URL (postgres://user:password@host:port/database; parameters only sslmode, sslrootcert, channel_binding, connect_timeout, application_name)';

const url = (host: string, rest = '/app') => `postgres://${USER}:${PASSWORD}@${host}:5432${rest}`;
const missing = (script: string, name: string) => `${script} refuses: ${name} is missing`;
const unusable = (script: string, name: string) => `${script} refuses: ${name} ${UNUSABLE_TAIL}`;
const notLocal = (script: string, host: string) => `${script} refuses: database on '${host}' is not local`;
const notLocalOrTest = (script: string, host: string) => `${notLocal(script, host)} or test`;
const redirect = (script: string) =>
  `${script} refuses: PGHOSTADDR or PGSERVICE is set and can redirect the connection; unset it`;
const mismatch = (script: string) => `${script} refuses: the typed host name does not match; nothing was changed`;
const question = (script: string, host: string) =>
  `${script} will connect to the database on '${host}'. This is not a local or test database.\nType the host name to continue, or press Enter to stop: `;

type Request = Parameters<typeof checkDatabase>[0];
type Setup = { env?: Record<string, string>; interactive?: boolean; answers?: (string | null)[] };

/** Runs the check with a fake `ask` that gives the answers in order (`null`: the input closed). */
async function check(request: Partial<Request>, { env = {}, interactive = true, answers = [] }: Setup = {}) {
  const queue = [...answers];
  const ask = vi.fn<(question: string) => Promise<string | null>>(() => Promise.resolve(queue.shift() ?? null));
  const full: Request = {
    script: 'admin:create',
    urls: { MIGRATOR_DATABASE_URL: url('127.0.0.1') },
    allow: 'local-and-test',
    person: false,
    ...request,
  };
  const result = await checkDatabase(full, { env, interactive, ask });
  return { result, ask, questions: ask.mock.calls.map(([text]) => text) };
}

const one = (value: string | undefined) => ({ MIGRATOR_DATABASE_URL: value });

describe('production-database-guard/AC-1: the host list', () => {
  const passes = LOCAL_HOSTS.flatMap((host) =>
    (['local', 'local-and-test'] as const).map((allow) => ({ label: `${host} with ${allow}`, host, allow })),
  );
  const testHost = { label: 'test-db with local-and-test', host: 'test-db', allow: 'local-and-test' as const };
  const rows = [
    ...[...passes, testHost].map((row) => ({ ...row, expected: null })),
    ...[
      REMOTE,
      'postgres',
      'test-pooler',
      '127.0.0.1.example.com',
      '127.0.0.1.invalid',
      'localhost.',
      '127.1',
      '0.0.0.0',
      'test-db.invalid',
    ].map((host) => ({
      label: `${host} with local-and-test`,
      host,
      allow: 'local-and-test' as const,
      expected: notLocalOrTest('seed', host),
    })),
    ...['test-db', REMOTE, 'postgres', '127.1'].map((host) => ({
      label: `${host} with local`,
      host,
      allow: 'local' as const,
      expected: notLocal('seed', host),
    })),
  ];

  test.each(rows)(
    'production-database-guard/AC-1 only a local or test database passes: $label',
    async ({ host, allow, expected }) => {
      const { result, ask } = await check({ script: 'seed', allow, urls: one(url(host)) });
      expect(result).toBe(expected);
      expect(ask).not.toHaveBeenCalled();
    },
  );

  test('production-database-guard/AC-1 one remote URL among local ones refuses, with its host', async () => {
    const urls = { AUTH_DATABASE_URL: url('127.0.0.1'), MIGRATOR_DATABASE_URL: url(REMOTE) };
    expect((await check({ script: 'seed', allow: 'local', urls })).result).toBe(notLocal('seed', REMOTE));
  });

  test('production-database-guard/AC-1 a local host needs no question on the person route', async () => {
    const { result, ask } = await check({ person: true });
    expect(result).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });
});

const BROKEN = [
  { label: 'not parseable', value: 'not a url' },
  { label: 'no scheme', value: '127.0.0.1:5432/app' },
  { label: 'protocol http', value: `http://${USER}:${PASSWORD}@127.0.0.1:5432/app` },
  { label: 'protocol mysql', value: `mysql://${USER}:${PASSWORD}@127.0.0.1:5432/app` },
  { label: 'empty host', value: 'postgres:///app' },
  { label: 'credentials and an empty host', value: `postgres://${USER}:${PASSWORD}@/app` },
  { label: 'socket path', value: url('%2Fvar%2Frun') },
  { label: 'several hosts', value: url('127.0.0.1,db.invalid') },
  { label: 'several hosts with ports', value: url('127.0.0.1:5432,db.invalid') },
  { label: 'a remote IPv6 address', value: url('[2001:db8::1]') },
  ...[
    'host=db.invalid',
    'hostaddr=192.0.2.1',
    'port=6543',
    'service=prod',
    'dbname=other',
    'user=other',
    'password=other',
    'options=-c%20x%3D1',
    'HOST=db.invalid',
    'h%6Fst=db.invalid',
    'sslmode=disable&host=db.invalid',
    'sslcert=/x',
  ].map((param) => ({ label: `parameter ${param}`, value: url('127.0.0.1', `/app?${param}`) })),
  { label: 'a fragment', value: url('127.0.0.1', '/app#x') },
  { label: 'an empty fragment', value: url('127.0.0.1', '/app#') },
  { label: 'a backslash', value: url('127.0.0.1', '/app\\x') },
  { label: 'a space', value: url('127.0.0.1', '/a pp') },
  { label: 'a leading space', value: ` ${url('127.0.0.1')}` },
  { label: 'a trailing space', value: `${url('127.0.0.1')} ` },
  { label: 'a tab', value: url('127.0\t.0.1') },
  { label: 'a newline', value: `${url('127.0.0.1')}\n` },
  { label: 'a control character', value: url('127.0.0.1', '/app\u0001') },
  { label: 'a delete character', value: url('127.0.0.1', '/app\u007f') },
  { label: 'no path', value: url('127.0.0.1', '') },
  { label: 'an empty database name', value: url('127.0.0.1', '/') },
  { label: 'a deeper path', value: url('127.0.0.1', '/app/other') },
  { label: 'a double slash', value: url('127.0.0.1', '//app') },
];

describe('production-database-guard/AC-2: URLs the drivers could read differently', () => {
  test.each(BROKEN)('production-database-guard/AC-2 is not usable: $label', async ({ value }) => {
    for (const person of [false, true]) {
      const { result, ask } = await check({ person, urls: one(value) }, { answers: ['127.0.0.1'] });
      expect(result, `person: ${String(person)}`).toBe(unusable('admin:create', 'MIGRATOR_DATABASE_URL'));
      expect(ask).not.toHaveBeenCalled();
    }
  });

  test.each([
    {
      label: 'the five parameters',
      value: url(
        '127.0.0.1',
        '/app?sslmode=require&sslrootcert=system&channel_binding=require&connect_timeout=5&application_name=x',
      ),
    },
    { label: 'protocol postgresql', value: `postgresql://${USER}:${PASSWORD}@localhost:5432/app` },
  ])('production-database-guard/AC-2 is usable: $label', async ({ value }) => {
    expect((await check({ urls: one(value) })).result).toBeNull();
  });

  test.each(['PGHOSTADDR', 'PGSERVICE'])('production-database-guard/AC-2 %s non-empty refuses', async (name) => {
    for (const person of [false, true]) {
      const { result, ask } = await check({ person }, { env: { [name]: '192.0.2.7' } });
      expect(result, `person: ${String(person)}`).toBe(redirect('admin:create'));
      expect(ask).not.toHaveBeenCalled();
    }
  });

  test('production-database-guard/AC-2 an empty PGHOSTADDR and PGSERVICE and a set PGHOST do not refuse', async () => {
    const env = { PGHOSTADDR: '', PGSERVICE: '', PGHOST: REMOTE };
    expect((await check({}, { env })).result).toBeNull();
  });

  test.each([
    { label: 'absent', value: undefined },
    { label: 'empty', value: '' },
  ])('production-database-guard/AC-2 a variable that is $label is missing', async ({ value }) => {
    const { result } = await check({ script: 'db-introspect', urls: one(value) });
    expect(result).toBe(missing('db-introspect', 'MIGRATOR_DATABASE_URL'));
  });
});

const SECRET_PARAMS = '/app?sslmode=verify-full&application_name=zz-app-value';
const REFUSALS: { label: string; expected: string; value: string; request?: Partial<Request>; setup?: Setup }[] = [
  {
    label: 'an unlisted parameter',
    value: url(REMOTE, '/app?zzparam=zz-param-value'),
    expected: unusable('admin:create', 'MIGRATOR_DATABASE_URL'),
  },
  {
    label: 'a fragment',
    value: url(REMOTE, '/app#zz-param-value'),
    expected: unusable('admin:create', 'MIGRATOR_DATABASE_URL'),
  },
  {
    label: 'PGSERVICE set',
    value: url(REMOTE, SECRET_PARAMS),
    setup: { env: { PGSERVICE: 'zz-service' } },
    expected: redirect('admin:create'),
  },
  {
    label: 'not local, without the person route',
    value: url(REMOTE, SECRET_PARAMS),
    request: { allow: 'local', script: 'seed' },
    expected: notLocal('seed', REMOTE),
  },
  {
    label: 'an agent on the person route',
    value: url(REMOTE, SECRET_PARAMS),
    request: { person: true },
    setup: { env: { CLAUDECODE: '1' } },
    expected: `${notLocalOrTest('admin:create', REMOTE)}${POINTER}`,
  },
  {
    label: 'a wrong answer',
    value: url(REMOTE, SECRET_PARAMS),
    request: { person: true },
    setup: { answers: ['nope'] },
    expected: mismatch('admin:create'),
  },
];

describe('production-database-guard/AC-3: a refusal gives nothing away', () => {
  test.each(REFUSALS)('production-database-guard/AC-3 $label', async ({ value, request, setup, expected }) => {
    const { result } = await check({ urls: one(value), ...request }, setup);
    expect(result).toBe(expected);
    const secrets = [
      value,
      USER,
      PASSWORD,
      'zzparam',
      'zz-param-value',
      'application_name=',
      'zz-app-value',
      'verify-full',
    ];
    for (const secret of secrets) expect(result, secret).not.toContain(secret);
    if (!expected.includes(`'${REMOTE}'`)) expect(result).not.toContain(REMOTE);
  });

  test('production-database-guard/AC-3 the added reason follows the refusal and still gives nothing away', async () => {
    const reason = 'there only up, migrate and status are allowed';
    const { result } = await check({ script: 'db-migrate drop', urls: one(url(REMOTE)), reason });
    expect(result?.startsWith(notLocalOrTest('db-migrate drop', REMOTE))).toBe(true);
    expect(result).toContain(reason);
    for (const secret of [USER, PASSWORD]) expect(result).not.toContain(secret);
  });
});

const PERSON = { person: true, urls: one(url(REMOTE)) };

describe('production-database-guard/AC-4: who cannot approve', () => {
  const overrides = { CI: '1', FORCE: '1', YES: '1', DATABASE_GUARD_ALLOW: REMOTE, ALLOW_REMOTE_DATABASE: '1' };
  test.each([
    { label: 'CLAUDECODE set', env: { CLAUDECODE: '1' }, interactive: true },
    { label: 'AI_AGENT set', env: { AI_AGENT: 'some-agent' }, interactive: true },
    { label: 'CLAUDECODE set to 0', env: { CLAUDECODE: '0' }, interactive: true },
    { label: 'no terminal', env: {}, interactive: false },
    { label: 'an agent without a terminal', env: { CLAUDECODE: '1', AI_AGENT: 'x' }, interactive: false },
    { label: 'an agent with override variables', env: { ...overrides, AI_AGENT: 'x' }, interactive: true },
    { label: 'no terminal with override variables', env: overrides, interactive: false },
  ])(
    'production-database-guard/AC-4 an agent or a run without a terminal cannot approve another database: $label',
    async ({ env, interactive }) => {
      const { result, ask } = await check(PERSON, { env, interactive, answers: [REMOTE] });
      expect(result).toBe(`${notLocalOrTest('admin:create', REMOTE)}${POINTER}`);
      expect(ask).not.toHaveBeenCalled();
    },
  );
});

describe('production-database-guard/AC-5: a person types the host name', () => {
  test.each([
    { label: 'the host name', answer: REMOTE },
    { label: 'the host name with outer spaces', answer: `  ${REMOTE}  ` },
  ])('production-database-guard/AC-5 $label allows, after one question', async ({ answer }) => {
    const env = { CLAUDECODE: '', AI_AGENT: '' };
    const { result, questions } = await check(PERSON, { env, answers: [answer] });
    expect(result).toBeNull();
    expect(questions).toStrictEqual([question('admin:create', REMOTE)]);
  });

  test.each([
    { label: 'an empty answer', answer: '' },
    { label: 'yes', answer: 'yes' },
    { label: 'another case', answer: REMOTE.toUpperCase() },
    { label: 'a trailing dot', answer: `${REMOTE}.` },
    { label: 'a part of the name', answer: 'db.example' },
    { label: 'closed input', answer: null },
  ])('production-database-guard/AC-5 $label does not match', async ({ answer }) => {
    const { result, ask } = await check(PERSON, { answers: [answer] });
    expect(result).toBe(mismatch('admin:create'));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  const both = (auth: string, migrator: string) => ({
    person: true,
    urls: { AUTH_DATABASE_URL: url(auth), MIGRATOR_DATABASE_URL: url(migrator) },
  });

  test.each([
    { label: 'one host in two URLs', request: both(REMOTE, REMOTE), hosts: [REMOTE] },
    { label: 'a local and a remote URL', request: both('127.0.0.1', REMOTE), hosts: [REMOTE] },
    { label: 'test-db and a remote URL', request: both('test-db', REMOTE), hosts: [REMOTE] },
    {
      label: 'two remote hosts',
      request: both('pooler.example.invalid', REMOTE),
      hosts: ['pooler.example.invalid', REMOTE],
    },
  ])('production-database-guard/AC-5 asks once per distinct host: $label', async ({ request, hosts }) => {
    const { result, questions } = await check(request, { answers: hosts });
    expect(result).toBeNull();
    expect([...questions].sort()).toStrictEqual(hosts.map((host) => question('admin:create', host)).sort());
  });

  test('production-database-guard/AC-5 a wrong answer to the second question refuses', async () => {
    const answers = ['pooler.example.invalid', 'pooler.example.invalid'];
    const { result, ask } = await check(both('pooler.example.invalid', REMOTE), { answers });
    expect(result).toBe(mismatch('admin:create'));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  test.each([
    {
      label: 'unusable',
      second: url('127.0.0.1', '/app?host=db.invalid'),
      expected: unusable('admin:create', 'MIGRATOR_DATABASE_URL'),
    },
    { label: 'missing', second: '', expected: missing('admin:create', 'MIGRATOR_DATABASE_URL') },
  ])('production-database-guard/AC-5 asks nothing when a later URL is $label', async ({ second, expected }) => {
    const urls = { AUTH_DATABASE_URL: url(REMOTE), MIGRATOR_DATABASE_URL: second };
    const { result, ask } = await check({ person: true, urls }, { answers: [REMOTE] });
    expect(result).toBe(expected);
    expect(ask).not.toHaveBeenCalled();
  });
});

// AC-6: the scripts themselves, started without a terminal and outside an agent session, so that only the missing
// terminal keeps the person route closed.
const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function temporary(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'database-guard-'));
  folders.push(folder);
  return folder;
}

const NO_REDIRECT = { CLAUDECODE: '', AI_AGENT: '', PGHOSTADDR: '', PGSERVICE: '' };
const APP_ENV_VARS = {
  APP_ENV: 'local',
  APP_ORIGIN: 'http://localhost:5173',
  AUTH_SECRET: 'local-demo-secret-change-per-environment-000000',
  SMTP_URL: 'smtp://mail.example.invalid:1025',
};
const remote = url(REMOTE);

function start(script: string, args: string[], env: Record<string, string>) {
  const cwd = temporary();
  return spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), ...args], {
    cwd,
    encoding: 'utf8',
    input: '',
    timeout: 20_000,
    env: {
      PATH: path.dirname(process.execPath),
      HOME: cwd,
      RUNNER_OUTPUT_DIR: cwd,
      ...NO_REDIRECT,
      ...APP_ENV_VARS,
      ...env,
    },
  });
}

type DevRun = {
  local?: Record<string, string> | null;
  example?: Record<string, string> | null;
  exported?: Record<string, string>;
};
const VARIABLES = ['DATABASE_URL', 'AUTH_DATABASE_URL', 'JOBS_DATABASE_URL', 'MIGRATOR_DATABASE_URL'] as const;
const LOCAL_VALUES: Record<string, string> = Object.fromEntries(VARIABLES.map((name) => [name, url('127.0.0.1')]));
const envFile = (values: Record<string, string>) =>
  ['APP_ENV=local', ...Object.entries(values).map(([name, value]) => `${name}=${value}`), ''].join('\n');

/** A copy of `dev` with its imports in a temporary folder; `docker info` succeeds, `docker compose` fails. */
function dev({ local = LOCAL_VALUES, example = LOCAL_VALUES, exported = {} }: DevRun) {
  const root = temporary();
  mkdirSync(path.join(root, 'scripts/db'), { recursive: true });
  mkdirSync(path.join(root, 'bin'));
  for (const file of ['scripts/dev.mjs', 'scripts/poorten.mjs', 'scripts/db/database-guard.mjs'])
    cpSync(path.join(ROOT, file), path.join(root, file));
  if (example !== null) writeFileSync(path.join(root, '.env.example'), envFile(example));
  if (local !== null) writeFileSync(path.join(root, '.env.local'), envFile(local));
  const log = path.join(root, 'docker.log');
  writeFileSync(log, '');
  writeFileSync(
    path.join(root, 'bin/docker'),
    '#!/bin/bash\nprintf "%s\\n" "$1" >> "$STUB_LOG"\n[[ "$1" == info ]] && exit 0\nexit 1\n',
  );
  chmodSync(path.join(root, 'bin/docker'), 0o755);
  const run = spawnSync(process.execPath, ['scripts/dev.mjs'], {
    cwd: root,
    encoding: 'utf8',
    input: '',
    timeout: 20_000,
    env: {
      PATH: path.join(root, 'bin'),
      HOME: root,
      STUB_LOG: log,
      // Set and empty: the port check sees every port as free, whatever runs on the host.
      NIEUWE_APP_BEZETTE_POORTEN: '',
      ...NO_REDIRECT,
      ...exported,
    },
  });
  const docker = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  return { status: run.status, stderr: run.stderr, docker, localExists: existsSync(path.join(root, '.env.local')) };
}

const DEV_REFUSAL = `✗ ${notLocal('dev', REMOTE)}\n`;
const MIGRATOR_REMOTE = { ...LOCAL_VALUES, MIGRATOR_DATABASE_URL: remote };

describe('production-database-guard/AC-6: the scripts refuse before they connect', () => {
  const two = { AUTH_DATABASE_URL: remote, MIGRATOR_DATABASE_URL: remote };
  const migrator = { MIGRATOR_DATABASE_URL: remote };
  test.each([
    {
      script: 'admin:create',
      run: () => start('admin-create.mjs', ['--email', 'guard@example.invalid'], two),
      expected: `✗ ${notLocalOrTest('admin:create', REMOTE)}${POINTER}\n`,
    },
    {
      // A name outside the registry: the guard comes before the registry check.
      script: 'integration:switch',
      run: () => start('integration-switch.mjs', ['--name', 'not-registered', '--on'], migrator),
      expected: `✗ ${notLocalOrTest('integration:switch', REMOTE)}${POINTER}\n`,
    },
    {
      script: 'db-introspect',
      run: () => start('db-introspect.mjs', [], migrator),
      expected: `✗ ${notLocalOrTest('db-introspect', REMOTE)}\n`,
    },
    { script: 'seed', run: () => start('seed.mjs', [], two), expected: `✗ ${notLocal('seed', REMOTE)}\n` },
    { script: 'dev', run: () => dev({ local: MIGRATOR_REMOTE }), expected: DEV_REFUSAL },
  ])(
    'production-database-guard/AC-6 $script refuses another database before it connects',
    { timeout: 30_000 },
    ({ run, expected }) => {
      const r = run();
      expect(r.stderr).toBe(expected);
      expect(r.status).toBe(1);
    },
  );

  // Both values end in .invalid; the one under test is also unusable, so the text names exactly that variable.
  const broken = url(REMOTE, '/app?host=other.example.invalid');
  test.each([
    {
      script: 'admin:create',
      file: 'admin-create.mjs',
      args: ['--email', 'guard@example.invalid'],
      name: 'AUTH_DATABASE_URL',
    },
    {
      script: 'admin:create',
      file: 'admin-create.mjs',
      args: ['--email', 'guard@example.invalid'],
      name: 'MIGRATOR_DATABASE_URL',
    },
    { script: 'seed', file: 'seed.mjs', args: [], name: 'AUTH_DATABASE_URL' },
    { script: 'seed', file: 'seed.mjs', args: [], name: 'MIGRATOR_DATABASE_URL' },
  ])(
    'production-database-guard/AC-6 $script also checks $name',
    { timeout: 30_000 },
    ({ script, file, args, name }) => {
      const r = start(file, args, { ...two, [name]: broken });
      expect(r.stderr).toBe(`✗ ${unusable(script, name)}\n`);
      expect(r.status).toBe(1);
    },
  );

  test('production-database-guard/AC-6 the argument check still comes first', { timeout: 30_000 }, () => {
    const r = start('integration-switch.mjs', ['--name', 'not-registered'], migrator);
    expect(r.stderr).toContain('Usage: pnpm integration:switch');
    expect(r.status).toBe(2);
  });
});

describe('production-database-guard/AC-6: dev, before docker', () => {
  test.each([
    ...VARIABLES.map((name) => ({
      label: `${name} from .env.local`,
      setup: { local: { ...LOCAL_VALUES, [name]: remote } },
    })),
    { label: 'from .env.example, .env.local missing', setup: { local: null, example: MIGRATOR_REMOTE } },
    { label: 'exported, with a local .env.local', setup: { exported: { MIGRATOR_DATABASE_URL: remote } } },
    { label: 'exported, .env.local missing', setup: { local: null, exported: { JOBS_DATABASE_URL: remote } } },
  ])('production-database-guard/AC-6 dev refuses a value $label', { timeout: 30_000 }, ({ setup }) => {
    const r = dev(setup);
    expect(r.stderr).toBe(DEV_REFUSAL);
    expect(r.status).toBe(1);
    expect(r.docker).toStrictEqual([]);
    expect(r.localExists, '.env.local is not created by a refused run').toBe(setup.local !== null);
  });

  test('production-database-guard/AC-6 dev refuses the test database: local only', { timeout: 30_000 }, () => {
    const r = dev({ local: { ...LOCAL_VALUES, MIGRATOR_DATABASE_URL: url('test-db') } });
    expect(r.stderr).toBe(`✗ ${notLocal('dev', 'test-db')}\n`);
    expect(r.docker).toStrictEqual([]);
  });

  const withoutJobs = Object.fromEntries(Object.entries(LOCAL_VALUES).filter(([name]) => name !== 'JOBS_DATABASE_URL'));
  test.each([
    { label: 'only local values and no .env.local', setup: { local: null } },
    { label: 'JOBS_DATABASE_URL in neither place', setup: { local: null, example: withoutJobs } },
    {
      label: 'an example value that an existing .env.local does not repeat',
      setup: { local: withoutJobs, example: { ...LOCAL_VALUES, JOBS_DATABASE_URL: remote } },
    },
    {
      label: 'a local export over a remote value in .env.local',
      setup: { local: MIGRATOR_REMOTE, exported: { MIGRATOR_DATABASE_URL: url('localhost') } },
    },
  ])('production-database-guard/AC-6 dev goes on to docker with $label', { timeout: 30_000 }, ({ setup }) => {
    const r = dev(setup);
    expect(r.docker, r.stderr).toStrictEqual(['info', 'compose']);
    expect(r.stderr).not.toContain('refuses:');
  });
});

describe('production-database-guard/AC-6: dev without env files', () => {
  test('production-database-guard/AC-6 dev goes on to docker when neither env file exists', { timeout: 30_000 }, () => {
    const r = dev({ local: null, example: null });
    // Only `info`: without .env.example there is nothing to copy, so dev stops before compose.
    expect(r.docker, r.stderr).toStrictEqual(['info']);
    expect(r.stderr).not.toContain('refuses:');
  });
});
