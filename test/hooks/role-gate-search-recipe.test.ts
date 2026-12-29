import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/role-gate.mjs';

// Lesson #1118: the search recipes of docs/operations/recepten.md pass the role gate for the words that its raw guards
// react to, and the guards themselves stay. The commands come from its code blocks, so text and gate cannot
// drift apart.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const CARD = readFileSync('docs/operations/recepten.md', 'utf8');
const SEARCH = CARD.split('\n').filter((line) => line.startsWith('gh api "search/issues'));

// CHANGED (issue-leerpunt/AC-9, R-TEST-02): the lesson search of the card is a `gh api` recipe with its own
// placeholders.
const filled = (recipe: string, word: string): string =>
  recipe
    .replace('<zoekwoord>', word)
    .replace('<term>', word)
    .replace('<template.repository>', 'BramLambertJansen/template');

function refused(command: string, role: string | null): string[] {
  const input = { tool_name: 'Bash', tool_input: { command }, ...(role === null ? {} : { agent_type: role }) };
  return decide(input, {
    root: '/repo',
    cwd: '/repo',
    config,
    read: () => null,
    committed: () => false,
    isDir: () => false,
    branch: 'feat/x',
  }).deny;
}

describe('search recipes (lesson #1118)', () => {
  test('the recipes have the search for issues and for lessons', () => {
    expect(SEARCH.length).toBeGreaterThanOrEqual(2);
  });

  test.each([null, 'reviewer'])('every search recipe passes for a reserved word, role %s', (role) => {
    for (const recipe of SEARCH)
      for (const word of ['merge', 'pr+merge', 'pr+log', 'ratchet']) {
        const command = filled(recipe, word);
        expect({ command, deny: refused(command, role) }).toEqual({ command, deny: [] });
      }
  });

  test('the main session may add a page size in a quoted URL', () => {
    for (const recipe of SEARCH) {
      const command = filled(recipe, 'merge').replace(/" --jq/, '&per_page=50" --jq');
      expect({ command, deny: refused(command, null) }).toEqual({ command, deny: [] });
    }
  });

  test.each([null, 'reviewer'])('the merge state of a PR is readable, role %s', (role) => {
    expect(refused(`gh api "repos/{owner}/{repo}/pulls/12" --jq .mergeable_state`, role)).toEqual([]);
  });

  test.each([
    'gh api -X PUT "repos/{owner}/{repo}/pulls/12/merge"',
    'gh api "search/issues?q=repo:{owner}/{repo}+merge+is:issue" && gh pr merge 12',
    'gh api "search/issues?q=repo:{owner}/{repo}+merge+is:issue"; pnpm pr:log 12 --all',
    'gh api -X PUT "repos/{owner}/{repo}/pulls/12/merge?q=+is:issue"',
  ])('the guards stay for: %s', (command) => {
    for (const role of [null, 'reviewer'])
      expect({ role, deny: refused(command, role) }).not.toEqual({ role, deny: [] });
  });
});
