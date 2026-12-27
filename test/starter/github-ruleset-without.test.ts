import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { z } from 'zod';

// Spec kit-update-text, "The ruleset": `github-ruleset.mjs <owner>/<repo> --without <check> …` takes checks out of the
// live ruleset `main` and leaves all the rest. The script runs as in an app, with a fake `gh` on PATH; nothing goes to
// GitHub.
const STARTER = path.join(import.meta.dirname, '../../starter');
const REPO = 'acme/app';
const RUN = { timeout: 30_000 };
const ACTIONS = 15368;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const actions = (context: string) => ({ context, integration_id: ACTIONS });

interface Live {
  checks?: unknown[];
  over?: Record<string, unknown>;
}

/** What is to be written: the six fields, with a parameter that the file does not have. */
function ruleset(checks: unknown[]) {
  const bypassActors: unknown[] = [];
  return {
    name: 'main',
    target: 'branch',
    enforcement: 'active',
    bypass_actors: bypassActors,
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: ['refs/heads/old'] } },
    rules: [
      { type: 'deletion' },
      { type: 'non_fast_forward' },
      { type: 'pull_request', parameters: { required_approving_review_count: 1, set_by_hand: true } },
      {
        type: 'required_status_checks',
        parameters: { do_not_enforce_on_create: true, required_status_checks: checks },
      },
      { type: 'required_signatures' },
    ],
  };
}

/** The answer of GitHub for one ruleset: the six fields and more. */
function answer({ checks = [actions('lint'), actions('gone'), actions('by-hand')], over = {} }: Live = {}) {
  return {
    id: 12,
    node_id: 'RRS_x',
    source_type: 'Repository',
    source: REPO,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    current_user_can_bypass: 'never',
    _links: { self: { href: 'https://api.github.com/x' } },
    ...ruleset(checks),
    ...over,
  };
}

interface Scene {
  /** The text `gh` gives for the one ruleset. */
  live?: string;
  /** What the search for the ruleset `main` finds; empty: none. */
  id?: string;
  /** The checks in `.github/ruleset.json` of the checkout. */
  file?: string[];
  /** The text of that file, when it is not the ruleset with those checks. */
  text?: string;
}

function fakeGh(dir: string, { live, id }: { live: string; id: string }) {
  writeFileSync(path.join(dir, 'live.txt'), live);
  const file = path.join(dir, 'bin/gh');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    file,
    `#!${process.execPath}
const fs = require('node:fs');
const dir = ${JSON.stringify(dir)};
const args = process.argv.slice(2);
const writes = args.some((a) => ['-X', '--method', '--input', '-f', '-F', '--field', '--raw-field'].includes(a));
const input = args.includes('--input') ? fs.readFileSync(0, 'utf8') : '';
fs.appendFileSync(dir + '/calls.log', JSON.stringify({ args, writes, input }) + '\\n');
if (writes) process.stdout.write('{}\\n');
else if (args.includes('repos/${REPO}/rulesets')) process.stdout.write(${JSON.stringify(id === '' ? '' : `${id}\n`)});
else if (args.includes('repos/${REPO}/rulesets/12')) process.stdout.write(fs.readFileSync(dir + '/live.txt', 'utf8'));
else process.exit(1);
`,
  );
  chmodSync(file, 0o755);
}

const callSchema = z.object({ args: z.array(z.string()), writes: z.boolean(), input: z.string() });

/** An app with the script, its ruleset file and the fake `gh`; runs the script with these arguments. */
function run(args: string[], { live = JSON.stringify(answer()), id = '12', file = ['lint'], text }: Scene = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ruleset-without-'));
  dirs.push(dir);
  cpSync(path.join(STARTER, 'scripts'), path.join(dir, 'app/scripts'), { recursive: true });
  mkdirSync(path.join(dir, 'app/.github'));
  writeFileSync(path.join(dir, 'app/.github/ruleset.json'), text ?? JSON.stringify(ruleset(file.map(actions))));
  fakeGh(dir, { live, id });
  const result = spawnSync(process.execPath, [path.join(dir, 'app/scripts/github-ruleset.mjs'), ...args], {
    cwd: path.join(dir, 'app'),
    encoding: 'utf8',
    timeout: RUN.timeout,
    env: { PATH: path.join(dir, 'bin'), HOME: dir },
  });
  const log = path.join(dir, 'calls.log');
  const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  const calls = lines.map((line) => callSchema.parse(JSON.parse(line)));
  const written = calls
    .filter((call) => call.writes)
    .map((call) => ({ args: call.args, body: z.unknown().parse(JSON.parse(call.input)) }));
  return { result: { status: result.status, stdout: result.stdout, stderr: result.stderr }, calls, written };
}

