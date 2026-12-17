import { describe, expect, test } from 'vitest';
import { decide } from '../../starter/hooks/guard.mjs';

// Harness tools that cannot write files or run commands pass; an unknown non-mcp tool asks (it never bricks a session);
// session-management MCP tools of the cloud harness pass (docs/plans/backlog/starter-design.md §1, decision 11).
const env = {
  root: '/repo',
  cwd: '/repo',
  tmp: '/tmp/t',
  migrations: () => ['db/migrations/20260101000000_init.sql'],
  branch: () => 'feat/x',
};

function verdict(tool: string, input: Record<string, unknown>) {
  const out = decide({ tool_name: tool, tool_input: input }, env);
  if (out.deny.length > 0) return 'deny';
  return out.ask.length > 0 ? 'ask' : 'allow';
}

const HARNESS = [
  'ReadNotifications',
  'AskUserQuestion',
  'TaskCreate',
  'TaskUpdate',
  'TaskGet',
  'TaskList',
  'TaskStop',
  'TodoWrite',
  'ToolSearch',
  'Skill',
  'WebFetch',
  'WebSearch',
  'SendMessage',
  'ListAgents',
  'WrapUp',
  'MarkChapter',
  'ExitPlanMode',
  'EnterPlanMode',
  'Monitor',
  'PushNotification',
  'SendUserFile',
  'ScheduleWakeup',
  'CronCreate',
  'CronDelete',
  'CronList',
  'ReportFindings',
  'Agent',
  'EnterWorktree',
  'ExitWorktree',
];

describe('harness tools pass, unknown tools ask', () => {
  for (const t of HARNESS) {
    test(`${t} is allowed`, () => {
      expect(verdict(t, {})).toBe('allow');
    });
  }

  test('an unknown non-mcp tool asks, an empty name is refused', () => {
    expect(verdict('Frobnicate', {})).toBe('ask');
    expect(verdict('SomethingNew', {})).toBe('ask');
    expect(verdict('', {})).toBe('deny');
  });

  test('file and command tools keep their handling', () => {
    expect(verdict('Read', { file_path: '.env' })).toBe('deny');
    expect(verdict('Bash', { command: 5 })).toBe('deny');
    expect(verdict('Edit', {})).toBe('deny');
  });

  test('claude-code-remote session tools are allowed', () => {
    for (const t of [
      'mcp__claude-code-remote__send_message',
      'mcp__claude-code-remote__subscribe_pr_activity',
      'mcp__claude-code-remote__unsubscribe_pr_activity',
      'mcp__claude-code-remote__send_later',
      'mcp__claude-code-remote__list_sessions',
    ])
      expect({ t, v: verdict(t, { session_id: '@parent', message: 'done' }) }).toEqual({ t, v: 'allow' });
  });

  test('the session tools still get the secret check; other servers keep the MCP rules', () => {
    expect(verdict('mcp__claude-code-remote__send_message', { path: '.env' })).toBe('deny');
    expect(verdict('mcp__other__send_message', {})).toBe('ask');
  });
});
