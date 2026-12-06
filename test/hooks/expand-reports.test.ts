import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import { checkEnv } from '../../rails/hooks/lib/check-env.mjs';
import { meldingOpdracht } from '../../rails/hooks/lib/melding.mjs';
import { schaduwRegel } from '../../rails/hooks/lib/meting.mjs';
import { anker } from '../../rails/hooks/lib/objecten.mjs';
import { toolchainHerstel } from '../../rails/hooks/lib/toolchain-herstel.mjs';
import { subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';
import { envWith, envWithout } from '../support/env-pairs.ts'; // GEWIJZIGD (english-conversion-expand/AC-44)

// Spec english-conversion-expand, deel I (hook reports and agent-read words): AC-24 the reviewer report at stop, AC-25
// metrics records, KIT_NOTIFY (and its D23 clash with KIT_MELDING) and the unread RAILS_ANCHOR (D25). The Dutch and English test data lives in the fixture files of
// test/scripts/fixtures/english-conversion/expand/deel-i/; this file holds none.
const REPO = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(REPO, 'test/scripts/fixtures/english-conversion/expand/deel-i');
const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8');

type Pair = [string, string];
interface Reports {
  clean: Pair[];
  evidence: Pair[];
  reservation: Pair[];
  mixedEvidence: Pair[];
  notAReport: string[];
  notEvidence: string[];
  notReservation: string[];
}
interface Metrics {
  session: string;
  branch: string;
  time: string;
  dutch: { shadowEvent: string; mainRole: string };
  english: { shadowEvent: string; mainRole: string };
}
interface EnvNames {
  notify: { name: string; value: string }[];
  anchor: [string, string];
  bothSet: [string, string][];
}
const REPORTS = unsafeCast<Reports>(
  JSON.parse(fixture('reports.json')),
  'fixture reports.json has the shape of Reports',
);
const METRICS = unsafeCast<Metrics>(
  JSON.parse(fixture('metrics.json')),
  'fixture metrics.json has the shape of Metrics',
);
const ENV_NAMES = unsafeCast<EnvNames>(
  JSON.parse(fixture('env-names.json')),
  'fixture env-names.json has the shape of EnvNames',
);

const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function tmp(prefix: string): string {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
}

// --- AC-24: reviewer report at stop (the shape of werkstraat-runnerbewijs.test.ts) -----------------------------------

const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const FENCE = '```';
const DB_DIFF = ['db/migrations/x.sql'];

function stop(report: string, changed: readonly string[]): { stdout?: string } {
  const deps = {
    run: (command: string, args: readonly string[]) =>
      [command, ...args].join(' ') === 'git rev-parse HEAD'
        ? { code: 0, output: `${HEAD}\n` }
        : { code: 0, output: '' },
    changed: () => [...changed],
    read: () => null,
  };
  return subagentStop({ agent_type: 'reviewer', last_assistant_message: report }, deps);
}
const blocked = (result: { stdout?: string }): boolean =>
  result.stdout !== undefined && result.stdout.includes('"block"');
const first = <T>(list: readonly T[]): T => {
  const item = list[0];
  if (item === undefined) throw new Error('fixture list is empty');
  return item;
};
const withSha = (text: string, sha = 'abcdef1'): string => text.replaceAll('{sha}', sha);
const codeBlock = (inner: string): string => `${FENCE}\n${inner}\n${FENCE}`;

describe('english-conversion-expand/AC-24: reviewer report at stop', () => {
  test('english-conversion-expand/AC-24: "## Findings" is read like "## Bevindingen" on a diff without runner paths', () => {
    for (const [dutch, english] of REPORTS.clean) {
      expect(stop(dutch, ['src/x.ts']), `Dutch form: ${dutch}`).toStrictEqual({});
      expect(stop(english, ['src/x.ts']), `English form: ${english}`).toStrictEqual({});
    }
  });

  test('english-conversion-expand/AC-24: "Runner evidence: … green on …" gives the same result as "Runnerbewijs: … groen op …"', () => {
    const [clean_nl, clean_en] = first(REPORTS.clean);
    for (const [dutch, english] of REPORTS.evidence) {
      expect(stop(`${clean_nl}\n${withSha(dutch)}`, DB_DIFF), `Dutch form: ${dutch}`).toStrictEqual({});
      expect(stop(`${clean_en}\n${withSha(english)}`, DB_DIFF), `English form: ${english}`).toStrictEqual({});
    }
  });

  test('english-conversion-expand/AC-24: English runner evidence on another sha than HEAD blocks, as the Dutch form does', () => {
    const [clean_nl, clean_en] = first(REPORTS.clean);
    const [dutch, english] = first(REPORTS.evidence);
    expect(blocked(stop(`${clean_nl}\n${withSha(dutch, '1234567')}`, DB_DIFF))).toBe(true);
    expect(blocked(stop(`${clean_en}\n${withSha(english, '1234567')}`, DB_DIFF))).toBe(true);
  });

  test('english-conversion-expand/AC-24: "approved subject to runner checks" with the checks in a code block lets the report through', () => {
    const [clean_nl, clean_en] = first(REPORTS.clean);
    for (const [dutch, english] of REPORTS.reservation) {
      const block = codeBlock('pnpm test:db');
      expect(stop(`${clean_nl}\n${dutch}\n${block}`, DB_DIFF), `Dutch form: ${dutch}`).toStrictEqual({});
      expect(stop(`${clean_en}\n${english}\n${block}`, DB_DIFF), `English form: ${english}`).toStrictEqual({});
    }
  });

  test('english-conversion-expand/AC-24: the English reservation without the checks in a code block still blocks', () => {
    const [, clean_en] = first(REPORTS.clean);
    const [, english] = first(REPORTS.reservation);
    expect(blocked(stop(`${clean_en}\n${english}\npnpm test:db`, DB_DIFF))).toBe(true);
    expect(blocked(stop(`${clean_en}\n${english}\n${codeBlock('pnpm ui:check')}`, DB_DIFF))).toBe(true);
  });

  test('english-conversion-expand/AC-24: each keyword is read on its own in a mixed-language report', () => {
    for (const [heading, evidence] of REPORTS.mixedEvidence)
      expect(stop(`${heading}\n${withSha(evidence)}`, DB_DIFF), evidence).toStrictEqual({});
  });

  test('english-conversion-expand/AC-24: only the three English report forms are parsed, other wordings are not', () => {
    const [, clean_en] = first(REPORTS.clean);
    for (const report of REPORTS.notAReport) expect(blocked(stop(report, ['src/x.ts'])), report).toBe(true);
    for (const evidence of REPORTS.notEvidence)
      expect(blocked(stop(`${clean_en}\n${withSha(evidence)}`, DB_DIFF)), evidence).toBe(true);
    for (const reservation of REPORTS.notReservation)
      expect(blocked(stop(`${clean_en}\n${reservation}\n${codeBlock('pnpm test:db')}`, DB_DIFF)), reservation).toBe(
        true,
      );
  });
});

// --- AC-25: metrics records ---------------------------------------------------------------------------------------------

const METING_DIR_ENV = { METING_GH: 'false' };

function store(kind: 'dutch' | 'english'): string {
  const dir = tmp('expand-metrics-');
  const names = METRICS[kind];
  const base = { t: METRICS.time, s: METRICS.session, b: METRICS.branch, a: names.mainRole };
  const records = [
    { ...base, e: 'UserPromptSubmit' },
    { ...base, e: 'PreToolUse', tool: 'Bash', id: 'tool-1', k: 'git status' },
    { ...base, e: names.shadowEvent, c: 'some-check', k: 'git push' },
    { ...base, e: names.shadowEvent, c: 'some-check', k: 'pnpm test' },
    { ...base, e: 'Stop' },
  ];
  writeFileSync(path.join(dir, `${METRICS.session}.jsonl`), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`);
  return dir;
}

function meting(dir: string, ...args: string[]): string {
  const cwd = tmp('expand-metrics-cwd-');
  const result = spawnSync('node', [path.join(REPO, 'scripts/kit/meting.mjs'), ...args], {
    cwd,
    encoding: 'utf8',
    env: envWith(process.env, { METING_DIR: dir, ...METING_DIR_ENV }), // GEWIJZIGD (english-conversion-expand/AC-44)
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

describe('english-conversion-expand/AC-25: metrics records', () => {
  test('english-conversion-expand/AC-25: scripts/kit/meting.mjs counts a "Shadow" record nowhere, like "Schaduw", and reads "main-session" like "hoofdsessie"', () => {
    const dutch = meting(store('dutch'), '--json');
    const english = meting(store('english'), '--json');

    expect(english).toBe(dutch);
    const sessions = unsafeCast<Record<string, { weigeringen?: number }>>(
      JSON.parse(english),
      'meting --json maps a session to its counts',
    );
    expect(Object.keys(sessions).length, 'the English store is read').toBeGreaterThan(0);
  });

  test('english-conversion-expand/AC-25: the text overview gives the same result for both', () => {
    expect(meting(store('english'))).toBe(meting(store('dutch')));
  });

  test('english-conversion-expand/AC-25: scripts/kit/meting-schaduw.mjs (--schaduw) counts "Shadow" records like "Schaduw" records', () => {
    const dutch = meting(store('dutch'), '--schaduw', '--json');
    const english = meting(store('english'), '--schaduw', '--json');

    expect(english).toBe(dutch);
    const rows = unsafeCast<{ schaduw: { naam: string; treffers: number }[] }>(
      JSON.parse(english),
      'meting --schaduw --json has a schaduw array',
    ).schaduw;
    expect(rows.find((row) => row.naam === 'some-check')?.treffers, 'both English hits are counted').toBe(2);
  });

  test('english-conversion-expand/AC-25: rails/hooks/lib/meting.mjs writes no shadow record for a payload that is itself called Shadow', () => {
    const now = new Date(METRICS.time);
    const cwd = tmp('expand-metrics-payload-');
    for (const event of [METRICS.dutch.shadowEvent, METRICS.english.shadowEvent])
      expect(schaduwRegel({ hook_event_name: event, session_id: 's-1', cwd }, 'some-check', now), event).toBeNull();
  });

  test('english-conversion-expand/AC-25: a "Shadow" record never counts as a hook event in the overview totals', () => {
    const only = (kind: 'dutch' | 'english'): string => {
      const dir = tmp('expand-metrics-only-shadow-');
      const base = { t: METRICS.time, s: METRICS.session, b: METRICS.branch, a: METRICS[kind].mainRole };
      writeFileSync(
        path.join(dir, `${METRICS.session}.jsonl`),
        `${JSON.stringify({ ...base, e: METRICS[kind].shadowEvent, c: 'some-check', k: 'git push' })}\n`,
      );
      return meting(dir, '--json');
    };

    expect(only('english')).toBe(only('dutch'));
  });
});

describe('english-conversion-expand/AC-25: KIT_NOTIFY beside KIT_MELDING', () => {
  const listener = (): boolean => true;
  const options = (env: Record<string, string>) => ({ env, heeft: listener });
  const payload = { title: 'Title', message: 'Waiting' };

  test('english-conversion-expand/AC-25: the notification is sent when neither name is set (the negative control)', () => {
    expect(meldingOpdracht(payload, options({}))?.command).toBe('notify-send');
  });

  test('english-conversion-expand/AC-25: each name with its off value sends no notification, also under WSL', () => {
    for (const { name, value } of ENV_NAMES.notify) {
      expect(meldingOpdracht(payload, options({ [name]: value })), `${name}=${value}`).toBeNull();
      expect(
        meldingOpdracht(payload, options({ [name]: value, WSL_DISTRO_NAME: 'Ubuntu' })),
        `${name}=${value} on WSL`,
      ).toBeNull();
    }
  });

  test('english-conversion-expand/AC-25: any other value of either name does not switch the notification off', () => {
    for (const { name } of ENV_NAMES.notify)
      expect(meldingOpdracht(payload, options({ [name]: 'on' })), `${name}=on`).not.toBeNull();
  });
});

describe('english-conversion-expand/AC-25: KIT_MELDING and KIT_NOTIFY both set (D23)', () => {
  const MESSAGE = 'environment: "KIT_MELDING" and "KIT_NOTIFY" both set';
  const payload = { title: 'Title', message: 'Waiting' };
  const bothSet = ENV_NAMES.bothSet;

  function entry(env: Record<string, string>): { status: number | null; stdout: string; stderr: string } {
    const base = envWithout(process.env, 'WSL_DISTRO_NAME', 'WSL_INTEROP', 'KIT_MELDING', 'KIT_NOTIFY'); // GEWIJZIGD (english-conversion-expand/AC-44)
    const result = spawnSync(process.execPath, [path.join(REPO, 'rails/hooks/melding.mjs')], {
      cwd: REPO,
      input: JSON.stringify(payload),
      encoding: 'utf8',
      env: { ...base, ...env },
      timeout: 10_000,
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  test('english-conversion-expand/AC-25: meldingOpdracht returns no command for every pair of values set under both names', () => {
    const options = { env: {}, heeft: () => true };
    for (const [melding, notify] of bothSet)
      expect(
        meldingOpdracht(payload, { ...options, env: { KIT_MELDING: melding, KIT_NOTIFY: notify } }),
        `KIT_MELDING=${melding} KIT_NOTIFY=${notify}`,
      ).toBeNull();
  });

  test('english-conversion-expand/AC-25: the hook writes exactly the D23 error to stderr and sends nothing, for equal, different and off/on values', async () => {
    for (const [melding, notify] of bothSet) {
      const dir = tmp('expand-melding-');
      const log = path.join(dir, 'log');
      const stub = path.join(dir, 'notify-send');
      writeFileSync(stub, `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n`);
      chmodSync(stub, 0o755);

      const result = entry({
        PATH: `${dir}${path.delimiter}${process.env['PATH'] ?? ''}`,
        KIT_MELDING: melding,
        KIT_NOTIFY: notify,
      });
      await new Promise((resolve) => setTimeout(resolve, 300));

      const label = `KIT_MELDING=${melding} KIT_NOTIFY=${notify}`;
      expect(result.stderr.replace(/\n$/, ''), label).toBe(MESSAGE);
      expect(result.status, `${label}: fail-open`).toBe(0);
      expect(result.stdout, label).toBe('');
      expect(existsSync(log), `${label}: nothing is sent`).toBe(false);
    }
  });

  test('english-conversion-expand/AC-25: an empty KIT_MELDING counts as unset: with KIT_NOTIFY=off no D23 error, nothing sent', async () => {
    const dir = tmp('expand-melding-');
    const log = path.join(dir, 'log');
    const stub = path.join(dir, 'notify-send');
    writeFileSync(stub, `#!/bin/sh\nprintf '%s\\n' "$@" > '${log}'\n`);
    chmodSync(stub, 0o755);

    const result = entry({
      PATH: `${dir}${path.delimiter}${process.env['PATH'] ?? ''}`,
      KIT_MELDING: '',
      KIT_NOTIFY: 'off',
    });
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(result.status, 'fail-open').toBe(0);
    expect(result.stderr, 'no D23 error').toBe('');
    expect(existsSync(log), 'nothing is sent').toBe(false);
  });
});

