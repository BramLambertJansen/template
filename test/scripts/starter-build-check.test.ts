import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence.ts';

// Spec starter-build-check: in an app the production build is its own required check `build`.
const REPO = path.join(import.meta.dirname, '../..');
const read = (rel: string): string => readFileSync(path.join(REPO, rel), 'utf8');
const WORKFLOW = 'starter/github/workflows/ci.yml';

const RULESET = z.object({
  rules: z.array(
    z.object({
      type: z.string(),
      parameters: z
        .object({
          required_status_checks: z
            .array(z.object({ context: z.string(), integration_id: z.number().optional() }))
            .optional(),
        })
        .optional(),
    }),
  ),
});

/** The entries of every `check: [...]` matrix, by the job (two-space key under `jobs:`) that holds it. */
function matrices(workflow: string): Map<string, string[]> {
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n')).split(/^ {2}(?=[\w-]+:$)/m);
  return new Map(
    jobs.flatMap((block) => {
      const list = /^ {8}check: \[([^\]]*)\]$/m.exec(block)?.[1];
      if (list === undefined) return [];
      return [[block.slice(0, block.indexOf(':')), list.split(',').map((entry) => entry.trim())] as const];
    }),
  );
}

describe('the production build in the CI of an app', () => {
  test('starter-build-check/AC-1: build stands once in the matrix of job fast, and in no other matrix', () => {
    if (!inTemplate(REPO)) return;
    const found = matrices(read(WORKFLOW));

    // Both matrices of the file are read.
    expect([...found.keys()]).toEqual(['fast', 'slow']);
    const builds = [...found].flatMap(([job, entries]) => entries.filter((e) => e === 'build').map(() => job));
    expect(builds).toEqual(['fast']);
  });

  test('starter-build-check/AC-2: no own build step is left, also not in a comment', () => {
    if (!inTemplate(REPO)) return;

    expectAbsent(read(WORKFLOW), /pnpm (run )?build\b|vite build|matrix\.check == ['"]typecheck['"]/, {
      recognizes: [
        '        run: pnpm build',
        '# The production bundle; `pnpm build` also runs the type check',
        'pnpm run build',
        '      - run: pnpm exec vite build',
        "      - if: matrix.check == 'typecheck'",
        'matrix.check == "typecheck"',
      ],
      allows: ['pnpm "$SCRIPT"', "if: matrix.check == 'test:unit'", 'run: docker build -t app:ci .'],
    });
  });

  test('starter-build-check/AC-2: job fast runs the script of every matrix entry, without a condition', () => {
    if (!inTemplate(REPO)) return;
    const workflow = read(WORKFLOW);
    const fast = workflow.slice(workflow.indexOf('\n  fast:\n'), workflow.indexOf('\n  slow:\n'));
    // Up to the next step or the end of the job: an `if:` or a fixed SCRIPT would make a check green without its work.
    const steps = fast.split(/^ {6}(?=- )/m).filter((step) => step.includes('$SCRIPT'));

    // The whole step, without the comment of the next job behind it.
    const lines = steps.map((step) => step.split('\n').filter((line) => /^(?:- | {8})/.test(line)));
    expect(lines).toEqual([['- run: pnpm "$SCRIPT"', '        env:', '          SCRIPT: ${{ matrix.check }}']]);
  });

  test('starter-build-check/AC-3: build is a required check once, from GitHub Actions', () => {
    if (!inTemplate(REPO)) return;
    const { rules } = RULESET.parse(JSON.parse(read('starter/github/ruleset.json')));
    const required = rules.flatMap((rule) => rule.parameters?.required_status_checks ?? []);

    expect(required.filter((check) => check.context === 'build')).toEqual([
      { context: 'build', integration_id: 15368 },
    ]);
  });
});
