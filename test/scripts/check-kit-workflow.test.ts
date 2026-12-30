import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { inKooi } from '../../scripts/kit/cage.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { capability } from '../setup/capability.ts';
import { expectAbsent } from '../support/absence.ts';

// Spec check-kit, "The workflow": it runs on `pull_request_target`, so it may run only code of the default branch.

const ROOT = path.join(import.meta.dirname, '../..');
const FILE = 'starter/github/workflows/kit.yml';

/** The lines of a block of YAML below the line that `head` matches, without comments and empty lines. */
function block(lines: readonly string[], head: RegExp): string[] {
  const start = lines.findIndex((line) => head.test(line));
  if (start === -1) return [];
  const indent = (line: string) => line.length - line.trimStart().length;
  const own = indent(lines[start] ?? '');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => indent(line) <= own);
  return (end === -1 ? rest : rest.slice(0, end)).map((line) => line.trim());
}

/** The text of every `run:`, on one line or as a block. */
function runs(lines: readonly string[]): string[] {
  return lines.flatMap((line, at) => {
    const found = /^(\s*(?:- )?)run:\s*(.*)$/.exec(line);
    if (found === null) return [];
    const [, lead = '', value = ''] = found;
    if (!/^[|>]/.test(value)) return [value];
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((next) => next.length - next.trimStart().length <= lead.length);
    return [(end === -1 ? rest : rest.slice(0, end)).join('\n')];
  });
}

describe('kit.yml', () => {
  test('check-kit/AC-33: only the default branch runs, read-only, without install or secrets', () => {
    if (!inTemplate(ROOT)) return;
    expect(existsSync(path.join(ROOT, FILE)), `${FILE} is there`).toBe(true);
    const text = readFileSync(path.join(ROOT, FILE), 'utf8');
    const lines = text.split('\n').filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
    const code = lines.join('\n');

    // Only one trigger, with its default types.
    expect(block(lines, /^on:\s*$/)).toEqual(['pull_request_target:']);
    expect(code.match(/^\s*permissions:.*$/gm)?.map((line) => line.trim())).toEqual(['permissions:']);
    expect(block(lines, /^\s*permissions:\s*$/)).toEqual(['contents: read']);
    // One checkout: the default branch by name, without kept credentials.
    expect(code.match(/uses: actions\/checkout@/g)).toHaveLength(1);
    expect(code.match(/^\s*ref: .*$/gm)?.map((line) => line.trim())).toEqual([
      'ref: ${{ github.event.repository.default_branch }}',
    ]);
    expect(code).toMatch(/^\s*persist-credentials: false\s*$/m);
    // One node call, the check itself, as the last step.
    const scripts = runs(lines);
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.join('\n').match(/(^|[\s;&|(])node(\s|$)/gm)).toHaveLength(1);
    const last = code.split(/\n(?= +- (?:name|uses|run):)/).at(-1) ?? '';
    expect(last).toMatch(/run: node scripts\/kit\/check-kit\.mjs\s*$/);
    // No install, no secrets and no value of the event inside a shell.
    expectAbsent(code, /\b(?:pnpm|npm|npx|yarn|corepack)\b/, {
      recognizes: ['run: pnpm install', 'npm ci', 'npx tsc', 'yarn', 'corepack enable'],
      allows: ['install_args: node'],
    });
    expect(code).not.toContain('secrets.');
    expect(scripts.filter((script) => script.includes('${{'))).toEqual([]);
  });
});

/** The lines of the workflow without comments and empty lines. */
function workflow(): string[] {
  expect(existsSync(path.join(ROOT, FILE)), `${FILE} is there`).toBe(true);
  const text = readFileSync(path.join(ROOT, FILE), 'utf8');
  return text.split('\n').filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
}

/** What GitHub would put in the environment of a step, by the expression of the workflow. */
function environment(lines: readonly string[], head: string): Record<string, string> {
  const values: Readonly<Record<string, string>> = {
    'github.event.pull_request.number': '7',
    'github.event.pull_request.head.sha': head,
    'github.repository': 'acme/app',
    'github.token': 'none',
  };
  const pairs = lines.flatMap((line) => {
    const [, name, expression] = /^\s*(\w+): \$\{\{ *([\w.]+) *\}\}\s*$/.exec(line) ?? [];
    return name === undefined || expression === undefined ? [] : [[name, values[expression] ?? ''] as const];
  });
  return Object.fromEntries(pairs);
}

/** One key of a YAML mapping with its value on the line and the lines below it. */
interface Key {
  key: string;
  value: string;
  body: string[];
}

