import { describe, expect, test } from 'vitest';
import {
  changedFromStatus,
  lastLines,
  nonAssertionFailures,
  postEdit,
  sessionStart,
  stop,
  subagentStop,
} from '../../rails/hooks/lib/werkstraat.mjs';

// The workflow hooks (framework §8): per hook the decision with real payloads; the commands are simulated and
// recorded, so the test also proves what runs (network only for the session-start fetch, never a database).
const ROOT = '/repo';

function fakeDeps(
  options: {
    failing?: readonly string[];
    changed?: readonly string[];
    output?: string;
    files?: Record<string, string>;
  } = {},
) {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      run: (command: string, args: readonly string[]) => {
        const line = [command, ...args].join(' ');
        calls.push(line);
        const failed = (options.failing ?? []).some((part) => line.includes(part));
        return { code: failed ? 1 : 0, output: options.output ?? (failed ? `fout in ${line}` : 'feat/x') };
      },
      changed: () => [...(options.changed ?? [])],
      read: (rel: string) => options.files?.[rel] ?? null,
    },
  };
}

function blocked(result: { stdout?: string }): string | null {
  if (result.stdout === undefined) return null;
  const parsed: unknown = JSON.parse(result.stdout);
  return typeof parsed === 'object' && parsed !== null && 'reason' in parsed ? String(parsed.reason) : null;
}

describe('post-edit', () => {
  const edit = (file: string) => ({ tool_name: 'Edit', tool_input: { file_path: file } });

  test('ts file: Prettier writes, ESLint checks; clean → nothing', () => {
    const { deps, calls } = fakeDeps();

    expect(postEdit(edit(`${ROOT}/src/a.ts`), { root: ROOT, deps })).toStrictEqual({});
    expect(calls.map((call) => call.split(' ').slice(0, 3).join(' '))).toStrictEqual([
      'pnpm exec prettier',
      'pnpm exec eslint',
    ]);
  });

  test('ESLint error: exit 2 with the message for Claude', () => {
    const { deps } = fakeDeps({ failing: ['eslint'] });

    const result = postEdit(edit(`${ROOT}/src/a.ts`), { root: ROOT, deps });

    expect(result.exit).toBe(2);
    expect(result.stderr).toContain('ESLint in src/a.ts');
  });

  test.each([
    { name: 'markdown: only Prettier', file: `${ROOT}/docs/a.md`, calls: 1 },
    { name: 'outside the repo: nothing', file: '/tmp/a.ts', calls: 0 },
    { name: 'node_modules: nothing', file: `${ROOT}/node_modules/x/a.ts`, calls: 0 },
    { name: 'image: nothing', file: `${ROOT}/src/a.png`, calls: 0 },
  ])('$name', ({ file, calls }) => {
    const fake = fakeDeps();
    postEdit(edit(file), { root: ROOT, deps: fake.deps });

    expect(fake.calls).toHaveLength(calls);
  });
});

describe('stop', () => {
  test('green: nothing; runs typecheck, lint and the related unit tests (no int, no e2e)', () => {
    const { deps, calls } = fakeDeps({ changed: ['src/a.ts', 'docs/b.md'] });

    expect(stop({ stop_hook_active: false }, deps)).toStrictEqual({});
    expect(calls).toStrictEqual([
      'pnpm exec tsc -b',
      'pnpm exec eslint --max-warnings 0 --no-warn-ignored src/a.ts',
      'pnpm exec vitest related --run --project unit --project web src/a.ts',
    ]);
  });

  test('red: blocks with the last lines', () => {
    const { deps } = fakeDeps({ changed: ['src/a.ts'], failing: ['tsc'] });

    expect(blocked(stop({}, deps))).toContain('✗ typecheck');
  });

  test.each([
    { name: 'stop_hook_active: stop right away (no loop)', payload: { stop_hook_active: true }, changed: ['src/a.ts'] },
    { name: 'plan mode', payload: { permission_mode: 'plan' }, changed: ['src/a.ts'] },
    { name: 'no changed code', payload: {}, changed: ['docs/a.md'] },
  ])('$name: run nothing', ({ payload, changed }) => {
    const { deps, calls } = fakeDeps({ changed, failing: ['tsc'] });

    expect([stop(payload, deps), calls]).toStrictEqual([{}, []]);
  });
});

