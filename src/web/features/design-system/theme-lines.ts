// Spec app-thema, part E: what is chosen in "Adjust the look" as lines for theme.css, without DOM.
import { hexToOklch } from './theme-color.ts';

export const ROUNDING = ['0rem', '0.25rem', '0.5rem', '0.75rem', '1rem', '1.25rem', '1.5rem', '2rem'] as const;
export const SPACE = ['0.2rem', '0.225rem', '0.25rem', '0.275rem', '0.3rem'] as const;

export interface ChosenColor {
  readonly hex: string;
  readonly text: 'oklch(1 0 0)' | 'oklch(0 0 0)';
}

export interface Choices {
  readonly light?: ChosenColor;
  readonly dark?: ChosenColor;
  readonly rounding?: (typeof ROUNDING)[number];
  readonly space?: (typeof SPACE)[number];
}

function colorPair(color: ChosenColor | undefined): string[] {
  const value = color === undefined ? null : hexToOklch(color.hex);
  return color === undefined || value === null ? [] : [`--primary: ${value};`, `--primary-foreground: ${color.text};`];
}

// theme: a name from the registry, or null. '' when nothing is chosen.
export function themeLines({ light, dark, rounding, space }: Choices, theme: string | null): string {
  const [lightPair, darkPair] = [colorPair(light), colorPair(dark)];
  const root = [
    ...lightPair,
    ...(rounding !== undefined && ROUNDING.includes(rounding) ? [`--radius: ${rounding};`] : []),
    ...(space !== undefined && SPACE.includes(space) ? [`--density-space: ${space};`] : []),
  ];
  // Many colors cannot carry the gradient of the primary button.
  const image = lightPair.length + darkPair.length > 0 ? ['--button-background-image: none;'] : [];
  const own = `[data-app-theme='${theme ?? ''}']`;
  const blocks: [string, string[]][] =
    theme === null
      ? [
          [':root', root],
          [':root,\n[data-app-theme]', image],
          ["[data-theme='dark']", darkPair],
        ]
      : [
          [own, [...root, ...image]],
          [`${own}[data-theme='dark'],\n[data-theme='dark'] ${own}`, darkPair],
        ];
  return blocks
    .filter(([, declarations]) => declarations.length > 0)
    .map(([selector, declarations]) => `${selector} {\n  ${declarations.join('\n  ')}\n}`)
    .join('\n\n');
}
