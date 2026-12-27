// Spec kit-update-apply, "Who points here" and "Docs, 2b": the guides that said an app from the starter cannot be updated
// name the command. These guides stay in the template.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { inTemplate } from '../../scripts/kit/template-release.mjs';
import { expectAbsent } from '../support/absence.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const PLAYBOOK = 'docs/nieuwe-app.md';
const TRIAL = 'docs/operations/st-09-praktijkproef.md';
const GUIDES = ['START-NIEUWE-APP.md', PLAYBOOK, TRIAL];

/** The text of a guide on one line, so that a sentence broken over two lines is still found. */
const flat = (text: string): string => text.replace(/\s+/g, ' ');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

/** From a heading up to the next heading. */
function section(file: string, heading: string): string {
  const [, after = ''] = read(file).split(`\n${heading}\n`);
  expect(after, heading).not.toBe('');
  return flat(after.split(/\n##+ /)[0] ?? '');
}

describe('the guides and the update route of an app from the starter', () => {
  test.each(GUIDES)('kit-update-apply/AC-35: %s names pnpm kit:update', (file) => {
    if (!inTemplate(ROOT)) return;

    expect(read(file)).toContain('pnpm kit:update');
  });

  test.each(GUIDES)('kit-update-apply/AC-35: %s no longer holds "no update route"', (file) => {
    if (!inTemplate(ROOT)) return;

    expectAbsent(flat(read(file)), /no update route/i, {
      recognizes: ['There is no update route for an app', 'it has no update route yet', 'No update route'],
      allows: ['the update route of an app'],
    });
  });

  test.each([
    { file: PLAYBOOK, heading: '## Een template-update binnenhalen' },
    { file: TRIAL, heading: '### 4. Real template update' },
  ])('kit-update-apply/AC-35: "$heading" in $file gives the command for an app from the starter', (one) => {
    if (!inTemplate(ROOT)) return;
    const text = section(one.file, one.heading);

    expect(text).toContain('pnpm kit:update <tag> --apply');
    expect(text).toContain('"Updating the kit"');
    expect(text).toContain('docs/landing-boundary.md');
  });
});
