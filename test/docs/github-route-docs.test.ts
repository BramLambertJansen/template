// Spec github-route (ADR 0120), build PR a1: the toolbox card holds the `pr:create` part, and the session-start line names it.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { sessionStart } from '../../rails/hooks/lib/werkstraat.mjs';

const CARD = 'docs/operations/recepten.md';
const card = readFileSync(CARD, 'utf8');

/** The cells of every table row; `\|` is a pipe inside a cell. */
const rows = card
  .split('\n')
  .filter((line) => line.startsWith('| '))
  .map((line) =>
    line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim()),
  );

function onlyRow(task: string): string[] {
  const found = rows.filter(([name = '']) => name === task || name.startsWith(`${task} (`));
  expect(found, task).toHaveLength(1);
  return found[0] ?? [];
}

const FALLBACK = 'Open a PR when the branch changes `scripts/`, `rails/` or a host file';

describe('toolbox card', () => {
  test('github-route/AC-15: one pr:create row with both forms, what it prints and who runs it', () => {
    const [, local = '', cloud = ''] = onlyRow('Open a PR');
    expect(local).toContain('`pnpm pr:create <title-file> <body-file>`');
    expect(local).toContain('`pnpm pr:create <title-file> <body-file> <branch>`');
    expect(local).toContain('prints `PR #<n> <url>`');
    expect(local).toContain('Main session only');
    expect(cloud).toBe('same');
  });

  test('github-route/AC-15: the card names --draft and .pr-text/, for the answer to a bot thread too', () => {
    const [, create = ''] = onlyRow('Open a PR');
    const [, reply = ''] = onlyRow('Answer a bot thread');
    expect(create).toContain('`--draft` as the last word');
    expect(create).toContain('`.pr-text/`');
    expect(reply).toContain('`.pr-text/`');
  });

  test('github-route/AC-15: one row for the branch fallback, locally and in the cloud', () => {
    const [task = '', local = '', cloud = ''] = onlyRow(FALLBACK);
    expect(task).toContain('main session only');
    expect(local).toContain('(#open-a-pr-when-prcreate-is-refused)');
    expect(local).toContain('prints the PR URL');
    expect(cloud).toContain('`mcp__github__create_pull_request`');
    expect(cloud).toContain('the owner confirms the prompt');
  });

  test('github-route/AC-15: the block below the table holds the local command as in the spec', () => {
    const block = /## Open a PR when pr:create is refused\n[\s\S]*?```sh\n(.+)\n```/.exec(card)?.[1];
    expect(block).toBe(
      `gh pr create --repo <owner>/<repo> --head <branch> --base main --title "$(cat '<title-file>')" ` +
        `--body-file '<body-file>'`,
    );
  });

  test('github-route/AC-15: the session-start line in the cloud names the card', () => {
    const start = sessionStart({
      run: () => ({ code: 1, output: '' }),
      changed: () => [],
      read: () => null,
      env: { CLAUDE_CODE_REMOTE: 'true' },
    });
    const line = (start.stdout ?? '').split('\n').find((one) => one.startsWith('Cloud:'));
    expect(line).toContain(`All GitHub forms: ${CARD}.`);
  });
});
