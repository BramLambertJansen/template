import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { inKooi } from '../../scripts/kit/cage.mjs';
import { capability } from '../setup/capability.ts';
import { expectAbsent } from '../support/absence.ts';

// The job `secrets` reads on a PR only the commits of that PR (`--revision origin/main..HEAD`) and otherwise only the
// history of HEAD (`--revision HEAD`, ci-bewijs/AC-4 and AC-11, owner decision #758). Scanning all refs let one false
// report on one branch turn every open PR or main red (#97, #99, #758); on main, HEAD is main itself. The test really
// runs the `run` block of the template and of the starter, with a betterleaks stub that records its arguments and ends
// with a chosen exit code: swapping or removing one of the branches makes the test fail.
const WORKFLOWS = ['.github/workflows/ci.yml', 'starter/github/workflows/ci.yml'];
const EVENTS = ['pull_request', 'push', 'merge_group', 'workflow_dispatch'];
const OTHER_EVENTS = EVENTS.filter((event) => event !== 'pull_request');

/** The job `secrets`, up to the next job. */
function job(workflow: string): string {
  const text = readFileSync(workflow, 'utf8');
  const start = text.indexOf('\n  secrets:\n');
  if (start < 0) throw new Error(`${workflow} has no job secrets`);
  const rest = text.slice(start + 1);
  const next = rest.search(/\n {2}[\w-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next);
}

function runBlock(workflow: string): string {
  const lines = job(workflow).split('\n');
  const start = lines.findIndex((line) => line.trim() === '- run: |');
  const end = lines.findIndex((line, index) => index > start && line.trim() === 'env:');
  if (start < 0 || end < 0) throw new Error(`the job secrets of ${workflow} has no \`run: |\` block with an \`env:\``);
  const body = lines.slice(start + 1, end);
  const indent = (body[0] ?? '').length - (body[0] ?? '').trimStart().length;
  return body.map((line) => line.slice(indent)).join('\n');
}

/** The arguments of every call of betterleaks, from the output of the stub. */
function recordedCalls(stdout: string): string[][] {
  const calls: string[][] = [];
  for (const line of stdout.split('\n')) {
    if (line === 'CALL') calls.push([]);
    else if (line.startsWith('ARG ')) calls.at(-1)?.push(line.slice('ARG '.length));
  }
  return calls;
}

function scan(workflow: string, event: string, stubExit = 0): { status: number | null; calls: string[][] } {
  const bin = mkdtempSync(path.join(tmpdir(), 'ci-scan-'));
  const stub = '#!/bin/sh\necho CALL\nfor arg in "$@"; do printf \'ARG %s\\n\' "$arg"; done\nexit "$STUB_EXIT"\n';
  writeFileSync(path.join(bin, 'betterleaks'), stub);
  chmodSync(path.join(bin, 'betterleaks'), 0o755);
  try {
    // A fragment from ci.yml: in the cage (ADR 0072).
    const result = inKooi(`set -eu\n${runBlock(workflow)}`, {
      worktree: bin,
      env: { PATH: `${bin}:${process.env['PATH'] ?? ''}`, EVENT: event, STUB_EXIT: String(stubExit) },
    });
    return { status: result.status, calls: recordedCalls(result.stdout) };
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
}

/** The one call of betterleaks of a run that succeeds. */
function onlyCall(workflow: string, event: string): string[] {
  const { status, calls } = scan(workflow, event);
  expect(status, `${workflow} on ${event}`).toBe(0);
  expect(calls, `calls of betterleaks in ${workflow} on ${event}`).toHaveLength(1);
  return calls[0] ?? [];
}

/** The values that follow `flag`, one per time it is given. */
function valuesOf(args: readonly string[], flag: string): (string | undefined)[] {
  return args.flatMap((arg, index) => (arg === flag ? [args[index + 1]] : []));
}

test('on a PR only the commits of that PR, with its own config and without inline allows', (ctx) => {
  ctx.skip(capability('cage').missing, capability('cage').message);
  for (const workflow of WORKFLOWS) {
    const args = onlyCall(workflow, 'pull_request');

    // CHANGED (ci-bewijs/AC-11): Betterleaks 2 has no --log-opts; the range is given with --revision.
    expect(valuesOf(args, '--revision'), workflow).toStrictEqual(['origin/main..HEAD']);
    expect(valuesOf(args, '-c'), workflow).toStrictEqual(['scripts/kit/betterleaks.toml']);
    // CHANGED (ci-bewijs/AC-12): --ignore-gitleaks-allow is gone; --no-allow-signatures ignores inline allows.
    expect(args, workflow).toContain('--no-allow-signatures');
  }
});

// test.each passes no test context: here the form with skipIf (tests-naar-vermogen AC-3, fallback).
test.skipIf(capability('cage').missing).each(OTHER_EVENTS)(
  'ci-bewijs/AC-4: on %s only the history of HEAD',
  (event) => {
    for (const workflow of WORKFLOWS) {
      const args = onlyCall(workflow, event);

      expect(args[0], workflow).toBe('git');
      // CHANGED (ci-bewijs/AC-4): --revision HEAD instead of --log-opts HEAD, which Betterleaks 2 refuses.
      expect(valuesOf(args, '--revision'), workflow).toStrictEqual(['HEAD']);
      expect(args.join(' '), workflow).not.toContain('origin/main');
      expect(valuesOf(args, '-c'), workflow).toStrictEqual(['scripts/kit/betterleaks.toml']);
      // CHANGED (ci-bewijs/AC-12): --no-allow-signatures replaces --ignore-gitleaks-allow.
      expect(args, workflow).toContain('--no-allow-signatures');
    }
  },
);

test.skipIf(capability('cage').missing)(
  'ci-bewijs/AC-11: on pull_request betterleaks git runs once, with --revision origin/main..HEAD',
  () => {
    for (const workflow of WORKFLOWS) {
      const args = onlyCall(workflow, 'pull_request');

      expect(args[0], workflow).toBe('git');
      expect(valuesOf(args, '--revision'), workflow).toStrictEqual(['origin/main..HEAD']);
    }
  },
);

test.skipIf(capability('cage').missing).each(EVENTS)(
  'ci-bewijs/AC-12: on %s merges are scanned, redacted, without inline allows and without validation',
  (event) => {
    for (const workflow of WORKFLOWS) {
      const args = onlyCall(workflow, event);

      // The whole list: a flag too many, such as --exit-code=0 or --exclude=merges, can switch the scan off.
      expect(args, workflow).toStrictEqual([
        'git',
        '-c',
        'scripts/kit/betterleaks.toml',
        '--revision',
        event === 'pull_request' ? 'origin/main..HEAD' : 'HEAD',
        '--include=merges',
        '--redact',
        '--no-banner',
        '--no-allow-signatures',
        '--validate=false',
        '--analyze=false',
        '--ignore-file=',
      ]);
    }
  },
);

test.skipIf(capability('cage').missing).each(EVENTS)(
  'ci-bewijs/AC-18: on %s a finding of betterleaks ends the block with exit 1',
  (event) => {
    for (const workflow of WORKFLOWS) {
      const { status, calls } = scan(workflow, event, 1);

      expect(calls, workflow).toHaveLength(1);
      expect(status, workflow).toBe(1);
    }
  },
);

test('ci-bewijs/AC-18: nothing in the job secrets skips it or lets a finding pass', () => {
  for (const workflow of WORKFLOWS)
    expectAbsent(job(workflow), /continue-on-error|^ +(?:- )?(?:if|needs):/m, {
      recognizes: [
        '    continue-on-error: true',
        '        continue-on-error: true',
        '    if: false',
        '      - if: false',
        '    needs: other',
      ],
      allows: ['          if [ "$EVENT" = "pull_request" ]; then'],
    });
});

// CHANGED (ci-bewijs/AC-4): the flag of the range is --revision, and the starter counts too.
test('ci-bewijs/AC-4: every line with betterleaks git in the job has --revision', () => {
  for (const workflow of WORKFLOWS) {
    const lines = job(workflow)
      .split('\n')
      .filter((line) => line.includes('betterleaks git'));

    expect(lines.length, workflow).toBeGreaterThanOrEqual(2);
    expect(
      lines.filter((line) => !line.includes('--revision')),
      workflow,
    ).toStrictEqual([]);
  }
});

test('EVENT comes from the event of the workflow, not from anything else', () => {
  for (const workflow of WORKFLOWS)
    expect(job(workflow), workflow).toMatch(/env:\n\s+EVENT: \$\{\{ github\.event_name \}\}/);
});

test('the checkout fetches the whole history, so that origin/main exists', () => {
  for (const workflow of WORKFLOWS) {
    expect(job(workflow), workflow).toMatch(/fetch-depth: 0/);
    expect(job(workflow), workflow).toContain('name: secrets');
  }
});
