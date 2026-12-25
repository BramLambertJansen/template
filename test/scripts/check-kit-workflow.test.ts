import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { inKooi } from '../../scripts/kit/kooi.mjs';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { vermogen } from '../setup/vermogen.ts';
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
  const result = inKooi(`set -eo pipefail\n${script}`, { werkmap: dir, env });
  const log = path.join(dir, 'git.log');
  return { status: result.status, calls: existsSync(log) ? readFileSync(log, 'utf8') : '' };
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
    ctx.skip(vermogen('kooi').ontbreekt, vermogen('kooi').melding);
    const lines = workflow();

    const same = fetchStep(lines, EVENT_HEAD);
    const moved = fetchStep(lines, 'b'.repeat(40));

    expect(same.status).toBe(0);
    expect(same.calls).toContain('refs/pull/7/head:refs/check-kit/pr');
    expect(moved.calls).toContain('refs/pull/7/head:refs/check-kit/pr');
    expect(moved.status).not.toBe(0);
  });
});
