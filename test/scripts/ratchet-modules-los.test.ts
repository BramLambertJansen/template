import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

const root = path.join(import.meta.dirname, '../..');

// Lesson #752: these modules deliver their violations to the ratchet, which compares with .kit/baseline.json.
// Run on their own they gave no output and exit 0 (silently green); now they refer to the gate, like check-docs (#751).
describe.each([
  'conflictmarkers',
  'depcruise',
  'onderdrukkingen',
  'ac-toets',
  'schaduw',
  'rename-map',
  'check-language',
  'blame-ignore-revs',
  'glossary',
  // CHANGED (english-conversion-tools/AC-18): the spec adds the strict channel module parser-keywords to the list.
  'parser-keywords',
  // CHANGED (english-conversion-expand/AC-2): new strict channel bilingual-table
  'bilingual-table',
  // CHANGED (english-conversion-expand/AC-29): new strict channel old-rids; the spec (Also affects) gives it a line
  // here.
  'old-rids',
  // CHANGED (english-conversion-rulebook/AC-7): new strict channel doc-refs; the spec gives it a line here.
  'doc-refs',
])('%s los gedraaid', (naam) => {
  test('geeft geen groen maar verwijst naar pnpm ratchet', () => {
    const result = spawnSync(process.execPath, [`scripts/kit/${naam}.mjs`], { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('pnpm ratchet');
  });

  test('noemt de eigen naam in de melding', () => {
    const result = spawnSync(process.execPath, [`scripts/kit/${naam}.mjs`], { cwd: root, encoding: 'utf8' });
    expect(result.stderr).toContain(naam);
  });
});

test('schaduwmodus/AC-14: schaduw.mjs los gedraaid geeft exit 1 en noemt pnpm ratchet en schaduw', () => {
  const result = spawnSync(process.execPath, ['scripts/kit/schaduw.mjs'], { cwd: root, encoding: 'utf8' });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('pnpm ratchet');
  expect(result.stderr).toContain('schaduw');
});

// The exports stay the same and importing gives no message or exit code (the ratchet imports them).
describe('importeren door de ratchet', () => {
  test.each([
    ['conflictmarkers', ['markerRegels', 'conflictMarkerViolations']],
    ['depcruise', ['dependencyViolations']],
    ['onderdrukkingen', ['onderdrukkingViolations', 'onderdrukkingMeldingen', 'onderdrukkingenUitGit']],
    // CHANGED (gate-basis/AC-5): `acToetsMeldingen` is withdrawn (no "let op" lines without a base); new: the module
    // basis.mjs.
    ['ac-toets', ['acItems', 'geldigeToets', 'acToetsUitGit']],
    ['basis', ['vergelijkingsbasis']],
    // CHANGED (english-conversion-tools/AC-1, AC-2): the spec adds this module to the list.
    ['rename-map', ['renameMapViolations', 'aliasLines']],
    // CHANGED (english-conversion-tools/AC-8, AC-24): the spec adds the shadow runner module to the list.
    ['check-language', ['checkLanguage', 'extractUnits', 'perDirectory']],
    // CHANGED (english-conversion-tools/AC-15, AC-26): the spec adds the blame-ignore module to the list.
    ['blame-ignore-revs', ['blameIgnoreViolations']],
    // CHANGED (english-conversion-tools/AC-16, AC-17, AC-27): the spec adds the glossary module to the list.
    // CHANGED (english-conversion-tools/AC-17): glossary.mjs also exports parseAdded (the diff parser, unit-tested).
    ['glossary', ['glossaryViolations', 'glossaryRows', 'parseAdded']],
    // CHANGED (english-conversion-tools/AC-18): the spec adds the strict channel module parser-keywords to the list.
    ['parser-keywords', ['parserKeywordsViolations', 'parserLiterals', 'isDutchLiteral', 'regeneratedEntries']],
    // CHANGED (english-conversion-expand/AC-2): new strict channel bilingual-table
    ['bilingual-table', ['bilingualTableViolations']],
    // CHANGED (english-conversion-expand/AC-29): new strict channel old-rids.
    ['old-rids', ['oldRidsViolations']],
    // CHANGED (english-conversion-rulebook/AC-7): new strict channel doc-refs.
    ['doc-refs', ['docRefsViolations', 'headingAnchors']],
    ['schaduw', ['registerViolations', 'termijnViolations', 'termijnMeldingen', 'trefferMeldingen']],
  ])('%s importeren blijft stil met exit 0 en behoudt zijn exports', (naam, exports) => {
    const script = `const m = await import('./scripts/kit/${naam}.mjs'); console.log(JSON.stringify(${JSON.stringify(exports)}.filter((e) => typeof m[e] !== 'function')));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trim()).toBe('[]');
  });
});

// CHANGED (english-conversion-rulebook/AC-7): doc-refs is a strict channel: listed in `strikt`, never in `checks`
// (a baseline channel), so it can never be put in .kit/baseline.json.
describe('english-conversion-rulebook/AC-7: doc-refs is a strict channel of the ratchet', () => {
  test('english-conversion-rulebook/AC-7: the modules list has doc-refs under strikt and not under checks', async () => {
    const { checks, strikt } = await import('../../scripts/kit/ratchet.mjs');
    expect(Object.keys(strikt)).toContain('doc-refs');
    expect(Object.keys(checks)).not.toContain('doc-refs');
  });
});
