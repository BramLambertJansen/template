import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, expect, test } from 'vitest';
import { catalogusFouten } from '../../scripts/kit/catalogus.mjs';
import { relativeFile, uiSource } from '../../scripts/kit/catalogus-source.ts';
import { inTemplate } from '../../scripts/kit/template-release.mjs';

// Spec kit-and-app-parts, PR 4a: check:catalogus over a kit barrel (kit.ts), an app barrel (index.ts) and the examples
// of the app. This file does not ship to an app. Every case but AC-83 writes its own small source tree, so the components
// of this repo cannot change the outcome.
const REPO = path.join(import.meta.dirname, '../..');
const PAGE = 'src/web/features/design-system/design-system-page.tsx';
const KIT = 'src/web/ui/kit.ts';
const INDEX = 'src/web/ui/index.ts';
const EXAMPLES = 'src/web/features/app-examples/examples.tsx';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function errorsOf(files: Readonly<Record<string, string>>): string[] {
  const root = mkdtempSync(path.join(tmpdir(), 'catalogus-app-part-'));
  dirs.push(root);
  for (const [file, source] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), source);
  }
  return catalogusFouten(root);
}

/** A page that shows the given JSX and every example of the app. */
function page(imports: string, shown: string): string {
  return [
    imports,
    "import { appExamples } from '../app-examples/examples.tsx';",
    `export function DesignSystemPage() { return <div>${shown}{appExamples.map((example) => example.content)}</div>; }`,
  ].join('\n');
}

const BASE = {
  'src/core/web/ui/card.tsx': 'export function Card() { return <div />; }',
  [KIT]: "export { Card } from '#core/web/ui/card.tsx';",
  [INDEX]: "export * from './kit.ts';",
  [EXAMPLES]: 'export const appExamples = [];',
  [PAGE]: page("import { Card } from '../../ui/kit.ts';", '<Card />'),
};

const hidden = (name: string): string =>
  `${name}: src/web/ui/index.ts hides the export of src/web/ui/kit.ts, give the own one another name`;

test('kit-app-parts/AC-36: an own component with its example in examples.tsx is no error, without it it is named', () => {
  const own = {
    ...BASE,
    'src/web/ui/meter.tsx': 'export function Meter() { return <span />; }',
    [INDEX]: "export * from './kit.ts';\nexport { Meter } from './meter.tsx';",
  };
  const example = [
    "import { Meter } from '../../ui/index.ts';",
    "export const appExamples = [{ names: ['Meter'], id: 'meter', text: 'Meter.', content: <Meter /> }];",
  ].join('\n');

  expect(errorsOf({ ...own, [EXAMPLES]: example })).toStrictEqual([]);
  expect(errorsOf(own)).toStrictEqual(['Meter: no reachable example on /design-system (src/web/ui/meter.tsx)']);
});

test('kit-app-parts/AC-37: a new core component in kit.ts and on the page needs no change in an app file', () => {
  const added = {
    ...BASE,
    'src/core/web/ui/badge.tsx': 'export function Badge() { return <span />; }',
    [PAGE]: page(
      "import { Card } from '../../ui/kit.ts';\nimport { Badge } from '../../../core/web/ui/badge.tsx';",
      '<Card /><Badge />',
    ),
  };
  const inKit = `${BASE[KIT]}\nexport { Badge } from '#core/web/ui/badge.tsx';`;

  expect(errorsOf({ ...added, [KIT]: inKit })).toStrictEqual([]);
  expect(errorsOf(added)).toStrictEqual(['Badge: missing from src/web/ui/kit.ts (src/core/web/ui/badge.tsx)']);
});

