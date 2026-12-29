import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { line } from '../../rails/hooks/lib/metrics.mjs';

// `tc` in the metrics line: only the integer totalToolUseCount of an Agent/Task run, nothing else from tool_response
// (spec agents-leveren, PR-1).
const cwd = mkdtempSync(path.join(tmpdir(), 'meting-per-rol-'));
const now = new Date('2026-11-19T10:00:00.000Z');

function payload(extra: Record<string, unknown>): Record<string, unknown> {
  return {
    session_id: 'sess-1',
    cwd,
    hook_event_name: 'PostToolUse',
    tool_name: 'Agent',
    tool_use_id: 'toolu_1',
    tool_input: { subagent_type: 'reviewer', prompt: 'secret task' },
    ...extra,
  };
}

const answer = {
  totalToolUseCount: 17,
  totalTokens: 1234,
  totalDurationMs: 5000,
  usage: { input_tokens: 10, output_tokens: 20 },
  content: [{ type: 'text', text: 'secret answer' }],
};

test('agents-leveren/AC-1: PostToolUse of Agent gets tc from totalToolUseCount and nothing else from tool_response', () => {
  const r = line(payload({ tool_response: answer }), now);
  expect(r).toMatchObject({ e: 'PostToolUse', k: 'agent reviewer', tc: 17 });
  expect(Object.keys(r ?? {}).sort()).toStrictEqual(['a', 'b', 'e', 'id', 'k', 's', 't', 'tc', 'tool']);
  const text = JSON.stringify(r);
  expect(text).not.toContain('1234');
  expect(text).not.toContain('secret');
  expect(text).not.toContain('5000');
});

test('agents-leveren/AC-1: the older name Task gets tc too', () => {
  expect(line(payload({ tool_name: 'Task', tool_response: answer }), now)).toMatchObject({
    k: 'agent reviewer',
    tc: 17,
  });
});

test('agents-leveren/AC-1: tc 0 is a valid count', () => {
  expect(line(payload({ tool_response: { totalToolUseCount: 0 } }), now)).toMatchObject({ tc: 0 });
});

test.each([
  ['missing (start in the background)', { status: 'async_launched' }],
  ['negative', { totalToolUseCount: -1 }],
  ['not an integer', { totalToolUseCount: 1.5 }],
  ['text', { totalToolUseCount: '17' }],
  ['infinite', { totalToolUseCount: Number.POSITIVE_INFINITY }],
  ['not an object', 'text'],
])('agents-leveren/AC-1: without a valid totalToolUseCount (%s) tc is missing', (_name, response) => {
  const r = line(payload({ tool_response: response }), now);
  expect(r).toMatchObject({ k: 'agent reviewer' });
  expect(r).not.toHaveProperty('tc');
});

test('agents-leveren/AC-1: without tool_response tc is missing', () => {
  expect(line(payload({}), now)).not.toHaveProperty('tc');
});

test.each(['PreToolUse', 'PostToolUseFailure', 'PermissionDenied', 'PermissionRequest'])(
  'agents-leveren/AC-1: the event %s never gets tc',
  (e) => {
    expect(line(payload({ hook_event_name: e, tool_response: answer }), now)).not.toHaveProperty('tc');
  },
);

test.each([
  ['Bash', { command: 'git status' }],
  ['Read', { file_path: 'README.md' }],
  ['mcp__x__y', {}],
])('agents-leveren/AC-1: the tool %s never gets tc', (tool, input) => {
  const r = line(payload({ tool_name: tool, tool_input: input, tool_response: answer }), now);
  expect(r).not.toBeNull();
  expect(r).not.toHaveProperty('tc');
});