/** The keys at this indent, without comments after a value. */
function keys(lines: readonly string[], indent: number): Key[] {
  const found: Key[] = [];
  for (const line of lines) {
    const at = line.length - line.trimStart().length;
    if (at !== indent) {
      found.at(-1)?.body.push(line);
      continue;
    }
    const [key = '', ...rest] = line.trim().split(':');
    found.push({ key, value: rest.join(':').replace(/ #.*$/, '').trim(), body: [] });
  }
  return found;
}

const names = (list: readonly Key[]): string[] => list.map(({ key }) => key);
const under = (list: readonly Key[], name: string): string[] => list.find(({ key }) => key === name)?.body ?? [];

/** A step without its name: an action without its pin, a map as its lines, a block of shell as `|`. */
function step(lines: readonly string[]): Record<string, string | string[]> {
  return Object.fromEntries(
    keys(lines, 8)
      .filter(({ key }) => key !== 'name')
      .map(({ key, value, body }): [string, string | string[]] => {
        if (key === 'uses') return [key, value.replace(/@.*$/, '')];
        if (key === 'with' || key === 'env') return [key, body.map((line) => line.trim())];
        return [key, value];
      }),
  );
}

/** The steps of the lines below `steps:`; the dash counts as indent. */
function steps(lines: readonly string[]) {
  return lines
    .join('\n')
    .split(/\n(?= {6}- )/)
    .map((chunk) => step(chunk.replace(/^ {6}- /, '        ').split('\n')));
}

describe('kit.yml, the whole of it', () => {
  test('check-kit/AC-33: one job with exactly these four steps, and nothing that skips or forgives one', () => {
    if (!inTemplate(ROOT)) return;
    const top = keys(workflow(), 0);
    const jobs = keys(under(top, 'jobs'), 2);
    const job = keys(jobs[0]?.body ?? [], 4);

    expect(names(top)).toEqual(['name', 'on', 'permissions', 'concurrency', 'jobs']);
    expect(names(jobs)).toEqual(['check-kit']);
    expect(names(job)).toEqual(['name', 'runs-on', 'timeout-minutes', 'steps']);
    expect(steps(under(job, 'steps'))).toEqual([
      {
        uses: 'actions/checkout',
        with: ['ref: ${{ github.event.repository.default_branch }}', 'persist-credentials: false', 'fetch-depth: 0'],
      },
      {
        env: [
          'TOKEN: ${{ github.token }}',
          'PR_NUMBER: ${{ github.event.pull_request.number }}',
          'HEAD_SHA: ${{ github.event.pull_request.head.sha }}',
        ],
        run: '|',
      },
      { uses: 'jdx/mise-action', with: ['version: template', 'install_args: node'] },
      { env: ['REPO: ${{ github.repository }}'], run: 'node scripts/kit/check-kit.mjs' },
    ]);
  });
});

const made: string[] = [];
afterAll(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const EVENT_HEAD = 'a'.repeat(40);

/** Runs the step that fetches the PR, in the cage, with a `git` that only logs and answers `fetched`. */
function fetchStep(lines: readonly string[], fetched: string) {
  const step = lines
    .join('\n')
    .split(/\n(?= +- )/)
    .find((chunk) => chunk.includes('refs/check-kit/pr'));
  const [script = 'exit 99'] = runs(step?.split('\n') ?? []);
  const dir = mkdtempSync(path.join(tmpdir(), 'ck-wf-'));
  made.push(dir);
  const stub = `#!/bin/sh\nprintf '%s\\n' "$*" >> '${dir}/git.log'\ncase " $* " in *" rev-parse "*) echo '${fetched}';; esac\n`;
  writeFileSync(path.join(dir, 'git'), stub);
  chmodSync(path.join(dir, 'git'), 0o755);
  const env = { ...environment(lines, EVENT_HEAD), PATH: `${dir}:/usr/bin:/bin` };
  const result = inKooi(`set -eo pipefail\n${script}`, { worktree: dir, env });
  const log = path.join(dir, 'git.log');
  const calls = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  return { status: result.status, calls, script };
}

describe('kit.yml, the run', () => {
  test('check-kit/AC-33: it takes the whole history, ends after 5 minutes and runs once at a time per PR', () => {
    if (!inTemplate(ROOT)) return;
    const lines = workflow();
    const code = lines.join('\n');

    expect(code).toMatch(/^\s*fetch-depth: 0\s*$/m);
    expect(code.match(/^\s*timeout-minutes: .*$/gm)?.map((line) => line.trim())).toEqual(['timeout-minutes: 5']);
    expect(block(lines, /^\s*concurrency:\s*$/).join('\n')).toMatch(
      /^group: .*\$\{\{ *github\.event\.pull_request\.number *\}\}/m,
    );
    // The check gets the name of the repository and nothing else.
    const last = code.split(/\n(?= +- (?:name|uses|run|env):)/).at(-1) ?? '';
    expect(block(last.split('\n'), /^\s*(?:- )?env:\s*$/)).toEqual(['REPO: ${{ github.repository }}']);
  });

  test('check-kit/AC-33: a fetched head that is not that of the event is refused', (ctx) => {
    if (!inTemplate(ROOT)) return;
    ctx.skip(capability('cage').missing, capability('cage').message);
    const lines = workflow();

    const same = fetchStep(lines, EVENT_HEAD);
    const moved = fetchStep(lines, 'b'.repeat(40));

    expect(same.status).toBe(0);
    // Every git call of the step: no other one may touch the checkout.
    const header = `AUTHORIZATION: basic ${Buffer.from('x-access-token:none').toString('base64')}`;
    const calls = [
      `-c http.https://github.com/.extraheader=${header} fetch --no-tags --quiet origin +refs/pull/7/head:refs/check-kit/pr`,
      'rev-parse refs/check-kit/pr',
    ];
    expect(same.calls).toEqual(calls);
    // A git called by its path would pass by the stub.
    expectAbsent(same.script, /\/git(?![\w./-])/, {
      recognizes: ['/usr/bin/git checkout x', './git reset'],
      allows: ['https://github.com/'],
    });
    expect(moved.calls).toEqual(calls);
    expect(moved.status).not.toBe(0);
  });
});
