import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { expectAbsent } from '../support/absence.ts';
import { expandAliases } from './workflow-text.ts';

// Spec early-tests (step 7): the early job in ci.yml stands next to the required checks and changes none of them.
const ROOT = path.join(import.meta.dirname, '../..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
// CHANGED (workflow-shared-steps): the shared steps of ci.yml stand once, so read it with its aliases written out.
const CI = expandAliases(read('.github/workflows/ci.yml'));

function job(id: string): string {
  const start = CI.search(new RegExp(`^ {2}${id}:\\s*$`, 'm'));
  expect(start, `job ${id} is missing in ci.yml`).toBeGreaterThanOrEqual(0);
  const rest = CI.slice(start).split('\n').slice(1).join('\n');
  const next = rest.search(/^ {2}[\w-]+:\s*$/m);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('early-tests/AC-9: the job early-tests in ci.yml', () => {
  test('early-tests/AC-9 parts unit and db, only on a pull request, full history, time limit, no fail-fast', () => {
    const block = job('early-tests');

    expect(block).toMatch(/^ {4}name: early-tests \(\$\{\{ matrix\.part \}\}\)$/m);
    expect(block).toMatch(/^ {4}if: github\.event_name == 'pull_request'$/m);
    expect(block).toMatch(/^ {4}timeout-minutes: \d+$/m);
    expect(block).toMatch(/^ {6}fail-fast: false$/m);
    expect(block).toMatch(/^ {8}part: \[unit, db\]$/m);
    expect(block).toMatch(/^ {10}fetch-depth: 0$/m);
    expect(block).toMatch(/^ {10}persist-credentials: false$/m);
    expect(block).toContain('node scripts/kit/cage.mjs --proef');
    expect(block).toContain('- run: pnpm exec node scripts/kit/early-tests.mjs "$PART"');
    expect(block).not.toContain('continue-on-error');
    expectAbsent(block, /^ {4}needs:/m, {
      recognizes: ['    needs: gate-slow-part', '    needs: [gate-fast, gate-slow]'],
      allows: ['      - run: echo "$NEEDS"'],
    });
  });

  test('early-tests/AC-9 no other job needs it, it is not required and the required jobs keep their needs', () => {
    job('early-tests');
    const { requiredChecks } = z
      .object({ requiredChecks: z.array(z.string()) })
      .parse(JSON.parse(read('.claude/decisions.json')));
    const needs = [...CI.matchAll(/^ {4}needs: (.+)$/gm)].map((match) => match[1]);

    expect(requiredChecks.filter((name) => name.includes('early-tests'))).toStrictEqual([]);
    // CHANGED (docs-lane/AC-7): the classifier and the image pair add their `needs`; none names early-tests.
    expect(needs).toStrictEqual([
      'gate-fast-part',
      'docs-lane',
      '[docs-lane, gate-slow-part]',
      'docs-lane',
      '[docs-lane, image-build]',
      'docs-lane',
      'new-resource-part',
    ]);
  });
});
