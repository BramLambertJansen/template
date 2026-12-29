import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// CHANGED (english-conversion-docs/AC-24): START-NIEUWE-APP.md and README.md are English; the headings were
// '## Ondersteunde besturingssystemen' and '## Eerste agentsessie', the anchor '#ondersteunde-besturingssystemen'.
const startGuide = readFileSync('START-NIEUWE-APP.md', 'utf8');
const platformHeading = /^## Supported operating systems$/m;

test('the platform overview comes before the installation steps and can be found from the template README', () => {
  const [introduction = '', firstSession] = startGuide.split(/^## First agent session$/m);
  expect(firstSession, 'the section First agent session is missing').toBeDefined();
  expect(introduction).toMatch(platformHeading);

  const gates: unknown = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
  const isTemplate = typeof gates === 'object' && gates !== null && 'onderhoud' in gates;
  if (isTemplate) {
    const readme = readFileSync('README.md', 'utf8');
    expect(readme).toContain('](START-NIEUWE-APP.md#supported-operating-systems)');
  }
});