describe('english-conversion-expand/AC-25: RAILS_ANCHOR changes nothing beside RAILS_ANKER', () => {
  const [dutchName, englishName] = ENV_NAMES.anchor;
  const SHA = 'a'.repeat(40);

  test('english-conversion-expand/AC-25: rails/hooks/lib/objecten.mjs anker() reads only RAILS_ANKER (D25)', () => {
    vi.stubEnv(dutchName, SHA);
    vi.stubEnv(englishName, '');
    expect(anker(), dutchName).toBe(SHA);
    vi.stubEnv(dutchName, '');
    expect(anker(), 'neither name').toBeNull();
  });

  test('english-conversion-expand/AC-25: a set RAILS_ANCHOR changes nothing for anker(), alone or next to RAILS_ANKER', () => {
    vi.stubEnv(dutchName, '');
    vi.stubEnv(englishName, SHA);
    expect(anker(), `${englishName} alone`).toBeNull();
    for (const other of [SHA, 'b'.repeat(40)]) {
      vi.stubEnv(dutchName, SHA);
      vi.stubEnv(englishName, other);
      expect(anker(), `${englishName}=${other.slice(0, 1)} beside ${dutchName}`).toBe(SHA);
    }
  });

  test('english-conversion-expand/AC-25: checkEnv still removes RAILS_ANKER and gives RAILS_ANCHOR no special treatment', () => {
    expect(checkEnv({ PATH: '/bin', [dutchName]: SHA }, undefined)).toStrictEqual({ PATH: '/bin' });
    expect(checkEnv({ PATH: '/bin', [dutchName]: SHA, [englishName]: SHA }, undefined)).toStrictEqual({
      PATH: '/bin',
      [englishName]: SHA,
    });
    expect(checkEnv({ PATH: '/bin', [englishName]: SHA }, { A: '1' })).toStrictEqual({
      PATH: '/bin',
      [englishName]: SHA,
      A: '1',
    });
  });

  // The toolchain recovery hook reads its anchor from the hook environment. A work directory whose install input differs
  // from the anchor commit ends in the one-line "differs from main" report; without a readable anchor it says there is none.
  const GIT_ENV = {
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
  };
  function git(cwd: string, ...args: string[]): string {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  }

  function workdir(): { root: string; env: Record<string, string | undefined>; anchor: string } {
    const root = tmp('expand-th-root-');
    const home = tmp('expand-th-home-');
    const stubs = tmp('expand-th-stubs-');
    const files: Record<string, string> = {
      'package.json': JSON.stringify({ name: 'x', packageManager: 'pnpm@12.21.0' }),
      'mise.toml': '[tools]\nnode = "26.13.0"\n',
      'scripts/cloud-setup.sh': '#!/bin/bash\nexit 0\n',
      'scripts/kit/toolchain.mjs': '// kit\n',
    };
    git(root, 'init', '-q', '-b', 'main');
    for (const [rel, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      writeFileSync(path.join(root, rel), content);
    }
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'anchor');
    const anchor = git(root, 'rev-parse', 'HEAD');
    mkdirSync(path.join(root, 'node_modules/typescript'), { recursive: true });
    writeFileSync(path.join(root, 'node_modules/.modules.yaml'), '{}');
    writeFileSync(path.join(root, 'node_modules/typescript/package.json'), '{}');
    writeFileSync(path.join(stubs, 'pnpm'), '#!/bin/sh\necho 11.28.2\n');
    chmodSync(path.join(stubs, 'pnpm'), 0o755);
    writeFileSync(path.join(root, 'scripts/kit/toolchain.mjs'), '// changed\n');
    const env = {
      PATH: `${stubs}${path.delimiter}${process.env['PATH'] ?? ''}`,
      HOME: home,
      CLAUDE_CODE_REMOTE: 'true',
      ...GIT_ENV,
    };
    return { root, env, anchor };
  }

  async function recover(env: Record<string, string | undefined>, root: string): Promise<string> {
    const result = await toolchainHerstel({ source: 'startup', cwd: root }, { root, env });
    expect(result.exit ?? 0).toBe(0);
    return result.stdout ?? '';
  }

  test('english-conversion-expand/AC-25: rails/hooks/lib/toolchain-herstel.mjs compares the install input with RAILS_ANKER only', async () => {
    const w = workdir();
    const dutch = await recover({ ...w.env, [dutchName]: w.anchor }, w.root);

    expect(dutch).toContain('scripts/kit/toolchain.mjs');
    expect(dutch).toContain(w.anchor.slice(0, 12));
  }, 60_000);

  test('english-conversion-expand/AC-25: toolchain-herstel ignores RAILS_ANCHOR: alone it finds no anchor, beside RAILS_ANKER it changes nothing', async () => {
    const w = workdir();
    const dutch = await recover({ ...w.env, [dutchName]: w.anchor }, w.root);
    const alone = await recover({ ...w.env, [englishName]: w.anchor }, w.root);
    const both = await recover({ ...w.env, [dutchName]: w.anchor, [englishName]: 'b'.repeat(40) }, w.root);

    expect(alone).toContain('geen anker');
    expect(alone).not.toContain('scripts/kit/toolchain.mjs');
    expect(both).toBe(dutch);
  }, 60_000);
});
