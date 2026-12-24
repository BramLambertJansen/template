import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Spec skill-upstream AC-30: the weekly upstream check does not run on PR or push, gets only `contents: read` and
// `issues: write`, and the token is only in the step that runs the script.
const FILE = '.github/workflows/upstream.yml';
// A missing workflow is an empty text, so each test fails on its own assertion and not on reading.
const WORKFLOW = existsSync(FILE) ? readFileSync(FILE, 'utf8') : '';
const TOOLCHAIN = readFileSync('.github/workflows/toolchain.yml', 'utf8');

/** The steps of the only job, each as a text block. */
const steps = (text: string) => text.split(/\n(?= {6}- )/).slice(1);

describe('skill-upstream/AC-30 workflow', () => {
  test('skill-upstream/AC-30: runs only on schedule (11 7 * * 2) and workflow_dispatch', () => {
    const on = /\non:\n((?: {2}.*\n| {4}.*\n)*)/.exec(WORKFLOW)?.[1] ?? '';
    expect(on).toBe('  schedule:\n    - cron: "11 7 * * 2"\n  workflow_dispatch:\n');
    expect(WORKFLOW).toMatch(/^name: upstream$/m);
  });

  test('skill-upstream/AC-30: concurrency group upstream without cancel', () => {
    expect(WORKFLOW).toContain('\nconcurrency:\n  group: upstream\n  cancel-in-progress: false\n');
  });

  test('skill-upstream/AC-30: read-all for the workflow; one job upstream with exactly contents: read and issues: write', () => {
    expect(WORKFLOW).toMatch(/^permissions: read-all$/m);
    const jobs = WORKFLOW.split(/^jobs:\n/m)[1] ?? '';
    expect([...jobs.matchAll(/^ {2}([\w-]+):$/gm)].map((match) => match[1])).toEqual(['upstream']);
    const own = /\n {4}permissions:\n((?: {6}\S.*\n)*)/.exec(WORKFLOW)?.[1] ?? '';
    expect(own).toBe('      contents: read\n      issues: write\n');
    expect([...WORKFLOW.matchAll(/^ *permissions:/gm)]).toHaveLength(2);
  });

  test('skill-upstream/AC-30: checkout without credentials; GITHUB_TOKEN only in the step that runs the script', () => {
    const checkout = steps(WORKFLOW).find((step) => step.includes('actions/checkout@')) ?? '';
    expect(checkout).toContain('persist-credentials: false');
    const withToken = steps(WORKFLOW).filter((step) => /token|secrets\./i.test(step));
    expect(withToken).toHaveLength(1);
    expect(withToken[0]).toContain('GITHUB_TOKEN: ${{ github.token }}');
    expect(withToken[0]).toMatch(/^ {8}run: node scripts\/kit\/upstream\.mjs --issue$/m);
    expectAbsent(WORKFLOW, /^( {4})?env:/m, { recognizes: ['env:', '    env:'], allows: ['        env:'] });
    expectAbsent(WORKFLOW, /^\s*if:/m, { recognizes: ['    if: github.repository == x', '        if: x'] });
  });

  test('skill-upstream/AC-30: runner, action pins, mise and timeout as in toolchain.yml', () => {
    const lines = (text: string) =>
      text.split('\n').filter((line) => /runs-on:|uses: |version: |install_args:|timeout-minutes:/.test(line));
    expect(lines(TOOLCHAIN).length).toBeGreaterThan(0);
    expect(lines(WORKFLOW)).toStrictEqual(lines(TOOLCHAIN));
  });
});
