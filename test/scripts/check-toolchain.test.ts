import { describe, expect, test } from 'vitest';
import { inside, run, readRange } from '../../scripts/kit/check-toolchain.mjs';

// Spec toolchain-bewaking: the assessment is pure over the pins, fixed registry fixtures and `now`; the source and the
// issue layer get a fake fetch that records the calls. No network.
const NOW = Date.parse('2026-11-25T06:41:00Z');
const NODE_URL = 'https://nodejs.org/dist/index.json';
const NPM = 'https://registry.npmjs.org/';
const REPO = 'owner/template';
const GH = `https://api.github.com/repos/${REPO}/issues`;
const LIST = `${GH}?state=open&creator=github-actions%5Bbot%5D&per_page=100&page=1`;
const TITLE = 'Toolchain: achterstand of volgende major';
const BOT = 'github-actions[bot]';

// --- fixtures ---------------------------------------------------------------------------------------------------------------

interface Pins {
  node?: string;
  pnpm?: string;
  tseslint?: string;
  ts?: string;
}

function files({ node = '26.11.1', pnpm = '12.21.0', tseslint = '8.71.0', ts = '6.0.3' }: Pins = {}) {
  return {
    'mise.toml': `[tools]\nnode = "${node}"\npnpm = '''{{ read_file(path='package.json') }}'''\ndbmate = "2.36.0"\n`,
    'package.json': JSON.stringify({
      packageManager: `pnpm@${pnpm}`,
      devDependencies: { typescript: '~6.0.3', 'typescript-eslint': tseslint },
    }),
    'pnpm-lock.yaml': [
      '---',
      "lockfileVersion: '9.0'",
      '',
      'importers:',
      '',
      '  .:',
      '    configDependencies: {}',
      '    packageManagerDependencies:',
      '      pnpm:',
      '        specifier: 12.21.0',
      '        version: 12.21.0',
      '',
      '---',
      "lockfileVersion: '9.0'",
      '',
      'importers:',
      '',
      '  .:',
      '    dependencies:',
      '      typescript:',
      '        specifier: 1.0.0',
      '        version: 1.0.0',
      '    devDependencies:',
      "      '@types/node':",
      '        specifier: 24.0.0',
      '        version: 24.0.0',
      '      typescript:',
      '        specifier: ~6.0.3',
      `        version: ${ts}`,
      '      typescript-eslint:',
      '        specifier: 8.71.0',
      '        version: 8.71.0(typescript@6.0.3)',
      '',
      'packages:',
      '',
      '  typescript@6.0.3:',
      '    version: 9.9.9',
      '',
    ].join('\n'),
  };
}

function reader(text: Record<string, string | undefined>) {
  return (file: string) => {
    const content = text[file];
    if (content === undefined) throw new Error(`ENOENT: ${file}`);
    return content;
  };
}

type NodeRelease = { version?: unknown; date?: unknown; lts?: unknown };

function node(...releases: [string, string, (string | false)?][]): NodeRelease[] {
  return releases.map(([version, date, lts = false]) => ({ version: `v${version}`, date, lts, npm: '11.0.0' }));
}

function npm(
  releases: Record<string, string>,
  latest: string,
  peers: Record<string, string> = {},
): Record<string, unknown> {
  return {
    name: 'x',
    'dist-tags': { latest, next: '99.0.0-dev' },
    time: { created: '2015-01-01T00:00:00.000Z', modified: '2026-11-24T00:00:00.000Z', ...releases },
    versions: Object.fromEntries(
      Object.keys(releases).map((v) => [
        v,
        peers[v] === undefined ? {} : { peerDependencies: { typescript: peers[v], eslint: '^10' } },
      ]),
    ),
  };
}

const OLD = '2026-09-01T10:00:00.000Z';
const PEER = '>=4.8.4 <6.1.0';

interface Sources {
  node?: unknown;
  pnpm?: unknown;
  typescript?: unknown;
  'typescript-eslint'?: unknown;
}

/** A green state: every pin is the newest in its major, no next major. */
function sources(over: Sources = {}): Record<string, Answer> {
  const data = {
    node: node(['26.11.1', '2026-09-01'], ['24.12.0', '2026-09-01', 'Krypton']),
    pnpm: npm({ '12.21.0': OLD, '11.9.0': OLD }, '12.21.0'),
    typescript: npm({ '6.0.3': OLD, '7.0.0-beta': OLD }, '6.0.3'),
    'typescript-eslint': npm({ '8.71.0': OLD }, '8.71.0', { '8.71.0': PEER }),
    ...over,
  };
  return {
    [NODE_URL]: { status: 200, body: JSON.stringify(data.node) },
    [`${NPM}pnpm`]: { status: 200, body: JSON.stringify(data.pnpm) },
    [`${NPM}typescript`]: { status: 200, body: JSON.stringify(data.typescript) },
    [`${NPM}typescript-eslint`]: { status: 200, body: JSON.stringify(data['typescript-eslint']) },
  };
}

