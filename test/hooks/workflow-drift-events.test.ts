import { describe, expect, test } from 'vitest';
import { postEdit, sessionStart, stop, subagentStop } from '../../rails/hooks/lib/werkstraat.mjs';

// PR 6a, AC-13: the docs drift reminder comes only on the Stop event of the main session. On every other event, even when
// the change does contain drift, werkstraat.mjs does not give the reminder.
const DRIFT = ['src/a.ts'];

function deps(changed: readonly string[] = DRIFT) {
  return {
    run: () => ({ code: 0, output: '' }),
    changed: () => [...changed],
    read: () => null,
  };
}

function output(result: { stdout?: string; stderr?: string }): string {
  return `${result.stdout ?? ''}${result.stderr ?? ''}`;
}

describe('docs-drift: only on Stop (compacte-kennisbasis-rails/AC-13)', () => {
  test('reference: the Stop event reminds of docs-drift', () => {
    expect(output(stop({ session_id: 's1', hook_event_name: 'Stop' }, deps()))).toContain('docs-drift');
  });

  test.each(['SubagentStop', 'PostToolUse', 'SessionStart', 'UserPromptSubmit', 'PreToolUse', 'SessionEnd'])(
    'stop() with a payload of event %s gives no reminder',
    (name) => {
      expect(output(stop({ session_id: 's1', hook_event_name: name }, deps()))).not.toContain('docs-drift');
    },
  );

  test.each(['developer', 'tester', 'reviewer', 'architect', undefined])(
    'SubagentStop (%s) gives no reminder',
    (role) => {
      const payload = {
        session_id: 's1',
        hook_event_name: 'SubagentStop',
        ...(role === undefined ? {} : { agent_type: role }),
      };

      expect(output(subagentStop(payload, deps()))).not.toContain('docs-drift');
    },
  );

  test('PostToolUse (post-edit) gives no reminder', () => {
    const payload = { hook_event_name: 'PostToolUse', tool_input: { file_path: '/repo/src/a.ts' } };

    expect(output(postEdit(payload, { root: '/repo', deps: deps() }))).not.toContain('docs-drift');
  });

  test('SessionStart gives no reminder', () => {
    expect(output(sessionStart(deps()))).not.toContain('docs-drift');
  });
});
