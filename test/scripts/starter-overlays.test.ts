import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { deriveEslintOverlay, deriveKooiOverlay, derivedOverlays } from '../../scripts/kit/starter-overlays.mjs';

// Two starter overlays are template files with a small cut (scripts/kit/starter-overlays.mjs). They must equal the derivation.
const REPO = path.join(import.meta.dirname, '../..');
const REGENERATE =
  'The template file changed: run `node scripts/kit/starter-overlays.mjs --write` and commit the overlay.';

// The two header comment lines name what was cut; the checks look at the rest.
const body = (text: string): string => text.split('\n').slice(2).join('\n');

describe('starter overlays do not drift from the template', () => {
  test.each(derivedOverlays(REPO).map(({ overlay, text }) => [overlay, text] as const))('%s', (overlay, text) => {
    const committed = readFileSync(path.join(REPO, overlay), 'utf8');

    expect(committed === text, `${overlay}: ${REGENERATE}`).toBe(true);
  });

  test('the eslint overlay has no KIT-ONLY block and no rule that names the AC coverage', () => {
    const overlay = body(readFileSync(path.join(REPO, 'starter/eslint.config.js.overlay'), 'utf8'));

    expect(overlay).not.toContain('KIT-ONLY');
    expect(overlay).not.toContain('ac-sjabloon');
    expect(overlay).not.toContain('TESTFUNCTIE');
  });

  test('the kooi overlay imports nothing outside node: and takes English flags only', () => {
    const overlay = body(readFileSync(path.join(REPO, 'starter/scripts/kit/kooi.mjs'), 'utf8'));

    expect(overlay).not.toContain('bilingual');
    expect(overlay).not.toContain('dutchFlags');
    expect(overlay).toContain('const argv = ruw;');
  });

  describe('the derivation fails loudly when the template no longer matches', () => {
    const eslint = readFileSync(path.join(REPO, 'eslint.config.js'), 'utf8');
    const kooi = readFileSync(path.join(REPO, 'scripts/kit/kooi.mjs'), 'utf8');
    const START = '// KIT-ONLY (repo split, S2)';
    const END = '// END KIT-ONLY (ac-sjabloon)';

    test('the real template derives without error', () => {
      expect(() => deriveEslintOverlay(eslint)).not.toThrow();
      expect(() => deriveKooiOverlay(kooi)).not.toThrow();
    });

    test.each([
      ['no start marker', eslint.replace(START, '// something else')],
      ['no end marker', eslint.replace(END, '// something else')],
      ['two start markers', `${START}\n${eslint}`],
      ['two end markers', `${eslint}\n${END}`],
      ['no ac-sjabloon ruleNames entry', eslint.replace("'ac-sjabloon', // KIT-ONLY", "'other', // KIT-ONLY")],
      ['no TESTFUNCTIE constant', eslint.replace('const TESTFUNCTIE =', 'const OTHER =')],
      ['two TESTFUNCTIE constants', `const TESTFUNCTIE = 1;\n${eslint}`],
      ['the end marker before the start marker', eslint.replace(START, '@@').replace(END, START).replace('@@', END)],
    ])('eslint: %s', (_name, source) => {
      expect(() => deriveEslintOverlay(source)).toThrow(/eslint\.config\.js/);
    });

    test.each([
      [
        'the lazy import',
        "const { dutchFlags, refuseBothNames } = await import('../../rails/hooks/lib/bilingual.mjs');",
      ],
      ['the refuseBothNames call', "refuseBothNames('kooi.mjs', ruw, ['sandboxCageFlags']);"],
      ['the dutchFlags call', "const argv = dutchFlags('kooi.mjs', ruw, ['sandboxCageFlags']);"],
      ['the CLI doc comment', 'dutchFlags reads the English names from the shared word'],
      ['the flag comment', 'so it also refuses'],
    ])('kooi: without %s', (_name, anchor) => {
      expect(kooi).toContain(anchor);
      expect(() => deriveKooiOverlay(kooi.replace(anchor, 'x'))).toThrow(/scripts\/kit\/kooi\.mjs/);
    });

    test('kooi: an anchor that occurs twice is refused too', () => {
      expect(() => deriveKooiOverlay(`${kooi}\n${kooi}`)).toThrow(/exactly once/);
    });
  });
});