describe('subagent-stop', () => {
  test('developer: targeted feedback before done; the full final gate stays with pre-push', () => {
    const green = fakeDeps({ changed: ['src/a.ts'] });
    const red = fakeDeps({ changed: ['src/a.ts'], failing: ['vitest'] });

    expect([subagentStop({ agent_type: 'developer' }, green.deps), green.calls]).toStrictEqual([
      {},
      [
        'pnpm exec tsc -b',
        'pnpm exec eslint --max-warnings 0 --no-warn-ignored src/a.ts',
        'pnpm exec vitest related --run --project unit --project web src/a.ts',
      ],
    ]);
    expect(blocked(subagentStop({ agent_type: 'developer' }, red.deps))).toContain('✗ unit');
  });

  test('tester: red lint or typecheck blocks', () => {
    const { deps } = fakeDeps({ changed: ['src/a.test.ts'], failing: ['eslint'] });

    expect(blocked(subagentStop({ agent_type: 'tester' }, deps))).toContain('lint and typecheck');
  });

  test('tester: a test that fails on an import blocks; a red assertion does not', () => {
    const report = (message: string) =>
      JSON.stringify({
        testResults: [
          { name: 'src/a.test.ts', assertionResults: [{ title: 't', status: 'failed', failureMessages: [message] }] },
        ],
      });
    const importError = fakeDeps({
      changed: ['src/a.test.ts'],
      failing: ['vitest'],
      output: report('TypeError: x is not a function'),
    });
    const assertion = fakeDeps({ changed: ['src/a.test.ts'], output: report('AssertionError: expected 1 to be 2') });

    expect(blocked(subagentStop({ agent_type: 'tester' }, importError.deps))).toContain('not fail on an assertion');
    expect(subagentStop({ agent_type: 'tester' }, assertion.deps)).toStrictEqual({});
  });

  // Vitest 5 writes the JSON report to a file and reports only where on stdout; the hook reads that file.
  describe('tester: the JSON report of vitest is in a file', () => {
    const REPORT = '.vitest/json/tester-run.json';
    const written = `JSON report written to ${ROOT}/${REPORT}\n`;
    const report = (message: string) =>
      JSON.stringify({
        testResults: [
          { name: 'src/a.test.ts', assertionResults: [{ title: 't', status: 'failed', failureMessages: [message] }] },
        ],
      });
    const tester = (options: { output: string; files?: Record<string, string>; failing?: readonly string[] }) => {
      const fake = fakeDeps({ changed: ['src/a.test.ts'], ...options });
      return { ...fake, result: subagentStop({ agent_type: 'tester' }, fake.deps) };
    };

    test('vitest gets a fixed output file for the json report', () => {
      const { calls } = tester({ output: written, files: { [REPORT]: report('AssertionError: expected 1 to be 2') } });

      expect(calls.find((call) => call.includes('vitest'))).toContain(`--outputFile.json=${REPORT}`);
    });

    test('a test that fails on an import, in the file, blocks', () => {
      const { result } = tester({
        output: written,
        failing: ['vitest'],
        files: { [REPORT]: report('TypeError: x is not a function') },
      });

      expect(blocked(result)).toContain('TypeError: x is not a function');
    });

    test('a red assertion, in the file, does not block', () => {
      const { result } = tester({
        output: written,
        failing: ['vitest'],
        files: { [REPORT]: report('AssertionError: expected 1 to be 2') },
      });

      expect(result).toStrictEqual({});
    });

    test('an old file does not count when vitest does not report that it wrote it: no output blocks', () => {
      const { result } = tester({
        output: 'vitest crashed before the report',
        failing: ['vitest'],
        files: { [REPORT]: report('AssertionError: expected 1 to be 2') },
      });

      expect(blocked(result)).toContain('no output from vitest');
    });

    test('vitest names the file but it is missing: no output blocks', () => {
      const { result } = tester({ output: written, failing: ['vitest'] });

      expect(blocked(result)).toContain('no output from vitest');
    });

    test('still usable when vitest puts the report on stdout', () => {
      const { result } = tester({ output: report('TypeError: x is not a function'), failing: ['vitest'] });

      expect(blocked(result)).toContain('TypeError: x is not a function');
    });
  });

  test('reviewer: without the report heading block, with the heading done', () => {
    const { deps } = fakeDeps();

    expect(
      blocked(subagentStop({ agent_type: 'reviewer', last_assistant_message: 'Ziet er goed uit.' }, deps)),
    ).toContain('## Findings');
    expect(
      subagentStop(
        { agent_type: 'reviewer', last_assistant_message: '## Bevindingen\nGeen blokkerende bevindingen.' },
        deps,
      ),
    ).toStrictEqual({});
  });

  test('other agents: nothing', () => {
    const { deps, calls } = fakeDeps();

    expect([subagentStop({ agent_type: 'Explore' }, deps), calls]).toStrictEqual([{}, []]);
  });
});

test('session-start: branch, changes and the pointer to the facts as context (lean: no e2e line without a result)', () => {
  const { deps } = fakeDeps({ changed: ['src/a.ts'] });
  const text = sessionStart(deps).stdout ?? '';

  expect(text).toContain('Branch: feat/x');
  expect(text).toContain('Changed files: src/a.ts');
  expect(text).not.toContain('no e2e result');
  expect(text).toContain('node scripts/kit/feiten.mjs');
});