type Answer = { status: number; body: string } | Error;
type Call = { url: string; method: string; body: unknown };

/** Fake fetch: per exact URL one response, or a list of responses per call; logs every call. */
function fakeFetch(answers: Record<string, Answer | Answer[]>) {
  const log: Call[] = [];
  const counters: Record<string, number> = {};
  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    log.push({ url, method: init?.method ?? 'GET', body });
    const value = answers[url] ?? { status: 404, body: '{}' };
    const n = counters[url] ?? 0;
    counters[url] = n + 1;
    const answer = Array.isArray(value) ? (value[n] ?? { status: 500, body: '' }) : value;
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(new Response(answer.body, { status: answer.status }));
  };
  return { fetch, log };
}

interface Setup {
  pins?: Pins;
  source?: Sources;
  now?: number;
  args?: string[];
  env?: Record<string, string | undefined>;
  github?: Record<string, Answer | Answer[]>;
  file?: Record<string, string | undefined>;
}

async function check({ pins, source, now = NOW, args = [], env = {}, github = {}, file = {} }: Setup = {}) {
  const { fetch, log } = fakeFetch({ ...sources(source), ...github });
  const out = await run({ args, env, fetch, now, read: reader({ ...files(pins), ...file }) });
  return { ...out, log, lines: out.text.split('\n') };
}

// --- AC-1 to AC-3: lag ------------------------------------------------------------------------------------------------------

const NODE_AC1 = node(
  ['26.13.1', '2026-11-10'],
  ['26.13.0', '2026-10-28'],
  ['26.12.1', '2026-10-21'],
  ['26.12.0', '2026-10-14'],
  ['26.11.1', '2026-09-01'],
);

describe('toolchain-bewaking: backlog', () => {
  test('toolchain-bewaking/AC-1: Node 26.11.1 with four successors is 35 days behind, exit code 1', async () => {
    const out = await check({ source: { node: NODE_AC1 } });
    expect(out.code).toBe(1);
    expect(out.lines).toStrictEqual([
      'backlog: Node 26.11.1, allowed 26.13.1, behind since 2026-10-21 (35 days)',
      'Toolchain is behind: 1 message(s). Update the pin or find out why Renovate is stuck.',
    ]);
  });

  test('toolchain-bewaking/AC-1: edge case pin 26.13.0: on 2026-11-25 no message (8 days), on 2026-12-02 there is (15)', async () => {
    const almost = await check({ pins: { node: '26.13.0' }, source: { node: NODE_AC1 } });
    expect(almost.code).toBe(0);
    expect(almost.text).not.toContain('backlog:');
    const positive = await check({
      pins: { node: '26.13.0' },
      source: { node: NODE_AC1 },
      now: Date.parse('2026-12-02T23:59:00Z'),
    });
    expect(positive.code).toBe(1);
    expect(positive.lines[0]).toBe('backlog: Node 26.13.0, allowed 26.13.1, behind since 2026-11-17 (15 days)');
  });

  test('toolchain-bewaking/AC-1: a release younger than 7 days is not yet a successor', async () => {
    const out = await check({
      pins: { node: '26.13.0' },
      source: { node: node(['26.13.1', '2026-11-19'], ['26.13.0', '2026-09-01']) },
      now: Date.parse('2026-12-31T00:00:00Z'),
    });
    expect(out.lines[0]).toBe('backlog: Node 26.13.0, allowed 26.13.1, behind since 2026-11-26 (35 days)');
    const young = await check({
      pins: { node: '26.13.0' },
      source: { node: node(['26.13.1', '2026-11-19'], ['26.13.0', '2026-09-01']) },
      now: Date.parse('2026-11-25T23:00:00Z'),
    });
    expect(young.code).toBe(0);
  });

  test('toolchain-bewaking/AC-2: pnpm 12.21.0 is 17 days behind; newer releases do not reset the clock and 13.0.0 does not count', async () => {
    const pnpm = npm(
      {
        '12.21.0': '2026-10-01T08:00:00.000Z',
        '12.22.0': '2026-11-01T08:00:00.000Z',
        '12.23.0': '2026-11-08T08:00:00.000Z',
        '12.24.0': '2026-11-15T08:00:00.000Z',
        '12.25.0': '2026-11-17T23:30:00.000Z',
        '13.0.0': '2026-11-01T08:00:00.000Z',
        '12.26.0-rc.0': '2026-11-01T08:00:00.000Z',
      },
      '12.25.0',
    );
    const out = await check({ source: { pnpm } });
    expect(out.code).toBe(1);
    expect(out.lines).toStrictEqual([
      'backlog: pnpm 12.21.0, allowed 12.25.0, behind since 2026-11-08 (17 days)',
      'Toolchain is behind: 1 message(s). Update the pin or find out why Renovate is stuck.',
    ]);
  });

  test('toolchain-bewaking/AC-3: the newest TypeScript successor falls within the peer of the pinned typescript-eslint', async () => {
    const typescript = npm({ '6.0.3': OLD, '6.0.5': '2026-10-01T00:00:00.000Z', '6.1.0': OLD }, '6.1.0');
    const out = await check({ source: { typescript }, args: ['--json'] });
    expect(out.code).toBe(1);
    expect(JSON.parse(out.text)).toStrictEqual({
      achterstand: [{ tool: 'TypeScript', gepind: '6.0.3', toegestaan: '6.0.5', sinds: '2026-10-08', dagen: 48 }],
      volgendeMajor: [],
    });
  });

  test('toolchain-bewaking/AC-3: the peer comes from the pinned typescript-eslint, not from latest', async () => {
    const typescript = npm({ '6.0.3': OLD, '6.1.2': '2026-10-01T00:00:00.000Z' }, '6.1.2');
    const eslint = npm({ '8.71.0': OLD, '8.80.0': OLD }, '8.80.0', { '8.71.0': PEER, '8.80.0': '>=4.8.4 <6.2.0' });
    const out = await check({ source: { typescript, 'typescript-eslint': eslint } });
    expect(out.code).toBe(0);
    expect(out.text).not.toContain('backlog:');
  });

  test('toolchain-bewaking/AC-3: a pin newer than every successor gives no backlog', async () => {
    const out = await check({ pins: { node: '26.13.1' }, source: { node: NODE_AC1 } });
    expect(out.code).toBe(0);
  });
});

