import { describe, expect, test } from 'vitest';
import { binnen, draai, leesBereik } from '../../scripts/kit/check-toolchain.mjs';

// Spec toolchain-bewaking: the assessment is pure over the pins, fixed registry fixtures and `nu`; the source and the
// issue layer get a fake fetch that records the calls. No network.
const NU = Date.parse('2026-11-25T06:41:00Z');
const NODE_URL = 'https://nodejs.org/dist/index.json';
const NPM = 'https://registry.npmjs.org/';
const REPO = 'eigenaar/template';
const GH = `https://api.github.com/repos/${REPO}/issues`;
const LIJST = `${GH}?state=open&creator=github-actions%5Bbot%5D&per_page=100&page=1`;
const TITEL = 'Toolchain: achterstand of volgende major';
const BOT = 'github-actions[bot]';

// --- fixtures ---------------------------------------------------------------------------------------------------------------

interface Pins {
  node?: string;
  pnpm?: string;
  tseslint?: string;
  ts?: string;
}

function bestanden({ node = '26.11.1', pnpm = '12.21.0', tseslint = '8.71.0', ts = '6.0.3' }: Pins = {}) {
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

function lezer(tekst: Record<string, string | undefined>) {
  return (bestand: string) => {
    const inhoud = tekst[bestand];
    if (inhoud === undefined) throw new Error(`ENOENT: ${bestand}`);
    return inhoud;
  };
}

type NodeRelease = { version?: unknown; date?: unknown; lts?: unknown };

function node(...releases: [string, string, (string | false)?][]): NodeRelease[] {
  return releases.map(([versie, date, lts = false]) => ({ version: `v${versie}`, date, lts, npm: '11.0.0' }));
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

const OUD = '2026-09-01T10:00:00.000Z';
const PEER = '>=4.8.4 <6.1.0';

interface Bronnen {
  node?: unknown;
  pnpm?: unknown;
  typescript?: unknown;
  'typescript-eslint'?: unknown;
}

/** A green state: every pin is the newest in its major, no next major. */
function bronnen(over: Bronnen = {}): Record<string, Antwoord> {
  const data = {
    node: node(['26.11.1', '2026-09-01'], ['24.12.0', '2026-09-01', 'Krypton']),
    pnpm: npm({ '12.21.0': OUD, '11.9.0': OUD }, '12.21.0'),
    typescript: npm({ '6.0.3': OUD, '7.0.0-beta': OUD }, '6.0.3'),
    'typescript-eslint': npm({ '8.71.0': OUD }, '8.71.0', { '8.71.0': PEER }),
    ...over,
  };
  return {
    [NODE_URL]: { status: 200, body: JSON.stringify(data.node) },
    [`${NPM}pnpm`]: { status: 200, body: JSON.stringify(data.pnpm) },
    [`${NPM}typescript`]: { status: 200, body: JSON.stringify(data.typescript) },
    [`${NPM}typescript-eslint`]: { status: 200, body: JSON.stringify(data['typescript-eslint']) },
  };
}

type Antwoord = { status: number; body: string } | Error;
type Aanroep = { url: string; method: string; body: unknown };

/** Fake fetch: per exact URL one response, or a list of responses per call; logs every call. */
function nepFetch(antwoorden: Record<string, Antwoord | Antwoord[]>) {
  const log: Aanroep[] = [];
  const tellers: Record<string, number> = {};
  const fetch: typeof globalThis.fetch = (invoer, init) => {
    const url = invoer instanceof Request ? invoer.url : String(invoer);
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    log.push({ url, method: init?.method ?? 'GET', body });
    const waarde = antwoorden[url] ?? { status: 404, body: '{}' };
    const n = tellers[url] ?? 0;
    tellers[url] = n + 1;
    const antwoord = Array.isArray(waarde) ? (waarde[n] ?? { status: 500, body: '' }) : waarde;
    if (antwoord instanceof Error) return Promise.reject(antwoord);
    return Promise.resolve(new Response(antwoord.body, { status: antwoord.status }));
  };
  return { fetch, log };
}

interface Opzet {
  pins?: Pins;
  bron?: Bronnen;
  nu?: number;
  args?: string[];
  env?: Record<string, string | undefined>;
  github?: Record<string, Antwoord | Antwoord[]>;
  bestand?: Record<string, string | undefined>;
}

async function check({ pins, bron, nu = NU, args = [], env = {}, github = {}, bestand = {} }: Opzet = {}) {
  const { fetch, log } = nepFetch({ ...bronnen(bron), ...github });
  const uit = await draai({ args, env, fetch, nu, lees: lezer({ ...bestanden(pins), ...bestand }) });
  return { ...uit, log, regels: uit.tekst.split('\n') };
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
    const uit = await check({ bron: { node: NODE_AC1 } });
    expect(uit.code).toBe(1);
    expect(uit.regels).toStrictEqual([
      'backlog: Node 26.11.1, allowed 26.13.1, behind since 2026-10-21 (35 days)',
      'Toolchain is behind: 1 message(s). Update the pin or find out why Renovate is stuck.',
    ]);
  });

  test('toolchain-bewaking/AC-1: edge case pin 26.13.0: on 2026-11-25 no message (8 days), on 2026-12-02 there is (15)', async () => {
    const bijna = await check({ pins: { node: '26.13.0' }, bron: { node: NODE_AC1 } });
    expect(bijna.code).toBe(0);
    expect(bijna.tekst).not.toContain('backlog:');
    const wel = await check({
      pins: { node: '26.13.0' },
      bron: { node: NODE_AC1 },
      nu: Date.parse('2026-12-02T23:59:00Z'),
    });
    expect(wel.code).toBe(1);
    expect(wel.regels[0]).toBe('backlog: Node 26.13.0, allowed 26.13.1, behind since 2026-11-17 (15 days)');
  });

  test('toolchain-bewaking/AC-1: a release younger than 7 days is not yet a successor', async () => {
    const uit = await check({
      pins: { node: '26.13.0' },
      bron: { node: node(['26.13.1', '2026-11-19'], ['26.13.0', '2026-09-01']) },
      nu: Date.parse('2026-12-31T00:00:00Z'),
    });
    expect(uit.regels[0]).toBe('backlog: Node 26.13.0, allowed 26.13.1, behind since 2026-11-26 (35 days)');
    const jong = await check({
      pins: { node: '26.13.0' },
      bron: { node: node(['26.13.1', '2026-11-19'], ['26.13.0', '2026-09-01']) },
      nu: Date.parse('2026-11-25T23:00:00Z'),
    });
    expect(jong.code).toBe(0);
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
    const uit = await check({ bron: { pnpm } });
    expect(uit.code).toBe(1);
    expect(uit.regels).toStrictEqual([
      'backlog: pnpm 12.21.0, allowed 12.25.0, behind since 2026-11-08 (17 days)',
      'Toolchain is behind: 1 message(s). Update the pin or find out why Renovate is stuck.',
    ]);
  });

  test('toolchain-bewaking/AC-3: the newest TypeScript successor falls within the peer of the pinned typescript-eslint', async () => {
    const typescript = npm({ '6.0.3': OUD, '6.0.5': '2026-10-01T00:00:00.000Z', '6.1.0': OUD }, '6.1.0');
    const uit = await check({ bron: { typescript }, args: ['--json'] });
    expect(uit.code).toBe(1);
    expect(JSON.parse(uit.tekst)).toStrictEqual({
      achterstand: [{ tool: 'TypeScript', gepind: '6.0.3', toegestaan: '6.0.5', sinds: '2026-10-08', dagen: 48 }],
      volgendeMajor: [],
    });
  });

  test('toolchain-bewaking/AC-3: the peer comes from the pinned typescript-eslint, not from latest', async () => {
    const typescript = npm({ '6.0.3': OUD, '6.1.2': '2026-10-01T00:00:00.000Z' }, '6.1.2');
    const eslint = npm({ '8.71.0': OUD, '8.80.0': OUD }, '8.80.0', { '8.71.0': PEER, '8.80.0': '>=4.8.4 <6.2.0' });
    const uit = await check({ bron: { typescript, 'typescript-eslint': eslint } });
    expect(uit.code).toBe(0);
    expect(uit.tekst).not.toContain('backlog:');
  });

  test('toolchain-bewaking/AC-3: a pin newer than every successor gives no backlog', async () => {
    const uit = await check({ pins: { node: '26.13.1' }, bron: { node: NODE_AC1 } });
    expect(uit.code).toBe(0);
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
    const uit = await check({ bron: { node: releases } });
    expect(uit.code).toBe(0);
    expect(uit.regels[0]).toBe('next major ready: Node 28 (LTS Neon)');
  });

  test('toolchain-bewaking/AC-4: no message when only 27.x and 28.0.0 exist, all without LTS', async () => {
    const releases = node(['28.0.0', '2026-10-01'], ['27.2.0', '2026-09-20'], ['26.11.1', '2026-09-01']);
    const uit = await check({ bron: { node: releases } });
    expect(uit.code).toBe(0);
    expect(uit.tekst).toBe('Toolchain ok: Node 26.11.1, pnpm 12.21.0, TypeScript 6.0.3.');
  });

  test('toolchain-bewaking/AC-5: pnpm latest 13.0.0 above a pin on 12', async () => {
    const pnpm = npm({ '12.21.0': OUD, '13.0.0': OUD }, '13.0.0');
    const uit = await check({ bron: { pnpm } });
    expect(uit.regels[0]).toBe('next major ready: pnpm 13 (latest is 13.0.0)');
    const zonder = await check({ bron: { pnpm: npm({ '12.21.0': OUD, '13.0.0': OUD }, '12.21.0') } });
    expect(zonder.tekst).not.toContain('next major');
  });

  test('toolchain-bewaking/AC-6: TypeScript 7 when the newest typescript-eslint allows it and a stable 7.x exists', async () => {
    const eslint = npm({ '8.71.0': OUD, '8.80.0': OUD }, '8.80.0', { '8.71.0': PEER, '8.80.0': '>=4.8.4 <7.1.0' });
    const typescript = npm({ '6.0.3': OUD, '7.0.2': OUD }, '7.0.2');
    const uit = await check({ bron: { typescript, 'typescript-eslint': eslint } });
    expect(uit.code).toBe(0);
    expect(uit.regels[0]).toBe(
      'next major ready: TypeScript 7 (typescript-eslint 8.80.0 allows typescript >=4.8.4 <7.1.0)',
    );
  });

  test('toolchain-bewaking/AC-6: no message with a peer <6.1.0 or without a stable 7.x', async () => {
    const smal = npm({ '8.71.0': OUD, '8.80.0': OUD }, '8.80.0', { '8.71.0': PEER, '8.80.0': PEER });
    const breed = npm({ '8.71.0': OUD, '8.80.0': OUD }, '8.80.0', { '8.71.0': PEER, '8.80.0': '>=4.8.4 <7.1.0' });
    const met7 = npm({ '6.0.3': OUD, '7.0.2': OUD }, '7.0.2');
    const zonder7 = npm({ '6.0.3': OUD, '7.0.0-rc.1': OUD }, '6.0.3');
    for (const bron of [
      { typescript: met7, 'typescript-eslint': smal },
      { typescript: zonder7, 'typescript-eslint': breed },
    ]) {
      const uit = await check({ bron });
      expect(uit.tekst).toBe('Toolchain ok: Node 26.11.1, pnpm 12.21.0, TypeScript 6.0.3.');
    }
  });

  test('toolchain-bewaking/AC-7: only next major: exit code 0 and the closing line', async () => {
    const pnpm = npm({ '12.21.0': OUD, '13.0.0': OUD }, '13.0.0');
    const uit = await check({ bron: { pnpm } });
    expect(uit).toMatchObject({
      code: 0,
      regels: [
        'next major ready: pnpm 13 (latest is 13.0.0)',
        'Toolchain up to date, next major ready: 1 message(s). Start the major with the major checklist (R-PROV-04).',
      ],
    });
  });

  test('toolchain-bewaking/AC-7: no message: exit code 0 and the green line, and with --json empty lists', async () => {
    const uit = await check();
    expect(uit.code).toBe(0);
    expect(uit.tekst).toBe('Toolchain ok: Node 26.11.1, pnpm 12.21.0, TypeScript 6.0.3.');
    const json = await check({ args: ['--json'] });
    expect(json.code).toBe(0);
    expect(JSON.parse(json.tekst)).toStrictEqual({ achterstand: [], volgendeMajor: [] });
  });

  test('toolchain-bewaking/AC-7: backlog and next major together: backlog first, exit code 1, all messages counted', async () => {
    const pnpm = npm({ '12.21.0': OUD, '13.0.0': OUD }, '13.0.0');
    const uit = await check({ bron: { node: NODE_AC1, pnpm }, args: ['--json'] });
    expect(uit.code).toBe(1);
    expect(JSON.parse(uit.tekst)).toStrictEqual({
      achterstand: [{ tool: 'Node', gepind: '26.11.1', toegestaan: '26.13.1', sinds: '2026-10-21', dagen: 35 }],
      volgendeMajor: [{ tool: 'pnpm', major: 13, reden: 'latest is 13.0.0' }],
    });
    const tekst = await check({ bron: { node: NODE_AC1, pnpm } });
    expect(tekst.regels.at(-1)).toBe(
      'Toolchain is behind: 2 message(s). Update the pin or find out why Renovate is stuck.',
    );
  });
});

