import { describe, expect, test } from 'vitest';
import { receptenSectie, receptRijen } from '../../scripts/kit/recepten.mjs';

// Spec agent-recepten, AC-7: the card docs/operations/recepten.md as facts section `recepten`
// (scripts/kit/recepten.mjs).
const KAART = [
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
    expect(receptRijen(KAART)).toStrictEqual([
      { taak: 'Runs', lokaal: RUNS, cloud: RUNS },
      {
        taak: 'Open a PR',
        lokaal: '`gh pr create --head <branch> --body-file <bestand>`',
        cloud: 'MCP `mcp__github__create_pull_request`',
      },
    ]);
  });

  test('agent-recepten/AC-7: without the heading | Taak | Lokaal | Cloud | no rows', () => {
    expect(receptRijen('| Task | Command |\n|---|---|\n| a | `git status` |\n')).toStrictEqual([]);
  });
});

describe('agent-recepten/AC-7: receptenSectie', () => {
  test('agent-recepten/AC-7: cloud gives the Cloud cell per row, local the Lokaal cell', () => {
    const cloud = receptenSectie(KAART, { cloud: true, alle: false });
    expect(cloud.inhoud).toStrictEqual([
      { taak: 'Runs', commando: RUNS },
      { taak: 'Open a PR', commando: 'MCP `mcp__github__create_pull_request`' },
    ]);
    expect(cloud.json).toStrictEqual(cloud.inhoud);
    expect(cloud.kop).toContain('runtime cloud');
    const lokaal = receptenSectie(KAART, { cloud: false, alle: false });
    expect(lokaal.inhoud).toStrictEqual([
      { taak: 'Runs', commando: RUNS },
      { taak: 'Open a PR', commando: '`gh pr create --head <branch> --body-file <bestand>`' },
    ]);
    expect(lokaal.kop).toContain('runtime local');
  });

  test('agent-recepten/AC-7: alle gives both columns', () => {
    expect(receptenSectie(KAART, { cloud: true, alle: true }).inhoud).toStrictEqual([
      { taak: 'Runs', lokaal: RUNS, cloud: RUNS },
      {
        taak: 'Open a PR',
        lokaal: '`gh pr create --head <branch> --body-file <bestand>`',
        cloud: 'MCP `mcp__github__create_pull_request`',
      },
    ]);
  });

  test('agent-recepten/AC-7: without a card or without a table one line', () => {
    expect(receptenSectie(null, { cloud: false, alle: false }).inhoud).toStrictEqual([
      'docs/operations/recepten.md is missing',
    ]);
    expect(receptenSectie('# Empty\n', { cloud: false, alle: false }).inhoud).toStrictEqual([
      'docs/operations/recepten.md: no table with | Taak | Lokaal | Cloud |',
    ]);
  });
});
