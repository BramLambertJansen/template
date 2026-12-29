import { describe, expect, test } from 'vitest';
import { themes } from '../../src/web/styles/themes.ts';
import { readSrc, themeBlocks } from './app-themes.ts';
import { currentTokens } from './token-resolve.ts';

// Spec app-thema/AC-11: register (src/web/styles/themes.ts) and theme blocks (theme.css) are equal, and a theme block sets
// only tokens that exist (the three layers in src/core/web/styles). Every error names the theme.
const KNOWN = new Set(Object.keys(currentTokens().licht));
const THEME = readSrc('web/styles/theme.css');

function themeProblems(register: Readonly<Record<string, unknown>>, css: string): string[] {
  const blocks = themeBlocks(css);
  const registered = Object.keys(register);
  return [
    ...registered.filter((name) => !blocks.has(name)).map((name) => `theme ${name}: no block in theme.css`),
    ...[...blocks.keys()]
      .filter((name) => !registered.includes(name))
      .map((name) => `theme ${name}: block without registration in themes.ts`),
    ...[...blocks].flatMap(([name, { light: licht, dark: donker }]) =>
      [...new Set([...licht.keys(), ...donker.keys()])]
        .filter((token) => !KNOWN.has(token))
        .map((token) => `theme ${name}: token ${token} does not exist`),
    ),
  ];
}

// No fixed theme names: an app that removes or replaces the samples strak and zacht keeps this test green. The
// failure cases compute with their own fixture, separate from the register of the app.
const FIXTURE_CSS = [
  "[data-app-theme='a'] { --radius: 0; }",
  "[data-theme='dark'] [data-app-theme='a'] { --radius: 0; }",
];
const FIXTURE = { a: { label: 'A' } };

describe('app-thema/AC-11: registry and theme blocks', () => {
  test('app-thema/AC-11: registry and theme.css have the same themes, without an unknown token', () => {
    expect([...themeBlocks(THEME).keys()].sort()).toStrictEqual(Object.keys(themes).sort());
    expect(themeProblems(themes, THEME)).toStrictEqual([]);
  });

  test('app-thema/AC-11: every theme in the registry has a light block', () => {
    const blocks = themeBlocks(THEME);
    expect(Object.keys(themes).filter((name) => (blocks.get(name)?.light.size ?? 0) === 0)).toStrictEqual([]);
  });

  test('app-thema/AC-11: the fixture itself is in order', () => {
    expect(themeProblems(FIXTURE, FIXTURE_CSS.join('\n'))).toStrictEqual([]);
  });

  test('app-thema/AC-11: a theme in the registry without a block fails and names the theme', () => {
    expect(themeProblems({ ...FIXTURE, warm: { label: 'Warm' } }, FIXTURE_CSS.join('\n'))).toStrictEqual([
      'theme warm: no block in theme.css',
    ]);
  });

  test('app-thema/AC-11: a block without registration fails and names the theme, also when only the dark block is there', () => {
    const extra = [
      ...FIXTURE_CSS,
      "[data-app-theme='koel'] { --radius: 0.25rem; }",
      "[data-theme='dark'] [data-app-theme='nacht'] { --radius: 0; }",
    ].join('\n');
    expect(themeProblems(FIXTURE, extra)).toStrictEqual([
      'theme koel: block without registration in themes.ts',
      'theme nacht: block without registration in themes.ts',
    ]);
  });

  test('app-thema/AC-11: a theme block that sets an unknown token fails with theme and token', () => {
    const typo = [...FIXTURE_CSS, "[data-app-theme='a'][data-theme='dark'] { --primairy: red; }"].join('\n');
    expect(themeProblems(FIXTURE, typo)).toStrictEqual(['theme a: token --primairy does not exist']);
  });
});