// --- AC-8: errors -------------------------------------------------------------------------------------------------------------

const ENV = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: REPO };

const FOUTEN: [string, Opzet, string][] = [
  ['HTTP error', { github: { [NODE_URL]: { status: 503, body: '' } } }, `Source: ${NODE_URL}: HTTP 503`],
  ['fetch that throws', { github: { [`${NPM}pnpm`]: new Error('network down') } }, `Source: ${NPM}pnpm: network down`],
  ['no JSON', { github: { [`${NPM}pnpm`]: { status: 200, body: 'not json' } } }, `Source: ${NPM}pnpm: `],
  ['Node: no list', { bron: { node: { versie: 1 } } }, `Source: ${NODE_URL}: `],
  ['Node: no date', { bron: { node: [{ version: 'v26.11.1', lts: false }] } }, `Source: ${NODE_URL}: missing date`],
  [
    'Node: no lts',
    { bron: { node: [{ version: 'v26.11.1', date: '2026-09-01' }] } },
    `Source: ${NODE_URL}: missing lts`,
  ],
  [
    'Node: no version',
    { bron: { node: [{ date: '2026-09-01', lts: false }] } },
    `Source: ${NODE_URL}: missing version`,
  ],
  ['npm: no time', { bron: { pnpm: { 'dist-tags': { latest: '12.21.0' } } } }, `Source: ${NPM}pnpm: missing time`],
  [
    'npm: no dist-tags.latest',
    { bron: { typescript: { time: { '6.0.3': OUD }, 'dist-tags': {} } } },
    `Source: ${NPM}typescript: missing dist-tags.latest`,
  ],
  [
    'typescript-eslint: no peer at the pinned version',
    { bron: { 'typescript-eslint': npm({ '8.71.0': OUD }, '8.71.0') } },
    `Source: ${NPM}typescript-eslint: missing versions.8.71.0.peerDependencies.typescript`,
  ],
  [
    'typescript-eslint: no peer at latest',
    { bron: { 'typescript-eslint': npm({ '8.71.0': OUD, '8.80.0': OUD }, '8.80.0', { '8.71.0': PEER }) } },
    `Source: ${NPM}typescript-eslint: missing versions.8.80.0.peerDependencies.typescript`,
  ],
  [
    'unknown range (space after the operator)',
    { bron: { 'typescript-eslint': npm({ '8.71.0': OUD }, '8.71.0', { '8.71.0': '>= 4.8.4 <6.1.0' }) } },
    'unknown value: >= 4.8.4 <6.1.0',
  ],
  [
    'unknown range (wildcard)',
    { bron: { 'typescript-eslint': npm({ '8.71.0': OUD }, '8.71.0', { '8.71.0': '6.x' }) } },
    'unknown value: 6.x',
  ],
  [
    'invalid codename',
    { bron: { node: node(['28.1.0', '2026-10-30', 'Neon 2'], ['26.11.1', '2026-09-01']) } },
    'unknown value: Neon 2',
  ],
  ['mise.toml without node', { bestand: { 'mise.toml': '[tools]\ndbmate = "2.36.0"\n' } }, 'mise.toml: '],
  ['mise.toml unreadable', { bestand: { 'mise.toml': undefined } }, 'mise.toml: '],
  ['Node pin without patch', { pins: { node: '26.11' } }, 'mise.toml: '],
  ['pnpm pin prerelease', { pins: { pnpm: '12.22.0-rc.1' } }, 'package.json: '],
  ['package.json without packageManager', { bestand: { 'package.json': '{"devDependencies":{}}' } }, 'package.json: '],
  ['package.json no JSON', { bestand: { 'package.json': '{' } }, 'package.json: '],
  ['typescript-eslint pin is a range', { pins: { tseslint: '^8.71.0' } }, 'package.json: '],
  [
    'lockfile without typescript',
    { bestand: { 'pnpm-lock.yaml': 'importers:\n\n  .:\n    devDependencies: {}\n' } },
    'pnpm-lock.yaml: ',
  ],
  ['TypeScript pin prerelease', { pins: { ts: '6.1.0-beta' } }, 'pnpm-lock.yaml: '],
];

