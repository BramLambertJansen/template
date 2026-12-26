// Part test of deel W (spec english-conversion-docs, AC-24): README.md, START-NIEUWE-APP.md and docs/nieuwe-app.md in
// English. It pins structure only (headings, numbered step, link anchor, the app:init contract), never a sentence, and
// never quotes the Dutch base (D10): the head with its English headings renamed stands in for the base. The headings
// that a non-.md file cites stay Dutch byte for byte (D13, D14); each source has its verbatim file (D16).
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { planAppInit } from '../../scripts/kit/app-init.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const VERBATIM = path.join(ROOT, 'test/scripts/fixtures/english-conversion/rulebook/verbatim');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const lines = (file: string): string[] => read(file).split('\n');

const README_HEADINGS = [
  '## What is here',
  '## Documentation',
  '## Running locally',
  '### Local accounts',
  '## Cloud',
  '## Checks',
  '## Starting a new app',
];
const START_HEADINGS = [
  '# Start a new app — instructions for the coding agent',
  '## Supported operating systems',
  '## Guidance: also for non-technical users',
  '## Intake: ask only what is missing',
  '## Order and owner steps',
  '## Boundaries',
  '## First agent session',
];
const PLAYBOOK_HEADINGS = [
  // CHANGED (plan §9 candidate 14): the title, 4.2, phase 5 and 6.3 follow the starter; 5.1, 5.2 and the three pointer
  // headings to docs/app-naslag.md went with the old route to docs/operations/template-app.md (OLD_ROUTE_HEADINGS).
  '# New app from `BramLambertJansen/app-starter` — automated setup',
  '## Step 0 — do this first',
  '## Guidance: also for non-technical users',
  '## What the user hears up front',
  '### Three sessions, three places',
  '## Explanation in plain words',
  '## Your goal',
  '## Language',
  '## Recognizing the environment',
  '## The setup script',
  '## Progress file — read this first, every time',
  '## Phase 1 — Name and description',
  '## Phase 2 — Windows (WSL only)',
  '### 3.1 Root script',
  '### 3.2 User tools (as a normal user, not root)',
  '### 3.3 Restart (once)',
  '### Check',
  '### Leftovers from an earlier round',
  '## Phase 4 — GitHub and the new repo',
  '### 4.1 Logging in',
  '### 4.2 Checking the starter',
  '### 4.3 Creating and cloning the repo',
  '## Phase 5 — Making the app yours (local, no push yet)',
  '## Phase 6 — The owner pushes, then `main` is locked',
  '### 6.1 Push (owner step)',
  '### 6.2 Repo settings',
  '### 6.3 Ruleset on `main` (owner step)',
  '## Phase 7 — Toolchain, git hooks and local stack',
  '### 7.1 Ports and `.env.local`',
  '### 7.2 Toolchain and git hooks (owner step)',
  '### 7.3 Starting the stack (owner step)',
  '### Check (you, without docker)',
  '## Phase 9 — Opening and checking the new app window',
  '### 9.1 The setup opens the work window',
  '### 9.2 Temporary test session, then close it',
  '### Browser and login check (every runtime)',
  '## Phase 10 — Cut-off point: setup done, continue in a clean session',
  '## After the setup',
];
const OLD_ROUTE_HEADINGS = ['### 5.1 Connecting', '### 5.2 Renaming', '### 6.1 Push (owner step)', '### 6.2 Repo settings'];
// Kept byte for byte: cited by a non-.md file (D14), plus the fenced template.
// The Dutch headings live in the fixture, so this test file adds no Dutch unit (check:language).
const FIXTURE = 'test/scripts/fixtures/english-conversion/docs/deel-w/fixture.json';
const PLAYBOOK_KEEP = unsafeCast<{ playbookKeep: string[] }>(
  JSON.parse(readFileSync(path.join(ROOT, FIXTURE), 'utf8')),
  'deel-w fixture is a JSON object of this shape',
).playbookKeep;
const SOURCES = ['README.md', 'START-NIEUWE-APP.md', 'docs/nieuwe-app.md'];

/** The text with every heading of the list renamed to a placeholder: the stand-in for the Dutch base. */
const renamed = (text: string, headings: readonly string[]): string =>
  text
    .split('\n')
    .map((line) => (headings.includes(line) ? `${line.slice(0, line.indexOf(' '))} Renamed` : line))
    .join('\n');

const missing = (headings: readonly string[], text: string): string[] => {
  const held = new Set(text.split('\n'));
  return headings.filter((heading) => !held.has(heading));
};

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const APP_INIT_INPUTS = [
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'docs/app.md',
  'src/shared/app.ts',
  'src/web/index.html',
  '.github/CODEOWNERS',
  '.claude/gates.json',
];

interface Change {
  pad: string;
  inhoud: string;
}
const plan = unsafeCast<(root: string, options: Record<string, string>) => Change[]>(planAppInit, 'JS module without types');

/** `planAppInit` on a temp copy of the template inputs whose README gets `readme`; returns the planned README. */
function plannedReadme(readme: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'english-docs-setup-'));
  dirs.push(dir);
  for (const file of APP_INIT_INPUTS) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    cpSync(path.join(ROOT, file), path.join(dir, file));
  }
  writeFileSync(path.join(dir, 'README.md'), readme);
  const changes = plan(dir, { slug: 'setup-docs-app', name: 'Setup docs app', owner: 'example/owner', sha: 'abc1234' });
  return changes.find((change) => change.pad === 'README.md')?.inhoud ?? '';
}

// In an app (check:new-resource runs this suite after app:init) README.md is the app's own: renamed, with the English
// origin line and without the setup section. Each test then asserts that app form instead of the template form.
const gates: unknown = JSON.parse(read('.claude/gates.json'));
const IS_TEMPLATE = typeof gates === 'object' && gates !== null && 'onderhoud' in gates;
const SETUP_HEADING = '## Starting a new app';

