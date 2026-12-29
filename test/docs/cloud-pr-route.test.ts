import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { type AbsenceExamples, expectAbsent } from '../support/absence.ts';
import { ruleId } from '../support/rule-ids.ts';

// Spec cloud-pr-route, AC-3 and AC-4: the docs say what was measured in the cloud (F1, F5) and which route a cloud session
// takes for commit, push, PR and evidence.
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const environment = read('docs/ENVIRONMENT.md');
const walkthrough = read('docs/operations/agent-walkthrough.md');
const framework = read('docs/framework.md');

// The text of a ## section up to the next ## heading.
function section(text: string, heading: string): string {
  const part = text.split(new RegExp(`^## ${heading}$`, 'm'))[1];
  if (part === undefined) throw new Error(`section "## ${heading}" is missing`);
  return part.split(/^## /m)[0] ?? '';
}

// The line of an R-id in the rulebook.
function line(id: string): string {
  const found = framework.split('\n').find((line) => line.startsWith(`- **${id}**`));
  if (found === undefined) throw new Error(`${id} is missing from docs/framework.md`);
  return found;
}

const MCP_PR = 'mcp__github__create_pull_request';

describe('docs of the cloud route for commit, push, PR and evidence (spec cloud-pr-route)', () => {
  test('cloud-pr-route/AC-3: "Problemen" names the 401 inside the sandbox and the 403 on GraphQL literally', () => {
    const problems = section(environment, 'Problemen');

    expect(problems).toContain('HTTP 401: Bad credentials');
    expect(problems).toContain(
      'HTTP 403: GitHub GraphQL is not available from Claude Code sessions; use the REST API',
    );
  });

  test('cloud-pr-route/AC-3: ENVIRONMENT describes the cloud route for commit, push, PR and evidence', () => {
    const route = section(environment, 'Cloud: commit, push, PR and evidence');

    expect(route).toContain('`git commit -F');
    expect(route).toContain('`git push origin HEAD`');
    expect(route).toContain(`\`${MCP_PR}\``);
    expect(route).toContain('`pnpm pr:verify');
    expect(route).toContain('`gh api');
  });

  test('cloud-pr-route/AC-3: the sentence that claims no new runner exception is gone', () => {
    const examples: AbsenceExamples = {
      recognizes: ['Geen nieuwe runneruitzondering, Git-allowWrite'],
      allows: ['vier runneruitzonderingen voor de cloudroute'],
    };

    expectAbsent(environment, /Geen nieuwe runneruitzondering/, examples);
    // CHANGED (english-conversion-docs/AC-23): ENVIRONMENT.md is English, so the ban also reads the English sentence
    expectAbsent(environment, /No new runner exception/i, {
      recognizes: ['No new runner exception, Git allowWrite', 'no new runner exception'],
      allows: ['four runner exceptions for the cloud route'],
    });
  });

  test('cloud-pr-route/AC-4: agent-walkthrough.md names the MCP tool as the cloud route for a PR', () => {
    // CHANGED (english-conversion-docs/AC-16): the doc is English; the paragraph "In a cloud session" up to the next
    // blank line, with the English key words of the PR route.
    const paragraph = walkthrough.split('**In a cloud session**')[1]?.split(/\n\n/)[0] ?? '';

    expect(paragraph).toContain(`\`${MCP_PR}\``);
    expect(paragraph).toMatch(/open the PR there with/);
  });

  test('cloud-pr-route/AC-4: R-SEC-09 and R-ROLE-12 name opening a PR in the cloud next to the lesson issue', () => {
    for (const id of ['R-SEC-09', 'R-ROLE-12']) {
      // CHANGED (english-conversion-expand/AC-30): the rulebook id is resolved through ruleId
      const text = line(ruleId(id));
      // CHANGED (english-conversion-rulebook/AC-21): the framework line is English; the sentence "PR aanmaken in de
      // cloud" next to "leerpunt" became the key words lesson, cloud and PR (D14)
      expect(text).toMatch(/\blesson\b/);
      expect(text).toMatch(/\bcloud\b/);
      expect(text).toMatch(/\bPR\b/);
    }
  });
});
