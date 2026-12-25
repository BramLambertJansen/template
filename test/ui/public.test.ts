import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Static base of the SPA (roadmap 3f): no indexing by default, an icon of its own. createWebApp (ADR 0049) and Vite
// serve src/web/public at the root.
const read = (file: string) => readFileSync(new URL(`../../src/web/${file}`, import.meta.url), 'utf8');

test('index.html says noindex, and robots.txt lets crawlers see that (no Disallow)', () => {
  expect(read('public/robots.txt')).toMatch(/^User-agent: \*\nAllow: \/$/m);
  expectAbsent(read('public/robots.txt'), /^Disallow:/m, {
    recognizes: ['Disallow: /', 'User-agent: *\nDisallow:'],
    allows: ['Allow: /'],
  });
  expect(read('index.html')).toContain('<meta name="robots" content="noindex, nofollow" />');
});

test('index.html refers to the icon, and it exists as SVG', () => {
  expect(read('index.html')).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml" />');
  expect(read('public/favicon.svg')).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
});