describe('english-conversion-docs/AC-24: README.md', () => {
  test('english-conversion-docs/AC-24: README.md starts with `# App-template` and a Foundation line, or the app form after app:init', () => {
    const head = lines('README.md');
    expect(head[1]).toBe('');
    if (IS_TEMPLATE) {
      expect(head[0]).toBe('# App-template');
      expect(head[2]?.startsWith('Foundation')).toBe(true);
    } else {
      expect(head[0]?.startsWith('# ')).toBe(true);
      expect(head[2]?.startsWith('Built on [')).toBe(true);
    }
  });

  test('english-conversion-docs/AC-24: README.md holds the English headings and no Dutch setup heading', () => {
    const expected = IS_TEMPLATE ? README_HEADINGS : README_HEADINGS.filter((heading) => heading !== SETUP_HEADING);
    expect(missing(expected, read('README.md'))).toEqual([]);
    expect(lines('README.md')).not.toContain('## Nieuwe app starten');
  });

  test('english-conversion-docs/AC-24: app:init removes the setup section and keeps the section after it', () => {
    if (!IS_TEMPLATE) {
      expect(lines('README.md'), 'app:init removed the setup section').not.toContain(SETUP_HEADING);
      return;
    }
    expect(lines('README.md')).toContain(SETUP_HEADING);
    const planned = plannedReadme(`${read('README.md').trimEnd()}\n\n## Appended section\n\nKept.\n`);
    expect(planned.split('\n')).not.toContain(SETUP_HEADING);
    expect(planned.split('\n')).toContain('## Appended section');
    expect(planned.startsWith('# Setup docs app\n')).toBe(true);
    expect(planned.split('\n')[2]?.startsWith('Built on [')).toBe(true);
  });

  test('english-conversion-docs/AC-24: the README link into START-NIEUWE-APP.md resolves to the English heading', () => {
    // In an app the link sat in the removed setup section; the heading order of the start guide holds in both.
    if (IS_TEMPLATE) expect(read('README.md')).toContain('](START-NIEUWE-APP.md#supported-operating-systems)');
    const start = lines('START-NIEUWE-APP.md');
    const os = start.indexOf('## Supported operating systems');
    const session = start.indexOf('## First agent session');
    expect(os).toBeGreaterThan(-1);
    expect(session).toBeGreaterThan(os);
  });

  test('english-conversion-docs/AC-24: README.md no longer links the Dutch operating-systems anchor', () => {
    expect(read('README.md')).not.toContain('#ondersteunde-besturingssystemen');
  });
});

describe('english-conversion-docs/AC-24: the start guide', () => {
  test('english-conversion-docs/AC-24: START-NIEUWE-APP.md holds the English headings', () => {
    expect(missing(START_HEADINGS, read('START-NIEUWE-APP.md'))).toEqual([]);
  });

  test('english-conversion-docs/AC-24: step 6 is English and still holds its bash block before step 7', () => {
    const step = read('START-NIEUWE-APP.md')
      .split(/^6\. \*\*Put the instructions in place and start the agent\.\*\*/m)[1]
      ?.split(/^7\. /m)[0];
    expect(step, 'step 6 with its English title').toBeDefined();
    const block = step?.match(/^ {3}```bash\n([\s\S]+?)^ {3}```/m)?.[1];
    expect(block, 'indented bash block in step 6').toBeDefined();
    expect(block).toContain('raw.githubusercontent.com');
  });
});

describe('english-conversion-docs/AC-24: docs/nieuwe-app.md', () => {
  test('english-conversion-docs/AC-24: the headings that tests split on are whole lines', () => {
    const held = lines('docs/nieuwe-app.md');
    expect(missing(OLD_ROUTE_HEADINGS, read('docs/operations/template-app.md'))).toEqual([]);
    for (const heading of [
      '### 7.1 Ports and `.env.local`',
      '### 6.2 Repo settings',
      '## Guidance: also for non-technical users',
      '## Progress file — read this first, every time',
    ]) {
      expect(held.includes(heading), heading).toBe(true);
    }
  });

  test('english-conversion-docs/AC-24: the English headings of the table are present', () => {
    expect(missing(PLAYBOOK_HEADINGS, read('docs/nieuwe-app.md'))).toEqual([]);
  });

  test('english-conversion-docs/AC-24: the headings a non-.md file cites and the fenced template stay Dutch (D14)', () => {
    expect(missing(PLAYBOOK_KEEP, read('docs/nieuwe-app.md'))).toEqual([]);
  });
});

describe('english-conversion-docs/AC-24: verbatim files and stand-in', () => {
  test.each(SOURCES)('english-conversion-docs/AC-24: %s has its verbatim file', (source) => {
    const verbatim = path.join(VERBATIM, `${source.replaceAll('/', '__')}.json`);
    expect(existsSync(verbatim), verbatim).toBe(true);
  });

  // The Dutch base is not quoted here (it would add Dutch units to test/docs, D10): the head with its English headings
  // renamed stands in for it; the PR records the run against the real base.
  test.each([
    ['README.md', README_HEADINGS.filter((heading) => heading !== '## Cloud')],
    ['START-NIEUWE-APP.md', START_HEADINGS],
    ['docs/nieuwe-app.md', PLAYBOOK_HEADINGS],
  ] as const)('english-conversion-docs/AC-24: %s without its English headings fails the heading assertions', (file, headings) => {
    // `## Cloud` is the same word in both languages, so it is left out of the README list above.
    expect(missing(headings, renamed(read(file), headings))).toEqual(headings);
  });
});
