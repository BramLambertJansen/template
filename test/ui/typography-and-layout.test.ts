import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { expectAbsent } from '../support/absence.ts';

// Source requirements of spec typografie-en-layout that the DOM cannot prove: which classes are in features, that Section
// uses Heading and that the four components are in the kit barrel.
const root = new URL('../../', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), 'utf8');

// All classes from className="…" and className={cn('…')}-like literal strings in the source.
function classNames(source: string): string[] {
  const literals = [...source.matchAll(/className=(?:"([^"]*)"|\{[^}]*?'([^']*)'[^}]*\})/g)].map(
    (match) => match[1] ?? match[2] ?? '',
  );
  return literals.flatMap((literal) => literal.split(/\s+/)).filter((name) => name !== '');
}

function barrelNames(): Set<string> {
  const names = new Set<string>();
  for (const match of read('src/web/ui/kit.ts').matchAll(/^export \{([^}]*)\}/gm))
    for (const part of (match[1] ?? '').split(',')) names.add(part.trim().replace(/^type\s+/, ''));
  names.delete('');
  return names;
}

test('typografie-en-layout/AC-7: Section renders the title with <Heading level={2} id={id}>', () => {
  const source = read('src/core/web/ui/section.tsx');
  expect(source).toMatch(/<Heading level=\{2\} id=\{id\}>/);
  expectAbsent(source, /<h2\b/, { recognizes: ['<h2>', '<h2 id={id}>'], allows: ['<Heading level={2} id={id}>'] });
});

test('typografie-en-layout/AC-8: sessions-section.tsx no longer has a font-*, text-* or ml-* class and uses Inline and Text', () => {
  const source = read('src/core/web/account/own-account/sessions-section.tsx');
  expect(classNames(source).filter((name) => /^(font-|text-|ml-)/.test(name))).toStrictEqual([]);
  expect(source).toMatch(/<Inline gap="sm">/);
  expect(source).toMatch(/<Text as="span" weight="medium">/);
  expect(source).toMatch(/<Text as="span" tone="muted">/);
});

// Spec page-buttons: the status line of the list is the range that PagedView shows.
test('typografie-en-layout/AC-9: accounts-page.tsx no longer has text-sm or text-muted-foreground and uses PagedView', () => {
  const source = read('src/core/web/account/accounts/accounts-page.tsx');
  expectAbsent(source, /text-sm|text-muted-foreground/, {
    recognizes: ['text-sm', 'text-muted-foreground'],
    allows: ['size="sm" tone="muted"'],
  });
  expect(source).toMatch(/<PagedView\b/);
});

test('typografie-en-layout/AC-10: Text, Heading, Stack and Inline are in the kit barrel', () => {
  const barrel = barrelNames();
  expect(['Text', 'Heading', 'Stack', 'Inline'].filter((name) => !barrel.has(name))).toStrictEqual([]);
  for (const file of ['text', 'heading', 'stack', 'inline'])
    expect(read('src/web/ui/kit.ts')).toContain(`'#core/web/ui/${file}.tsx'`);
});