describe('toolchain-bewaking: errors', () => {
  test.each(FOUTEN)('toolchain-bewaking/AC-8: %s exits 2 with the error line', async (_naam, opzet, regel) => {
    const uit = await check(opzet);
    expect(uit.code).toBe(2);
    expect(uit.regels).toHaveLength(1);
    expect(uit.tekst.startsWith(regel), uit.tekst).toBe(true);
  });

  test.each(FOUTEN)(
    'toolchain-bewaking/AC-8: %s with --issue writes nothing, with --json gives {fout}',
    async (_naam, opzet, regel) => {
      const issue = await check({
        ...opzet,
        args: ['--issue'],
        env: ENV,
        github: { ...opzet.github, [LIJST]: { status: 200, body: '[]' } },
      });
      expect(issue.code).toBe(2);
      expect(issue.tekst.startsWith(regel)).toBe(true);
      expect(issue.log.filter((a) => a.url.startsWith('https://api.github.com/'))).toStrictEqual([]);
      const json = await check({ ...opzet, args: ['--json'] });
      expect(json.code).toBe(2);
      expect(JSON.parse(json.tekst)).toStrictEqual({ fout: issue.tekst });
    },
  );

  test('toolchain-bewaking/AC-8: an unknown option exits 2', async () => {
    const uit = await check({ args: ['--bogus'] });
    expect(uit).toMatchObject({ code: 2, tekst: 'unknown value: --bogus' });
    expect(uit.log).toStrictEqual([]);
  });
});

