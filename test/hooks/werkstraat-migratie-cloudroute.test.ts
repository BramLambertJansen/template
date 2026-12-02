import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { postEdit } from '../../rails/hooks/lib/werkstraat.mjs';

// Leerpunten #1079/#1047: een bewerkte migratie noemt naast `pnpm db:generate` ook de route zonder docker
// (`pnpm db:generate --van-pr <nr>`, docs/operations/agent-doorloop.md "Migratie in de cloud"), zodat een cloudsessie
// niet hoeft te gokken hoe het snapshot er komt.
const ROOT = '/repo';
const SECTIE = 'Migratie in de cloud';
const deps = { run: () => ({ code: 0, output: '' }), changed: () => [], read: () => null };

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** De `additionalContext` van de PostToolUse-uitvoer, of '' als die ontbreekt. */
function context(stdout: string | undefined): string {
  const parsed: unknown = JSON.parse(stdout ?? 'null');
  const specifiek = isRecord(parsed) ? parsed['hookSpecificOutput'] : undefined;
  const tekst = isRecord(specifiek) ? specifiek['additionalContext'] : undefined;
  return typeof tekst === 'string' ? tekst : '';
}

test('leerpunt #1079/#1047: de migratiehint noemt de cloudroute zonder docker', () => {
  const result = postEdit(
    { tool_name: 'Write', tool_input: { file_path: `${ROOT}/db/migrations/20261202120000_tabel.sql` } },
    { root: ROOT, deps },
  );

  const tekst = context(result.stdout);
  expect(tekst).toContain('pnpm db:generate --van-pr <nr>');
  expect(tekst).toContain(SECTIE);
});

test('leerpunt #1079/#1047: de sectie waar de hint naar verwijst bestaat', () => {
  expect(readFileSync('docs/operations/agent-doorloop.md', 'utf8')).toContain(`### ${SECTIE}\n`);
});