// --- AC-4 to AC-7: next major and closing rules -------------------------------------------------------------------------------

describe('toolchain-bewaking: next major', () => {
  test('toolchain-bewaking/AC-4: Node 28 with an LTS release is reported with the codename', async () => {
    const releases = node(
      ['28.1.0', '2026-10-30', 'Neon'],
      ['28.0.0', '2026-10-01'],
      ['27.2.0', '2026-09-20'],
      ['26.11.1', '2026-09-01'],
    );
    const out = await check({ source: { node: releases } });
    expect(out.code).toBe(0);
    expect(out.lines[0]).toBe('next major ready: Node 28 (LTS Neon)');
  });

  test('toolchain-bewaking/AC-4: no message when only 27.x and 28.0.0 exist, all without LTS', async () => {
    const releases = node(['28.0.0', '2026-10-01'], ['27.2.0', '2026-09-20'], ['26.11.1', '2026-09-01']);
    const out = await check({ source: { node: releases } });
    expect(out.code).toBe(0);
    expect(out.text).toBe('Toolchain ok: Node 26.11.1, pnpm 12.21.0, TypeScript 6.0.3.');
  });

  test('toolchain-bewaking/AC-5: pnpm latest 13.0.0 above a pin on 12', async () => {
    const pnpm = npm({ '12.21.0': OLD, '13.0.0': OLD }, '13.0.0');
    const out = await check({ source: { pnpm } });
    expect(out.lines[0]).toBe('next major ready: pnpm 13 (latest is 13.0.0)');
    const without = await check({ source: { pnpm: npm({ '12.21.0': OLD, '13.0.0': OLD }, '12.21.0') } });
    expect(without.text).not.toContain('next major');
  });

  test('toolchain-bewaking/AC-6: TypeScript 7 when the newest typescript-eslint allows it and a stable 7.x exists', async () => {
    const eslint = npm({ '8.71.0': OLD, '8.80.0': OLD }, '8.80.0', { '8.71.0': PEER, '8.80.0': '>=4.8.4 <7.1.0' });
    const typescript = npm({ '6.0.3': OLD, '7.0.2': OLD }, '7.0.2');
    const out = await check({ source: { typescript, 'typescript-eslint': eslint } });
    expect(out.code).toBe(0);
    expect(out.lines[0]).toBe(
      'next major ready: TypeScript 7 (typescript-eslint 8.80.0 allows typescript >=4.8.4 <7.1.0)',
    );
  });

  test('toolchain-bewaking/AC-6: no message with a peer <6.1.0 or without a stable 7.x', async () => {
    const narrow = npm({ '8.71.0': OLD, '8.80.0': OLD }, '8.80.0', { '8.71.0': PEER, '8.80.0': PEER });
    const wide = npm({ '8.71.0': OLD, '8.80.0': OLD }, '8.80.0', { '8.71.0': PEER, '8.80.0': '>=4.8.4 <7.1.0' });
    const with7 = npm({ '6.0.3': OLD, '7.0.2': OLD }, '7.0.2');
    const without7 = npm({ '6.0.3': OLD, '7.0.0-rc.1': OLD }, '6.0.3');
    for (const source of [
      { typescript: with7, 'typescript-eslint': narrow },
      { typescript: without7, 'typescript-eslint': wide },
    ]) {
      const out = await check({ source });
      expect(out.text).toBe('Toolchain ok: Node 26.11.1, pnpm 12.21.0, TypeScript 6.0.3.');
    }
  });

  test('toolchain-bewaking/AC-7: only next major: exit code 0 and the closing line', async () => {
    const pnpm = npm({ '12.21.0': OLD, '13.0.0': OLD }, '13.0.0');
    const out = await check({ source: { pnpm } });
    expect(out).toMatchObject({
      code: 0,
      lines: [
        'next major ready: pnpm 13 (latest is 13.0.0)',
        'Toolchain up to date, next major ready: 1 message(s). Start the major with the major checklist (R-PROV-04).',
      ],
    });
  });

  test('toolchain-bewaking/AC-7: no message: exit code 0 and the green line, and with --json empty lists', async () => {
    const out = await check();
    expect(out.code).toBe(0);
    expect(out.text).toBe('Toolchain ok: Node 26.11.1, pnpm 12.21.0, TypeScript 6.0.3.');
    const json = await check({ args: ['--json'] });
    expect(json.code).toBe(0);
    expect(JSON.parse(json.text)).toStrictEqual({ achterstand: [], volgendeMajor: [] });
  });

  test('toolchain-bewaking/AC-7: backlog and next major together: backlog first, exit code 1, all messages counted', async () => {
    const pnpm = npm({ '12.21.0': OLD, '13.0.0': OLD }, '13.0.0');
    const out = await check({ source: { node: NODE_AC1, pnpm }, args: ['--json'] });
    expect(out.code).toBe(1);
    expect(JSON.parse(out.text)).toStrictEqual({
      achterstand: [{ tool: 'Node', gepind: '26.11.1', toegestaan: '26.13.1', sinds: '2026-10-21', dagen: 35 }],
      volgendeMajor: [{ tool: 'pnpm', major: 13, reden: 'latest is 13.0.0' }],
    });
    const text = await check({ source: { node: NODE_AC1, pnpm } });
    expect(text.lines.at(-1)).toBe(
      'Toolchain is behind: 2 message(s). Update the pin or find out why Renovate is stuck.',
    );
  });
});

