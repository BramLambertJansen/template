import { readdirSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { manifestFiles } from '../../scripts/kit/starter-assemble.mjs';
import { coreSources, deriveLook, lookRules, RECORD, RECORD_MESSAGE, type LookRules } from './default-look.ts';

// Spec app-thema, part D (AC-20 to AC-25): the default look is recorded in test/ui/fixtures/default-look.txt, derived
// from the source without a browser. Template only.
const ROOT = path.join(import.meta.dirname, '../..');
let rules: LookRules;

beforeAll(async () => {
  rules = await lookRules();
}, 60_000);

const UI = 'src/core/web/ui/sample.tsx';
const STYLE = 'src/core/web/styles/sample.css';

const ofUi = (source: string) => deriveLook({ ui: { [UI]: source }, styles: {} }, rules);
const ofStyle = (css: string) => deriveLook({ ui: {}, styles: { [STYLE]: css } }, rules);

// The lines that are only in one of the two texts; a moved line counts too.
function differences(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')];
  const changed = Array.from({ length: Math.max(a.length, b.length) }, (_, index) => [a[index], b[index]])
    .filter(([x, y]) => x !== y)
    .flat();
  return changed.filter((line) => line !== undefined && line !== '').map(String);
}

const SAMPLE = `
import { Button } from './button.tsx';
const map = { primary: 'bg-primary hover:bg-primary/90' };
export const Sample = () => (
  <Button variant="ghost" className="placeholder:text-muted-foreground">
    {map.primary}
  </Button>
);
const recipe = { defaultVariants: { variant: 'primary' } };
`;

const changedSample = (from: string, to: string) => {
  expect(SAMPLE, 'the sample holds the text to change').toContain(from);
  return differences(ofUi(SAMPLE), ofUi(SAMPLE.replace(from, to)));
};

describe('app-thema/AC-20: the record', () => {
  test('app-thema/AC-20: the default look derived from the core equals the record', async () => {
    await expect(deriveLook(coreSources(), rules), RECORD_MESSAGE).toMatchFileSnapshot(path.join(ROOT, RECORD));
  });

  test('app-thema/AC-20: the record covers the kit components without their tests, and the four style files', () => {
    const { ui, styles } = coreSources();
    expect(Object.keys(ui)).toEqual(
      expect.arrayContaining(
        ['button-recipe.ts', 'cn.ts', 'dialog.tsx', 'toast.tsx'].map((name) => `src/core/web/ui/${name}`),
      ),
    );
    expect(Object.keys(ui).filter((file) => file.includes('.test.') || file.includes('/account'))).toStrictEqual([]);
    expect(Object.keys(styles)).toStrictEqual(
      ['primitives', 'semantic', 'components', 'index'].map((name) => `src/core/web/styles/${name}.css`),
    );
  });
});

describe('app-thema/AC-20: the style files', () => {
  test('app-thema/AC-20: the record reads every style file of the core', () => {
    const onDisk = readdirSync(path.join(ROOT, 'src/core/web/styles'), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.css'))
      .map((name) => `src/core/web/styles/${name}`);
    expect(onDisk.toSorted()).toStrictEqual(Object.keys(coreSources().styles).toSorted());
  });
});

describe('app-thema/AC-21: a changed source shows in a line that names the file', () => {
  test.each([
    ['a hover: class', 'hover:bg-primary/90', 'hover:bg-primary/80'],
    ['a placeholder: class', 'placeholder:text-muted-foreground', 'placeholder:text-foreground'],
    ['another defaultVariants value', "variant: 'primary' }", "variant: 'secondary' }"],
    ['another variant="…"', 'variant="ghost"', 'variant="secondary"'],
    ['two classes swapped', 'bg-primary hover:bg-primary/90', 'hover:bg-primary/90 bg-primary'],
  ])('app-thema/AC-21: %s', (_name, from, to) => {
    const changed = changedSample(from, to);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.filter((line) => !line.startsWith(`${UI}: `))).toStrictEqual([]);
  });

  const map = (first: string, second: string) => `const map = { ${first}: 'bg-primary', ${second}: 'bg-secondary' };`;
  const joined = (first: string, second: string) =>
    `const map = { ${first}: 'bg-primary ' + 'p-2', ${second}: 'bg-secondary ' + 'p-4' };`;

  test.each([
    ['two swapped variant keys', map('primary', 'secondary'), map('secondary', 'primary')],
    ['two swapped keys of joined strings', joined('modal', 'sheet'), joined('sheet', 'modal')],
    ['a constant left out of cn', "cn(inputBase, 'pe-10');", "cn('pe-10');"],
    ['a constant moved in cn', "cn(inputBase, 'py-2');", "cn('py-2', inputBase);"],
    ['a constant left out of a condition in cn', "cn(busy ? fileBase : undefined, 'p-2');", "cn('p-2');"],
    ['a constant left out after && in cn', "cn(busy && fileBase, 'p-2');", "cn('p-2');"],
    ['another recipe in cn', 'cn(buttonVariants({ size }), className);', 'cn(textVariants({ size }), className);'],
    ['another constant as className', '<a className={linkClasses} />;', '<a className={textClasses} />;'],
    [
      'another variant map by name',
      'cva(base, { variants: { gap: gapMap } });',
      'cva(base, { variants: { gap: padMap } });',
    ],
    ['a constant left out of cva', 'cva(base, {});', 'cva(other, {});'],
    ['a number as attribute', '<Heading level={2} />;', '<Heading level={3} />;'],
    ['a negative number as attribute', '<Menu sideOffset={4} />;', '<Menu sideOffset={-4} />;'],
    ['a boolean as attribute without value', '<Section framed />;', '<Section />;'],
    ['a boolean as attribute', '<Section framed={false} />;', '<Section framed={true} />;'],
    ['a number as default of a prop', 'function T({ rows = 3 }) {}', 'function T({ rows = 8 }) {}'],
    ['a boolean as default of a prop', 'function T({ framed = false }) {}', 'function T({ framed = true }) {}'],
    ['a number as default of a parameter', 'const f = (size = 2) => size;', 'const f = (size = 4) => size;'],
  ])('app-thema/AC-21: %s', (_name, before, after) => {
    const changed = differences(ofUi(before), ofUi(after));
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.filter((line) => !line.startsWith(`${UI}: `))).toStrictEqual([]);
  });

  test.each([
    ['with classes', "export const box = 'p-4';"],
    ['without classes', 'export const one = 1;'],
  ])('app-thema/AC-21: a new component file %s', (_name, source) => {
    const added = 'src/core/web/ui/added.tsx';
    const before = ofUi(SAMPLE).split('\n');
    const after = deriveLook({ ui: { [added]: source, [UI]: SAMPLE }, styles: {} }, rules).split('\n');
    const lines = after.filter((line) => !before.includes(line));
    expect(lines).toContain(added);
    expect(lines.filter((line) => !line.startsWith(added))).toStrictEqual([]);
  });
});

