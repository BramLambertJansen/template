// Brief renovate-silent-mode: the pages that install Renovate say how to take it out of silent mode.
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (file: string): string => readFileSync(file, 'utf8');

/** The text between two markers, on one line; empty when the first is missing. */
function between(file: string, from: string, to: RegExp): string {
  const [, rest = ''] = read(file).split(from);
  return (rest.split(to)[0] ?? '').replace(/\s+/g, ' ');
}

/** Each part has to stand after the one before it. */
function expectInOrder(text: string, parts: readonly string[]): void {
  let from = 0;
  for (const part of parts) {
    const at = text.indexOf(part, from);
    expect(at, `missing, or out of order: ${part}`).toBeGreaterThan(-1);
    from = at + part.length;
  }
}

test('the boundary page of an app says, right after the step that installs Renovate, how to take it out of silent mode, what proves that, and what to do without that proof', () => {
  const setup = between('starter/docs/landing-boundary.md', '\n## Setup (owner, once)\n', /\n#{1,2} /);
  const step = 'it closes itself once the update is on `main`.';
  expect(setup).toContain(step);
  const after = setup.slice(setup.indexOf(step) + step.length);
  expect(after.startsWith(' That holds only outside silent mode')).toBe(true);
  expectInOrder(after, [
    '`https://developer.mend.io/github/<owner>/<repo>`',
    'Whatever the page shows',
    '**Silent mode** off',
    '**Automated PRs** on',
    'save',
    'start a run under **Actions**',
    'the issue "Dependency Dashboard" appears in the repository',
    'proves that silent mode is off, not more',
    'No such issue: check that Issues is on in the repository, and send the agent what the page shows.',
  ]);
});

test('the guide for a new app has the same as its own owner step, after the install and before the closing "done", and no longer says that Renovate reports as soon as it is installed', () => {
  const guide = between('docs/new-app.md', '\n### 6.3 ', /\n## Phase 7 /);
  expect(guide).not.toContain('Daarna meldt de bot updates');
  // CHANGED (english-conversion-contract, rule 3): the guide quotes its owner steps in English; the same holds there.
  expect(guide).not.toContain('After that the bot reports updates');
  const install = guide.indexOf('https://github.com/apps/renovate');
  const done = guide.lastIndexOf('Type *done*');
  expect(install).toBeGreaterThan(-1);
  expect(done).toBeGreaterThan(install);
  const block = guide.slice(install, done);
  expectInOrder(block, [
    '> 2. ',
    '`https://developer.mend.io/github/<owner>/<slug>`',
    'Whatever the page shows',
    '**Silent mode** off',
    '**Automated PRs** on',
    '**Save**',
    'through **Actions**',
    'the issue "Dependency Dashboard"',
    'silent mode is off, not more',
    'No issue: check that Issues is on in the repository, and send me what the page shows.',
  ]);
  expect(block).toContain('Do not merge the PR about such a release: it only reports it.');
});
