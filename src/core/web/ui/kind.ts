// The four kinds of thing a screen tells apart by colour (spec trial-screen): --chart-1 to --chart-4, for icons and
// charts only. Literal classes, so Tailwind finds them.
export type Kind = 1 | 2 | 3 | 4;

export const kindFill: Readonly<Record<Kind, string>> = {
  1: 'bg-chart-1',
  2: 'bg-chart-2',
  3: 'bg-chart-3',
  4: 'bg-chart-4',
};
