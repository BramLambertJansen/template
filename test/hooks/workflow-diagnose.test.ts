import { describe, expect, test } from 'vitest';
import { postEdit, subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// lesson #817 (a): a failing Prettier reports itself; (b): without a readable vitest report the process output is in the reason.
const ROOT = '/repo';

function fakeDeps(options: { failing?: readonly string[]; output?: string; changed?: readonly string[] }) {
  return {
    run: (command: string, args: readonly string[]) => {
      const line = [command, ...args].join(' ');
      const failed = (options.failing ?? []).some((part) => line.includes(part));
      return { code: failed ? 1 : 0, output: failed ? (options.output ?? '') : 'ok' };
    },
    changed: () => [...(options.changed ?? [])],
    read: () => null,
  };
}

const edit = (file: string) => ({ tool_name: 'Edit', tool_input: { file_path: file } });

function blocked(result: { stdout?: string }): string {
  if (result.stdout === undefined) return '';
  const parsed: unknown = JSON.parse(result.stdout);
  return typeof parsed === 'object' && parsed !== null && 'reason' in parsed ? String(parsed.reason) : '';
}

describe('post-edit Prettier (lesson #817)', () => {
  test('lesson #817: a Prettier error on a lintable file gives exit 2 with "Prettier in <rel>:" and the output', () => {
    const deps = fakeDeps({ failing: ['prettier'], output: 'line 1\n[error] a.ts: SyntaxError (3:1)' });

    const result = postEdit(edit(`${ROOT}/src/a.ts`), { root: ROOT, deps });

    expect(result.exit).toBe(2);
    expect(result.stderr).toMatch(/^Prettier in src\/a\.ts:\n/);
    expect(result.stderr).toContain('SyntaxError (3:1)');
  });

  test('lesson #817: a Prettier error on a non-lintable file (Markdown) also gives exit 2', () => {
    const deps = fakeDeps({ failing: ['prettier'], output: '[error] a.md: broken' });

    const result = postEdit(edit(`${ROOT}/docs/a.md`), { root: ROOT, deps });

    expect(result.exit).toBe(2);
    expect(result.stderr).toMatch(/^Prettier in docs\/a\.md:\n/);
    expect(result.stderr).toContain('broken');
  });

  test('lesson #817: the output is limited to the last lines', () => {
    const output = Array.from({ length: 200 }, (_, i) => `line ${String(i)}`).join('\n');

    const result = postEdit(edit(`${ROOT}/docs/a.md`), {
      root: ROOT,
      deps: fakeDeps({ failing: ['prettier'], output }),
    });

    expect(result.exit).toBe(2);
    expect(result.stderr).toContain('line 199');
    expect(result.stderr).not.toContain('line 0\n');
  });

  test('lesson #817: a passing Prettier stays unchanged (clean: nothing; ESLint error: ESLint message)', () => {
    expect(postEdit(edit(`${ROOT}/src/a.ts`), { root: ROOT, deps: fakeDeps({}) })).toStrictEqual({});
    expect(postEdit(edit(`${ROOT}/docs/a.md`), { root: ROOT, deps: fakeDeps({}) })).toStrictEqual({});

    const lint = postEdit(edit(`${ROOT}/src/a.ts`), {
      root: ROOT,
      deps: fakeDeps({ failing: ['eslint'], output: 'lint error' }),
    });
    expect(lint.exit).toBe(2);
    expect(lint.stderr).toMatch(/^ESLint in src\/a\.ts:/);
  });
});

describe('tester SubagentStop without a report (lesson #817)', () => {
  const tester = (output: string, failing: readonly string[] = ['vitest']) =>
    blocked(subagentStop({ agent_type: 'tester' }, fakeDeps({ changed: ['src/a.test.ts'], failing, output })));

  test('lesson #817: "no output from vitest" also names the process output', () => {
    const reason = tester('vitest aborted after 120000 ms');

    expect(reason).toContain('no output from vitest');
    expect(reason).toContain('aborted after 120000 ms');
  });

  test('lesson #817: "unreadable output from vitest" also names the process output', () => {
    const reason = tester('{ broken json, process stopped: ENOSPC');

    expect(reason).toContain('unreadable output from vitest');
    expect(reason).toContain('process stopped: ENOSPC');
  });

  test('lesson #817: a valid report gives the same as now', () => {
    const report = (notice: string) =>
      JSON.stringify({
        testResults: [
          { name: 'src/a.test.ts', assertionResults: [{ title: 't', status: 'failed', failureMessages: [notice] }] },
        ],
      });

    expect(tester(report('AssertionError: expected 1 to be 2'))).toBe('');
    const reason = tester(report('TypeError: x is not a function'));
    expect(reason).toContain('not fail on an assertion');
    expect(reason).toContain('TypeError: x is not a function');
  });
});
