import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// Lesson #816: docs/nieuwe-app.md attributed pushing a workflow change to the owner, because the agent supposedly had no
// workflow permission. ADR 0093 (Consequences): the agent works under the owner's gh login, including `workflow`;
// `.github/**` stays protected, so the owner merges such a PR. Positive assertions on the new text; an
// old text found via expectAbsent also counts as an assertion since lesson #875.
// CHANGED (english-conversion-docs/AC-24): docs/nieuwe-app.md is English; the two whole Dutch sentences became structure
// assertions (the section or numbered point, its code spans and a few English key words, D15).
const nieuweApp = readFileSync(new URL('../../docs/nieuwe-app.md', import.meta.url), 'utf8');
// CHANGED (plan §9 candidate 14): the playbook follows the starter; the update procedure is on the page of the old route.
const oldRoute = readFileSync(new URL('../../docs/operations/template-app.md', import.meta.url), 'utf8');
// The update heading stays Dutch (D14, scripts/check-snapshot.sh cites it); it lives in the fixture of part W.
const fixture: unknown = JSON.parse(
  readFileSync(new URL('../scripts/fixtures/english-conversion/docs/deel-w/fixture.json', import.meta.url), 'utf8'),
);
const UPDATE_HEADING =
  typeof fixture === 'object' && fixture !== null && 'updateHeading' in fixture && typeof fixture.updateHeading === 'string'
    ? fixture.updateHeading
    : '';

/** The section from a heading line to the next heading of the same or a higher level; empty when the heading is missing. */
function section(text: string, heading: string): string {
  const level = /^#+/.exec(heading)?.[0].length ?? 1;
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  if (start < 0) return '';
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => new RegExp(`^#{1,${String(level)}} `).test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** The numbered point `<n>. ` of a section with its indented continuation lines. */
function point(text: string, n: number): string {
  return new RegExp(`^${String(n)}\\. [^\\n]*(?:\\n {3}[^\\n]*)*`, 'm').exec(text)?.[0] ?? '';
}

describe('workflow push in docs/nieuwe-app.md follows ADR 0093 (lesson #816)', () => {
  test('4.1: the scope workflow is needed because the agent pushes under the login of the owner', () => {
    // CHANGED (english-conversion-docs/AC-24): was the whole Dutch sentence of 4.1.
    const login = section(nieuweApp, '### 4.1 Logging in');
    const sentence = login.split('\n').find((line) => line.includes('`workflow` is needed')) ?? '';
    expect(sentence, '4.1 says why `workflow` is needed').not.toBe('');
    for (const word of ['agent', 'login', '`.github/workflows/`']) expect(sentence, word).toContain(word);
  });

  test('step 8 of the update procedure: the agent pushes, the owner merges', () => {
    // CHANGED (english-conversion-docs/AC-24): were two whole Dutch sentences of step 8.
    const step = point(section(oldRoute, UPDATE_HEADING), 8);
    expect(step, 'step 8 of the update procedure exists').not.toBe('');
    for (const word of ['The agent also pushes', '`.github/workflows/`', 'ADR 0093', '`.github/**`', 'protected path', 'owner'])
      expect(step, word).toContain(word);
  });
});