const put = (checks: unknown[]) => ({
  args: ['api', '-X', 'PUT', `repos/${REPO}/rulesets/12`, '--input', '-'],
  body: ruleset(checks),
});

describe('--without takes the named checks out of the live ruleset', () => {
  test('kit-update-text/AC-17: writes it without the check, with all the rest, only the six fields, once', RUN, () => {
    const { result, written } = run([REPO, '--without', 'gone']);

    expect(result).toStrictEqual({
      status: 0,
      stdout: `ruleset main updated on ${REPO}: no longer required: gone\n`,
      stderr: '',
    });
    expect(written).toStrictEqual([put([actions('lint'), actions('by-hand')])]);
  });

  test('kit-update-text/AC-17: two names with spaces and marks go in one call', RUN, () => {
    const odd = 'gate: fast_1.2/3-a';
    const live = JSON.stringify(answer({ checks: [actions('lint'), actions(odd), actions('gone')] }));

    const { result, written } = run([REPO, '--without', odd, 'gone'], { live });

    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(result.stdout).toContain(`ruleset main updated on ${REPO}: no longer required: `);
    expect(result.stdout).toContain(odd);
    expect(result.stdout).toContain('gone');
    expect(written).toStrictEqual([put([actions('lint')])]);
  });
});

/** Exit 1, the line on stderr, and no writing call. */
function expectRefused(args: string[], scene: Scene, line: string) {
  const { result, written } = run(args, scene);
  expect(result).toStrictEqual({ status: 1, stdout: '', stderr: `${line}\n` });
  expect(written).toStrictEqual([]);
}

const WITHOUT = [REPO, '--without', 'gone'];
const inFile = (name: string) =>
  `${name} is still in .github/ruleset.json of this checkout. Are you on the branch of the update? Nothing was written.`;
const refused = (problem: string) => `Ruleset refused:\n- ${problem}`;
const live = (scene: Live): Scene => ({ live: JSON.stringify(answer(scene)) });
const BYPASS = refused('bypass_actors must be an empty list');

describe('--without writes nothing when something is wrong', () => {
  test('kit-update-text/AC-18: the name is in the file', RUN, () => {
    expectRefused([REPO, '--without', 'lint'], {}, inFile('lint'));
  });

  test('kit-update-text/AC-18: one of two names is in the file', RUN, () => {
    expectRefused([REPO, '--without', 'gone', 'lint'], {}, inFile('lint'));
  });

  const noList = { rules: [{ type: 'required_status_checks', parameters: {} }] };

  test.each([
    { what: '{}', text: '{}' },
    { what: 'null', text: 'null' },
    { what: '[]', text: '[]' },
    { what: 'a rule without a list', text: JSON.stringify({ ...ruleset([]), ...noList }) },
  ])('kit-update-text/AC-18: the file of the checkout is $what', RUN, ({ text }) => {
    const { result, calls } = run(WITHOUT, { text });

    expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 1, stdout: '' });
    expect(result.stderr.startsWith('Ruleset refused:\n- '), result.stderr).toBe(true);
    expect(calls).toStrictEqual([]);
  });

  test('kit-update-text/AC-18: the live ruleset has two rules for required checks', RUN, () => {
    const two = ruleset([actions('lint'), actions('gone')]);
    two.rules.push({
      type: 'required_status_checks',
      parameters: { do_not_enforce_on_create: false, required_status_checks: [actions('by-hand')] },
    });

    expectRefused(
      WITHOUT,
      { live: JSON.stringify({ id: 12, ...two }) },
      'The live ruleset main has more than one rule for required checks. Nothing was written.',
    );
  });

  test('kit-update-text/AC-18: there is no ruleset main', RUN, () => {
    expectRefused(WITHOUT, { id: '' }, `${REPO} has no ruleset main. Nothing was written.`);
  });

  test.each([
    { what: 'a bypass actor', scene: live({ over: { bypass_actors: [{ actor_id: 1 }] } }), line: BYPASS },
    { what: 'no bypass_actors', scene: live({ over: { bypass_actors: undefined } }), line: BYPASS },
    {
      what: 'enforcement off',
      scene: live({ over: { enforcement: 'disabled' } }),
      line: refused('enforcement must be active'),
    },
    {
      what: 'a check of another app',
      scene: live({ checks: [actions('gone'), { context: 'other', integration_id: 1 }] }),
      line: refused('every check needs integration_id 15368 (GitHub Actions)'),
    },
    {
      what: 'no other required check',
      scene: live({ checks: [actions('gone')] }),
      line: refused('required_status_checks is empty'),
    },
  ])('kit-update-text/AC-18: the live ruleset has $what', RUN, ({ scene, line }) => {
    expectRefused(WITHOUT, scene, line);
  });

  test.each([
    { what: 'a message of GitHub', body: '{"message":"Not Found"}' },
    { what: 'a list', body: '[]' },
    { what: 'null', body: 'null' },
  ])('kit-update-text/AC-18: the answer is $what', RUN, ({ body }) => {
    expectRefused(WITHOUT, { live: body }, refused('rules is missing'));
  });

  test('kit-update-text/AC-18: the answer is no JSON', RUN, () => {
    const { result, calls, written } = run(WITHOUT, { live: '<html>\n' });

    expect(result).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: 'The answer of GitHub is no JSON. Nothing was written.\n',
    });
    // The ruleset was asked for, so it is the answer that stops it.
    expect(calls.map((call) => call.args).flat()).toContain(`repos/${REPO}/rulesets/12`);
    expect(written).toStrictEqual([]);
  });
});

