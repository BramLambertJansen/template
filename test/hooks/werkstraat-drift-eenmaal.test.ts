import { describe, expect, test } from 'vitest';
import { stop } from '../../rails/hooks/lib/werkstraat.mjs';

// The docs drift reminder comes once per session: `deps.changed()` also holds committed branch files, so without
// memory every next turn of the main session would block again.
function deps(remembered: Set<string>, changed: readonly string[] = ['src/a.ts']) {
  return {
    run: () => ({ code: 0, output: '' }),
    changed: () => [...changed],
    read: () => null,
    remember: (key: string) => {
      if (remembered.has(key)) return false;
      remembered.add(key);
      return true;
    },
  };
}

function reason(result: { stdout?: string }): string {
  if (result.stdout === undefined) return '';
  const parsed: unknown = JSON.parse(result.stdout);
  return typeof parsed === 'object' && parsed !== null && 'reason' in parsed ? String(parsed.reason) : '';
}

describe('stop: docs-drift once per session', () => {
  test('the first stop reminds, the next stop in the same session does not', () => {
    const memory = new Set<string>();

    expect(reason(stop({ session_id: 's1' }, deps(memory)))).toContain('docs-drift');
    expect(stop({ session_id: 's1' }, deps(memory))).toStrictEqual({});
  });

  test('a new session reminds again', () => {
    const memory = new Set<string>(['docs-drift-s1']);

    expect(reason(stop({ session_id: 's2' }, deps(memory)))).toContain('docs-drift');
  });

  test('without a session id it counts as new', () => {
    const memory = new Set<string>();
    stop({}, deps(memory));

    expect(reason(stop({}, deps(memory)))).toContain('docs-drift');
  });

  test('a stop without drift does not use up the reminder', () => {
    const memory = new Set<string>();

    expect(stop({ session_id: 's1' }, deps(memory, ['scripts/x.mjs']))).toStrictEqual({});
    expect(reason(stop({ session_id: 's1' }, deps(memory)))).toContain('docs-drift');
  });
});
