// Spec github-route (ADR 0120), build PR a2: the toolbox card holds the `pr:reply`, `pr:merge`, root-id read, failed-log
// and branch-fallback rows (AC-15), and no file of the AC-20 set names `pr:resolve` (AC-14).
import { globSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const card = readFileSync('docs/operations/recipes.md', 'utf8');

/** The cells of every table row; `\|` is a pipe inside a cell. */
const rows = card
  .split('\n')
  .filter((line) => line.startsWith('| '))
  .map((line) =>
    line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim().replaceAll('\\|', '|')),
  );

function onlyRow(what: string, matches: (row: string) => boolean): string[] {
  const found = rows.filter((row) => matches(row.join(' | ')));
  expect(found, what).toHaveLength(1);
  return found[0] ?? [];
}

const ROOT_READ =
  '`gh api --paginate "repos/{owner}/{repo}/pulls/<nr>/comments" --jq ' +
  "'.[] | select(.in_reply_to_id == null) | {id, path, line, user: .user.login, body}'`";
const ROLES = /main session|every role|all roles|reviewer|developer/i;

describe('toolbox card', () => {
  test('github-route/AC-15: one pr:reply row with the form, what it prints and who runs it', () => {
    const form = '`pnpm pr:reply <nr> <id> <body-file>`';
    const [, local = '', cloud = ''] = onlyRow('the pr:reply row', (row) => row.includes(form));
    expect(local).toContain(form);
    expect(local).toContain('prints `reply on #<nr> <url>`');
    expect(local).toMatch(/main session/i);
    expect(cloud).toBe('same');
  });

  test('github-route/AC-15: one pr:merge row with the form, what it prints and who runs it', () => {
    const form = '`pnpm pr:merge <nr>`';
    const [, local = '', cloud = ''] = onlyRow('the pr:merge row', (row) => row.includes(form));
    expect(local).toContain(form);
    expect(local).toMatch(/prints/i);
    expect(local).toMatch(/main session/i);
    expect(cloud).toBe('same');
  });

  test('github-route/AC-15: one root-id read row with the exact form, what it prints and who runs it', () => {
    const [task = '', local = ''] = onlyRow('the root-id read row', (row) => row.includes(ROOT_READ));
    expect(local).toContain(ROOT_READ);
    expect(`${task} ${local}`).toMatch(/prints/i);
    expect(`${task} ${local}`).toMatch(ROLES);
  });

  test('github-route/AC-15: one failed-log read row with what it prints and who runs it', () => {
    const form = /`gh api "repos\/\{owner\}\/\{repo\}\/actions\/jobs\/<(?:job-)?id>\/logs"`/;
    const [task = '', local = ''] = onlyRow('the failed-log row', (row) => form.test(row));
    expect(`${task} ${local}`).toMatch(/prints/i);
    expect(`${task} ${local}`).toMatch(ROLES);
  });

  test.each([
    { name: 'pr:reply and pr:merge', scripts: ['pr:reply', 'pr:merge'], step: /owner lands/i },
    { name: 'pr:snapshot', scripts: ['pr:snapshot'], step: /PR of its own/i },
    { name: 'pr:log', scripts: ['pr:log'], step: /check-runs/ },
  ])('github-route/AC-15: one branch-fallback row for $name', ({ name, scripts, step }) => {
    const fallback = (row: string) => /refused/i.test(row) && scripts.every((script) => row.includes(script));
    const row = onlyRow(`the fallback row for ${name}`, (text) => fallback(text) && step.test(text));
    expect(row.join(' ')).toMatch(ROLES);
  });
});

const SET = [
  'AGENTS.md',
  'CLAUDE.md',
  '.claude/agents/*.md',
  // CHANGED (deliver/AC-9, R-TEST-02): the detail files of a skill too.
  '.claude/skills/*/*.md',
  '.claude/repo.md',
  '.claude/rules/*.md',
  'docs/ENVIRONMENT.md',
  'docs/operations/*.md',
  'scripts/kit/*.mjs',
  'rails/hooks/lib/*.mjs',
];

describe('pr:resolve is gone', () => {
  test('github-route/AC-14: no file of the AC-20 set names pr:resolve or pr-resolve', () => {
    // `role-gate.mjs` is outside the set: the refusal of the replaced form names it.
    const files = SET.flatMap((pattern) => globSync(pattern)).filter((file) => file !== 'rails/hooks/lib/role-gate.mjs');
    expect(files).toContain('docs/operations/recipes.md');
    expect(files).toContain('.claude/skills/deliver/landing.md');
    const named = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) => (/pr[:-]resolve/.test(line) ? [`${file}:${String(index + 1)}`] : [])),
    );
    expect(named).toStrictEqual([]);
  });
});
