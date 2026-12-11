import { describe, expect, test } from 'vitest';
import { stop } from '../../rails/hooks/lib/werkstraat.mjs';

// The docs drift reminder comes once per session: `deps.changed()` also holds committed branch files, so without
// memory every next turn of the main session would block again.
function deps(onthouden: Set<string>, changed: readonly string[] = ['src/a.ts']) {
  return {
    run: () => ({ code: 0, output: '' }),
    changed: () => [...changed],
    read: () => null,
    onthoud: (sleutel: string) => {
      if (onthouden.has(sleutel)) return false;
      onthouden.add(sleutel);
      return true;
    },
  };
}

function reden(result: { stdout?: string }): string {
  if (result.stdout === undefined) return '';
  const parsed: unknown = JSON.parse(result.stdout);
  return typeof parsed === 'object' && parsed !== null && 'reason' in parsed ? String(parsed.reason) : '';
}

describe('stop: docs-drift once per session', () => {
  test('the first stop reminds, the next stop in the same session does not', () => {
    const geheugen = new Set<string>();

    expect(reden(stop({ session_id: 's1' }, deps(geheugen)))).toContain('docs-drift');
    expect(stop({ session_id: 's1' }, deps(geheugen))).toStrictEqual({});
  });

  test('a new session reminds again', () => {
    const geheugen = new Set<string>(['docs-drift-s1']);

    expect(reden(stop({ session_id: 's2' }, deps(geheugen)))).toContain('docs-drift');
  });

  test('without a session id it counts as new', () => {
    const geheugen = new Set<string>();
    stop({}, deps(geheugen));

    expect(reden(stop({}, deps(geheugen)))).toContain('docs-drift');
  });

  test('a stop without drift does not use up the reminder', () => {
    const geheugen = new Set<string>();

    expect(stop({ session_id: 's1' }, deps(geheugen, ['scripts/x.mjs']))).toStrictEqual({});
    expect(reden(stop({ session_id: 's1' }, deps(geheugen)))).toContain('docs-drift');
  });
});
