// Spec starter-release/AC-27: the steps of a release are written down, and the pages that name the command link to them.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parseArgs } from '../../starter/scripts/github-ruleset.mjs';

const read = (file: string): string => readFileSync(file, 'utf8');
const PAGE = 'docs/operations/kit-release.md';

test('starter-release/AC-27: the page holds the steps, the two tags, the checks, the fallback and the worktree set-up', () => {
  const page = read(PAGE).replace(/\s+/g, ' ');
  for (const text of [
    'pnpm starter:release --trial <40-character SHA>',
    'pnpm starter:release template-v<x.y.z>',
    'git tag template-v<x.y.z>',
    'releases/new',
    'equal to the assembly',
    'is released: the tag in the starter',
    'git -C app-starter-tag push origin refs/tags/<tag>',
    'node scripts/kit/worktree-install.mjs',
    'mise.toml',
  ])
    expect(page, text).toContain(text);
});

test('starter-release/AC-27: the card has a row per form', () => {
  const rows = read('docs/operations/recepten.md')
    .split('\n')
    .filter((line) => line.startsWith('|') && line.includes('pnpm starter:release'));
  expect(rows.filter((row) => /`pnpm starter:release template-v\d+\.\d+\.\d+`/.test(row))).toHaveLength(1);
  expect(rows.filter((row) => /`pnpm starter:release --trial [0-9a-f]{40}`/.test(row))).toHaveLength(1);
});

test.each([
  ['docs/how-it-works.md', '](operations/kit-release.md)'],
  ['docs/nieuwe-app.md', '](operations/kit-release.md)'],
])('starter-release/AC-27: %s names the command and links to the page', (file, link) => {
  const text = read(file);
  expect(text).toContain('pnpm starter:release');
  expect(text).toContain(link);
});

test('starter-release/AC-27: the kit tag by link with git as fallback, and the diff read before it', () => {
  const page = read(PAGE).replace(/\s+/g, ' ');
  const link = 'https://github.com/BramLambertJansen/template/releases/new?tag=<tag>&target=<sha>&title=<tag>';
  for (const text of [link, 'git push origin template-v<x.y.z>', 'public', 'not trusted code'])
    expect(page, text).toContain(text);
  expect(page.indexOf('Read `release.diff`')).toBeGreaterThan(-1);
  expect(page.indexOf('Read `release.diff`')).toBeLessThan(page.indexOf(link));
});