const CSS = `
:root { --card-radius: var(--radius); --x: 1px; }
@utility border-button { border-width: var(--button-border-width); }
`;

describe('app-thema/AC-22: a changed style shows in a line that names the style file', () => {
  test.each([
    { what: 'a token default', from: '--card-radius: var(--radius)', to: '--card-radius: 0px', named: '--card-radius' },
    {
      what: 'an @utility rule',
      from: 'border-width: var(',
      to: 'border-top-width: var(',
      named: '@utility border-button',
    },
  ])('app-thema/AC-22: $what', ({ from, to, named }) => {
    expect(CSS).toContain(from);
    const changed = differences(ofStyle(CSS), ofStyle(CSS.replace(from, to)));
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.filter((line) => !line.startsWith(`${STYLE}: `) || !line.includes(named))).toStrictEqual([]);
  });
});

describe('app-thema/AC-23: comments and white space do not count', () => {
  test('app-thema/AC-23: a changed comment or changed white space in a source', () => {
    const other = `// A new comment with p-8 and 'bg-muted'.\n${SAMPLE.replace(/\n/g, '\n\n  ')
      .replace('bg-primary hover', 'bg-primary    hover')
      .replace('{map.primary}', "{/* 'shadow-card' */}{map.primary}")}`;
    expect(ofUi(other)).toBe(ofUi(SAMPLE));
  });

  test('app-thema/AC-23: a changed comment or changed white space in a style file', () => {
    const other = `/* --card-radius: 0px; } */\n${CSS.replace(/ /g, '\n\t  ')}`;
    expect(ofStyle(other)).toBe(ofStyle(CSS));
  });
});

// Words as classWords() in component-tokens.test.ts splits them, without a syntax tree, but with the prefix kept.
function plainWords(source: string): string[] {
  const code = source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  return code.split(/[\s'"`,()]+/);
}

describe('app-thema/AC-24: classes are seen wherever they stand', () => {
  test.each([
    ['a constant', "const base = 'rounded-card';", 'rounded-card'],
    ['a variant map', "const map = { variant: { primary: 'bg-primary' } };", 'bg-primary'],
    ['an object lookup', "const tone = { info: 'text-muted-foreground' }['info'];", 'text-muted-foreground'],
    ['a template literal', 'const x = `gap-2 ${a} px-control-x ${b} py-1`;', 'px-control-x'],
    ['a condition', "const x = busy ? 'opacity-50' : other && 'hover:bg-accent';", 'hover:bg-accent'],
    ['a JSX attribute', 'const x = <div className="data-[active=true]:bg-accent group" />;', 'group'],
  ])('app-thema/AC-24: a class in %s', (_name, source, word) => {
    const words = ofUi(source)
      .split('\n')
      .flatMap((line) => line.split(' '));
    expect(words).toContain(word);
  });

  test('app-thema/AC-24: only what Tailwind knows with index.css is a class', () => {
    expect(['hover:bg-accent', 'peer', 'table'].filter((word) => !rules.isClass(word))).toStrictEqual([]);
    expect(['bg-red-500', 'aria-label', 'button.tsx'].filter(rules.isClass)).toStrictEqual([]);
  });

  test('app-thema/AC-24: every class found in the core files without a syntax tree is in the record', () => {
    // The derived text, which AC-20 holds equal to the record: the file itself is only written after the run with -u.
    const record = deriveLook(coreSources(), rules).split('\n');
    let found = 0;
    const missing = Object.entries(coreSources().ui).flatMap(([file, source]) => {
      const recorded = new Set(
        record.filter((line) => line.startsWith(`${file}: `)).flatMap((line) => line.slice(file.length + 2).split(' ')),
      );
      const classes = plainWords(source).filter((word) => /[-:]/.test(word) && rules.isClass(word));
      found += classes.length;
      return classes.filter((word) => !recorded.has(word)).map((word) => `${file}: ${word}`);
    });
    expect(found).toBeGreaterThan(100);
    expect(missing).toStrictEqual([]);
  });
});

describe('app-thema/AC-25: an app gets no record', () => {
  test('app-thema/AC-25: the assembled starter holds neither the test, its helper nor the record', () => {
    const copied = manifestFiles(ROOT);
    expect(copied).toContain('test/ui/barrel.test.ts');
    const own = ['test/ui/default-look-template.test.ts', 'test/ui/default-look.ts', RECORD];
    expect(copied.filter((file) => own.includes(file))).toStrictEqual([]);
  });
});
