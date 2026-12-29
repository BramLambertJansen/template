import { describe, expect, test } from 'vitest';
import { recipesSection, recipeRows } from '../../scripts/kit/recepten.mjs';

// Spec agent-recepten, AC-7: the card docs/operations/recepten.md as facts section `recepten`
// (scripts/kit/recepten.mjs).
const CARD = [
  '# Recipes',
  '',
  '| Taak | Lokaal | Cloud |',
  '|---|---|---|',
  '| Runs | `gh api "repos/{owner}/{repo}/actions/runs" --jq \'.workflow_runs[] \\| {id}\'` | idem |',
  '| Open a PR | `gh pr create --head <branch> --body-file <bestand>` | MCP `mcp__github__create_pull_request` |',
  '',
  'Text below the table.',
].join('\n');

const RUNS = '`gh api "repos/{owner}/{repo}/actions/runs" --jq \'.workflow_runs[] | {id}\'`';

describe('agent-recepten/AC-7: receptRijen', () => {
  test('agent-recepten/AC-7: \\| inside a code span stays one cell with a literal | and idem equals Lokaal', () => {
    expect(recipeRows(CARD)).toStrictEqual([
      { task: 'Runs', local: RUNS, cloud: RUNS },
      {
        task: 'Open a PR',
        local: '`gh pr create --head <branch> --body-file <bestand>`',
        cloud: 'MCP `mcp__github__create_pull_request`',
      },
    ]);
  });

  test('agent-recepten/AC-7: without the heading | Taak | Lokaal | Cloud | no rows', () => {
    expect(recipeRows('| Task | Command |\n|---|---|\n| a | `git status` |\n')).toStrictEqual([]);
  });
});

describe('agent-recepten/AC-7: receptenSectie', () => {
  test('agent-recepten/AC-7: cloud gives the Cloud cell per row, local the Lokaal cell', () => {
    const cloud = recipesSection(CARD, { cloud: true, all: false });
    expect(cloud.content).toStrictEqual([
      { task: 'Runs', command: RUNS },
      { task: 'Open a PR', command: 'MCP `mcp__github__create_pull_request`' },
    ]);
    expect(cloud.json).toStrictEqual(cloud.content);
    expect(cloud.heading).toContain('runtime cloud');
    const local = recipesSection(CARD, { cloud: false, all: false });
    expect(local.content).toStrictEqual([
      { task: 'Runs', command: RUNS },
      { task: 'Open a PR', command: '`gh pr create --head <branch> --body-file <bestand>`' },
    ]);
    expect(local.heading).toContain('runtime local');
  });

  test('agent-recepten/AC-7: alle gives both columns', () => {
    expect(recipesSection(CARD, { cloud: true, all: true }).content).toStrictEqual([
      { task: 'Runs', local: RUNS, cloud: RUNS },
      {
        task: 'Open a PR',
        local: '`gh pr create --head <branch> --body-file <bestand>`',
        cloud: 'MCP `mcp__github__create_pull_request`',
      },
    ]);
  });

  test('agent-recepten/AC-7: without a card or without a table one line', () => {
    expect(recipesSection(null, { cloud: false, all: false }).content).toStrictEqual([
      'docs/operations/recepten.md is missing',
    ]);
    expect(recipesSection('# Empty\n', { cloud: false, all: false }).content).toStrictEqual([
      'docs/operations/recepten.md: no table with | Taak | Lokaal | Cloud |',
    ]);
  });
});
