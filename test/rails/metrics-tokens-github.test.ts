import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { main } from '../../scripts/kit/metrics-tokens.mjs';

// spec github-route/AC-19: `pnpm metrics:tokens` counts GitHub calls, their result bytes, role-gate refusals and repeated
// attempts per run (main session and subagents together), and the refusals and repeats of git forms.

const REFUSAL =
  'PreToolUse:Bash hook error: [node "$CLAUDE_PROJECT_DIR"/.claude/hooks/role-gate.mjs]: role gate: not allowed';

type Call = { id: string; command?: string; tool?: string; result?: string; error?: boolean; at?: string };

function lines(calls: readonly Call[], sidechain = false): string {
  return calls
    .flatMap(({ id, command, tool, result = 'ok', error = false, at = '2026-12-20T10:00:00.000Z' }) => [
      JSON.stringify({
        type: 'assistant',
        isSidechain: sidechain,
        timestamp: at,
        message: {
          id: `m-${id}`,
          model: 'model-a',
          usage: { input_tokens: 1, output_tokens: 1 },
          content: [{ type: 'tool_use', id, name: tool ?? 'Bash', input: command === undefined ? {} : { command } }],
        },
      }),
      JSON.stringify({
        type: 'user',
        isSidechain: sidechain,
        timestamp: at,
        message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: error, content: result }] },
      }),
    ])
    .join('\n');
}

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function transcripts(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'meting-tokens-github-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

function output(dir: string, ...args: string[]): string {
  let out = '';
  expect(main([dir, ...args], { out: (text) => (out += text) })).toBe(0);
  return out;
}

function json(dir: string): unknown {
  const data: unknown = JSON.parse(output(dir, '--json'));
  return data;
}

test('github-route/AC-19: GitHub calls and result bytes per run, main session and subagents together', () => {
  const dir = transcripts({
    's1.jsonl': lines([
      { id: 'a', command: 'gh api repos/{owner}/{repo}/pulls', result: 'abcde', at: '2026-12-21T08:00:00.000Z' },
      { id: 'b', command: 'GH_PAGER=cat gh issue view 1', result: 'ab' },
      { id: 'c', command: 'pnpm pr:verify 3', result: 'é' },
      { id: 'd', command: 'pnpm issue:create a b', result: 'x' },
      { id: 'e', tool: 'mcp__github__issue_read', result: 'xyz' },
      { id: 'f', command: 'pnpm lint', result: 'not counted' },
      { id: 'g', command: 'echo gh', result: 'not counted' },
    ]),
    's1/subagents/agent-a.jsonl': lines([{ id: 'h', command: 'gh api user', result: '1234' }], true),
    's2.jsonl': lines([{ id: 'i', command: 'pnpm typecheck' }]),
  });

  expect(json(dir)).toMatchObject({
    githubRuns: [{ run: 's1', date: '2026-12-20', calls: 6, resultBytes: 17, refusals: 0, retries: 0 }],
  });
  expect(output(dir)).toContain('- s1 (2026-12-20): 6 GitHub calls, 17 result bytes, 0 refusals, 0 retries');
  expect(output(dir)).not.toContain('GitHub safety net');
  expect(output(dir)).not.toContain('Git forms:');
});

test('github-route/AC-19: a refused call counts once, a repeat after a failure counts as retry', () => {
  const dir = transcripts({
    's1.jsonl': lines([
      { id: 'a', command: 'gh pr view 1', result: REFUSAL, error: true },
      { id: 'b', command: 'gh pr view 1', result: REFUSAL, error: true },
      { id: 'c', command: 'gh api user', result: 'Exit code 1\nHTTP 502', error: true },
      { id: 'd', command: 'gh api user' },
      { id: 'e', command: 'gh api user' },
      { id: 'f', command: 'gh api other', result: 'role gate: only printed by a successful read' },
    ]),
  });

  expect(json(dir)).toMatchObject({ githubRuns: [{ calls: 6, refusals: 2, retries: 1 }] });
  expect(output(dir)).not.toContain('GitHub safety net');
});

test('github-route/AC-19: more than three refusals or retries prints the safety net line', () => {
  const dir = transcripts({
    's1.jsonl': lines([
      { id: 'a', command: 'gh pr view 1', result: REFUSAL, error: true },
      { id: 'b', command: 'gh pr list', result: 'role gate: refused', error: true },
      { id: 'c', command: 'gh api user', result: 'Exit code 1', error: true },
      { id: 'd', command: 'gh api user', result: 'Exit code 1', error: true },
    ]),
    's1/subagents/agent-a.jsonl': lines([{ id: 'e', command: 'gh run list', result: REFUSAL, error: true }], true),
  });

  expect(output(dir).split('\n')).toContain('GitHub safety net: 4 refusals or retries (threshold 3)');
});

test('github-route/AC-19: git forms count refusals and retries only, listed with the run date', () => {
  const dir = transcripts({
    's1.jsonl': lines([
      { id: 'a', command: 'git push origin main', result: REFUSAL, error: true, at: '2026-12-19T23:00:00.000Z' },
      { id: 'b', command: 'git push origin main', result: REFUSAL, error: true },
      { id: 'c', command: 'git status', result: 'clean' },
      { id: 'd', command: 'git log -1', result: 'Exit code 128', error: true },
      { id: 'e', command: 'git log -1' },
      { id: 'f', command: 'git merge x', result: REFUSAL, error: true },
    ]),
  });
  const text = output(dir);

  expect(json(dir)).toMatchObject({
    githubRuns: [
      {
        date: '2026-12-19',
        calls: 0,
        refusals: 0,
        retries: 0,
        git: {
          refusals: 3,
          retries: 1,
          forms: [
            { command: 'git push origin main', refused: 2, repeated: 0 },
            { command: 'git log -1', refused: 0, repeated: 1 },
            { command: 'git merge x', refused: 1, repeated: 0 },
          ],
        },
      },
    ],
  });
  expect(text).toContain('git push origin main: 2 refused, 0 repeated');
  expect(text).not.toContain('- git status:');
  expect(text.split('\n')).toContain('Git forms: 4 refusals or retries (threshold 3)');
  expect(text).not.toContain('GitHub safety net');
});

test('github-route/AC-19: copied history of a resumed session counts once', () => {
  const history = lines([{ id: 'a', command: 'gh api user', result: 'Exit code 1', error: true }]);
  const dir = transcripts({
    's1.jsonl': history,
    's2.jsonl': `${history}\n${lines([{ id: 'b', command: 'gh api user' }])}`,
  });

  expect(json(dir)).toMatchObject({
    githubRuns: [
      { run: 's1', calls: 1, retries: 0 },
      { run: 's2', calls: 1, retries: 1 },
    ],
  });
});

test('github-route/AC-19: the token totals do not change and a run without GitHub or git events adds no key', () => {
  const dir = transcripts({ 's1.jsonl': lines([{ id: 'a', command: 'pnpm lint' }]) });

  expect(json(dir)).not.toHaveProperty('githubRuns');
  expect(output(dir)).not.toContain('GitHub calls');
});

test('github-route/AC-19: a GitHub server with a prefixed name counts, another server does not', () => {
  const dir = transcripts({
    's1.jsonl': lines([
      { id: 'a', tool: 'mcp__plugin_engineering_github__list_issues', result: 'ab' },
      { id: 'b', tool: 'mcp__my__github__merge_pull_request', result: 'cd' },
      { id: 'c', tool: 'mcp__docs__search_github', result: 'not counted' },
    ]),
  });

  expect(json(dir)).toMatchObject({ githubRuns: [{ calls: 2, resultBytes: 4 }] });
});