// --- AC-8: errors -------------------------------------------------------------------------------------------------------------

const ENV = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: REPO };

const ERRORS: [string, Setup, string][] = [
  ['HTTP error', { github: { [NODE_URL]: { status: 503, body: '' } } }, `Source: ${NODE_URL}: HTTP 503`],
  ['fetch that throws', { github: { [`${NPM}pnpm`]: new Error('network down') } }, `Source: ${NPM}pnpm: network down`],
  ['no JSON', { github: { [`${NPM}pnpm`]: { status: 200, body: 'not json' } } }, `Source: ${NPM}pnpm: `],
  ['Node: no list', { source: { node: { version: 1 } } }, `Source: ${NODE_URL}: `],
  ['Node: no date', { source: { node: [{ version: 'v26.11.1', lts: false }] } }, `Source: ${NODE_URL}: missing date`],
  [
    'Node: no lts',
    { source: { node: [{ version: 'v26.11.1', date: '2026-09-01' }] } },
    `Source: ${NODE_URL}: missing lts`,
  ],
  [
    'Node: no version',
    { source: { node: [{ date: '2026-09-01', lts: false }] } },
    `Source: ${NODE_URL}: missing version`,
  ],
  ['npm: no time', { source: { pnpm: { 'dist-tags': { latest: '12.21.0' } } } }, `Source: ${NPM}pnpm: missing time`],
  [
    'npm: no dist-tags.latest',
    { source: { typescript: { time: { '6.0.3': OLD }, 'dist-tags': {} } } },
    `Source: ${NPM}typescript: missing dist-tags.latest`,
  ],
  [
    'typescript-eslint: no peer at the pinned version',
    { source: { 'typescript-eslint': npm({ '8.71.0': OLD }, '8.71.0') } },
    `Source: ${NPM}typescript-eslint: missing versions.8.71.0.peerDependencies.typescript`,
  ],
  [
    'typescript-eslint: no peer at latest',
    { source: { 'typescript-eslint': npm({ '8.71.0': OLD, '8.80.0': OLD }, '8.80.0', { '8.71.0': PEER }) } },
    `Source: ${NPM}typescript-eslint: missing versions.8.80.0.peerDependencies.typescript`,
  ],
  [
    'unknown range (space after the operator)',
    { source: { 'typescript-eslint': npm({ '8.71.0': OLD }, '8.71.0', { '8.71.0': '>= 4.8.4 <6.1.0' }) } },
    'unknown value: >= 4.8.4 <6.1.0',
  ],
  [
    'unknown range (wildcard)',
    { source: { 'typescript-eslint': npm({ '8.71.0': OLD }, '8.71.0', { '8.71.0': '6.x' }) } },
    'unknown value: 6.x',
  ],
  [
    'invalid codename',
    { source: { node: node(['28.1.0', '2026-10-30', 'Neon 2'], ['26.11.1', '2026-09-01']) } },
    'unknown value: Neon 2',
  ],
  ['mise.toml without node', { file: { 'mise.toml': '[tools]\ndbmate = "2.36.0"\n' } }, 'mise.toml: '],
  ['mise.toml unreadable', { file: { 'mise.toml': undefined } }, 'mise.toml: '],
  ['Node pin without patch', { pins: { node: '26.11' } }, 'mise.toml: '],
  ['pnpm pin prerelease', { pins: { pnpm: '12.22.0-rc.1' } }, 'package.json: '],
  ['package.json without packageManager', { file: { 'package.json': '{"devDependencies":{}}' } }, 'package.json: '],
  ['package.json no JSON', { file: { 'package.json': '{' } }, 'package.json: '],
  ['typescript-eslint pin is a range', { pins: { tseslint: '^8.71.0' } }, 'package.json: '],
  [
    'lockfile without typescript',
    { file: { 'pnpm-lock.yaml': 'importers:\n\n  .:\n    devDependencies: {}\n' } },
    'pnpm-lock.yaml: ',
  ],
  ['TypeScript pin prerelease', { pins: { ts: '6.1.0-beta' } }, 'pnpm-lock.yaml: '],
];