// --- AC-9: the issue ------------------------------------------------------------------------------------------------------------

function ghIssue(nummer: number, body: string, { login = BOT, title = TITEL } = {}) {
  return { number: nummer, title, body, user: { login } };
}

const ACHTER = 'backlog: Node 26.11.1, allowed 26.13.1, behind since 2026-10-21 (35 days)';
const BODY = `- ${ACHTER}\n\nUpdated by the toolchain workflow on 2026-11-18.`;
const OK = { status: 200, body: '{}' };

async function metIssue(
  open: unknown[],
  bron: Bronnen = { node: NODE_AC1 },
  extra: Record<string, Antwoord | Antwoord[]> = {},
) {
  const uit = await check({
    bron,
    args: ['--issue'],
    env: ENV,
    github: { [LIJST]: { status: 200, body: JSON.stringify(open) }, ...extra },
  });
  const github = uit.log.filter((a) => a.url.startsWith('https://api.github.com/'));
  return { ...uit, github, schrijf: github.filter((a) => a.method !== 'GET') };
}

describe('toolchain-bewaking: issue', () => {
  test('toolchain-bewaking/AC-9: messages, no open issue: one POST, exit code 0 also with a backlog', async () => {
    const uit = await metIssue([], { node: NODE_AC1 }, { [GH]: { status: 201, body: JSON.stringify({ number: 42 }) } });
    expect(uit.code).toBe(0);
    expect(uit.regels.slice(-2)).toStrictEqual([
      'Toolchain is behind: 1 message(s). Update the pin or find out why Renovate is stuck.',
      'Issue #42 created.',
    ]);
    expect(uit.schrijf).toStrictEqual([
      {
        url: GH,
        method: 'POST',
        body: { title: TITEL, body: `- ${ACHTER}\n\nUpdated by the toolchain workflow on 2026-11-25.` },
      },
    ]);
  });

  test('toolchain-bewaking/AC-9: an issue with the same title by another author does not count', async () => {
    const uit = await metIssue(
      [ghIssue(7, BODY, { login: 'someone' })],
      { node: NODE_AC1 },
      {
        [GH]: { status: 201, body: JSON.stringify({ number: 43 }) },
      },
    );
    expect(uit.regels.at(-1)).toBe('Issue #43 created.');
    expect(uit.schrijf.map((a) => `${a.method} ${a.url}`)).toStrictEqual([`POST ${GH}`]);
  });

  test('toolchain-bewaking/AC-9: different messages: PATCH of the body and then the comment, on the oldest issue', async () => {
    const oud = `- backlog: Node 26.11.1, allowed 26.13.1, behind since 2026-10-21 (28 days)\n\nUpdated by the toolchain workflow on 2026-11-18.`;
    const uit = await metIssue(
      [ghIssue(12, oud), ghIssue(9, oud), ghIssue(3, oud, { title: 'Something else' })],
      { node: NODE_AC1 },
      {
        [`${GH}/9`]: OK,
        [`${GH}/9/comments`]: { status: 201, body: '{}' },
      },
    );
    expect(uit.code).toBe(0);
    expect(uit.regels.at(-1)).toBe('Issue #9 updated.');
    expect(uit.schrijf).toStrictEqual([
      {
        url: `${GH}/9`,
        method: 'PATCH',
        body: { body: `- ${ACHTER}\n\nUpdated by the toolchain workflow on 2026-11-25.` },
      },
      {
        url: `${GH}/9/comments`,
        method: 'POST',
        body: { body: 'The messages changed on 2026-11-25; see the description.' },
      },
    ]);
  });

  test('toolchain-bewaking/AC-9: equal messages: write nothing, even though the date line differs', async () => {
    const uit = await metIssue([ghIssue(9, BODY)]);
    expect(uit.code).toBe(0);
    expect(uit.regels.at(-1)).toBe('Issue #9 unchanged.');
    expect(uit.schrijf).toStrictEqual([]);
  });

  test('toolchain-bewaking/AC-9: no messages, but an open issue: closing comment and PATCH with state closed', async () => {
    const uit = await metIssue(
      [ghIssue(9, BODY)],
      {},
      { [`${GH}/9`]: OK, [`${GH}/9/comments`]: { status: 201, body: '{}' } },
    );
    expect(uit.code).toBe(0);
    expect(uit.regels).toStrictEqual([
      'Toolchain ok: Node 26.11.1, pnpm 12.21.0, TypeScript 6.0.3.',
      'Issue #9 closed.',
    ]);
    expect(uit.schrijf).toStrictEqual([
      {
        url: `${GH}/9/comments`,
        method: 'POST',
        body: { body: 'No message any more on 2026-11-25: the toolchain follows the policy.' },
      },
      { url: `${GH}/9`, method: 'PATCH', body: { state: 'closed' } },
    ]);
  });

  test('toolchain-bewaking/AC-9: no messages, no open issue: write nothing', async () => {
    const uit = await metIssue([], {});
    expect(uit.code).toBe(0);
    expect(uit.regels.at(-1)).toBe('No issue needed.');
    expect(uit.github.map((a) => a.url)).toStrictEqual([LIJST]);
  });

  test('toolchain-bewaking/AC-9: only next major: the issue is created, exit code 0', async () => {
    const pnpm = npm({ '12.21.0': OUD, '13.0.0': OUD }, '13.0.0');
    const uit = await metIssue([], { pnpm }, { [GH]: { status: 201, body: JSON.stringify({ number: 5 }) } });
    expect(uit.code).toBe(0);
    expect(uit.regels.at(-1)).toBe('Issue #5 created.');
  });

  test.each([
    [
      'GET',
      { [LIJST]: { status: 500, body: '' } },
      `GitHub-API: repos/${REPO}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100&page=1: HTTP 500`,
    ],
    ['POST', { [GH]: { status: 422, body: '{}' } }, `GitHub-API: repos/${REPO}/issues: HTTP 422`],
  ])('toolchain-bewaking/AC-9: a %s that is not 2xx exits 2', async (_methode, extra, regel) => {
    const uit = await metIssue([], { node: NODE_AC1 }, extra);
    expect(uit.code).toBe(2);
    expect(uit.regels.at(-1)).toBe(regel);
  });

  test('toolchain-bewaking/AC-9: a PATCH that is not 2xx exits 2, without a comment after it', async () => {
    const uit = await metIssue([ghIssue(9, 'old')], { node: NODE_AC1 }, { [`${GH}/9`]: { status: 403, body: '' } });
    expect(uit.code).toBe(2);
    expect(uit.regels.at(-1)).toBe(`GitHub-API: repos/${REPO}/issues/9: HTTP 403`);
    expect(uit.schrijf.map((a) => a.method)).toStrictEqual(['PATCH']);
  });

  test('toolchain-bewaking/AC-9: at most 10 pages of 100; a tenth full page exits 2', async () => {
    const vol = {
      status: 200,
      body: JSON.stringify(Array.from({ length: 100 }, (_x, i) => ghIssue(100 + i, 'x', { title: 'other' }))),
    };
    const paginas = Object.fromEntries(
      Array.from({ length: 10 }, (_x, i) => [LIJST.replace(/&page=1$/, `&page=${String(i + 1)}`), vol]),
    );
    const uit = await check({ bron: { node: NODE_AC1 }, args: ['--issue'], env: ENV, github: paginas });
    expect(uit.code).toBe(2);
    expect(uit.regels.at(-1)).toBe(
      `GitHub-API: repos/${REPO}/issues?state=open&creator=github-actions%5Bbot%5D: more than 10 pages`,
    );
    expect(uit.log.filter((a) => a.method !== 'GET')).toStrictEqual([]);
  });

  test.each(['GITHUB_TOKEN', 'GITHUB_REPOSITORY'])(
    'toolchain-bewaking/AC-9: without %s "<NAAM> is missing" follows and exit code 2',
    async (naam) => {
      const uit = await check({ args: ['--issue'], env: { ...ENV, [naam]: '' } });
      expect(uit).toMatchObject({ code: 2, tekst: `${naam} is missing` });
      const zonder = Object.fromEntries(Object.entries(ENV).filter(([k]) => k !== naam));
      expect((await check({ args: ['--issue'], env: zonder })).tekst).toBe(`${naam} is missing`);
    },
  );

  test('toolchain-bewaking/AC-9: without --issue only GET on the sources, never the GitHub API, also with a token', async () => {
    const uit = await check({ bron: { node: NODE_AC1 }, env: ENV });
    expect(uit.log.every((a) => a.method === 'GET')).toBe(true);
    expect(uit.log.map((a) => a.url).toSorted()).toStrictEqual(
      [NODE_URL, `${NPM}pnpm`, `${NPM}typescript`, `${NPM}typescript-eslint`].toSorted(),
    );
  });
});

