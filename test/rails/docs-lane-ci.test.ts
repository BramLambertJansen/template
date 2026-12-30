import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { inKooi } from '../../scripts/kit/cage.mjs';
import { capability } from '../setup/capability.ts';
import { expectAbsent } from '../support/absence.ts';
import { expandAliases } from './workflow-text.ts';

// Spec docs-lane: the jobs of ci.yml around the classifier (ADR 0122). AC-6 runs the `run` blocks of the two summary
// jobs for real; AC-7 reads the wiring from the text.
// CHANGED (workflow-shared-steps): the shared steps of ci.yml stand once, so read it with its aliases written out.
const CI = expandAliases(readFileSync(path.join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8'));
const LANE_IF = "needs.docs-lane.outputs.lane == 'full'";

/** The block of one job without comment lines: the comment above the next job does not belong to it. */
function job(id: string): string {
  const start = CI.search(new RegExp(`^ {2}${id}:\\s*$`, 'm'));
  expect(start, `job ${id} is missing in ci.yml`).toBeGreaterThanOrEqual(0);
  const rest = CI.slice(start).split('\n').slice(1).join('\n');
  const next = rest.search(/^ {2}[\w-]+:\s*$/m);
  const block = next === -1 ? rest : rest.slice(0, next);
  return block
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n');
}

/** The lines of one key at job level, such as `needs` or `if`. */
function jobKey(id: string, key: string): string[] {
  return [...job(id).matchAll(new RegExp(`^ {4}${key}: (.+)$`, 'gm'))].map(([, value = '']) => value);
}

function expectNoContinueOnError(id: string): void {
  expectAbsent(job(id), /continue-on-error/, {
    recognizes: ['    continue-on-error: true', '        continue-on-error: true'],
  });
}

function runBlock(id: string): string {
  const lines = job(id).split('\n');
  const start = lines.findIndex((line) => line.trim() === '- run: |');
  const end = lines.findIndex((line, index) => index > start && line.trim() === 'env:');
  expect(start >= 0 && end > start, `job ${id} has no \`run: |\` block with an \`env:\` after it`).toBe(true);
  const body = lines.slice(start + 1, end);
  const indent = (body[0] ?? '').length - (body[0] ?? '').trimStart().length;
  return body.map((line) => line.slice(indent)).join('\n');
}

const RESULTS = ['success', 'failure', 'cancelled', 'skipped'] as const;
const LANES = ['docs', 'full', ''] as const;

type Outcome = { combo: string; green: boolean; notice: boolean };

/** Every combination in one start of the cage, each with `bash -e` as GitHub runs a step. */
function runAll(block: string): Outcome[] {
  const dir = mkdtempSync(path.join(tmpdir(), 'docs-lane-ci-'));
  writeFileSync(path.join(dir, 'block.sh'), `${block}\n`);
  const loop = [
    `for c in ${RESULTS.join(' ')}; do`,
    `for l in ${LANES.map((lane) => `"${lane}"`).join(' ')}; do`,
    `for r in ${RESULTS.join(' ')}; do`,
    'out=$(CLASSIFIED="$c" LANE="$l" RESULT="$r" bash -e block.sh 2>&1); code=$?',
    'printf \'%s|%s|%s\\t%s\\t%s\\n\' "$c" "$l" "$r" "$code" "$(printf %s "$out" | tr \'\\n\' \' \')"',
    'done; done; done',
  ].join('\n');
  try {
    // A fragment from ci.yml: in the cage (ADR 0072).
    const result = inKooi(loop, { worktree: dir });
    expect(result.status, result.stderr).toBe(0);
    return result.stdout
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [combo = '', code = '', output = ''] = line.split('\t');
        return { combo, green: code === '0', notice: output.includes('::notice ') };
      });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The table of AC-6: green on a successful part, or on a skip that the classifier decided; the notice only then. */
function expected(): Outcome[] {
  return RESULTS.flatMap((classified) =>
    LANES.flatMap((lane) =>
      RESULTS.map((result) => {
        const decided = classified === 'success' && lane === 'docs' && result === 'skipped';
        return { combo: `${classified}|${lane}|${result}`, green: result === 'success' || decided, notice: decided };
      }),
    ),
  );
}

describe('docs-lane/AC-6: the summary jobs over every combination', () => {
  test.skipIf(capability('cage').missing).each(['gate-slow', 'image'])(
    'docs-lane/AC-6 %s is green only on a successful part or a skip the classifier decided',
    (id) => {
      const block = runBlock(id);
      // An expression in the script itself would not get its value here, so the run would prove nothing.
      expectAbsent(block, /\$\{\{/, { recognizes: ['${{ needs.docs-lane.result }}'], allows: ['"${RESULT}"'] });

      const outcomes = runAll(block);

      expect(outcomes).toHaveLength(48);
      expect(outcomes).toStrictEqual(expected());
    },
  );

  test.each([
    ['gate-slow', 'gate:slow'],
    ['image', 'image'],
  ])('docs-lane/AC-6 the notice of %s names the check %s', (id, check) => {
    expect(job(id)).toContain(`echo "::notice title=${check}::not run: docs-only PR (docs-lane)"`);
  });
});

describe('docs-lane/AC-7: the classifier job', () => {
  test('docs-lane/AC-7 docs-lane runs on every event, with the full history, and may not fail silently', () => {
    const block = job('docs-lane');

    expect(jobKey('docs-lane', 'name')).toStrictEqual(['docs-lane']);
    expect(jobKey('docs-lane', 'if')).toStrictEqual([]);
    expect(jobKey('docs-lane', 'needs')).toStrictEqual([]);
    expect(block).toMatch(/^ {10}fetch-depth: 0$/m);
    expectNoContinueOnError('docs-lane');
  });

  test('docs-lane/AC-7 the step gets EVENT from the event and the job passes on its lane', () => {
    const block = job('docs-lane');
    const steps = block.split(/^ {6}- /m).filter((step) => step.includes('node scripts/kit/docs-lane.mjs'));

    expect(block).toContain('    outputs:\n      lane: ${{ steps.lane.outputs.lane }}\n');
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatch(/^(?: {8})?id: lane$/m);
    expect(steps[0]).toMatch(/^ {8}run: node scripts\/kit\/docs-lane\.mjs$/m);
    expect(steps[0]).toMatch(/^ {8}env:\n {10}EVENT: \$\{\{ github\.event_name \}\}$/m);
    expectAbsent(steps[0] ?? '', /^ {8}if:/m, {
      recognizes: ["        if: github.event_name == 'push'"],
      allows: ['        run: echo "if: x"'],
    });
  });
});

describe('docs-lane/AC-7: the slow parts and the summary jobs', () => {
  test.each(['gate-slow-part', 'image-build'])('docs-lane/AC-7 %s runs only in the full lane', (id) => {
    expect(jobKey(id, 'needs')).toStrictEqual(['docs-lane']);
    expect(jobKey(id, 'if')).toStrictEqual([LANE_IF]);
    expectNoContinueOnError(id);
  });

  test('docs-lane/AC-7 image-build is named image (build) and has the steps of the old image job', () => {
    const block = job('image-build');

    expect(jobKey('image-build', 'name')).toStrictEqual(['image (build)']);
    for (const line of [
      '          persist-credentials: false',
      '      - run: pnpm install --frozen-lockfile',
      '      - run: docker build --build-arg "BUILD_SHA=$BUILD_SHA" -t app:ci .',
      '      - run: scripts/check-image.sh app:ci',
      '          SMOKE_BROWSER: "1"',
      '          EXPECT_BUILD_SHA: ${{ github.event.pull_request.head.sha || github.sha }}',
    ]) {
      expect(block.split('\n')).toContain(line);
    }
  });

  test.each([
    ['gate-slow', 'gate:slow', 'gate-slow-part'],
    ['image', 'image', 'image-build'],
  ])('docs-lane/AC-7 %s is named %s and reads the classifier and %s', (id, name, part) => {
    const block = job(id);

    expect(jobKey(id, 'name')).toStrictEqual([name]);
    expect(jobKey(id, 'needs')).toStrictEqual([`[docs-lane, ${part}]`]);
    expect(jobKey(id, 'if')).toStrictEqual(['always()']);
    expect(block).toContain(
      [
        '        env:',
        '          CLASSIFIED: ${{ needs.docs-lane.result }}',
        '          LANE: ${{ needs.docs-lane.outputs.lane }}',
        `          RESULT: \${{ needs.${part}.result }}`,
      ].join('\n'),
    );
    expectNoContinueOnError(id);
  });
});

describe('docs-lane/AC-7: the copy and the jobs that stay as they were', () => {
  test('docs-lane/AC-7 new-resource-part needs the classifier, has no if and drops the test halves only on docs', () => {
    expect(jobKey('new-resource-part', 'needs')).toStrictEqual(['docs-lane']);
    expect(jobKey('new-resource-part', 'if')).toStrictEqual([]);
    expect(job('new-resource-part').split('\n')).toContain(
      `        shard: \${{ fromJSON(needs.docs-lane.outputs.lane == 'docs' && '["checks"]' || '["checks","test-1","test-2"]') }}`,
    );
  });

  test('docs-lane/AC-7 new-resource keeps needing only its part', () => {
    expect(jobKey('new-resource', 'needs')).toStrictEqual(['new-resource-part']);
    expect(jobKey('new-resource', 'if')).toStrictEqual(['always()']);
  });

  test.each(['gate-fast-part', 'gate-fast', 'secrets', 'early-tests'])(
    'docs-lane/AC-7 %s does not name the classifier',
    (id) => {
      expectAbsent(job(id), /docs-lane/, {
        recognizes: ['    needs: docs-lane', '    if: needs.docs-lane.outputs.lane', '    needs: [docs-lane, x]'],
        allows: ['    needs: gate-fast-part'],
      });
    },
  );
});