describe('toolchain-bewaking: errors', () => {
  test.each(ERRORS)('toolchain-bewaking/AC-8: %s exits 2 with the error line', async (_name, setup, line) => {
    const out = await check(setup);
    expect(out.code).toBe(2);
    expect(out.lines).toHaveLength(1);
    expect(out.text.startsWith(line), out.text).toBe(true);
  });

  test.each(ERRORS)(
    'toolchain-bewaking/AC-8: %s with --issue writes nothing, with --json gives {fout}',
    async (_name, setup, line) => {
      const issue = await check({
        ...setup,
        args: ['--issue'],
        env: ENV,
        github: { ...setup.github, [LIST]: { status: 200, body: '[]' } },
      });
      expect(issue.code).toBe(2);
      expect(issue.text.startsWith(line)).toBe(true);
      expect(issue.log.filter((a) => a.url.startsWith('https://api.github.com/'))).toStrictEqual([]);
      const json = await check({ ...setup, args: ['--json'] });
      expect(json.code).toBe(2);
      expect(JSON.parse(json.text)).toStrictEqual({ fout: issue.text });
    },
  );

  test('toolchain-bewaking/AC-8: an unknown option exits 2', async () => {
    const out = await check({ args: ['--bogus'] });
    expect(out).toMatchObject({ code: 2, text: 'unknown value: --bogus' });
    expect(out.log).toStrictEqual([]);
  });
});

// --- AC-9: the issue ------------------------------------------------------------------------------------------------------------

function ghIssue(number: number, body: string, { login = BOT, title = TITLE } = {}) {
  return { number, title, body, user: { login } };
}

const BEHIND = 'backlog: Node 26.11.1, allowed 26.13.1, behind since 2026-10-21 (35 days)';
const BODY = `- ${BEHIND}\n\nUpdated by the toolchain workflow on 2026-11-18.`;
const OK = { status: 200, body: '{}' };

