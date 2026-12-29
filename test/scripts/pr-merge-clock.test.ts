import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { packageHash, verdictsDir } from '../../rails/hooks/lib/review-verdict.mjs';
import * as landing from '../../scripts/kit/pr-merge.mjs';

// Spec agent-samenvoegen/AC-19: the clock does not matter. (a) on the functions with a fake API, (b) the script itself in a
// temporary repository with a fake `gh` first on PATH and a fixed clock. Nothing reaches GitHub.
const ROOT = path.join(import.meta.dirname, '../..');
const MODULE = path.join(ROOT, 'scripts/kit/pr-merge.mjs');
const REPO = 'BramLambertJansen/template';
const MAIN = 'b'.repeat(40);
const ACTIONS = 15368;
const REQUIRED = ['gate:fast', 'check-core'];
const BEFORE = '2026-12-31T23:59:59Z';
const AFTER = '2027-01-01T00:00:00Z';
const GATES: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
const FLOOR: unknown = JSON.parse(readFileSync(path.join(ROOT, '.kit/floor.json'), 'utf8'));
const RETRIED = 'refused then retried';
const NOTICE = `NOT MEASURED (ADR 0123): ${RETRIED}; accepted because the PR changes only documents`;
const PATH_REASON = 'touches a protected path (package.json): the owner lands it';
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64');

const reviewPackage = (retried: string): string =>
  [
    '# Review package',
    '',
    '## Route',
    '',
    'Chosen: lite: a typo',
    'minimum route: lite',
    '',
    '## Signals',
    '',
    '- tests deleted: 0',
    `- ${RETRIED}: ${retried}`,
    '',
  ].join('\n');
const UNMEASURED = reviewPackage('unknown (no measurement data)');
const MEASURED = reviewPackage('0');

const check = (name: string, sha: string) => ({
  id: 1,
  name,
  head_sha: sha,
  status: 'completed',
  conclusion: 'success',
  app: { id: ACTIONS },
});

/** Every endpoint of one PR of one file on which each condition but the path check passes. */
function world(file: string, head: string, pr: { body: string; gates: unknown }): Record<string, unknown> {
  return {
    [`repos/${REPO}/branches/main`]: { commit: { sha: MAIN } },
    [`repos/${REPO}/contents/.claude/gates.json?ref=${MAIN}`]: { content: b64(pr.gates) },
    [`repos/${REPO}/contents/.claude/decisions.json?ref=${MAIN}`]: { content: b64({ requiredChecks: REQUIRED }) },
    [`repos/${REPO}/contents/.kit/floor.json?ref=${MAIN}`]: { content: b64(FLOOR) },
    [`repos/${REPO}/pulls/7`]: {
      state: 'open',
      draft: false,
      body: pr.body,
      base: { ref: 'main' },
      head: { sha: head, repo: { full_name: REPO } },
    },
    [`repos/${REPO}/pulls/7/files`]: [{ filename: file, status: 'modified' }],
    [`repos/${REPO}/pulls/7/reviews`]: [],
    [`repos/${REPO}/pulls/7/comments`]: [],
    [`repos/${REPO}/commits/${head}/check-runs`]: { check_runs: REQUIRED.map((name) => check(name, head)) },
    [`repos/${REPO}/commits/${MAIN}/check-runs?filter=all`]: { check_runs: [check('gate:fast', MAIN)] },
  };
}

const HEAD = 'a'.repeat(40);

/** `mergeVerdict` with the key `nu` left over from the old caller, or without it. */
function verdictAt(file: string, packageText: string, moment: string | undefined) {
  const answer = packageText === UNMEASURED ? `\n\n## Signals\n\n${RETRIED}: not measured\n` : '';
  const w = world(file, HEAD, { body: `Route: lite: a typo${answer}`, gates: GATES });
  const api = (endpoint: string) => {
    const key = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    if (key === `repos/${REPO}/contents/.claude/gates.app.json?ref=${MAIN}`)
      throw new Error('gh: Not Found (HTTP 404)');
    if (!(key in w)) throw new Error(`unknown endpoint ${key}`);
    return w[key];
  };
  const leftover = moment === undefined ? {} : { nu: new Date(moment) };
  return landing.mergeVerdict(api, {
    repo: REPO,
    nummer: 7,
    head: HEAD,
    branch: 'feat/x',
    pakketten: [`feat-x-${HEAD.slice(0, 7)}.md`],
    packageText,
    verdicts: [{ verdict: 'approved', package: packageHash(packageText) }],
    ...leftover,
  });
}

const MOMENTS = [
  ['nu before 2027', BEFORE],
  ['nu from 2027', AFTER],
  ['no nu', undefined],
] as const;

describe('agent-samenvoegen/AC-19: a leftover nu changes nothing', () => {
  test.each(['TIJDELIJK_TOT', 'tijdelijkActief'])('pr-merge.mjs has no export %s', (name) => {
    expect(Object.keys(landing)).toContain('mergeVerdict');
    expect(Object.keys(landing)).not.toContain(name);
  });

  test.each(MOMENTS)('package.json is refused with the path reason, %s', (_name, moment) => {
    expect(verdictAt('package.json', MEASURED, moment)).toStrictEqual({ redenen: [PATH_REASON], notities: [] });
  });

  test.each(MOMENTS)('the docs-only PR with "not measured" lands with its notice, %s', (_name, moment) => {
    expect(verdictAt('docs/plans/a.md', UNMEASURED, moment)).toStrictEqual({ redenen: [], notities: [NOTICE] });
  });
});