test.each(['docs/how-it-works.md', 'docs/operations/gedragsbaseline.md'])(
  'app-knows-its-kit/AC-20: %s gives the command of the assembler with --trial',
  (file) => {
    const commands = [...read(file).matchAll(/`node scripts\/kit\/starter-assemble\.mjs[^`]*`/g)].map(([found]) => found);
    expect(commands.length).toBeGreaterThan(0);
    expect(commands.filter((command) => !command.includes(' --trial'))).toStrictEqual([]);
  },
);

test('app-knows-its-kit/AC-20: the page says that the card of a trial has no tag and that no app starts from it', () => {
  const page = read(PAGE).replace(/\s+/g, ' ');
  expect(page).toContain('`.kit/owned.json` of a trial has no tag: an app never starts from it');
});

const BOUNDARY = 'starter/docs/landing-boundary.md';

/** The text below a heading up to the next one of the same or a higher level, on one line. */
function section(file: string, heading: string): string {
  const [, rest = ''] = read(file).split(`\n${heading}\n`);
  return (rest.split(/\n#{1,2} /)[0] ?? '').replace(/\s+/g, ' ');
}

test.each([
  ['the birth card and the files of the kit are compared', '`.kit/owned.json`'],
  ['an own file in a folder of the kit is refused', '`src/core/`, `scripts/kit/`, `rails/` and `.claude/hooks/`'],
  [
    'what is not compared',
    'Not compared: the generated files except src/core/api/db/schema.ts. Their own commands make them.',
  ],
  ['the way out for a red one', 'Put a kit file back as the release has it'],
])('check-kit/AC-38: the section on check:kit says that or what: %s', (_name, text) => {
  // Without the marks of code: the spec gives the words, not the markup.
  expect(section(BOUNDARY, '## The kit check').replaceAll('`', '')).toContain(text.replaceAll('`', ''));
});

test('check-kit-shared/AC-47: the boundary page names what the check compares in shared files and own configs', () => {
  const kitCheck = section(BOUNDARY, '## The kit check').replaceAll('`', '');
  for (const text of [
    "the four files that app and kit share: package.json, pnpm-workspace.yaml, osv-scanner.toml and .github/ruleset.json. Yours are the name and description, own packages, newer versions of the kit's packages, own scripts, entries in the lists for exceptions, and own required checks. The rest is the kit's;",
    'the scripts that a required check, a git hook or the landing runs, and that nothing runs by itself around them;',
    'own configs that hide one of the kit, such as an eslint.config.js or a package.json in a folder, or lefthook-local.yml.',
    'Not compared: the generated files except src/core/api/db/schema.ts. Their own commands make them.',
  ])
    expect(kitCheck, text).toContain(text);
  expect(kitCheck).not.toContain('Not compared yet');
  // The owner no longer has to look at packageManager: the check does.
  expect(kitCheck).not.toContain('the owner looks at one thing');
  expect(kitCheck).not.toContain('packageManager');
  expect(read(BOUNDARY).replace(/\s+/g, ' ').replaceAll('`', '')).toContain(
    'The same goes for an own workflow whose job has the name of a required check: check:kit does not see it, so the owner looks at job names in a PR on .github/workflows/.',
  );
});

test('check-kit/AC-38: the section for a check:kit that is broken on main has the three steps in order', () => {
  const text = section(BOUNDARY, '## When check:kit is broken on main');
  const steps = [
    '1. GitHub, Settings, Rules, Rulesets, `main`: take `check:kit` out of the required checks.',
    '2. Land the PR that puts the file back as the kit release has it.',
    '3. In a checkout of that `main`: `node scripts/github-ruleset.mjs <owner>/<repo>`.',
  ];
  for (const step of steps) expect(text).toContain(step);
  const places = steps.map((step) => text.indexOf(step));
  expect(places).toStrictEqual([...places].sort((a, b) => a - b));
  expect(parseArgs(['acme/widget'])).toMatchObject({ repo: 'acme/widget' });
});

test('check-kit-starter/AC-21: the release page says what the check in the starter does and what a red release PR needs', () => {
  const starter = section(PAGE, '## The kit check in the starter');
  for (const text of [
    'In the starter `check:kit` ([spec check-kit-starter](../template/specs/check-kit-starter.md)) assembles the kit tag that the birth card names and wants exactly that tree. So every PR that changes something else than a release is red: close it, and make the change in the kit.',
    'It runs from `main` there: until the release that holds this check has landed, it is green with the warning `NOT CHECKED`.',
    'It proves that the tree is what the tag gives, not that what the tag gives is right. For that there is only reading `release.diff`.',
    'The owner lands only a branch `release/template-v…` of the repository itself, never of a fork, or a repair that they asked for: a PR from outside can bring an own job with the name `check:kit`.',
    '| `differences from kit release` | someone changed the branch, or the kit tag moved. The owner closes the PR and deletes the branch; then step 3 of "A release" again. Red again: stop, and find the cause in the kit |',
    '| `cannot be combined with main` | another release landed first. The owner closes the PR and deletes the branch. Is its tag newer than `main`: step 3 of "A release" again |',
    '| `is not the one on the card of main` | the kit tag of `main` moved: make a new release. Or the card on `main` was edited: `docs/landing-boundary.md` in the starter, "When check:kit is broken on main" |',
    '| `has no release` | it names the kit: the tag is gone or was never pushed. Stop, find out why, and make a new release. It names the starter: that repository has another name now, and the owner lands the PR as in `docs/landing-boundary.md` in the starter, "When check:kit is broken on main" |',
    '| `is not in the history of main` | the tag stands on a commit outside `main` of the kit: do not land it. The owner closes the PR and deletes the branch; then a new release from `main` |',
    '| `cannot be fetched` or `could not finish` | run the job again. Still red: `docs/landing-boundary.md` in the starter, "When check:kit is broken on main" |',
    '**Once: make it a required check.** After the first release that holds this check has landed and its tag stands:',
    '| 1. Close what is open | Main session: list the open PRs with the first command below. Owner: close each one. A PR from before this check keeps its old green `NOT CHECKED`, and could land on it | The same command prints nothing |',
    '| 2. See it red | Owner: in the starter edit `README.md` in the GitHub UI, on a new branch with a PR | `check:kit` is red and names `README.md: edited` and no other file |',
    '| 3. See it green | Owner: undo that edit on the same branch | `check:kit` is green with `every file is the same`. Then close the PR and delete the branch |',
    '| 4. Make it required | Owner: Settings, Rules, Rulesets, `main`; under "Require status checks to pass" add `check:kit` with source GitHub Actions, and save. Do not import the file: that makes a new ruleset | Main session: the second command below lists `check:kit` with `15368` (GitHub Actions), and otherwise the same lines as before |',
    'gh api --paginate "repos/BramLambertJansen/app-starter/pulls?state=open" --jq \'.[] | {number, title, ref: .head.ref}\'',
    "gh api repos/BramLambertJansen/app-starter/rules/branches/main --jq '.[].parameters.required_status_checks[]? | {context, integration_id}'",
  ])
    expect(starter, text).toContain(text);
  const steps = ['| 1. Close what is open |', '| 2. See it red |', '| 3. See it green |', '| 4. Make it required |'];
  const places = steps.map((step) => starter.indexOf(step));
  expect(places.every((place) => place >= 0)).toBe(true);
  expect(places).toStrictEqual([...places].sort((a, b) => a - b));
  expect(starter).not.toContain('nothing else compares that tree');
  expect(starter).not.toContain('piece 4');
});

test('check-kit-starter/AC-22: the boundary page says what the check does in the starter and how that is repaired', () => {
  expect(section(BOUNDARY, '## The kit check')).toContain(
    'In the starter repository itself the check builds that release from the kit and compares every file: nothing there is the app\'s own.',
  );
  expect(section(BOUNDARY, '## When check:kit is broken on main')).toContain(
    'In the starter repository itself step 2 is the next release PR, because a repair is made in the kit; only an edited birth card is put back with a PR of its own.',
  );
});

const POLICY = 'an active policy for only `.github/workflows/kit.yml` that allows the event `pull_request_target`';

test('the boundary page says when check:kit does not start, why, what worked, and the way back', () => {
  const text = section(BOUNDARY, '## When check:kit does not start');
  for (const part of [
    '`startup_failure`',
    'The cause: since 2 December 2026 GitHub',
    `Settings, Actions, Policies, ${POLICY}`,
    'This worked in a public app on 27 December 2026.',
    'take `check:kit` out of the required checks (step 1 of "When check:kit is broken on main")',
    'Once it starts, step 3 there makes it required again.',
  ])
    expect(text, part).toContain(part);
});

test('the set-up on the boundary page allows check:kit to start before it sets the ruleset', () => {
  const text = section(BOUNDARY, '## Setup (owner, once)');
  const allow = text.indexOf('first allow `check:kit` to start ("When check:kit does not start")');
  expect(allow).toBeGreaterThan(-1);
  expect(allow).toBeLessThan(text.indexOf('node scripts/github-ruleset.mjs <owner>/<repo>'));
});

test('the release page lets check:kit start before the four steps that make it required, and names the cause and the policy that worked', () => {
  const text = section(PAGE, '## The kit check in the starter');
  const first = text.indexOf('**First: it has to start.**');
  const steps = text.indexOf('**Once: make it a required check.**');
  expect(first).toBeGreaterThan(-1);
  expect(first).toBeLessThan(steps);
  for (const part of ['The cause: since 2 December 2026 GitHub', POLICY, 'That worked in the trial repository of ticket 62'])
    expect(text.slice(first, steps), part).toContain(part);
});

test('starter renovate: the setup of an app has a step that switches Renovate on', () => {
  expect(section(BOUNDARY, '## Setup (owner, once)')).toContain(
    '6. Switch Renovate on: install the [Renovate app](https://github.com/apps/renovate) for this repository. It reports a new kit release in a PR that only names the new tag. Never land that PR: `check:kit` stays red on it, and it closes itself once the update is on `main`.',
  );
  const [, after = ''] = read('docs/nieuwe-app.md').split('\n### 6.3 ');
  const owner = (after.split('\n## Phase 7 ')[0] ?? '').replace(/\s+/g, ' ');
  const ruleset = owner.indexOf('node scripts/github-ruleset.mjs <owner>/<slug>');
  expect(ruleset).toBeGreaterThan(-1);
  expect(owner.indexOf('https://github.com/apps/renovate')).toBeGreaterThan(ruleset);
  expect(owner).toContain('**Only select repositories**');
});
