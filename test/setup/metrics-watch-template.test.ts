// Spec retro, AC-8 (lesson #1622), next to metrics-watch.test.ts: the part that runs the role gate. It stays in the
// template, because rails/hooks/ does not ship to an app.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { realMetricsDir } from './tmp-root.ts';

test('retro/AC-8 a refusal of the role gate in a test lands in that directory', () => {
  const session = 'metrics-watch-test';
  const result = spawnSync('node', ['rails/hooks/role-gate.mjs'], {
    input: JSON.stringify({
      session_id: session,
      tool_name: 'Bash',
      tool_input: { command: 'git push origin main' },
      cwd: process.cwd(),
    }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd() },
  });
  expect(result.status).toBe(2);
  expect(existsSync(path.join(process.env['METRICS_DIR'] ?? '', `${session}.jsonl`))).toBe(true);
  expect(existsSync(path.join(realMetricsDir() ?? '', `${session}.jsonl`))).toBe(false);
});
