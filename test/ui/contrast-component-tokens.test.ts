import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { contrast } from './oklch-contrast.ts';
import { resolveTokens, TOKEN_FILES, type Mode } from './token-resolve.ts';

// Spec app-thema/AC-5: every colour pair of a component (`--<component>-bg` with `--<component>-fg`) reaches 4,5:1 and the
// focus ring is at least 2 px, in light and dark, with the theme of the app (theme.css) added. A theme that breaks a pair or
// the ring makes this test fail with the pair or the token in the message.
const read = (file: string) => readFileSync(path.join(import.meta.dirname, '../../src', file), 'utf8');
const BASE = TOKEN_FILES.map(read).join('\n');
const THEME = read('web/styles/theme.css');

const MIN_TEXT = 4.5;
const MIN_RING_PX = 2;
const REM_PX = 16;

// The colour pairs from components.css: every --<x>-bg with a --<x>-fg.
const PAIRS = Object.keys(resolveTokens(BASE, 'licht'))
  .filter((name) => name.endsWith('-bg'))
  .map((bg) => [bg.replace(/-bg$/, '-fg'), bg] as const);

// px or rem to px; `max(a, b)` with both measurable to the largest. What cannot be measured counts as 0 (so it fails).
function toPx(value: string): number {
  const max = /^max\((.+)\)$/.exec(value);
  if (max?.[1] !== undefined) return Math.max(...max[1].split(',').map((part) => toPx(part.trim())));
  const match = /^([\d.]+)(px|rem)$/.exec(value);
  if (match === null) return 0;
  return Number(match[1]) * (match[2] === 'rem' ? REM_PX : 1);
}

function problems(theme: string, mode: Mode): string[] {
  const tokens = resolveTokens(`${BASE}\n${theme}`, mode);
  const pairs = PAIRS.filter(([fg, bg]) => contrast(tokens[fg] ?? '', tokens[bg] ?? '') < MIN_TEXT).map(
    ([fg, bg]) => `${mode}: ${fg} on ${bg} < 4,5:1`,
  );
  const ring = toPx(tokens['--focus-ring-width'] ?? '');
  return ring < MIN_RING_PX ? [...pairs, `${mode}: --focus-ring-width ${String(ring)}px < 2px`] : pairs;
}

describe.each<Mode>(['licht', 'donker'])('component tokens (%s)', (mode) => {
  test('app-thema/AC-5: the pairs control and table-header are in the test', () => {
    expect(PAIRS).toEqual(
      expect.arrayContaining([
        ['--control-fg', '--control-bg'],
        ['--table-header-fg', '--table-header-bg'],
      ]),
    );
  });

  test('app-thema/AC-5: every component color pair reaches 4,5:1 and the focus ring is at least 2 px, with theme.css', () => {
    expect(problems(THEME, mode)).toStrictEqual([]);
  });

  test('app-thema/AC-5: a theme.css that puts a pair below the threshold fails and names the pair', () => {
    const weak = ':root, [data-app-theme] { --control-fg: var(--p-zinc-300); --control-bg: var(--p-white); }';
    expect(problems(weak, mode)).toStrictEqual([`${mode}: --control-fg on --control-bg < 4,5:1`]);
  });

  test('app-thema/AC-5: --focus-ring-width directly below 2 px fails; through --density-focus-ring the max() stops it', () => {
    expect(problems(':root { --focus-ring-width: 1px; }', mode)).toStrictEqual([
      `${mode}: --focus-ring-width 1px < 2px`,
    ]);
    expect(problems(':root { --density-focus-ring: 1px; }', mode)).toStrictEqual([]);
  });
});
