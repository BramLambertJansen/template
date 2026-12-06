// Part test of deel U of the English conversion (spec english-conversion-docs, AC-22): docs/gouden-pad.md,
// docs/README.md, docs/app-naslag.md and docs/normen-vervallen.md. The base rows of the dropped-norms list are fixed in
// test/scripts/fixtures/english-conversion/docs/deel-u/normen-rows.json (D7); the verbatim files are the ones the generic
// guard of test/docs/rulebook-english.test.ts reads (D16).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { leesLijst } from '../../scripts/kit/normen.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const FIXTURES = path.join(ROOT, 'test/scripts/fixtures/english-conversion');
const VERBATIM = path.join(FIXTURES, 'rulebook/verbatim');
const AC = 'english-conversion-docs/AC-22';

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const lines = (file: string): string[] => read(file).split('\n');
const headings = (file: string): string[] => lines(file).filter((line) => /^#{1,6} /.test(line));

/** The text of a `## ` section: from its heading to the next `## ` heading (exclusive). */
function section(file: string, heading: string): string {
  const all = lines(file);
  const start = all.indexOf(heading);
  if (start === -1) return '';
  const next = all.findIndex((line, index) => index > start && line.startsWith('## '));
  return all.slice(start + 1, next === -1 ? undefined : next).join('\n');
}

// The Dutch heading names live in a fixture under the language-check exception of test/scripts/fixtures/english-conversion/.
const HEADINGS = unsafeCast<{ goudenPadKept: string[]; goudenPadOld: string[]; appNaslagOld: string[] }>(
  JSON.parse(readFileSync(path.join(FIXTURES, 'docs/deel-u/headings.json'), 'utf8')),
  'fixture is a JSON object of this shape',
);

const leesLijstTyped = unsafeCast<(text: string) => { fouten: string[] }>(leesLijst, 'JS module without types');

describe(`${AC}: docs/gouden-pad.md`, () => {
  const file = 'docs/gouden-pad.md';

  test(`${AC}: the Dutch headings kept by D14 are still headings`, () => {
    expect(HEADINGS.goudenPadKept).toHaveLength(2);
    for (const kept of HEADINGS.goudenPadKept) expect(headings(file), kept).toContain(kept);
  });

  test(`${AC}: line 19 is the English resource start heading`, () => {
    expect(lines(file)[18]).toBe('## Start with `pnpm new:resource <naam>`');
  });

  test(`${AC}: the integration section is an English heading`, () => {
    expect(headings(file)).toContain('## Integration with an external service');
  });

  test(`${AC}: the role section holds a **Permissions** step followed by step 4.`, () => {
    const role = section(file, '## Adding or removing a role');
    expect(role).toContain('**Permissions**');
    const all = role.split('\n');
    const step = all.findIndex((line) => line.includes('**Permissions**'));
    expect(step).toBeGreaterThan(-1);
    expect(all.slice(step + 1).some((line) => line.startsWith('4.'))).toBe(true);
  });

  test(`${AC}: the other translated headings are English`, () => {
    const found = headings(file);
    for (const heading of [
      '# Golden path: a feature through every layer',
      '## Transaction boundary in the spec',
      '## Files',
      '## Own data in the export and on deletion',
      '## Adding a background job',
      '## Steps',
    ]) {
      expect(found, heading).toContain(heading);
    }
  });

  test(`${AC}: the old Dutch headings are gone`, () => {
    const found = headings(file);
    expect(HEADINGS.goudenPadOld).toHaveLength(6);
    for (const old of HEADINGS.goudenPadOld) {
      expect(
        found.some((heading) => heading.startsWith(`## ${old}`)),
        old,
      ).toBe(false);
    }
  });
});

describe(`${AC}: docs/app-naslag.md`, () => {
  const file = 'docs/app-naslag.md';
  const english = ['## Reference: daily work', "## The app's own agent instructions", '## A protected path of your own'];

  test(`${AC}: the title and the three reference headings are English`, () => {
    expect(headings(file)).toContain('# Reference for an app on the template');
    for (const heading of english) expect(headings(file), heading).toContain(heading);
  });

  test(`${AC}: each of the three sections holds over 300 characters`, () => {
    for (const heading of english) expect(section(file, heading).length, heading).toBeGreaterThan(300);
  });

  test(`${AC}: the Dutch headings are gone`, () => {
    const found = headings(file);
    expect(HEADINGS.appNaslagOld).toHaveLength(3);
    for (const old of HEADINGS.appNaslagOld) {
      expect(found.some((heading) => heading.includes(old)), old).toBe(false);
    }
  });
});

describe(`${AC}: docs/README.md`, () => {
  test(`${AC}: the headings are English`, () => {
    const found = headings('docs/README.md');
    for (const heading of [
      '# Documentation',
      '## Where do you start?',
      '## Agreements and background',
      '## Working with agents',
      '## Maintaining the documentation',
    ]) {
      expect(found, heading).toContain(heading);
    }
  });
});

describe(`${AC}: docs/normen-vervallen.md`, () => {
  const file = 'docs/normen-vervallen.md';
  const baseRows = unsafeCast<{ rows: string[] }>(
    JSON.parse(readFileSync(path.join(FIXTURES, 'docs/deel-u/normen-rows.json'), 'utf8')),
    'fixture is a JSON object of this shape',
  ).rows;

  test(`${AC}: the title is "# Dropped norms"`, () => {
    expect(lines(file)[0]).toBe('# Dropped norms');
  });

  test(`${AC}: the base fixture holds rows`, () => {
    expect(baseRows.length).toBeGreaterThan(50);
  });

  test(`${AC}: every base row is still under ## docs/framework.md, byte-equal and in order`, () => {
    const rows = section(file, '## docs/framework.md')
      .split('\n')
      .filter((line) => line.startsWith('- '));
    let from = 0;
    for (const row of baseRows) {
      const at = rows.indexOf(row, from);
      expect(at, row).toBeGreaterThanOrEqual(from);
      from = at + 1;
    }
  });

  test(`${AC}: leesLijst reports no error`, () => {
    expect(leesLijstTyped(read(file)).fouten).toEqual([]);
  });
});

describe(`${AC}: the verbatim files`, () => {
  const sources = ['docs/gouden-pad.md', 'docs/README.md', 'docs/app-naslag.md', 'docs/normen-vervallen.md'];

  test.each(sources)(`${AC}: %s has its verbatim file`, (source) => {
    expect(existsSync(path.join(VERBATIM, `${source.replaceAll('/', '__')}.json`))).toBe(true);
  });
});