async function withIssue(
  open: unknown[],
  source: Sources = { node: NODE_AC1 },
  extra: Record<string, Answer | Answer[]> = {},
) {
  const out = await check({
    source,
    args: ['--issue'],
    env: ENV,
    github: { [LIST]: { status: 200, body: JSON.stringify(open) }, ...extra },
  });
  const github = out.log.filter((a) => a.url.startsWith('https://api.github.com/'));
  return { ...out, github, write: github.filter((a) => a.method !== 'GET') };
}

describe('toolchain-bewaking: issue', () => {
  test('toolchain-bewaking/AC-9: messages, no open issue: one POST, exit code 0 also with a backlog', async () => {
    const out = await withIssue(
      [],
      { node: NODE_AC1 },
      { [GH]: { status: 201, body: JSON.stringify({ number: 42 }) } },
    );
    expect(out.code).toBe(0);
    expect(out.lines.slice(-2)).toStrictEqual([
      'Toolchain is behind: 1 message(s). Update the pin or find out why Renovate is stuck.',
      'Issue #42 created.',
    ]);
    expect(out.write).toStrictEqual([
      {
        url: GH,
        method: 'POST',
        body: { title: TITLE, body: `- ${BEHIND}\n\nUpdated by the toolchain workflow on 2026-11-25.` },
      },
    ]);
  });

  test('toolchain-bewaking/AC-9: an issue with the same title by another author does not count', async () => {
    const out = await withIssue(
      [ghIssue(7, BODY, { login: 'someone' })],
      { node: NODE_AC1 },
      {
        [GH]: { status: 201, body: JSON.stringify({ number: 43 }) },
      },
    );
    expect(out.lines.at(-1)).toBe('Issue #43 created.');
    expect(out.write.map((a) => `${a.method} ${a.url}`)).toStrictEqual([`POST ${GH}`]);
  });

  test('toolchain-bewaking/AC-9: different messages: PATCH of the body and then the comment, on the oldest issue', async () => {
    const old = `- backlog: Node 26.11.1, allowed 26.13.1, behind since 2026-10-21 (28 days)\n\nUpdated by the toolchain workflow on 2026-11-18.`;
    const out = await withIssue(
      [ghIssue(12, old), ghIssue(9, old), ghIssue(3, old, { title: 'Something else' })],
      { node: NODE_AC1 },
      {
        [`${GH}/9`]: OK,
        [`${GH}/9/comments`]: { status: 201, body: '{}' },
      },
    );
    expect(out.code).toBe(0);
    expect(out.lines.at(-1)).toBe('Issue #9 updated.');
    expect(out.write).toStrictEqual([
      {
        url: `${GH}/9`,
        method: 'PATCH',
        body: { body: `- ${BEHIND}\n\nUpdated by the toolchain workflow on 2026-11-25.` },
      },
      {
        url: `${GH}/9/comments`,
        method: 'POST',
        body: { body: 'The messages changed on 2026-11-25; see the description.' },
      },
    ]);
  });

  test('toolchain-bewaking/AC-9: equal messages: write nothing, even though the date line differs', async () => {
    const out = await withIssue([ghIssue(9, BODY)]);
    expect(out.code).toBe(0);
    expect(out.lines.at(-1)).toBe('Issue #9 unchanged.');
    expect(out.write).toStrictEqual([]);
  });

  test('toolchain-bewaking/AC-9: no messages, but an open issue: closing comment and PATCH with state closed', async () => {
    const out = await withIssue(
      [ghIssue(9, BODY)],
      {},
      { [`${GH}/9`]: OK, [`${GH}/9/comments`]: { status: 201, body: '{}' } },
    );
    expect(out.code).toBe(0);
    expect(out.lines).toStrictEqual([
      'Toolchain ok: Node 26.11.1, pnpm 12.21.0, TypeScript 6.0.3.',
      'Issue #9 closed.',
    ]);
    expect(out.write).toStrictEqual([
      {
        url: `${GH}/9/comments`,
        method: 'POST',
        body: { body: 'No message any more on 2026-11-25: the toolchain follows the policy.' },
      },
      { url: `${GH}/9`, method: 'PATCH', body: { state: 'closed' } },
    ]);
  });

  test('toolchain-bewaking/AC-9: no messages, no open issue: write nothing', async () => {
    const out = await withIssue([], {});
    expect(out.code).toBe(0);
    expect(out.lines.at(-1)).toBe('No issue needed.');
    expect(out.github.map((a) => a.url)).toStrictEqual([LIST]);
  });

  test('toolchain-bewaking/AC-9: only next major: the issue is created, exit code 0', async () => {
    const pnpm = npm({ '12.21.0': OLD, '13.0.0': OLD }, '13.0.0');
    const out = await withIssue([], { pnpm }, { [GH]: { status: 201, body: JSON.stringify({ number: 5 }) } });
    expect(out.code).toBe(0);
    expect(out.lines.at(-1)).toBe('Issue #5 created.');
  });

  test.each([
    [
      'GET',
      { [LIST]: { status: 500, body: '' } },
      `GitHub-API: repos/${REPO}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100&page=1: HTTP 500`,
    ],
    ['POST', { [GH]: { status: 422, body: '{}' } }, `GitHub-API: repos/${REPO}/issues: HTTP 422`],
  ])('toolchain-bewaking/AC-9: a %s that is not 2xx exits 2', async (_method, extra, line) => {
    const out = await withIssue([], { node: NODE_AC1 }, extra);
    expect(out.code).toBe(2);
    expect(out.lines.at(-1)).toBe(line);
  });

  test('toolchain-bewaking/AC-9: a PATCH that is not 2xx exits 2, without a comment after it', async () => {
    const out = await withIssue([ghIssue(9, 'old')], { node: NODE_AC1 }, { [`${GH}/9`]: { status: 403, body: '' } });
    expect(out.code).toBe(2);
    expect(out.lines.at(-1)).toBe(`GitHub-API: repos/${REPO}/issues/9: HTTP 403`);
    expect(out.write.map((a) => a.method)).toStrictEqual(['PATCH']);
  });

  test('toolchain-bewaking/AC-9: at most 10 pages of 100; a tenth full page exits 2', async () => {
    const fullPath = {
      status: 200,
      body: JSON.stringify(Array.from({ length: 100 }, (_x, i) => ghIssue(100 + i, 'x', { title: 'other' }))),
    };
    const pages = Object.fromEntries(
      Array.from({ length: 10 }, (_x, i) => [LIST.replace(/&page=1$/, `&page=${String(i + 1)}`), fullPath]),
    );
    const out = await check({ source: { node: NODE_AC1 }, args: ['--issue'], env: ENV, github: pages });
    expect(out.code).toBe(2);
    expect(out.lines.at(-1)).toBe(
      `GitHub-API: repos/${REPO}/issues?state=open&creator=github-actions%5Bbot%5D: more than 10 pages`,
    );
    expect(out.log.filter((a) => a.method !== 'GET')).toStrictEqual([]);
  });

  test.each(['GITHUB_TOKEN', 'GITHUB_REPOSITORY'])(
    'toolchain-bewaking/AC-9: without %s "<NAAM> is missing" follows and exit code 2',
    async (name) => {
      const out = await check({ args: ['--issue'], env: { ...ENV, [name]: '' } });
      expect(out).toMatchObject({ code: 2, text: `${name} is missing` });
      const without = Object.fromEntries(Object.entries(ENV).filter(([k]) => k !== name));
      expect((await check({ args: ['--issue'], env: without })).text).toBe(`${name} is missing`);
    },
  );

  test('toolchain-bewaking/AC-9: without --issue only GET on the sources, never the GitHub API, also with a token', async () => {
    const out = await check({ source: { node: NODE_AC1 }, env: ENV });
    expect(out.log.every((a) => a.method === 'GET')).toBe(true);
    expect(out.log.map((a) => a.url).toSorted()).toStrictEqual(
      [NODE_URL, `${NPM}pnpm`, `${NPM}typescript`, `${NPM}typescript-eslint`].toSorted(),
    );
  });
});