test('rolhek-vooraf/AC-6: session-start on main: names the start form for a new branch from a fresh origin/main', () => {
  const { deps } = fakeDeps({ output: 'main' });
  const text = sessionStart(deps).stdout ?? '';

  expect(text).toContain('Branch: main');
  expect(text).toContain('git fetch origin main && git switch --no-track -c <naam> origin/main');
  expect(text).not.toContain('EnterWorktree');
});

test('session-start on a feature branch: no start form and no EnterWorktree', () => {
  const { deps } = fakeDeps({ output: 'feat/x' });
  const text = sessionStart(deps).stdout ?? '';

  expect(text).toContain('Branch: feat/x');
  expect(text).not.toContain('git switch');
  expect(text).not.toContain('EnterWorktree');
});

test('helpers: git status and the last lines', () => {
  expect(changedFromStatus(' M src/a.ts\n?? b.ts\n D gone.ts\nR  old.ts -> new.ts\n')).toStrictEqual([
    'src/a.ts',
    'b.ts',
    'new.ts',
  ]);
  expect(lastLines(Array.from({ length: 50 }, (_, i) => String(i)).join('\n')).split('\n')).toHaveLength(40);
  expect(
    nonAssertionFailures(
      JSON.stringify({ testResults: [{ name: 'a.test.ts', assertionResults: [], message: 'Failed to load x' }] }),
    ),
  ).toStrictEqual(['a.test.ts: Failed to load x']);
});

// SessionStart fetches origin/main and reports a lag: a stale local base gave a wrong conclusion about what was
// already on main (docs/reviews/2026-10-13-wrijving.md). The fetch has a hard process timeout and never asks for
// credentials; a failed fetch blocks nothing (fail-open).
const FETCH = 'git fetch --quiet --no-tags origin +refs/heads/main:refs/remotes/origin/main';

interface RunOptions {
  readonly timeout?: number;
  readonly env?: Record<string, string>;
}

function lagDeps(options: { fetchCode?: number; counts?: string; countsCode?: number }) {
  const calls: string[] = [];
  const fetchOptions: RunOptions[] = [];
  return {
    calls,
    fetchOptions,
    deps: {
      run: (command: string, args: readonly string[], runOptions: RunOptions = {}) => {
        const line = [command, ...args].join(' ');
        calls.push(line);
        if (line === FETCH) {
          fetchOptions.push(runOptions);
          return { code: options.fetchCode ?? 0, output: '' };
        }
        if (line.startsWith('git rev-list')) return { code: options.countsCode ?? 0, output: options.counts ?? '0\t0' };
        return { code: 0, output: 'feat/x' };
      },
      changed: () => [],
      read: () => null,
    },
  };
}

test('session-start: fetches origin/main and reports how many commits the branch is behind', () => {
  const { deps, calls } = lagDeps({ counts: '34\t1' });
  const text = sessionStart(deps).stdout ?? '';

  expect(calls).toContain(FETCH);
  expect(text).toContain('34 commits behind origin/main');
});

test('session-start: the fetch gets a hard timeout, does not ask for a password and leaves the SSH command of the user alone', () => {
  const { deps, fetchOptions } = lagDeps({});
  sessionStart(deps);

  expect(fetchOptions).toHaveLength(1);
  expect(fetchOptions[0]?.timeout).toBe(5000);
  expect(fetchOptions[0]?.env?.['GIT_TERMINAL_PROMPT']).toBe('0');
  expect(fetchOptions[0]?.env?.['GIT_SSH_COMMAND']).toBeUndefined();
});

test('session-start: no lag, no message', () => {
  expect(sessionStart(lagDeps({ counts: '0\t3' }).deps).stdout ?? '').not.toContain('behind origin/main');
});

test('session-start: a failed fetch reports that, and the hook continues', () => {
  const text = sessionStart(lagDeps({ fetchCode: 1 }).deps).stdout ?? '';

  expect(text).toContain('fetching origin/main failed');
  expect(text).toContain('Branch: feat/x');
});

test('session-start: a failed fetch and a lag give both messages', () => {
  const text = sessionStart(lagDeps({ fetchCode: 1, counts: '5\t0' }).deps).stdout ?? '';

  expect(text).toContain('fetching origin/main failed');
  expect(text).toContain('5 commits behind origin/main');
});

test('session-start: without a known origin/main no message (an app without a remote)', () => {
  const text = sessionStart(lagDeps({ fetchCode: 1, countsCode: 128, counts: 'fatal' }).deps).stdout ?? '';

  expect(text).not.toContain('origin/main');
});
