// english-conversion-names/AC-10: `pnpm metrics:tokens` counts a refusal of the role gate in a session log the same with the
// prefix `rolhek:` and with `role gate:`.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { main } from '../../scripts/kit/metrics-tokens.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const HOOK = 'PreToolUse:Bash hook error: [node "$CLAUDE_PROJECT_DIR"/.claude/hooks/rolhek.mjs]: ';

/** The counts of one session in which each result answers one `gh` or `git` call. */
function counts(command: string, results: readonly string[]): unknown {
  const dir = mkdtempSync(path.join(tmpdir(), 'refusal-prefix-'));
  dirs.push(dir);
  const at = '2026-12-20T10:00:00.000Z';
  const log = results.flatMap((result, index) => {
    const id = `t${String(index)}`;
    const use = { type: 'tool_use', id, name: 'Bash', input: { command: `${command} ${String(index)}` } };
    const answer = { type: 'tool_result', tool_use_id: id, is_error: true, content: result };
    return [
      {
        type: 'assistant',
        isSidechain: false,
        timestamp: at,
        message: { id: `m-${id}`, model: 'm', usage: { input_tokens: 1, output_tokens: 1 }, content: [use] },
      },
      { type: 'user', isSidechain: false, timestamp: at, message: { content: [answer] } },
    ];
  });
  writeFileSync(path.join(dir, 's1.jsonl'), log.map((line) => JSON.stringify(line)).join('\n'));
  let out = '';
  expect(main([dir, '--json'], { out: (text) => (out += text) })).toBe(0);
  const data: { githubRuns: unknown[] } = unsafeCast<{ githubRuns: unknown[] }>(
    JSON.parse(out),
    'the shape of the file',
  );
  return data.githubRuns[0];
}

const PREFIXES = ['rolhek: ', 'role gate: '];

describe('english-conversion-names/AC-10: both refusal prefixes are counted', () => {
  test.each(PREFIXES)('english-conversion-names/AC-10: "%s", bare and behind the hook error prefix', (prefix) => {
    const results = [`${prefix}not allowed`, `${HOOK}${prefix}not allowed`];
    expect(counts('gh pr view', results)).toMatchObject({ calls: 2, refusals: 2 });
    expect(counts('git push origin', results)).toMatchObject({ git: { refusals: 2 } });
  });

  test.each([
    'the role gate: said no',
    'role gates: said no',
    'role gate said no',
    'Exit code 1\nrole gate: in the output of a command',
    'gate: said no',
  ])('english-conversion-names/AC-10: "%s" is no refusal', (result) => {
    expect(counts('gh pr view', [result])).toMatchObject({ calls: 1, refusals: 0 });
  });
});
