import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { compile } from 'tailwindcss';
import { describe, expect, test } from 'vitest';
import { resolveTokens, TOKEN_FILES, type Mode } from './token-resolve.ts';

// The owner's look (design track, piece 7). Template only: an app has its own look.
const root = path.join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const UI = 'src/core/web/ui';
const BASE = TOKEN_FILES.map((file) => read(`src/${file}`)).join('\n');

async function compiled(candidates: string[]): Promise<string> {
  const index = 'src/core/web/styles/index.css';
  const compiler = await compile(read(index), {
    base: path.join(root, path.dirname(index)),
    from: path.join(root, index),
    loadStylesheet: async (id, base) => {
      const file = id === 'tailwindcss' ? path.join(root, 'node_modules/tailwindcss/index.css') : path.join(base, id);
      return Promise.resolve({ path: file, base: path.dirname(file), content: readFileSync(file, 'utf8') });
    },
  });
  return compiler.build(candidates);
}

const RADII = ['button', 'control', 'card', 'badge', 'tabs', 'notice', 'dialog', 'toast'] as const;

// A radius that is 0 when --radius is 0: --radius itself, or a multiple of it.
const FOLLOWS = /^(0rem|calc\(0rem \* [\d.]+\))$/;

describe('--radius: 0rem alone squares the app', () => {
  test.each<Mode>(['light', 'dark'])(
    '--radius: 0rem alone squares button, badge, tabs, field, card, notice, dialog and toast (%s)',
    (mode) => {
      const tokens = resolveTokens(`${BASE}\n:root { --radius: 0rem; }`, mode);
      const round = RADII.map((name) => [name, tokens[`--${name}-radius`] ?? '(missing)'] as const).filter(
        ([, value]) => !FOLLOWS.test(value),
      );
      expect(round).toStrictEqual([]);
    },
  );

  test('no recipe of those components fixes a round corner of its own', () => {
    const files = readdirSync(path.join(root, UI)).filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'));
    // Avatars and the step numbers of the wizard are round on purpose.
    const round = files.filter((file) => read(`${UI}/${file}`).includes('rounded-full'));
    expect(round.sort()).toStrictEqual(['avatar.tsx', 'topbar.tsx', 'wizard.tsx']);
  });
});

test('the hover tint of a table row only applies with a pointer that can hover', async () => {
  const tint = read(`${UI}/table.tsx`).match(/[^\s'"]*:bg-row-hover/)?.[0] ?? 'missing';
  expect(await compiled([tint])).toMatch(/@media \(hover: hover\) \{\s*\S*bg-row-hover tr:hover \{/);
});

describe('boxes that hold content share the surface of the card', () => {
  const BOXES = [
    'list.tsx',
    'accordion.tsx',
    'table.tsx',
    'stat-tile.tsx',
    'section.tsx',
    'empty-state.tsx',
    'editable-section.tsx',
    'bulk-actions.tsx',
  ];
  const SHARED = ['surface', 'rounded-card', 'border-card-width', 'bg-card'];

  test.each([...BOXES, 'card.tsx'])(
    'boxes that hold content share the radius, border and shadow of the card: %s',
    (file) => {
      const words = read(`${UI}/${file}`).split(/[\s'"`,()]+/);
      expect(SHARED.filter((name) => !words.includes(name))).toStrictEqual([]);
    },
  );

  test('the shared utility takes its shadow from the card and drops it, with a 1px border, inside a surface', async () => {
    const output = await compiled(['surface']);
    expect(output).toContain('box-shadow: var(--card-shadow)');
    expect(output).toMatch(/:is\(\.surface, dialog\) [^{]*\{\s*border-width: 1px;/);
    expect(output).toMatch(/:is\(\.surface, dialog\) [^{]*:not\(:focus-visible\)[^{]*\{\s*box-shadow: none;/);
  });
});
