import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { decide, loadConfig } from '../../rails/hooks/lib/rolhek.mjs';

// Lesson #1118: the search recipes of docs/operations/recepten.md pass the role gate for the words that its raw guards
// react to, and the guards themselves stay. The commands come from its code blocks, so text and gate cannot
// drift apart.
const config = loadConfig(readFileSync('.claude/gates.json', 'utf8'));
const KAART = readFileSync('docs/operations/recepten.md', 'utf8');
const ZOEK = KAART.split('\n').filter((regel) => regel.startsWith('gh api "search/issues'));

// CHANGED (issue-leerpunt/AC-9, R-TEST-02): the lesson search of the card is a `gh api` recipe with its own
// placeholders.
const filled = (recept: string, woord: string): string =>
  recept
    .replace('<zoekwoord>', woord)
    .replace('<term>', woord)
    .replace('<template.repository>', 'BramLambertJansen/template');

function geweigerd(command: string, rol: string | null): string[] {
  const invoer = { tool_name: 'Bash', tool_input: { command }, ...(rol === null ? {} : { agent_type: rol }) };
  return decide(invoer, {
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
    expect(ZOEK.length).toBeGreaterThanOrEqual(2);
  });

  test.each([null, 'reviewer'])('every search recipe passes for a reserved word, role %s', (rol) => {
    for (const recept of ZOEK)
      for (const woord of ['merge', 'pr+merge', 'pr+log', 'ratchet']) {
        const command = filled(recept, woord);
        expect({ command, deny: geweigerd(command, rol) }).toEqual({ command, deny: [] });
      }
  });

  test('the main session may add a page size in a quoted URL', () => {
    for (const recept of ZOEK) {
      const command = filled(recept, 'merge').replace(/" --jq/, '&per_page=50" --jq');
      expect({ command, deny: geweigerd(command, null) }).toEqual({ command, deny: [] });
    }
  });

  test.each([null, 'reviewer'])('the merge state of a PR is readable, role %s', (rol) => {
    expect(geweigerd(`gh api "repos/{owner}/{repo}/pulls/12" --jq .mergeable_state`, rol)).toEqual([]);
  });

  test.each([
    'gh api -X PUT "repos/{owner}/{repo}/pulls/12/merge"',
    'gh api "search/issues?q=repo:{owner}/{repo}+merge+is:issue" && gh pr merge 12',
    'gh api "search/issues?q=repo:{owner}/{repo}+merge+is:issue"; pnpm pr:log 12 --all',
    'gh api -X PUT "repos/{owner}/{repo}/pulls/12/merge?q=+is:issue"',
  ])('the guards stay for: %s', (command) => {
    for (const rol of [null, 'reviewer']) expect({ rol, deny: geweigerd(command, rol) }).not.toEqual({ rol, deny: [] });
  });
});
