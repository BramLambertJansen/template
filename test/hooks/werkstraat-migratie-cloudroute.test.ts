import { expect, test } from 'vitest';
import { postEdit } from '../../rails/hooks/lib/werkstraat.mjs';

// Leerpunten #1079/#1047: een bewerkte migratie noemt naast `pnpm db:generate` ook de route zonder docker
// (`pnpm db:generate --van-pr <nr>`, docs/operations/agent-doorloop.md "Migratie in de cloud"), zodat een cloudsessie
// niet hoeft te gokken hoe het snapshot er komt.
const ROOT = '/repo';
const deps = { run: () => ({ code: 0, output: '' }), changed: () => [], read: () => null };

function context(stdout: string | undefined): string {
  const parsed: unknown = JSON.parse(stdout ?? 'null');
  const tekst = JSON.stringify(parsed);
  return typeof tekst === 'string' ? tekst : '';
}

test('leerpunt #1079/#1047: de migratiehint noemt de cloudroute zonder docker', () => {
  const result = postEdit(
    { tool_name: 'Write', tool_input: { file_path: `${ROOT}/db/migrations/20261202120000_tabel.sql` } },
    { root: ROOT, deps },
  );

  const tekst = context(result.stdout);
  expect(tekst).toContain('pnpm db:generate --van-pr <nr>');
  expect(tekst).toContain('Migratie in de cloud');
});