// --- AC-8: empty sources (issue #1305) ---------------------------------------------------------------------------------------------

const EMPTY_SOURCES: [string, Opzet, string][] = [
  ['Node: empty list', { bron: { node: [] } }, `Source: ${NODE_URL}: empty list`],
  [
    'pnpm: time without a stable version',
    { bron: { pnpm: npm({ '12.22.0-rc.0': OUD }, '12.21.0') } },
    `Source: ${NPM}pnpm: no stable version in time`,
  ],
  [
    'typescript: time without a stable version',
    { bron: { typescript: npm({ '7.0.0-beta': OUD }, '6.0.3') } },
    `Source: ${NPM}typescript: no stable version in time`,
  ],
  [
    'typescript-eslint: time without a stable version',
    {
      bron: {
        'typescript-eslint': {
          ...npm({ '9.0.0-alpha.1': OUD }, '8.71.0'),
          versions: { '8.71.0': { peerDependencies: { typescript: PEER } } },
        },
      },
    },
    `Source: ${NPM}typescript-eslint: no stable version in time`,
  ],
  [
    'pnpm: time with only created and modified',
    { bron: { pnpm: npm({}, '12.21.0') } },
    `Source: ${NPM}pnpm: no stable version in time`,
  ],
];

describe('toolchain-bewaking: empty sources', () => {
  test.each(EMPTY_SOURCES)('toolchain-bewaking/AC-8: %s exits 2 with the error line', async (_name, setup, line) => {
    const out = await check(setup);
    expect(out.code).toBe(2);
    expect(out.regels).toStrictEqual([line]);
  });

  test.each(EMPTY_SOURCES)(
    'toolchain-bewaking/AC-8: %s with --issue writes nothing, with --json gives {fout}',
    async (_name, setup, line) => {
      const issue = await check({
        ...setup,
        args: ['--issue'],
        env: ENV,
        github: { [LIJST]: { status: 200, body: '[]' } },
      });
      expect(issue.code).toBe(2);
      expect(issue.regels).toStrictEqual([line]);
      expect(issue.log.filter((a) => a.url.startsWith('https://api.github.com/'))).toStrictEqual([]);
      const json = await check({ ...setup, args: ['--json'] });
      expect(json.code).toBe(2);
      expect(JSON.parse(json.tekst)).toStrictEqual({ fout: line });
      const jsonIssue = await check({ ...setup, args: ['--json', '--issue'], env: ENV });
      expect(jsonIssue.code).toBe(2);
      expect(JSON.parse(jsonIssue.tekst)).toStrictEqual({ fout: line });
      expect(jsonIssue.log.filter((a) => a.url.startsWith('https://api.github.com/'))).toStrictEqual([]);
    },
  );
});