// --- AC-8: empty sources (issue #1305) ---------------------------------------------------------------------------------------------

const EMPTY_SOURCES: [string, Setup, string][] = [
  ['Node: empty list', { source: { node: [] } }, `Source: ${NODE_URL}: empty list`],
  [
    'pnpm: time without a stable version',
    { source: { pnpm: npm({ '12.22.0-rc.0': OLD }, '12.21.0') } },
    `Source: ${NPM}pnpm: no stable version in time`,
  ],
  [
    'typescript: time without a stable version',
    { source: { typescript: npm({ '7.0.0-beta': OLD }, '6.0.3') } },
    `Source: ${NPM}typescript: no stable version in time`,
  ],
  [
    'typescript-eslint: time without a stable version',
    {
      source: {
        'typescript-eslint': {
          ...npm({ '9.0.0-alpha.1': OLD }, '8.71.0'),
          versions: { '8.71.0': { peerDependencies: { typescript: PEER } } },
        },
      },
    },
    `Source: ${NPM}typescript-eslint: no stable version in time`,
  ],
  [
    'pnpm: time with only created and modified',
    { source: { pnpm: npm({}, '12.21.0') } },
    `Source: ${NPM}pnpm: no stable version in time`,
  ],
];

describe('toolchain-bewaking: empty sources', () => {
  test.each(EMPTY_SOURCES)('toolchain-bewaking/AC-8: %s exits 2 with the error line', async (_name, setup, line) => {
    const out = await check(setup);
    expect(out.code).toBe(2);
    expect(out.lines).toStrictEqual([line]);
  });

  test.each(EMPTY_SOURCES)(
    'toolchain-bewaking/AC-8: %s with --issue writes nothing, with --json gives {fout}',
    async (_name, setup, line) => {
      const issue = await check({
        ...setup,
        args: ['--issue'],
        env: ENV,
        github: { [LIST]: { status: 200, body: '[]' } },
      });
      expect(issue.code).toBe(2);
      expect(issue.lines).toStrictEqual([line]);
      expect(issue.log.filter((a) => a.url.startsWith('https://api.github.com/'))).toStrictEqual([]);
      const json = await check({ ...setup, args: ['--json'] });
      expect(json.code).toBe(2);
      expect(JSON.parse(json.text)).toStrictEqual({ fout: line });
      const jsonIssue = await check({ ...setup, args: ['--json', '--issue'], env: ENV });
      expect(jsonIssue.code).toBe(2);
      expect(JSON.parse(jsonIssue.text)).toStrictEqual({ fout: line });
      expect(jsonIssue.log.filter((a) => a.url.startsWith('https://api.github.com/'))).toStrictEqual([]);
    },
  );
});

