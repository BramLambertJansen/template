import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { mailTextSets } from '#core/api/mail/texts.ts';
import { invitationMailTextSets } from '#core/shared/account/mail-texts.ts';
import { accountTextSets } from '#core/web/copy/account.ts';
import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { uiTextSets } from '#core/web/copy/ui.ts';

// Every pair of language sets that exists (a later part adds its own here).
const PAIRS = [
  { name: 'uiTextSets', sets: uiTextSets },
  { name: 'coreErrorTextSets', sets: coreErrorTextSets },
  { name: 'accountTextSets', sets: accountTextSets },
];

const isGroup = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** What differs between the English set and another: keys, kinds, parameter counts, empty texts. */
function differences(english: unknown, other: unknown, at: string): string[] {
  if (typeof english === 'function') {
    if (typeof other !== 'function') return [`${at}: not a function`];
    if (other.length !== english.length) return [`${at}: ${String(other.length)} parameters`];
    const args: unknown[] = Array.from({ length: english.length }, () => 'sample');
    return [english, other].flatMap((text) => emptyText(Reflect.apply(text, undefined, args), `${at}()`));
  }
  if (typeof english === 'string') return [...emptyText(english, at), ...emptyText(other, at)];
  if (!isGroup(english) || !isGroup(other)) return [`${at}: not a group`];
  const own = new Map<string, unknown>(Object.entries(english));
  const theirs = new Map<string, unknown>(Object.entries(other));
  const missing = [...own.keys()].filter((key) => !theirs.has(key)).map((key) => `${at}.${key}: missing`);
  const extra = [...theirs.keys()].filter((key) => !own.has(key)).map((key) => `${at}.${key}: extra`);
  const shared = [...own.keys()].filter((key) => theirs.has(key));
  return [...missing, ...extra, ...shared.flatMap((key) => differences(own.get(key), theirs.get(key), `${at}.${key}`))];
}

function emptyText(value: unknown, at: string): string[] {
  return typeof value === 'string' && value.trim() !== '' ? [] : [`${at}: empty or no text`];
}

describe('ui-language/AC-2: the Dutch set has exactly the key tree of the English one', () => {
  test.each(PAIRS)('$name', ({ name, sets }) => {
    expect(differences(sets.en, sets.nl, name)).toStrictEqual([]);
    expect(Object.keys(sets.en).length).toBeGreaterThan(5);
  });

  test.each([
    { name: 'mailTextSets', sets: mailTextSets, minimumKeys: 7 },
    { name: 'invitationMailTextSets', sets: invitationMailTextSets, minimumKeys: 5 },
  ])('$name', ({ name, sets, minimumKeys }) => {
    expect(differences(sets.en, sets.nl, name)).toStrictEqual([]);
    expect(Object.keys(sets.en).length).toBeGreaterThanOrEqual(minimumKeys);
  });

  test('the comparison fails on a missing key, an extra key, another parameter count and an empty text', () => {
    const english = { a: 'A', group: { b: 'B', c: (name: string) => name } };

    expect(differences(english, { a: 'A', group: { c: (name: string) => name } }, 'x')).toStrictEqual([
      'x.group.b: missing',
    ]);
    expect(differences(english, { a: 'A', d: 'D', group: english.group }, 'x')).toStrictEqual(['x.d: extra']);
    expect(differences(english, { a: ' ', group: { b: 'B', c: () => 'c' } }, 'x')).toStrictEqual([
      'x.a: empty or no text',
      'x.group.c: 0 parameters',
    ]);
  });
});

// The only production files of core's web that may hold the default set itself.
const MAY_IMPORT = [
  'src/core/web/copy/ui.ts',
  'src/core/web/lib/theme.ts',
  'src/core/web/ui/testing.tsx',
  'src/core/web/ui/ui-language.tsx',
];

/** Whether a source takes `uiTexts` from a module: a named, renamed or namespace import, or a re-export. */
function takesUiTexts(file: string, text: string): boolean {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  return source.statements.some((statement) => {
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) return false;
    const module = statement.moduleSpecifier;
    if (module === undefined || !ts.isStringLiteral(module) || !/(^|\/)ui(\.ts)?$/.test(module.text)) return false;
    if (!/copy\//.test(module.text) && !file.includes('/copy/')) return false;
    const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : statement.exportClause;
    if (bindings === undefined) return ts.isExportDeclaration(statement);
    if (ts.isNamespaceImport(bindings) || ts.isNamespaceExport(bindings)) return true;
    return bindings.elements.some((element) => (element.propertyName ?? element.name).text === 'uiTexts');
  });
}

describe('ui-language/AC-14: core components read their texts from the provider', () => {
  test('no other production file in src/core/web imports uiTexts', () => {
    const files = readdirSync('src/core/web', { recursive: true, encoding: 'utf8' })
      .map((file) => path.posix.join('src/core/web', file.split(path.sep).join('/')))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !MAY_IMPORT.includes(file));

    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((file) => takesUiTexts(file, readFileSync(file, 'utf8')))).toStrictEqual([]);
  });

  test.each([
    "import { uiTexts } from '../copy/ui.ts';",
    "import { uiTexts as texts } from '#core/web/copy/ui.ts';",
    "import * as ui from '../copy/ui.ts';",
    "export { uiTexts } from '../copy/ui.ts';",
    "export * from '../copy/ui.ts';",
  ])('the scan catches %s', (line) => {
    expect(takesUiTexts('src/core/web/ui/x.tsx', line)).toBe(true);
  });

  test('a type import of UiTexts is not the set', () => {
    expect(takesUiTexts('src/core/web/ui/x.tsx', "import type { UiTexts } from '../copy/ui.ts';")).toBe(false);
  });
});
