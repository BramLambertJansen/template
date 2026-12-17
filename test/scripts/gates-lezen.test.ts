import { describe, expect, test } from 'vitest';
import { nederlandseGates, onderhoudVan, templateUitGates } from '../../rails/hooks/lib/padtabel.mjs';
import { isTemplateGates, templateUrl } from '../../scripts/kit/gates-lezen.mjs';

// scripts/kit/gates-lezen.mjs is the import-free copy that check-migrations uses on the starter; it must read gates.json
// the way the padtabel parsers do.
function viaPadtabel(tekst: string): boolean {
  try {
    const ruw: unknown = nederlandseGates(JSON.parse(tekst));
    const onderhoud = typeof ruw === 'object' && ruw !== null && 'onderhoud' in ruw ? ruw.onderhoud : undefined;
    return (
      typeof onderhoud === 'object' &&
      onderhoud !== null &&
      'repository' in onderhoud &&
      typeof onderhoud.repository === 'string'
    );
  } catch {
    return true;
  }
}

const GATES = [
  '{"onderhoud":{"repository":"a/b"}}',
  '{"maintenance":{"repository":"a/b"}}',
  '{"onderhoud":{"repository":"a/b"},"maintenance":{"repository":"a/b"}}',
  '{"template":{"repository":"a/b"}}',
  '{"onderhoud":{}}',
  '{"onderhoud":"x"}',
  '{"paden":{}}',
  '[]',
  'null',
  '{not json',
];

describe('gates-lezen', () => {
  test.each(GATES)('isTemplateGates equals the padtabel reading for %s', (tekst) => {
    expect(isTemplateGates(tekst, ['onderhoud', 'maintenance'])).toBe(viaPadtabel(tekst));
  });

  test.each(['{"paden":{},"paths":{}}', '{"onderhoud":{"repository":"a/b"},"paden":{},"paths":{}}'])(
    'intended difference: both names of another key are not unreadable for the reader (%s)',
    (tekst) => {
      expect(viaPadtabel(tekst)).toBe(true);
      const verwacht = tekst.includes('onderhoud');
      expect(isTemplateGates(tekst, ['onderhoud', 'maintenance'])).toBe(verwacht);
    },
  );

  test('onderhoudVan stays the form the reader accepts', () => {
    expect(onderhoudVan({ repository: 'a/b' })).toStrictEqual({ repository: 'a/b' });
  });

  test.each([
    '{"template":{"repository":"a/b"}}',
    '{"template":{"repository":"a b"}}',
    '{"template":{"x":"a/b"}}',
    '{}',
    '[]',
  ])('templateUrl equals the padtabel reading for %s', (tekst) => {
    let verwacht: string | Error;
    try {
      const template = templateUitGates(tekst);
      if (template === undefined) throw new Error('.claude/gates.json: template is missing');
      verwacht = `https://github.com/${template.repository}.git`;
    } catch (error) {
      verwacht = error instanceof Error ? error : new Error(String(error));
    }
    let uit: string | Error;
    try {
      uit = templateUrl(tekst);
    } catch (error) {
      uit = error instanceof Error ? error : new Error(String(error));
    }
    if (typeof verwacht === 'string') expect(uit).toBe(verwacht);
    else expect(uit instanceof Error ? uit.message : uit).toBe(verwacht.message);
  });
});