const made: string[] = [];
const temp = (prefix: string): string => {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  made.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

// Loaded with `node --import` before the script: every "now" of that process is FIXED_NOW.
const CLOCK = `const fixed = Date.parse(process.env.FIXED_NOW);
const Real = Date;
globalThis.Date = class extends Real {
  constructor(...args) {
    super(...(args.length === 0 ? [fixed] : args));
  }
  static now() {
    return fixed;
  }
};
`;

// Answers `gh api <endpoint>` from world.json and writes every call to calls.log; a PUT only gets recorded.
const FAKE_GH = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
fs.appendFileSync(path.join(__dirname, 'calls.log'), JSON.stringify(args) + '\\n');
if (args.includes('PUT')) process.exit(0);
const world = JSON.parse(fs.readFileSync(path.join(__dirname, 'world.json'), 'utf8'));
const key = String(args[1]).replace(/[?&]per_page=100&page=\\d+$/, '');
if (args.length !== 2 || args[0] !== 'api' || !(key in world)) {
  process.stderr.write('gh: Not Found (HTTP 404)\\n');
  process.exit(1);
}
process.stdout.write(JSON.stringify(world[key]));
`;

/** Only what the run needs: no token, no `gh` config and no proxy of this machine. */
const isolated = (home: string, bin?: string): NodeJS.ProcessEnv => ({
  NODE_ENV: 'test',
  PATH: [bin, process.env['PATH'] ?? '/usr/bin:/bin'].filter(Boolean).join(path.delimiter),
  HOME: home,
  GH_CONFIG_DIR: home,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.invalid',
});

/** A repository that `main()` accepts, with the review package and the approval of its head. */
function repository(dir: string): string {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: dir, env: isolated(dir), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-b', 'feat/x');
  mkdirSync(path.join(dir, '.claude'));
  writeFileSync(path.join(dir, '.claude/gates.json'), '{ "paden": {} }\n');
  git('add', '.claude');
  git('commit', '-m', 'init');
  git('remote', 'add', 'origin', `https://github.com/${REPO}.git`);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const head = git('rev-parse', 'HEAD').trim();
  mkdirSync(path.join(dir, '.reviewpakket'));
  writeFileSync(path.join(dir, `.reviewpakket/feat-x-${head.slice(0, 7)}.md`), MEASURED);
  const verdicts = verdictsDir(path.join(dir, '.git'));
  mkdirSync(verdicts, { recursive: true });
  const record = { verdict: 'approved', package: packageHash(MEASURED) };
  writeFileSync(path.join(verdicts, `${head}-a1.json`), JSON.stringify(record));
  return head;
}

/** `node scripts/kit/pr-merge.mjs 7` for a PR of `file`, with the clock on `moment`. */
function run(file: string, moment: string) {
  const [dir, bin] = [temp('pr-merge-clock-'), temp('pr-merge-gh-')];
  const head = repository(dir);
  const w = world(file, head, { body: 'Route: lite: a typo', gates: GATES });
  writeFileSync(path.join(bin, 'world.json'), JSON.stringify(w));
  writeFileSync(path.join(bin, 'gh'), FAKE_GH, { mode: 0o755 });
  writeFileSync(path.join(bin, 'clock.mjs'), CLOCK);
  const result = spawnSync(process.execPath, ['--import', path.join(bin, 'clock.mjs'), MODULE, '7'], {
    cwd: dir,
    env: { ...isolated(dir, bin), FIXED_NOW: moment },
    encoding: 'utf8',
    timeout: 20_000,
  });
  const log = path.join(bin, 'calls.log');
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  const puts = calls.filter((call) => call.includes('"PUT"')).map((call): unknown => JSON.parse(call));
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls, puts, head };
}

describe('agent-samenvoegen/AC-19: the script itself, on a fixed clock', () => {
  test.each([BEFORE, AFTER])('the clock module fixes the time of the process on %s', (moment) => {
    const dir = temp('pr-merge-clock-check-');
    writeFileSync(path.join(dir, 'clock.mjs'), CLOCK);
    const args = ['--import', path.join(dir, 'clock.mjs'), '-p', 'new Date().toISOString() + " " + Date.now()'];
    const out = execFileSync(process.execPath, args, {
      env: { ...isolated(dir), FIXED_NOW: moment },
      encoding: 'utf8',
    });

    expect(out.trim()).toBe(`${new Date(moment).toISOString()} ${String(Date.parse(moment))}`);
  });

  test.each([BEFORE, AFTER])('package.json on %s: exit 1, the path reason, no notice and no PUT', (moment) => {
    const result = run('package.json', moment);

    expect(result.calls, 'the fake gh answered').not.toEqual([]);
    expect({ status: result.status, stdout: result.stdout, stderr: result.stderr, puts: result.puts }).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: `No merge (ADR 0069):\n- ${PATH_REASON}\n`,
      puts: [],
    });
  });

  test.each([BEFORE, AFTER])('docs/plans/a.md on %s: exit 0 and one PUT', (moment) => {
    const result = run('docs/plans/a.md', moment);

    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(result.puts).toStrictEqual([
      ['api', '-X', 'PUT', `repos/${REPO}/pulls/7/merge`, '-f', 'merge_method=squash', '-f', `sha=${result.head}`],
    ]);
  });
});
