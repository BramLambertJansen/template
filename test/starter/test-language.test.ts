import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import { mailTextSets } from '#core/api/mail/texts.ts';
import { invitationMailTextSets } from '#core/shared/account/mail-texts.ts';
import { validationTextSets } from '#core/shared/account/validation-texts.ts';
import { accountTextSets } from '#core/web/copy/account.ts';
import { coreErrorTextSets } from '#core/web/copy/errors.ts';
import { uiTextSets } from '#core/web/copy/ui.ts';
import { devTextsEn } from '#web/dev/texts.en.ts';
import { devTextsNl } from '#web/dev/texts.nl.ts';
import { appErrorTextsEn } from '#web/copy/errors.en.ts';
import { appErrorTextsNl } from '#web/copy/errors.nl.ts';
import { appUiTextsEn } from '#web/copy/ui.en.ts';
import { appUiTextsNl } from '#web/copy/ui.nl.ts';

// Template only: an app may write its own texts out in its own tests.

const ROOT = path.resolve(import.meta.dirname, '../..');
const CATALOGUE = 'src/web/features/design-system/';
// How a browser test opens that page: by its address or through the helper of e2e/support.
const OPENS_CATALOGUE = [/^\/design-system(?:$|\?)/, /\/design-system\.ts$/];

// Test files whose subject is one named set or locale, with the reason.
const NAMED_SUBJECT: Readonly<Record<string, string>> = {
  'src/core/api/auth/user-agent.test.ts': 'core writes a fixed Dutch device name, not a text of a set',
  'src/core/api/account/invitation-mail.test.ts': 'the Dutch invitation mail, sent with the set named',
  'src/core/api/auth/options-reset.test.ts': 'an auth path: named in its own pull request before deel D2',
  'src/core/api/mail/texts.test.ts': 'the Dutch subjects of the e-mail change mails, with the set named',
  'src/core/shared/account/validation-texts.test.ts': 'the Dutch messages the specs quote, with the set named',
  'test/auth/eenmalig.int.test.ts': 'an auth path: moves in its own pull request before deel D2',
  'test/api/eigen-account-deel2.int.test.ts': 'core writes a fixed Dutch device name, not a text of a set',
  'test/ui/bundle.test.ts': 'texts that may not be in the bundle, in both languages',
  'src/core/api/mail/layout.test.ts': 'the Dutch mail layout, rendered with the set named',
  'test/rails/new-resource-language.test.ts': 'what the generator writes for each named language',
  'test/rails/new-resource-lijst.test.ts': 'what the generator writes into the copy of a Dutch app',
  'test/scripts/kit-e2e-app-content.test.ts':
    'made-up e2e sources the content rail has to judge, not texts on a screen',
};

/** The texts of at least two words in a set; a shared name of one word does not count. */
function leaves(value: unknown): string[] {
  if (typeof value === 'string') return /\S\s+\S/.test(value.trim()) ? [value] : [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(leaves);
}

const SET_TEXTS = new Set(
  leaves([
    uiTextSets,
    coreErrorTextSets,
    accountTextSets,
    validationTextSets,
    mailTextSets,
    invitationMailTextSets,
    [devTextsEn, devTextsNl, appErrorTextsEn, appErrorTextsNl, appUiTextsEn, appUiTextsNl],
  ]),
);

function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** Every string literal and template literal without substitutions of a source; `withMarkup` adds the JSX text. */
function literals(file: string, text: string, withMarkup = false): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) found.push(node.text);
    if (withMarkup && ts.isJsxText(node)) found.push(node.text.trim());
    ts.forEachChild(node, visit);
  };
  visit(parse(file, text));
  return found;
}

/** The literals of a test file that are a set text; `catalogue` holds what the catalogue source writes out. */
function hits(file: string, text: string, catalogue: ReadonlySet<string>): string[] {
  if (file in NAMED_SUBJECT) return [];
  const written = literals(file, text);
  const opens = file.startsWith('e2e/') && written.some((value) => OPENS_CATALOGUE.some((form) => form.test(value)));
  const ofPage = file.startsWith(CATALOGUE) || opens;
  return written.filter((value) => SET_TEXTS.has(value) && !(ofPage && catalogue.has(value)));
}

const isTest = (file: string): boolean => /\.test\.tsx?$/.test(file);

function files(patterns: readonly string[]): string[] {
  return patterns.flatMap((pattern) => globSync(pattern, { cwd: ROOT })).map((file) => file.split(path.sep).join('/'));
}

const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

function catalogueTexts(): Set<string> {
  const sources = files([`${CATALOGUE}**/*.ts`, `${CATALOGUE}**/*.tsx`]).filter((file) => !isTest(file));
  return new Set(sources.flatMap((file) => literals(file, read(file), true)));
}

test('ui-language/AC-10: no test of the template writes out a text of a language set', () => {
  const scanned = files([
    'src/**/*.test.ts',
    'src/**/*.test.tsx',
    'test/**/*.test.ts',
    'test/**/*.test.tsx',
    'e2e/**/*.ts',
  ]).filter((file) => !file.startsWith('src/core/web/copy/') && !file.startsWith('src/web/copy/'));
  const catalogue = catalogueTexts();

  expect(scanned.length).toBeGreaterThan(200);
  expect(scanned.some((file) => file.startsWith('e2e/'))).toBe(true);
  expect(
    scanned.flatMap((file) => hits(file, read(file), catalogue).map((value) => `${file}: ${value}`)),
  ).toStrictEqual([]);
});

describe('ui-language/AC-10: the scan itself', () => {
  const english = uiTextSets.en.notFoundTitle;
  const dutch = uiTextSets.nl.notFoundTitle;
  const source = `getByText('${english}'); getByText(\`${dutch}\`); getByText('Dashboard');`;
  const nothing = new Set<string>();

  test('it finds a text of either language, and no single word', () => {
    expect(hits('e2e/made-up.spec.ts', source, nothing)).toStrictEqual([english, dutch]);
  });

  test('a text the catalogue writes out passes only in a test of that page, and only that text', () => {
    const catalogue = new Set([english]);

    expect(hits(`${CATALOGUE}made-up.test.tsx`, source, catalogue)).toStrictEqual([dutch]);
    expect(hits('src/web/made-up.test.tsx', source, catalogue)).toStrictEqual([english, dutch]);
    expect(hits('e2e/made-up.spec.ts', source, catalogue)).toStrictEqual([english, dutch]);
    expect(hits('e2e/made-up.spec.ts', `page.goto('/design-system?vak=acties'); ${source}`, catalogue)).toStrictEqual([
      dutch,
    ]);
  });

  test('every listed file exists and says why it is listed', () => {
    for (const [file, reason] of Object.entries(NAMED_SUBJECT)) {
      expect(files([file]), file).toStrictEqual([file]);
      expect(reason.length, file).toBeGreaterThan(10);
    }
  });
});
