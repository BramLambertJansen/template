import { describe, expect, test } from 'vitest';
import { unsafeCast } from '#core/shared/unsafe-cast.ts';
import { ROUNDING, SPACE, themeLines, type Choices, type ChosenColor } from './theme-lines.ts';

// Spec app-thema, part E: what is chosen as lines for theme.css (AC-45, AC-46, AC-48). The lines are read back here as
// blocks of selector and declarations; black and white are used because their oklch() is known without a sum.
const BLACK: ChosenColor = { hex: '#000000', text: 'oklch(1 0 0)' };
const WHITE: ChosenColor = { hex: '#ffffff', text: 'oklch(0 0 0)' };

interface Block {
  readonly selector: string;
  readonly declarations: readonly (readonly [string, string])[];
}

function blocks(lines: string): Block[] {
  // Nothing outside the blocks.
  expect(lines.replace(/[^{}]+\{[^{}]*\}/g, '').trim()).toBe('');
  return [...lines.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: (match[1] ?? '').trim().replace(/\s+/g, ' ').replace(/"/g, "'"),
    declarations: (match[2] ?? '')
      .split(';')
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration !== '')
      .map((declaration) => {
        const at = declaration.indexOf(':');
        return [declaration.slice(0, at).trim(), declaration.slice(at + 1).trim()] as const;
      }),
  }));
}

// An oklch() without colour: lightness 0 is black, 1 is white.
function grey(value: string): string {
  const match = /^oklch\(([\d.]+) ([\d.]+) [\d.]+\)$/.exec(value);
  if (match === null || Number(match[2]) > 0.001) return value;
  const lightness = Number(match[1]);
  if (lightness < 0.001) return 'black';
  return lightness > 0.999 ? 'white' : value;
}

const readable = (found: readonly Block[]) =>
  found.map(({ selector, declarations }) => [selector, declarations.map(([name, value]) => [name, grey(value)])]);

const IMAGE = ['--button-background-image', 'none'];
const DARK_PAIR = [
  ['--primary', 'white'],
  ['--primary-foreground', 'black'],
];

// The blocks of part E, written out by hand.
function expected({ light, dark, rounding, space }: Choices, theme: string | null) {
  const root = [
    ...(light === undefined
      ? []
      : [
          ['--primary', 'black'],
          ['--primary-foreground', 'white'],
        ]),
    ...(rounding === undefined ? [] : [['--radius', rounding]]),
    ...(space === undefined ? [] : [['--density-space', space]]),
  ];
  const image = light === undefined && dark === undefined ? [] : [IMAGE];
  const first =
    theme === null
      ? [
          [':root', root],
          [':root, [data-app-theme]', image],
        ]
      : [[`[data-app-theme='${theme}']`, [...root, ...image]]];
  const darkSelector =
    theme === null
      ? "[data-theme='dark']"
      : `[data-app-theme='${theme}'][data-theme='dark'], [data-theme='dark'] [data-app-theme='${theme}']`;
  return [...first, ...(dark === undefined ? [] : [[darkSelector, DARK_PAIR]])].filter(
    ([, declarations]) => (declarations?.length ?? 0) > 0,
  );
}

const COMBINATIONS: readonly (readonly [string, Choices])[] = Array.from({ length: 16 }, (_, bits) => {
  const choices: Choices = {
    ...(bits & 1 ? { light: BLACK } : {}),
    ...(bits & 2 ? { dark: WHITE } : {}),
    ...(bits & 4 ? { rounding: '0.75rem' } : {}),
    ...(bits & 8 ? { space: '0.275rem' } : {}),
  };
  return [Object.keys(choices).join('+') || 'nothing', choices] as const;
});

describe.each([null, 'probe'])('theme %s', (theme) => {
  test.each(COMBINATIONS)('app-thema/AC-45: %s gives the blocks of part E and nothing else', (_name, choices) => {
    expect(readable(blocks(themeLines(choices, theme)))).toStrictEqual(expected(choices, theme));
  });

  test.each(COMBINATIONS)(
    'app-thema/AC-48: %s has --button-background-image: none exactly when a color was chosen',
    (_name, choices) => {
      const lines = themeLines(choices, theme);
      const found = blocks(lines)
        .flatMap(({ declarations }) => declarations)
        .filter(([name]) => name === '--button-background-image');
      const colored = choices.light !== undefined || choices.dark !== undefined;
      expect(found).toStrictEqual(colored ? [IMAGE] : []);
    },
  );
});

describe('app-thema/AC-45: the lists of part E', () => {
  test('app-thema/AC-45: rounding and space are the values of the spec, each written as chosen', () => {
    expect(ROUNDING).toStrictEqual(['0rem', '0.25rem', '0.5rem', '0.75rem', '1rem', '1.25rem', '1.5rem', '2rem']);
    expect(SPACE).toStrictEqual(['0.2rem', '0.225rem', '0.25rem', '0.275rem', '0.3rem']);
    for (const rounding of ROUNDING)
      expect(blocks(themeLines({ rounding }, null))).toStrictEqual([
        { selector: ':root', declarations: [['--radius', rounding]] },
      ]);
    for (const space of SPACE)
      expect(blocks(themeLines({ space }, null))).toStrictEqual([
        { selector: ':root', declarations: [['--density-space', space]] },
      ]);
  });
});

// What the types forbid can still arrive at run time.
const forced = (value: unknown) => unsafeCast<Choices>(value, 'a value outside the types, to see that it is left out');

describe('app-thema/AC-46: what may not be chosen is not in the lines', () => {
  test.each(['red', '#fff', '#12345g', '#123456;--x:1', ''])('app-thema/AC-46: the color "%s"', (hex) => {
    const wrong: ChosenColor = { hex, text: 'oklch(1 0 0)' };
    expect(themeLines({ light: wrong }, null)).toBe('');
    expect(themeLines({ dark: wrong }, 'probe')).toBe('');
    // Beside a right choice only that one is left.
    expect(blocks(themeLines({ light: wrong, rounding: '1rem' }, null))).toStrictEqual([
      { selector: ':root', declarations: [['--radius', '1rem']] },
    ]);
  });

  test.each([
    ['rounding', '3rem'],
    ['rounding', '1rem; --x: 1'],
    ['space', '0.5rem'],
    ['space', '0.25rem}body{color:red'],
  ])('app-thema/AC-46: a %s outside its list (%s)', (key, value) => {
    expect(themeLines(forced({ [key]: value }), null)).toBe('');
  });

  test('app-thema/AC-46: a right color with capitals is accepted', () => {
    expect(themeLines({ light: { hex: '#AABBCC', text: 'oklch(0 0 0)' } }, null)).toContain('--primary: oklch(');
  });
});
