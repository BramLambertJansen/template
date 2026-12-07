import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { type AbsenceExamples, expectAbsent } from '../support/absence.ts';
import { ruleId } from '../support/rule-ids.ts';

// Spec cloud-pr-route, AC-3 en AC-4: de docs zeggen wat er in de cloud gemeten is (F1, F5) en welke route een cloudsessie
// neemt voor commit, push, PR en bewijs.
const lees = (pad: string) => readFileSync(new URL(`../../${pad}`, import.meta.url), 'utf8');
const environment = lees('docs/ENVIRONMENT.md');
const doorloop = lees('docs/operations/agent-doorloop.md');
const framework = lees('docs/framework.md');

// De tekst van een ##-sectie tot de volgende ##-kop.
function sectie(tekst: string, kop: string): string {
  const deel = tekst.split(new RegExp(`^## ${kop}$`, 'm'))[1];
  if (deel === undefined) throw new Error(`sectie "## ${kop}" ontbreekt`);
  return deel.split(/^## /m)[0] ?? '';
}

// De regel van een R-id in het regelboek.
function regel(id: string): string {
  const gevonden = framework.split('\n').find((line) => line.startsWith(`- **${id}**`));
  if (gevonden === undefined) throw new Error(`${id} ontbreekt in docs/framework.md`);
  return gevonden;
}

const MCP_PR = 'mcp__github__create_pull_request';

describe('docs van de cloudroute voor commit, push, PR en bewijs (spec cloud-pr-route)', () => {
  test('cloud-pr-route/AC-3: Problemen noemt de 401 binnen de sandbox en de 403 op GraphQL letterlijk', () => {
    const problemen = sectie(environment, 'Problemen');

    expect(problemen).toContain('HTTP 401: Bad credentials');
    expect(problemen).toContain(
      'HTTP 403: GitHub GraphQL is not available from Claude Code sessions; use the REST API',
    );
  });

  test('cloud-pr-route/AC-3: ENVIRONMENT beschrijft de cloudroute voor commit, push, PR en bewijs', () => {
    const route = sectie(environment, 'Cloud: commit, push, PR en bewijs');

    expect(route).toContain('`git commit -F');
    expect(route).toContain('`git push origin HEAD`');
    expect(route).toContain(`\`${MCP_PR}\``);
    expect(route).toContain('`pnpm pr:verify');
    expect(route).toContain('`gh api');
  });

  test('cloud-pr-route/AC-3: de zin "Geen nieuwe runneruitzondering" is weg', () => {
    const voorbeelden: AbsenceExamples = {
      recognizes: ['Geen nieuwe runneruitzondering, Git-allowWrite'],
      allows: ['vier runneruitzonderingen voor de cloudroute'],
    };

    expectAbsent(environment, /Geen nieuwe runneruitzondering/, voorbeelden);
    // CHANGED (english-conversion-docs/AC-23): ENVIRONMENT.md is English, so the ban also reads the English sentence
    expectAbsent(environment, /No new runner exception/i, {
      recognizes: ['No new runner exception, Git allowWrite', 'no new runner exception'],
      allows: ['four runner exceptions for the cloud route'],
    });
  });

  test('cloud-pr-route/AC-4: de doorloop noemt de MCP-tool als cloudroute voor een PR', () => {
    // CHANGED (english-conversion-docs/AC-16): the doc is English; the paragraph "In a cloud session" up to the next
    // blank line, with the English key words of the PR route.
    const alinea = doorloop.split('**In a cloud session**')[1]?.split(/\n\n/)[0] ?? '';

    expect(alinea).toContain(`\`${MCP_PR}\``);
    expect(alinea).toMatch(/open the PR there with/);
  });

  test('cloud-pr-route/AC-4: R-SEC-09 en R-ROL-12 noemen een PR aanmaken in de cloud naast het leerpunt-issue', () => {
    for (const id of ['R-SEC-09', 'R-ROL-12']) {
      // GEWIJZIGD (english-conversion-expand/AC-30): the rulebook id is resolved through ruleId
      const tekst = regel(ruleId(id));
      // GEWIJZIGD (english-conversion-rulebook/AC-21): the framework line is English; the sentence "PR aanmaken in de
      // cloud" next to "leerpunt" became the key words lesson, cloud and PR (D14)
      expect(tekst).toMatch(/\blesson\b/);
      expect(tekst).toMatch(/\bcloud\b/);
      expect(tekst).toMatch(/\bPR\b/);
    }
  });
});