// --- coverage gaps: exact boundaries and the range subset ---------------------------------------------------------------------------

describe('toolchain-bewaking: boundaries', () => {
  const PIN = { node: '26.13.0' };
  const RELEASES = node(['26.13.1', '2026-11-04'], ['26.13.0', '2026-09-01']);

  test('toolchain-bewaking/AC-1: exactly 14 days behind gives no message, 15 days does', async () => {
    const fourteen = await check({ pins: PIN, source: { node: RELEASES }, now: Date.parse('2026-11-25T12:00:00Z') });
    expect(fourteen.code).toBe(0);
    expect(fourteen.text).not.toContain('backlog:');
    const fifteen = await check({ pins: PIN, source: { node: RELEASES }, now: Date.parse('2026-11-26T12:00:00Z') });
    expect(fifteen.code).toBe(1);
    expect(fifteen.lines[0]).toBe('backlog: Node 26.13.0, allowed 26.13.1, behind since 2026-11-11 (15 days)');
  });

  test('toolchain-bewaking/AC-1: a release exactly 7 days old counts as a successor, 6 days old does not', async () => {
    const sources = { node: node(['26.13.2', '2026-11-18'], ['26.13.1', '2026-10-01'], ['26.13.0', '2026-09-01']) };
    const seven = await check({
      pins: PIN,
      source: sources,
      now: Date.parse('2026-11-25T00:00:00Z'),
      args: ['--json'],
    });
    expect(JSON.parse(seven.text)).toMatchObject({
      achterstand: [{ toegestaan: '26.13.2', sinds: '2026-10-08', dagen: 48 }],
    });
    const six = await check({ pins: PIN, source: sources, now: Date.parse('2026-11-24T23:59:00Z'), args: ['--json'] });
    expect(JSON.parse(six.text)).toMatchObject({ achterstand: [{ toegestaan: '26.13.1', dagen: 47 }] });
  });

  test.each([
    ['^1.2.3', '1.9.0', true],
    ['^1.2.3', '2.0.0', false],
    ['^1.2.3', '1.2.2', false],
    ['^0.2.3', '0.2.9', true],
    ['^0.2.3', '0.3.0', false],
    ['^0.0.3', '0.0.3', true],
    ['^0.0.3', '0.0.4', false],
    ['~1.2.3', '1.2.9', true],
    ['~1.2.3', '1.3.0', false],
    ['=1.2.3', '1.2.3', true],
    ['=1.2.3', '1.2.4', false],
    ['>=4.8.4 <6.1.0', '6.0.9', true],
    ['>=4.8.4 <6.1.0', '6.1.0', false],
    ['^5.0.0 || ^6.0.0', '6.2.0', true],
    ['^5.0.0 || ^6.0.0', '7.0.0', false],
  ])('toolchain-bewaking/AC-3: range %s and version %s gives %s', (range, version, expected) => {
    expect(inside(version, readRange(range))).toBe(expected);
  });
});
