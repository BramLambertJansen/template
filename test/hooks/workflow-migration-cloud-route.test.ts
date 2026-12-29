import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { postEdit } from '../../rails/hooks/lib/workflow.mjs';

// Lessons #1079/#1047: an edited migration names, next to `pnpm db:generate`, the route without docker as well
// (`pnpm db:generate --from-pr <nr>`, docs/operations/agent-walkthrough.md "Migration in the cloud"), so a cloud session
// need not guess how the snapshot gets there.
const ROOT = '/repo';
const SECTION = 'Migration in the cloud';
const deps = { run: () => ({ code: 0, output: '' }), changed: () => [], read: () => null };

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** The `additionalContext` of the PostToolUse output, or '' when it is missing. */
function context(stdout: string | undefined): string {
  const parsed: unknown = JSON.parse(stdout ?? 'null');
  const specific = isRecord(parsed) ? parsed['hookSpecificOutput'] : undefined;
  const text = isRecord(specific) ? specific['additionalContext'] : undefined;
  return typeof text === 'string' ? text : '';
}

test('lesson #1079/#1047: the migration hint names the cloud route without docker', () => {
  const result = postEdit(
    { tool_name: 'Write', tool_input: { file_path: `${ROOT}/db/migrations/20261202120000_tabel.sql` } },
    { root: ROOT, deps },
  );

  const text = context(result.stdout);
  expect(text).toContain('pnpm db:generate --from-pr <nr>');
  expect(text).toContain(SECTION);
});

test('lesson #1079/#1047: the section the hint points to exists', () => {
  expect(readFileSync('docs/operations/agent-walkthrough.md', 'utf8')).toContain(`### ${SECTION}\n`);
});
