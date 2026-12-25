import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// The app barrel src/web/ui/index.ts is the only import source for features (framework §7); it passes every name of the
// kit barrel src/web/ui/kit.ts on. Every public export of the components from the specs ui-kit-basics (AC-9) and
// ui-collections (AC-1) must be in the kit barrel, values and types.
const root = new URL('../../', import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), 'utf8');

const BASICS = [
  'textarea',
  'checkbox',
  'radio-group',
  'form-checkbox-field',
  'form-radio-group-field',
  'status-badge',
  'empty-state',
];
const COLLECTIONS = ['combobox', 'form-combobox-field', 'accordion', 'list', 'description-list'];
// Existing names that must keep working unchanged (ui-collections/AC-1).
const EXISTING = ['Input', 'Select', 'Button', 'Form', 'FormField', 'Field', 'AsyncView', 'Dialog', 'DropdownMenu'];

function barrelNames(): Set<string> {
  const names = new Set<string>();
  for (const match of read('src/web/ui/kit.ts').matchAll(/^export \{([^}]*)\}/gm))
    for (const part of (match[1] ?? '').split(',')) names.add(part.trim().replace(/^type\s+/, ''));
  names.delete('');
  return names;
}

function publicNames(component: string): string[] {
  const source = read(`src/core/web/ui/${component}.tsx`);
  return [...source.matchAll(/^export (?:function|interface|type|const|class) (\w+)/gm)].map((match) => match[1] ?? '');
}

test.each([
  ['ui-kit-basics/AC-9', BASICS],
  ['ui-collections/AC-1', COLLECTIONS],
])('%s: every public export of the new components is in the kit barrel', (_ac, components) => {
  const barrel = barrelNames();
  const missing = components.flatMap((component) => {
    const names = publicNames(component);
    expect(names.length, `${component} has public exports`).toBeGreaterThan(0);
    return names.filter((name) => !barrel.has(name)).map((name) => `${component}: ${name}`);
  });

  expect(missing).toStrictEqual([]);
});

test('ui-collections/AC-1: existing import names stay in the kit barrel', () => {
  const barrel = barrelNames();

  expect(EXISTING.filter((name) => !barrel.has(name))).toStrictEqual([]);
});
