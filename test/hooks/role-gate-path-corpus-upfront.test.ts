import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';
import { PATH_CORPUS, type Row, type Outcome } from './role-gate-path-corpus.ts';

// Spec rolhek-vooraf AC-1 (ADR 0071): every path decision of the role gate on a Bash command is in one corpus
// (`role-gate-path-corpus.ts`). Beforehand: the check (`decide`, PreToolUse) still gives the recorded outcome. The check
// afterwards (from the withdrawn shrink plan) was withdrawn with the effect check (ADR 0091); the fields `afterwards`,
// `reason` and `asChanged` of the corpus do not count here.
const config = loadConfig(readFileSync(path.resolve(import.meta.dirname, '../../.claude/gates.json'), 'utf8'));
const ROOT = '/repo';

function beforehandCtx(row: Row) {
  const files = row.files;
  const lists = row.lists;
  const followed = row.followed;
  return {
    root: ROOT,
    cwd: ROOT,
    config,
    read: (rel: string) => files[rel] ?? null,
    committed: (rel: string) => row.committed?.includes(rel) ?? false,
    isDir: (rel: string) => row.dirs?.includes(rel) ?? false,
    ...(lists === undefined ? {} : { files: (rel: string) => [...(lists[rel] ?? [])] }),
    // Like the test kit of rolhek-lezen: a Set with the passed paths that git tracks (the spec does not name the form).
    ...(followed === undefined
      ? {}
      : {
          followed: (paths: readonly string[]) =>
            new Set(paths.filter((path) => followed.includes(path.replace(/^\/repo\//, '')))),
        }),
    branch: row.branch ?? 'feat/x',
    ...(row.maintenance === true ? { maintenance: true } : {}),
  };
}

function beforehand(row: Row): Outcome {
  const payload = {
    tool_name: 'Bash',
    tool_input: { command: row.command },
    ...(row.role === '' ? {} : { agent_type: row.role }),
  };
  const d = decide(payload, beforehandCtx(row));
  if (d.deny.length > 0) return 'deny';
  if (d.ask.length > 0) return 'ask';
  return d.context.length > 0 ? 'melding' : 'door';
}

const name = (row: Row) => `${row.role || 'main session'}:${row.command.slice(0, 100)} (${row.source})`;

describe('rolhek-vooraf/AC-1: the corpus gives the recorded outcome beforehand', () => {
  test.each(PATH_CORPUS.map((row) => [name(row), row] as const))('%s', (_name, row) => {
    expect(beforehand(row)).toBe(row.outcome);
  });
});