test('kit-app-parts/AC-38: an own component with the name of a kit component gives exactly the hidden-name error', () => {
  const own = (name: string) => ({
    'src/core/web/ui/button.tsx': 'export function Button() { return <button />; }',
    [KIT]: "export { Button } from '#core/web/ui/button.tsx';",
    'src/web/ui/own.tsx': `export function ${name}() { return <span />; }`,
    [INDEX]: `export * from './kit.ts';\nexport { ${name} } from './own.tsx';`,
    [EXAMPLES]: `import { ${name} } from '../../ui/index.ts';\nexport const appExamples = [{ content: <${name} /> }];`,
    [PAGE]: page("import { Button } from '../../ui/kit.ts';", '<Button />'),
  });

  expect(errorsOf(own('Button'))).toStrictEqual([hidden('Button')]);
  expect(errorsOf(own('OwnButton'))).toStrictEqual([]);
});

test('kit-app-parts/AC-81: an own type hides a kit type too; a re-export and two default exports do not', () => {
  const button = {
    'src/core/web/ui/button.tsx': [
      'export interface ButtonProps { readonly label?: string }',
      'export function Button(props: ButtonProps) { return <button>{props.label}</button>; }',
    ].join('\n'),
    [KIT]: "export { Button, type ButtonProps } from '#core/web/ui/button.tsx';",
    [INDEX]: "export * from './kit.ts';",
    [EXAMPLES]: 'export const appExamples = [];',
    [PAGE]: page("import { Button } from '../../ui/kit.ts';", '<Button />'),
  };
  const ownType = {
    ...button,
    'src/web/ui/own-types.ts': 'export interface ButtonProps { readonly size: number }',
    [INDEX]: "export * from './kit.ts';\nexport type { ButtonProps } from './own-types.ts';",
  };

  expect(errorsOf(ownType)).toStrictEqual([hidden('ButtonProps')]);
  expect(
    errorsOf({ ...button, [INDEX]: "export * from './kit.ts';\nexport { Button } from './kit.ts';" }),
  ).toStrictEqual([]);
  expect(
    errorsOf({
      ...button,
      [KIT]: `${button[KIT]}\nexport default 1;`,
      [INDEX]: "export * from './kit.ts';\nexport default 2;",
    }),
  ).toStrictEqual([]);
});

test('kit-app-parts/AC-82: a core component only in index.ts is missing from kit.ts; without kit.ts as before', () => {
  const tag = {
    'src/core/web/ui/tag.tsx': 'export function Tag() { return <span />; }',
    [PAGE]: page("import { Tag } from '../../../core/web/ui/tag.tsx';", '<Tag />'),
    [EXAMPLES]: 'export const appExamples = [];',
  };
  const inIndex = "export { Tag } from '#core/web/ui/tag.tsx';";

  expect(errorsOf({ ...tag, [KIT]: 'export {};', [INDEX]: `export * from './kit.ts';\n${inIndex}` })).toStrictEqual([
    'Tag: missing from src/web/ui/kit.ts (src/core/web/ui/tag.tsx)',
  ]);
  expect(errorsOf({ ...tag, [INDEX]: inIndex })).toStrictEqual([]);
  expect(errorsOf({ ...tag, [INDEX]: '' })).toStrictEqual([
    'Tag: missing from src/web/ui/index.ts (src/core/web/ui/tag.tsx)',
  ]);
});

/** The names a file of the real repo exports, types included; `export *` never passes `default` on. */
function exportedNames(source: ReturnType<typeof uiSource>, rel: string): string[] {
  const file = source.files.find((item: ts.SourceFile) => relativeFile(source.root, item.fileName) === rel);
  const module = file === undefined ? undefined : source.checker.getSymbolAtLocation(file);
  const symbols = module === undefined ? [] : source.checker.getExportsOfModule(module);
  return symbols
    .map(({ name }) => name)
    .filter((name) => name !== 'default')
    .sort();
}

test('kit-app-parts/AC-83: in the template index.ts exports exactly the names of kit.ts', () => {
  if (!inTemplate(REPO)) return;

  const source = uiSource(REPO);
  const app = exportedNames(source, INDEX);

  expect(app).toContain('Button');
  expect(exportedNames(source, KIT)).toStrictEqual(app);
}, 60_000);
