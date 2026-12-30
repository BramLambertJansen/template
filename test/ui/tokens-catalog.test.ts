import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';

// semantische-tokens/AC-20 (3c): the TokenSwatch examples on /design-system are exactly the --color-* names from @theme
// (except transparent and current), and that is also the color union of TokenSwatch. Source test like
// test/ui/typography-and-layout.test.ts; in vitest CSS is empty, which is why this part is not next to the DOM test
// (src/web/features/design-system/tokens-examples.test.tsx), which checks the examples in the section "Tokens".
const root = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const escape = (value: string) => value.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
const SWATCH = 'src/web/ui/token-swatch.tsx';
const CATALOGUE = 'src/web/features/design-system';

const themeBlock = /@theme inline\s*\{([\s\S]*?)\n\}/.exec(read('src/core/web/styles/index.css'))?.[1] ?? '';
const THEME_COLORS = [...themeBlock.matchAll(/^\s*--color-([a-z][\w-]*)\s*:/gm)]
  .map((match) => match[1] ?? '')
  .filter((name) => name !== 'transparent' && name !== 'current')
  .sort();

const examples = readdirSync(path.join(root, CATALOGUE))
  .filter((file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx'))
  .map((file) => read(`${CATALOGUE}/${file}`))
  .join('\n');

test('semantische-tokens/AC-20: the color union of TokenSwatch is exactly the --color-* set from @theme', () => {
  expect(THEME_COLORS, 'the source test reads index.css').toEqual(
    expect.arrayContaining(['primary', 'warning-foreground']),
  );
  expect(existsSync(path.join(root, SWATCH)), SWATCH).toBe(true);
  const source = existsSync(path.join(root, SWATCH)) ? read(SWATCH) : '';
  const literal = (name: string) => new RegExp(`['"]${escape(name)}['"]`).test(source);
  expect(
    THEME_COLORS.filter((name) => !literal(name)),
    'missing from the union',
  ).toStrictEqual([]);
  expect(['transparent', 'current'].filter(literal), 'does not belong in the union').toStrictEqual([]);
});

test('semantische-tokens/AC-20: the catalog has exactly one literal TokenSwatch example per color', () => {
  const colors = [...examples.matchAll(/<TokenSwatch\b[^>]*\bcolor=["']([\w-]+)["']/g)].map((match) => match[1] ?? '');
  expect(colors.toSorted()).toStrictEqual(THEME_COLORS);
});
