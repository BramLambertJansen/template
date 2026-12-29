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
  // CHANGED (spec schaduwmodus-weg): 'schaduw' left the list with scripts/kit/schaduw.mjs.
  'rename-map',
  'blame-ignore-revs',
  'glossary',
  // CHANGED (english-conversion-tools/AC-18): the spec adds the strict channel module parser-keywords to the list.
  'parser-keywords',
  // CHANGED (english-conversion-expand/AC-2): new strict channel bilingual-table
  'bilingual-table',
  // CHANGED (english-conversion-expand/AC-29): new strict channel old-rids; the spec (Raakt ook) gives it a line here.
  'old-rids',
  // CHANGED (english-conversion-rulebook/AC-7): new strict channel doc-refs; the spec gives it a line here.
  'doc-refs',
  // CHANGED (lesson #1786): new strict channel hidden-names.
  'hidden-names',
])('%s run on its own', (name) => {
  test('gives no green but refers to pnpm ratchet', () => {
    const result = spawnSync(process.execPath, [`scripts/kit/${name}.mjs`], { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('pnpm ratchet');
  });

  test('names its own name in the message', () => {
    const result = spawnSync(process.execPath, [`scripts/kit/${name}.mjs`], { cwd: root, encoding: 'utf8' });
    expect(result.stderr).toContain(name);
  });
});

// CHANGED (english-part-tests-retired, ADR 0132): check-language is no ratchet module any more; it has its own gate.
test('check-language run on its own gives no green but refers to its own gate', () => {
  const result = spawnSync(process.execPath, ['scripts/kit/check-language.mjs'], { cwd: root, encoding: 'utf8' });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('pnpm check:language');
});

// REMOVED with owner approval (spec schaduwmodus-weg, 2026-12-20): schaduwmodus/AC-14 went with scripts/kit/schaduw.mjs.

// The exports stay the same and importing gives no message or exit code (the ratchet imports them).
describe('importing by the ratchet', () => {
  test.each([
    ['conflictmarkers', ['markerLines', 'conflictMarkerViolations']],
    ['depcruise', ['dependencyViolations']],
    ['onderdrukkingen', ['suppressionViolations', 'suppressionMessages', 'suppressionsFromGit']],
    // CHANGED (gate-basis/AC-5): `acToetsMeldingen` is withdrawn (no "let op" lines without a base); new: the module
    // basis.mjs.
    ['ac-toets', ['acItems', 'validCheck', 'acChecksFromGit']],
    ['basis', ['comparisonBase']],
    // CHANGED (english-conversion-tools/AC-1, AC-2): the spec adds this module to the list.
    ['rename-map', ['renameMapViolations', 'aliasLines']],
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
    // CHANGED (deliver/AC-22): the second export, channel old-skills.
    ['old-rids', ['oldRidsViolations', 'oldSkillsViolations']],
    // CHANGED (english-conversion-rulebook/AC-7): new strict channel doc-refs.
    ['doc-refs', ['docRefsViolations', 'headingAnchors']],
    // CHANGED (lesson #1786): new strict channel hidden-names.
    ['hidden-names', ['hiddenNameViolations']],
    // CHANGED (spec schaduwmodus-weg): the 'schaduw' row went with scripts/kit/schaduw.mjs.
  ])('importing %s stays silent with exit 0 and keeps its exports', (name, exports) => {
    const script = `const m = await import('./scripts/kit/${name}.mjs'); console.log(JSON.stringify(${JSON.stringify(exports)}.filter((e) => typeof m[e] !== 'function')));`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout.trim()).toBe('[]');
  });
});

// CHANGED (english-conversion-rulebook/AC-7, AC text holds): doc-refs is a strict channel: listed in `strict`, never in `checks`
// (a baseline channel), so it can never be put in .kit/baseline.json.
describe('english-conversion-rulebook/AC-7: doc-refs is a strict channel of the ratchet', () => {
  test('english-conversion-rulebook/AC-7: the modules list has doc-refs under strikt and not under checks', async () => {
    const { checks, strict } = await import('../../scripts/kit/ratchet.mjs');
    expect(Object.keys(strict)).toContain('doc-refs');
    expect(Object.keys(checks)).not.toContain('doc-refs');
  });
});