describe('--without and a check that is no longer required', () => {
  test('kit-update-text/AC-19: nothing to do, exit 0 and no writing call', RUN, () => {
    const { result, written } = run([REPO, '--without', 'absent']);

    expect(result).toStrictEqual({
      status: 0,
      stdout: `ruleset main on ${REPO} does not require absent: nothing to do\n`,
      stderr: '',
    });
    expect(written).toStrictEqual([]);
  });

  test('kit-update-text/AC-19: two that are both not required', RUN, () => {
    const { result, written } = run([REPO, '--without', 'absent', 'away']);

    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({ status: 0, stderr: '' });
    expect(result.stdout).toContain(`ruleset main on ${REPO} does not require `);
    expect(result.stdout).toContain('absent');
    expect(result.stdout).toContain('away');
    expect(result.stdout).toContain(': nothing to do');
    expect(written).toStrictEqual([]);
  });

  test('kit-update-text/AC-19: of two, only the one that is required goes', RUN, () => {
    const { result, written } = run([REPO, '--without', 'absent', 'gone', 'away']);

    expect(result).toStrictEqual({
      status: 0,
      stdout: `ruleset main updated on ${REPO}: no longer required: gone\nnot required, so nothing to take out: absent, away\n`,
      stderr: '',
    });
    expect(written).toStrictEqual([put([actions('lint'), actions('by-hand')])]);
  });

  test.each([
    { what: 'no name', args: [REPO, '--without'] },
    { what: '--without twice', args: [REPO, '--without', 'gone', '--without', 'by-hand'] },
    { what: '--without before the repository', args: ['--without', 'gone', REPO] },
    { what: 'a name with a single quote', args: [REPO, '--without', "go'ne"] },
    { what: 'a name with a double quote', args: [REPO, '--without', 'go"ne'] },
    { what: 'a name with a bracket', args: [REPO, '--without', 'codeql (actions)'] },
    { what: 'a name with a line end', args: [REPO, '--without', 'go\nne'] },
    { what: 'a name that starts with -', args: [REPO, '--without', '-gone'] },
    { what: 'an ordinary name and one of another form', args: [REPO, '--without', 'gone', 'go$ne'] },
  ])('kit-update-text/AC-19: $what gives the usage line with both forms, without a call', RUN, ({ args }) => {
    const { result, calls } = run(args);

    expect({ status: result.status, stdout: result.stdout }).toStrictEqual({ status: 1, stdout: '' });
    expect(result.stderr).toContain('Usage: node scripts/github-ruleset.mjs <owner>/<repo>');
    expect(result.stderr).toContain('--without <check>');
    expect(calls).toStrictEqual([]);
  });
});
