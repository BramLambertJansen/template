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

describe('stop: docs-drift één keer per sessie', () => {
  test('eerste stop herinnert, de volgende stop in dezelfde sessie niet', () => {
    const geheugen = new Set<string>();

    expect(reden(stop({ session_id: 's1' }, deps(geheugen)))).toContain('docs-drift');
    expect(stop({ session_id: 's1' }, deps(geheugen))).toStrictEqual({});
  });

  test('een nieuwe sessie herinnert opnieuw', () => {
    const geheugen = new Set<string>(['docs-drift-s1']);

    expect(reden(stop({ session_id: 's2' }, deps(geheugen)))).toContain('docs-drift');
  });

  test('zonder sessie-id telt het als nieuw', () => {
    const geheugen = new Set<string>();
    stop({}, deps(geheugen));

    expect(reden(stop({}, deps(geheugen)))).toContain('docs-drift');
  });

  test('een stop zonder drift verbruikt de herinnering niet', () => {
    const geheugen = new Set<string>();

    expect(stop({ session_id: 's1' }, deps(geheugen, ['scripts/x.mjs']))).toStrictEqual({});
    expect(reden(stop({ session_id: 's1' }, deps(geheugen)))).toContain('docs-drift');
  });
});