// --- coverage gaps: exact boundaries and the range subset ---------------------------------------------------------------------------

describe('toolchain-bewaking: boundaries', () => {
  const PIN = { node: '26.13.0' };
  const RELEASES = node(['26.13.1', '2026-11-04'], ['26.13.0', '2026-09-01']);

  test('toolchain-bewaking/AC-1: exactly 14 days behind gives no message, 15 days does', async () => {
    const fourteen = await check({ pins: PIN, bron: { node: RELEASES }, nu: Date.parse('2026-11-25T12:00:00Z') });
    expect(fourteen.code).toBe(0);
    expect(fourteen.tekst).not.toContain('backlog:');
    const fifteen = await check({ pins: PIN, bron: { node: RELEASES }, nu: Date.parse('2026-11-26T12:00:00Z') });
    expect(fifteen.code).toBe(1);
    expect(fifteen.regels[0]).toBe('backlog: Node 26.13.0, allowed 26.13.1, behind since 2026-11-11 (15 days)');
  });

  test('toolchain-bewaking/AC-1: a release exactly 7 days old counts as a successor, 6 days old does not', async () => {
    const sources = { node: node(['26.13.2', '2026-11-18'], ['26.13.1', '2026-10-01'], ['26.13.0', '2026-09-01']) };
    const seven = await check({ pins: PIN, bron: sources, nu: Date.parse('2026-11-25T00:00:00Z'), args: ['--json'] });
    expect(JSON.parse(seven.tekst)).toMatchObject({
      achterstand: [{ toegestaan: '26.13.2', sinds: '2026-10-08', dagen: 48 }],
    });
    const six = await check({ pins: PIN, bron: sources, nu: Date.parse('2026-11-24T23:59:00Z'), args: ['--json'] });
    expect(JSON.parse(six.tekst)).toMatchObject({ achterstand: [{ toegestaan: '26.13.1', dagen: 47 }] });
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
    expect(binnen(version, leesBereik(range))).toBe(expected);
  });
});
