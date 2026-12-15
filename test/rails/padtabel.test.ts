import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { OUDE_KRITIEK, afgeleid, padNiveau } from '../../rails/hooks/lib/padtabel.mjs';
import { docsViolations } from '../../scripts/kit/check-docs.mjs';
import { OUD, REPO, nieuw, nieuwePaden, repo } from './padtabel-kit';

async function meldingen(paden: Record<string, unknown>): Promise<string[]> {
  return (await docsViolations(repo({ gatesTekst: JSON.stringify(nieuw(paden)) }))).map((v) => v.message);
}

describe('padtabel/AC-1 the strictest wins, per column, in any order', () => {
  test.each([
    ['src/** first', { 'src/**': { besluit: 'agent' }, 'src/core/**': { schrijven: 'gate' } }],
    ['src/core/** first', { 'src/core/**': { schrijven: 'gate' }, 'src/**': { besluit: 'agent' } }],
  ])('%s: src/core/x.ts gets schrijven gate and besluit eigenaar (padtabel/AC-1)', (_naam, paden) => {
    expect(padNiveau('src/core/x.ts', { paden })).toMatchObject({ schrijven: 'gate', besluit: 'eigenaar' });
  });

  test('src/web/x.ts falls only under src/**: vrij and agent (padtabel/AC-1)', () => {
    const paden = { 'src/core/**': { schrijven: 'gate' }, 'src/**': { besluit: 'agent' } };
    expect(padNiveau('src/web/x.ts', { paden })).toMatchObject({ schrijven: 'vrij', besluit: 'agent' });
  });
});

describe('padtabel/AC-4 an unreadable row counts as strict, an empty row as vrij/eigenaar', () => {
  test.each([
    ['unknown column', { schrijven: 'gate', kleur: 'red' }, 'unknown key kleur'],
    ['unknown value', { schrijven: 'strict' }, 'unknown value strict'],
  ])('%s: padNiveau altijdVragen/besluit-pr and check-docs red (padtabel/AC-4)', async (_naam, rij, tekst) => {
    const paden = { ...nieuwePaden(), 'extra/**': rij };
    expect(padNiveau('extra/x.ts', { paden })).toMatchObject({ schrijven: 'altijdVragen', besluit: 'besluit-pr' });
    expect(await meldingen(paden)).toContain(`.claude/gates.json: paden.extra/**: ${tekst}`);
  });

  test('a row that is not an object counts as altijdVragen/besluit-pr when read (padtabel/AC-4)', () => {
    expect(padNiveau('extra/x.ts', { paden: { 'extra/**': 'gate' } })).toMatchObject({
      schrijven: 'altijdVragen',
      besluit: 'besluit-pr',
    });
  });

  test('{}: padNiveau vrij/eigenaar and check-docs red with "row without a column" (padtabel/AC-4)', async () => {
    const paden = { ...nieuwePaden(), 'extra/**': {} };
    expect(padNiveau('extra/x.ts', { paden })).toMatchObject({ schrijven: 'vrij', besluit: 'eigenaar' });
    expect(await meldingen(paden)).toContain('.claude/gates.json: paden.extra/**: row without a column');
  });

  test('paden not an object: the reader throws (padtabel/AC-4)', () => {
    expect(() => afgeleid({ ...nieuw(), paden: ['src/**'] })).toThrow();
  });
});

describe('padtabel/AC-6 the old shape of 30cc352 yields exactly the lists of 30cc352', () => {
  test('old shape without voorReview and altijdVragen: missing stays missing (padtabel/AC-6)', () => {
    const kaal = Object.fromEntries(
      Object.entries(OUD.ruw).filter(([sleutel]) => sleutel !== 'voorReview' && sleutel !== 'altijdVragen'),
    );
    const lijsten = afgeleid(kaal);
    expect(lijsten.voorReview).toBeUndefined();
    expect(lijsten.altijdVragen).toBeUndefined();
    expect(lijsten.kritiek).toEqual([...OUD.kritiek, ...OUD.gates]);
  });
});

describe('padtabel/AC-12 KRITIEK is only left frozen in padtabel.mjs', () => {
  test('OUDE_KRITIEK equals the fixture of 30cc352 (padtabel/AC-12)', () => {
    expect(OUDE_KRITIEK).toEqual(OUD.kritiek);
  });

  test('only padtabel.mjs defines OUDE_KRITIEK, outside tests and docs (padtabel/AC-12)', () => {
    // Untracked files too, so the test already counts in the worktree of the build PR; no match is exit 1, no error.
    const definities = spawnSync(
      'git',
      ['grep', '--untracked', '-l', '-E', 'OUDE_KRITIEK\\s*=', '--', '*.mjs', '*.ts', '*.js'],
      { cwd: REPO, encoding: 'utf8' },
    )
      .stdout.split('\n')
      .filter((file) => file !== '' && !file.startsWith('test/') && !/\.(?:test|spec)\./.test(file));
    expect(definities).toEqual(['rails/hooks/lib/padtabel.mjs']);
  });
});
