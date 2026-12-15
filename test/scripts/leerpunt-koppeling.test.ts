// Lesson #717, PR #751: a line in ## Leerpunt for an issue that the PR does not close may not leave the evidence job
// silently green.
import { describe, expect, test } from 'vitest';
import { bewijsPlan } from '../../scripts/kit/leerpunt.mjs';

const sectie = (...regels: string[]) =>
  ['## Samenvatting', '', 'text', '', '## Leerpunt', '', ...regels, '', '## Test'].join('\n');
const LP = (nummer: number) => ({ nummer, labels: ['leerpunt'] });
const REGEL_693 = '- #693: trede Check; bewijs test/x.test.ts';
const REGEL_9 = '- #9: trede Check; bewijs test/a.test.ts';

describe('leerpunt-koppeling: a line without a closing link', () => {
  test('leerpunt-koppeling: a line for #693 while gesloten is empty gives an error with a way out (PR #751)', () => {
    const uitslag = bewijsPlan({ gesloten: [], body: sectie(REGEL_693), diff: ['test/x.test.ts'] });
    expect(uitslag.fouten).toHaveLength(1);
    const fout = uitslag.fouten[0] ?? '';
    expect(fout).toContain('#693');
    expect(fout).toContain('close');
    expect(fout).toContain('Closes #693');
  });

  test('leerpunt-koppeling: two lines, one closed and one not: exactly one link error, for the one not closed', () => {
    const uitslag = bewijsPlan({
      gesloten: [LP(9)],
      body: sectie(REGEL_9, REGEL_693),
      diff: ['test/a.test.ts', 'test/x.test.ts'],
    });
    const koppeling = uitslag.fouten.filter((fout) => fout.includes('Closes #'));
    expect(koppeling).toHaveLength(1);
    expect(koppeling[0]).toContain('#693');
    expect(koppeling[0]).toContain('Closes #693');
    expect(uitslag.fouten.filter((fout) => fout.includes('#9'))).toEqual([]);
  });
});

describe('leerpunt-koppeling: checks that stay unchanged', () => {
  test('leerpunt-koppeling: a PR without a section Leerpunt and without a closed lesson gives no error', () => {
    expect(bewijsPlan({ gesloten: [], body: 'no section', diff: [] }).fouten).toEqual([]);
  });

  test('leerpunt-koppeling: a line for a closed lesson gives a run and no error', () => {
    const uitslag = bewijsPlan({ gesloten: [LP(9)], body: sectie(REGEL_9), diff: ['test/a.test.ts'] });
    expect(uitslag.fouten).toEqual([]);
    expect(uitslag.runs).toEqual([{ pad: 'test/a.test.ts', soort: 'unit' }]);
  });

  test('leerpunt-koppeling: a closed issue without the label leerpunt with a line gives no link error', () => {
    const uitslag = bewijsPlan({
      gesloten: [{ nummer: 693, labels: ['bug'] }],
      body: sectie(REGEL_693),
      diff: ['test/x.test.ts'],
    });
    expect(uitslag.fouten.filter((fout) => fout.includes('Closes #'))).toEqual([]);
  });
});
