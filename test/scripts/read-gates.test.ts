import { describe, expect, test } from 'vitest';
import { dutchGates, maintenanceOf, templateFromGates } from '../../rails/hooks/lib/path-table.mjs';
import { isTemplateGates, templateUrl } from '../../scripts/kit/read-gates.mjs';

// scripts/kit/read-gates.mjs is the import-free copy that check-migrations uses on the starter; it must read gates.json
// the way the padtabel parsers do.
function viaPathTable(text: string): boolean {
  try {
    const raw: unknown = dutchGates(JSON.parse(text));
    const onderhoud = typeof raw === 'object' && raw !== null && 'onderhoud' in raw ? raw.onderhoud : undefined;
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
  test.each(GATES)('isTemplateGates equals the padtabel reading for %s', (text) => {
    expect(isTemplateGates(text, ['onderhoud', 'maintenance'])).toBe(viaPathTable(text));
  });

  test.each(['{"paden":{},"paths":{}}', '{"onderhoud":{"repository":"a/b"},"paden":{},"paths":{}}'])(
    'intended difference: both names of another key are not unreadable for the reader (%s)',
    (text) => {
      expect(viaPathTable(text)).toBe(true);
      const expected = text.includes('onderhoud');
      expect(isTemplateGates(text, ['onderhoud', 'maintenance'])).toBe(expected);
    },
  );

  test('maintenanceOf stays the form the reader accepts', () => {
    expect(maintenanceOf({ repository: 'a/b' })).toStrictEqual({ repository: 'a/b' });
  });

  test.each([
    '{"template":{"repository":"a/b"}}',
    '{"template":{"repository":"a b"}}',
    '{"template":{"x":"a/b"}}',
    '{}',
    '[]',
  ])('templateUrl equals the padtabel reading for %s', (text) => {
    let expected: string | Error;
    try {
      const template = templateFromGates(text);
      if (template === undefined) throw new Error('.claude/gates.json: template is missing');
      expected = `https://github.com/${template.repository}.git`;
    } catch (error) {
      expected = error instanceof Error ? error : new Error(String(error));
    }
    let out: string | Error;
    try {
      out = templateUrl(text);
    } catch (error) {
      out = error instanceof Error ? error : new Error(String(error));
    }
    if (typeof expected === 'string') expect(out).toBe(expected);
    else expect(out instanceof Error ? out.message : out).toBe(expected.message);
  });
});
