import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, test } from 'vitest';

// Fixtures for the rails in eslint.config.js (framework §1.5): every rule fails on the violation and on known
// workarounds, and stays silent in the place where it is allowed. Without type information: the rails are purely
// syntactic.
const eslint = new ESLint({
  cwd: process.cwd(),
  overrideConfig: [tseslint.configs.disableTypeChecked],
});

async function railsIn(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const ruleIds = result?.messages.map((message) => message.ruleId ?? 'parse-error') ?? [];
  return ruleIds.filter((id) => id.startsWith('rails/') || id === 'parse-error');
}

interface Fixture {
  name: string;
  file: string;
  code: string;
  rule: string | null;
  // A second rail that rightly also reports on the same code (e.g. rails/netwerk-api on globalThis or child_process in
  // api code).
  also?: string[];
}

// Forms 1 to 5 of the rail lijstquery: one fixture per form (spec lijstpagina/AC-21). `declare` keeps the code free
// of undefined names; the rails are purely syntactic.
const lijstqueryFouten = [
  // Form 1: source #core/shared/cursor.ts (alias or relative path)
  "import { decodeCursor } from '#core/shared/cursor.ts'; export const a = decodeCursor;",
  "import { encodeCursor } from '#core/shared/cursor.ts'; export const a = encodeCursor;",
  "import * as cursor from '#core/shared/cursor.ts'; export const a = cursor;",
  "import cursor from '#core/shared/cursor.ts'; export const a = cursor;",
  "import { decodeCursor } from '../../core/shared/cursor.ts'; export const a = decodeCursor;",
  "export { decodeCursor } from '#core/shared/cursor.ts';",
  "export * from '#core/shared/cursor.ts';",
  "const m = await import('#core/shared/cursor.ts'); export const a = m;",
  // Form 2: regex literal with both % and _
  'export const a = /[\\\\%_]/g;',
  // Form 3: RegExp with a string literal or a template without expressions with both % and _
  "export const a = new RegExp('[%_]');",
  "export const a = RegExp('[%_]');",
  'export const a = RegExp(`[%_]`);',
  // Form 4: .replace/.replaceAll of %, _ or \ with an escape or function as the second argument
  "declare const q: string; export const a = q.replaceAll('%', '\\\\%');",
  "declare const q: string; export const a = q.replace('_', '\\\\_');",
  "declare const q: string; export const a = q.replaceAll('\\\\', '\\\\\\\\');",
  "declare const q: string; export const a = q.replaceAll('%', `\\\\%`);",
  "declare const q: string; export const a = q.replaceAll('_', (c) => c);",
  // Form 5: own function or variable with the name of a helper
  'function containsPattern() {} export const a = containsPattern;',
  "const containsPattern = () => ''; export const a = containsPattern;",
  'function decodeListCursor() {} export const a = decodeListCursor;',
  'const decodeListCursor = () => null; export const a = decodeListCursor;',
];

// The existing rail rails/import refuses in src/ every import() with a non-literal source, so also a template literal
// without expressions: that fixture therefore also gives rails/import (in the scopes of lijstquery and beyond).
const lijstqueryImportTemplate = 'const m = await import(`#core/shared/cursor.ts`); export const a = m;';

const lijstqueryMag = [
  "declare const name: string; export const a = name.replaceAll('_', ' ');",
  "declare const slug: string; export const a = slug.replace(/_/g, '-');",
  "import { pageQuery } from '#core/shared/cursor.ts'; export const a = pageQuery;",
  "import { pageSchema, maxCursorLength } from '#core/shared/cursor.ts'; export const a = [pageSchema, maxCursorLength];",
  "import { decodeListCursor, containsPattern } from '#core/api/route/list-query.ts'; export const a = [decodeListCursor, containsPattern];",
];

const fixtures: Fixture[] = [
  // process.env
  { name: 'process.env', file: 'src/api/x.ts', code: 'export const a = process.env.X;', rule: 'rails/process-env' },
  { name: 'bracket', file: 'src/api/x.ts', code: "export const a = process['env'];", rule: 'rails/process-env' },
  {
    name: 'alias',
    file: 'src/api/x.ts',
    code: 'const p = process; export const a = p.env;',
    rule: 'rails/process-env',
  },
  {
    name: 'globalThis bracket',
    file: 'src/api/x.ts',
    code: "export const a = globalThis['process'];",
    rule: 'rails/process-env',
    also: ['rails/netwerk-api'],
  },
  {
    name: 'node:process',
    file: 'src/api/x.ts',
    code: "export { env } from 'node:process';",
    rule: 'rails/process-env',
  },
  {
    name: 'process in core',
    file: 'src/core/api/x.ts',
    code: 'export const a = process.env;',
    rule: 'rails/process-env',
  },
  { name: 'env.ts allowed', file: 'src/core/api/env.ts', code: 'export const a = process.env.X;', rule: null },

  // import.meta.env
  {
    name: 'meta.env',
    file: 'src/web/x.ts',
    code: 'export const a = import.meta.env.MODE;',
    rule: 'rails/import-meta-env',
  },
  {
    name: 'bracket',
    file: 'src/web/x.ts',
    code: "export const a = import.meta['env'];",
    rule: 'rails/import-meta-env',
  },
  {
    name: 'destructuring',
    file: 'src/web/x.ts',
    code: 'const { env } = import.meta; export const a = env;',
    rule: 'rails/import-meta-env',
  },
  {
    name: 'web env.ts allowed',
    file: 'src/core/web/lib/env.ts',
    code: 'export const a = import.meta.env.MODE;',
    rule: null,
  },

  // fetch
  { name: 'fetch', file: 'src/web/features/x.ts', code: "void fetch('/api/x');", rule: 'rails/fetch' },
  { name: 'window.fetch', file: 'src/web/x.ts', code: "void window.fetch('/x');", rule: 'rails/fetch' },
  { name: 'bracket', file: 'src/web/x.ts', code: "void globalThis['fetch']('/x');", rule: 'rails/fetch' },
  { name: 'alias', file: 'src/web/x.ts', code: "const f = fetch; void f('/x');", rule: 'rails/fetch' },
  { name: 'XMLHttpRequest', file: 'src/web/x.ts', code: 'export const x = new XMLHttpRequest();', rule: 'rails/fetch' },
  { name: 'core web', file: 'src/core/web/lib/x.ts', code: "void fetch('/x');", rule: 'rails/fetch' },
  { name: 'api-client allowed', file: 'src/core/web/lib/api-client.ts', code: "void fetch('/x');", rule: null },

  // raw elements
  { name: '<button>', file: 'src/web/features/x.tsx', code: 'export const x = <button />;', rule: 'rails/elementen' },
  { name: '<a>', file: 'src/web/routes/x.tsx', code: 'export const x = <a href="/">x</a>;', rule: 'rails/elementen' },
  { name: '<dialog>', file: 'src/core/web/lib/x.tsx', code: 'export const x = <dialog />;', rule: 'rails/elementen' },
  {
    name: 'createElement',
    file: 'src/web/x.tsx',
    code: "import { createElement } from 'react'; export const x = createElement('input');",
    rule: 'rails/elementen',
  },
  {
    name: 'React.createElement',
    file: 'src/web/x.tsx',
    code: "import React from 'react'; export const x = React.createElement('select');",
    rule: 'rails/elementen',
  },
  {
    name: 'jsx-runtime',
    file: 'src/web/x.tsx',
    code: "import { jsx } from 'react/jsx-runtime'; export const x = jsx('textarea', {});",
    rule: 'rails/elementen',
  },
  { name: 'other element allowed', file: 'src/web/features/x.tsx', code: 'export const x = <main />;', rule: null },
  { name: 'component allowed', file: 'src/web/features/x.tsx', code: 'export const x = <Button />;', rule: null },
  { name: 'web/ui allowed', file: 'src/web/ui/x.tsx', code: 'export const x = <button />;', rule: null },
  { name: 'core/ui allowed', file: 'src/core/web/ui/x.tsx', code: 'export const x = <input />;', rule: null },

  // SQL: session leak
  { name: 'SET ROLE', file: 'src/api/x.ts', code: "export const q = 'SET ROLE admin';", rule: 'rails/sql-sessie' },
  {
    name: 'set role lowercase',
    file: 'src/api/x.ts',
    code: 'export const q = `set   role x`;',
    rule: 'rails/sql-sessie',
  },
  {
    name: 'SET SESSION AUTHORIZATION',
    file: 'src/api/x.ts',
    code: "export const q = 'set session authorization x';",
    rule: 'rails/sql-sessie',
  },
  {
    name: 'set_config false, also in db',
    file: 'src/core/api/db/x.ts',
    code: "export const q = `select set_config('app.user_id', $1, FALSE)`;",
    rule: 'rails/sql-sessie',
  },
  {
    name: 'SET LOCAL ROLE in db allowed',
    file: 'src/core/api/db/x.ts',
    code: "export const q = 'SET LOCAL ROLE app_authenticated';",
    rule: null,
  },
  {
    name: 'set_config true in db allowed',
    file: 'src/core/api/db/x.ts',
    code: "export const q = `select set_config('app.user_id', $1, true)`;",
    rule: null,
  },

  // SQL: settings outside db
  {
    name: 'set_config outside db',
    file: 'src/api/domain/x.ts',
    code: "export const q = `select set_config('app.user_id', $1, true)`;",
    rule: 'rails/sql-instellingen',
  },
  {
    name: 'current_setting outside db',
    file: 'src/core/api/auth/x.ts',
    code: "export const q = 'select current_setting(\\'app.session_strength\\')';",
    rule: 'rails/sql-instellingen',
  },

  // hono outside core
  { name: 'hono', file: 'src/api/routes/x.ts', code: "import { Hono } from 'hono'; void Hono;", rule: 'rails/hono' },
  {
    name: 'subpath',
    file: 'src/web/x.ts',
    code: "import { hc } from 'hono/client'; void hc;",
    rule: 'rails/hono',
  },
  { name: 're-export', file: 'src/shared/x.ts', code: "export * from 'hono';", rule: 'rails/hono' },
  { name: '@hono', file: 'src/api/x.ts', code: "export { serve } from '@hono/node-server';", rule: 'rails/hono' },
  { name: 'dynamic', file: 'src/api/x.ts', code: "export const h = import('hono');", rule: 'rails/hono' },
  { name: 'core allowed', file: 'src/core/api/http/x.ts', code: "import { Hono } from 'hono'; void Hono;", rule: null },

  // non-literal import()
  {
    name: 'variable',
    file: 'src/web/x.ts',
    code: 'const p = "./a.ts"; export const m = import(p);',
    rule: 'rails/import',
  },
  {
    name: 'template',
    file: 'src/api/x.ts',
    code: 'const n = "a"; export const m = import(`./${n}.ts`);',
    rule: 'rails/import',
  },
  { name: 'literal allowed', file: 'src/web/x.ts', code: "export const m = import('./a.ts');", rule: null },
  // axe (framework §7): only scanAxe, without exceptions.
  {
    name: 'own AxeBuilder in a spec',
    file: 'e2e/x.spec.ts',
    code: "import AxeBuilder from '@axe-core/playwright'; export const a = AxeBuilder;",
    rule: 'rails/axe-import',
  },
  {
    name: 'axe via dynamic import',
    file: 'e2e/x.spec.ts',
    code: "export const a = import('@axe-core/playwright');",
    rule: 'rails/axe-import',
  },
  {
    name: 'axe-core direct',
    file: 'test/ui/x.test.ts',
    code: "export { default } from '@axe-core/playwright';",
    rule: 'rails/axe-import',
  },
  {
    name: 'scanAxe itself may use AxeBuilder',
    file: 'e2e/support/axe.ts',
    code: "import AxeBuilder from '@axe-core/playwright'; export const a = AxeBuilder;",
    rule: null,
  },
  {
    name: 'disableRules in scanAxe',
    file: 'e2e/support/axe.ts',
    code: "declare const b: { disableRules(r: string[]): void }; b.disableRules(['color-contrast']);",
    rule: 'rails/axe-uitzondering',
  },
  {
    name: 'exclude in scanAxe',
    file: 'e2e/support/axe.ts',
    code: "declare const b: { exclude(s: string): void }; b.exclude('#x');",
    rule: 'rails/axe-uitzondering',
  },
  {
    name: 'workaround with bracket notation',
    file: 'e2e/support/axe.ts',
    code: "declare const b: Record<string, (x: string) => void>; const k = 'exclude'; b[k]?.('#x');",
    rule: 'rails/axe-scan',
  },
  {
    name: 'bracket with a literal string',
    file: 'e2e/support/axe.ts',
    code: "declare const b: Record<string, (x: string[]) => void>; b['disableRules']?.(['color-contrast']);",
    rule: 'rails/axe-uitzondering',
  },
  {
    name: 'destructuring of disableRules',
    file: 'e2e/support/axe.ts',
    code: "declare const b: { disableRules(r: string[]): void }; const { disableRules } = b; disableRules(['x']);",
    rule: 'rails/axe-uitzondering',
  },
  {
    name: 'disableRules via call in a spec',
    file: 'e2e/x.spec.ts',
    code: "declare const b: { disableRules(r: string[]): void }; b.disableRules.call(b, ['x']);",
    rule: 'rails/axe-uitzondering',
  },
  // file chooser (lesson from PR #1054): waitForEvent('filechooser') only via armFileChooser.
  {
    name: 'Promise.all with waitForEvent filechooser',
    file: 'e2e/x.spec.ts',
    code: "declare const p: { waitForEvent(e: string): Promise<unknown>; click(): Promise<void> }; await Promise.all([p.waitForEvent('filechooser'), p.click()]);",
    rule: 'rails/bestandskiezer',
  },
  {
    name: 'standalone waitForEvent filechooser',
    file: 'e2e/x.spec.ts',
    code: "declare const p: { waitForEvent(e: string): Promise<unknown> }; const k = p.waitForEvent('filechooser'); await k;",
    rule: 'rails/bestandskiezer',
  },
  {
    name: 'on filechooser',
    file: 'e2e/x.spec.ts',
    code: "declare const p: { on(e: string, f: () => void): void }; p.on('filechooser', () => undefined);",
    rule: 'rails/bestandskiezer',
  },
  {
    name: 'workaround via constant and template literal',
    file: 'e2e/x.spec.ts',
    code: 'declare const p: { waitForEvent(e: string): Promise<unknown> }; const e = `filechooser`; await p.waitForEvent(e);',
    rule: 'rails/bestandskiezer',
  },
  {
    name: 'filechooser in armFileChooser',
    file: 'e2e/support/file-chooser.ts',
    code: "declare const p: { waitForEvent(e: string): Promise<unknown> }; export const o = p.waitForEvent('filechooser');",
    rule: null,
  },
  {
    name: 'other event allowed',
    file: 'e2e/x.spec.ts',
    code: "declare const p: { waitForEvent(e: string): Promise<unknown> }; await p.waitForEvent('download');",
    rule: null,
  },
  {
    name: 'own axeSource',
    file: 'e2e/support/axe.ts',
    code: "export const o = { axeSource: 'fake' };",
    rule: 'rails/axe-uitzondering',
  },
  {
    name: 're-export of AxeBuilder from scanAxe',
    file: 'e2e/support/axe.ts',
    code: "export { default as AxeBuilder } from '@axe-core/playwright';",
    rule: 'rails/axe-scan',
  },

  // classes (framework §7, docs/specs/klassenrail.md): only layout classes as a plain string in features/ and routes/.
  // klassenrail/AC-1: typography or colour token
  ...['text-sm', 'text-muted-foreground', 'bg-primary', 'font-medium', 'rounded-md', 'flex text-sm'].map((cls) => ({
    name: `klassenrail/AC-1: className="${cls}"`,
    file: 'src/web/features/x.tsx',
    code: `export const x = <div className="${cls}" />;`,
    rule: 'rails/klassen',
  })),
  // klassenrail/AC-2: circumvention inside the string
  ...['w-[3px]', '!flex', 'dark:flex', 'md:text-lg', 'md:lg:flex'].map((cls) => ({
    name: `klassenrail/AC-2: className="${cls}"`,
    file: 'src/web/features/x.tsx',
    code: `export const x = <div className="${cls}" />;`,
    rule: 'rails/klassen',
  })),
  // klassenrail/AC-3: className that is not a string literal, also with layout content
  {
    name: 'klassenrail/AC-3: template literal',
    file: 'src/web/features/x.tsx',
    code: 'export const x = <div className={`flex`} />;',
    rule: 'rails/klassen',
  },
  {
    name: 'klassenrail/AC-3: cn() call',
    file: 'src/web/features/x.tsx',
    code: "declare const cn: (...c: string[]) => string; export const x = <div className={cn('flex', 'text-sm')} />;",
    rule: 'rails/klassen',
  },
  {
    name: 'klassenrail/AC-3: variable',
    file: 'src/web/features/x.tsx',
    code: "const c = 'flex'; export const x = <div className={c} />;",
    rule: 'rails/klassen',
  },
  {
    name: 'klassenrail/AC-3: string literal in expression',
    file: 'src/web/features/x.tsx',
    code: "export const x = <div className={'flex'} />;",
    rule: 'rails/klassen',
  },
  // klassenrail/AC-4: className via a spread object
  {
    name: 'klassenrail/AC-4: spread object',
    file: 'src/web/features/x.tsx',
    code: "export const x = <div {...{ className: 'flex' }} />;",
    rule: 'rails/klassen',
  },
  // klassenrail/AC-5: inline style
  {
    name: 'klassenrail/AC-5: empty style object in features',
    file: 'src/web/features/x.tsx',
    code: 'export const x = <div style={{}} />;',
    rule: 'rails/klassen',
  },
  {
    name: 'klassenrail/AC-5: style with color in routes',
    file: 'src/web/routes/x.tsx',
    code: "export const x = <div style={{ color: 'red' }} />;",
    rule: 'rails/klassen',
  },
  // klassenrail/AC-6: routes also fall under the rail
  {
    name: 'klassenrail/AC-6: typography in routes',
    file: 'src/web/routes/x.tsx',
    code: 'export const x = <div className="text-sm" />;',
    rule: 'rails/klassen',
  },
  // klassenrail/AC-7: only layout tokens are allowed
  ...[
    '<div className="flex flex-col gap-4" />',
    '<div className="max-w-sm" />',
    '<div className="md:flex-row w-1/2" />',
    '<span className="sr-only" />',
    '<div className="flex min-w-0 flex-col gap-4 pb-4 -mt-2 mx-auto" />',
    '<Card className="grid grid-cols-2 gap-x-6" />',
  ].map((jsx) => ({
    name: `klassenrail/AC-7: layout allowed: ${jsx}`,
    file: 'src/web/features/x.tsx',
    code: `export const x = ${jsx};`,
    rule: null,
  })),
  // klassenrail/AC-8: outside the scope (recipes and tests) it is allowed
  ...['src/web/ui/x.tsx', 'src/core/web/ui/x.tsx', 'src/web/features/x.test.tsx'].map((file) => ({
    name: 'klassenrail/AC-8: outside the scope allowed',
    file,
    code: 'export const x = <div className="text-sm" style={{}} />;',
    rule: null,
  })),
  // absence (lesson #402): a negative regex assertion only proves something when the pattern recognises the forms in
  // the source; that proof comes from expectAbsent in test/support/absence.ts.
  ...[
    'expect(x).not.toMatch(/mandat/i);',
    "expect(x).not['toMatch'](/mandat/i);",
    "expect(x)['not'].toMatch(/mandat/i);",
    "expect(x)['not']['toMatch'](/mandat/i);",
    'expect.soft(x).not.toMatch(/mandat/i);',
    'expect(x).toEqual(expect.not.stringMatching(/mandat/i));',
    "import assert from 'node:assert'; assert.doesNotMatch(x, /mandat/i);",
    "import assert from 'node:assert'; assert['doesNotMatch'](x, /mandat/i);",
    'const n = expect(x).not; n.toMatch(/mandat/i);',
    'const { not } = expect(x); not.toMatch(/mandat/i);',
    'expect(/mandat/i.test(x)).toBe(false);',
    'expect(/mandat/i.exec(x)).toBeNull();',
    'expect(x.match(/mandat/i)).toBeNull();',
    'expect(x.search(/mandat/i)).toBe(-1);',
    "import assert from 'node:assert'; assert.ok(!/mandat/i.test(x));",
  ].map((code) => ({
    name: `afwezigheid/#402: ${code}`,
    file: 'test/x.test.ts',
    code: `declare const x: string; ${code}`,
    rule: 'rails/afwezigheid',
  })),
  // The same with a named pattern or an optional chain (lesson #1237).
  ...[
    'expect(p.exec(x)?.[0]).toBeUndefined();',
    'expect(p.exec(x)?.index).toBe(undefined);',
    'expect(p.exec(x)).toBeNull();',
    'expect(p.exec(x), "file").toBeNull();',
    'expect(p.test(x)).toBe(false);',
    'expect(p.test(x)).toBeFalsy();',
    'expect(x.match(p)).toBeNull();',
    'expect(x.match(p)).toEqual(null);',
    'expect(x.match(p)?.[0]).toBeUndefined();',
    'expect(x.search(p)).toBe(-1);',
    'expect(y?.match(p)).toBeUndefined();',
    'expect(/mandat/i.exec(x)?.[0]).toBeUndefined();',
    'expect(x.match(/mandat/i)?.[0]).toBeUndefined();',
    'expect(y?.match(/mandat/i)).toBeUndefined();',
    "expect(p.exec(x)?.groups?.['a']).toBeUndefined();",
    'expect(/mandat/i.exec(x)?.[0]?.length).toBeUndefined();',
    'expect(p.test(x)).not.toBe(true);',
    'expect(p.test(x)).not.toBeTruthy();',
    'expect(/mandat/i.test(x)).not.toBe(true);',
    'expect(!p.test(x)).toBe(true);',
    "import assert from 'node:assert'; assert(!p.test(x));",
    "import assert from 'node:assert'; assert.ok(!p.test(x));",
  ].map((code) => ({
    name: `afwezigheid/#1237: ${code}`,
    file: 'test/x.test.ts',
    code: `declare const x: string; declare const y: string | undefined; const p = /mandat/i; ${code}`,
    rule: 'rails/afwezigheid',
  })),
  ...[
    "expect(p.exec(x)?.[0]).toBe('mandaat');",
    "expect(/mandat/i.exec(x)?.[0]).toBe('mandaat');",
    'expect(p.test(x)).toBe(true);',
    'expect(x.search(p)).toBe(0);',
    'expect(p.exec(x)).not.toBeNull();',
    // A literal or template text as input: a test of the pattern itself.
    "expect(p.test('task')).toBe(false);",
    'expect(p.exec(`${x}task`)).toBeNull();',
    "expect('task'.match(p)).toBeNull();",
    'expect(`${x}task`.search(p)).toBe(-1);',
    'expect([x].some((line) => p.test(line))).toBe(false);',
  ].map((code) => ({
    name: `afwezigheid/#1237: allowed: ${code}`,
    file: 'test/x.test.ts',
    code: `declare const x: string; const p = /mandat/i; ${code}`,
    rule: null,
  })),
  ...['src/web/x.test.tsx', 'src/core/api/x.test.ts', 'e2e/x.spec.ts', 'test/hooks/kit.ts'].map((file) => ({
    name: 'afwezigheid/#402: every test file falls under it',
    file,
    code: 'declare const x: string; expect(x).not.toMatch(/mandat/i);',
    rule: 'rails/afwezigheid',
  })),
  ...[
    'expect(x).toMatch(/mandaat/i);',
    "expect(x).not.toContain('mandaat');",
    'expect(x).not.toBe(1);',
    'expect(x).not.toMatchObject({});',
    "expectAbsent(x, /manda+te?/i, { recognizes: ['mandaat', 'mandate'] });",
    'const { not } = { not: 1 }; expect(not).toBe(1);',
    "expect(x.match('mandaat')).toBeNull();",
    'const ok = !/mandat/i.test(x); export { ok };',
    'expect(x.match(/mandat/g)).toHaveLength(1);',
  ].map((code) => ({
    name: `afwezigheid/#402: allowed: ${code}`,
    file: 'test/x.test.ts',
    code: `declare const x: string; ${code}`,
    rule: null,
  })),
  ...['src/api/x.ts', 'test/support/absence.ts'].map((file) => ({
    name: 'afwezigheid/#402: outside the scope allowed',
    file,
    code: 'declare const x: string; expect(x).not.toMatch(/mandat/i);',
    rule: null,
  })),
  // AC names (lesson #1285): the AC coverage (rails/hooks/lib/ac-dekking.mjs) reads `<ns>/AC-n` as a literal in the
  // source of a test file; a test or describe name built with a template literal stays green at run time but no longer counts.
  ...[
    'test(`ns/AC-${n}: works`, () => {});',
    'it(`${ns}/AC-${n} works`, () => {});',
    'describe(`${ns}/AC-${n}`, () => {});',
    'test.skip(`ns/AC-${n}`, () => {});',
    'test.only(`ns/AC-${n}`, () => {});',
    'it.concurrent(`ns/AC-${n}`, () => {});',
    'test.skip.each(rows)(`ns/AC-${n}`, () => {});',
    'test.each(rows)(`ns/AC-${n}`, () => {});',
    'describe.each(rows)(`${ns}/AC-${n}`, () => {});',
    'test.for(rows)(`ns/AC-${n}`, () => {});',
    'test.concurrent.skip(`ns/AC-${n}`, () => {});',
    'test.describe.parallel(`ns/AC-${n}`, () => {});',
    'test(`prefix ${ns}/AC-${n}b: works`, () => {});',
  ].map((code) => ({
    name: `ac-sjabloon/#1285: ${code}`,
    file: 'test/x.test.ts',
    code: `declare const n: number; declare const ns: string; declare const rows: number[]; ${code}`,
    rule: 'rails/ac-sjabloon',
  })),
  ...['src/web/x.test.tsx', 'src/core/api/x.test.ts', 'e2e/x.spec.ts', 'test/helpers/names.ts'].map((file) => ({
    name: 'ac-sjabloon/#1285: every test file falls under it',
    file,
    code: 'declare const n: number; test(`ns/AC-${n}`, () => {});',
    rule: 'rails/ac-sjabloon',
  })),
  ...[
    "test('ns/AC-1: works', () => {});",
    "test('ns/AC-1: ' + 'works', () => {});",
    'test(`ns/AC-1: works`, () => {});',
    'test(`works for ${n}`, () => {});',
    'const ids = [1, 2].map((i) => `AC-${i}`); export { ids };',
    'const msg = `${ns}/AC-${n} lost`; export { msg };',
    'expect(`ns/AC-${n}`).toBe(`ns/AC-${n}`);',
  ].map((code) => ({
    name: `ac-sjabloon/#1285: allowed: ${code}`,
    file: 'test/x.test.ts',
    code: `declare const n: number; declare const ns: string; ${code}`,
    rule: null,
  })),
  {
    name: 'ac-sjabloon/#1285: outside the scope allowed',
    file: 'src/api/x.ts',
    code: 'declare const n: number; test(`ns/AC-${n}`, () => {});',
    rule: null,
  }, // negative table (lesson #401): a table that demands `false` per row only proves something when the base
  // is true first; that proof comes from expectNegativeTable in test/support/negative-table.ts.
  ...[
    "test.each([1, 2])('row %s', (n) => { expect(ok(n)).toBe(false); });",
    "it.each([1, 2])('row %s', (n) => { expect(ok(n)).toBe(false); });",
    "test.for([1, 2])('row %s', (n) => { expect(ok(n)).toBe(false); });",
    "describe.each([1, 2])('row %s', (n) => { test('t', () => { expect(ok(n)).toBe(false); }); });",
    "test.each([1, 2])('row %s', (n) => { expect(ok(n)).toStrictEqual(false); });",
    "test.each([1, 2])('row %s', (n) => { expect(ok(n)).toEqual(false); });",
    "test.each([1, 2])('row %s', (n) => { expect(ok(n)).toBeFalsy(); });",
    "test.each([1, 2])('row %s', (n) => { expect(ok(n)).not.toBe(true); });",
    "test.skip.each([1, 2])('row %s', (n) => { expect(ok(n)).toBe(false); });",
    "test.each([1, 2])('row %s', (n) => { expect(ok(n)).not.toBeTruthy(); });",
    "test.each`n\n${1}\n${2}`('row $n', ({ n }) => { expect(ok(n)).toBe(false); });",
  ].map((code) => ({
    name: `negatieve-tabel/#401: ${code}`,
    file: 'test/x.test.ts',
    code: `declare function ok(n: number): boolean; ${code}`,
    rule: 'rails/negatieve-tabel',
  })),
  ...['src/web/x.test.tsx', 'e2e/x.spec.ts'].map((file) => ({
    name: 'negatieve-tabel/#401: every test file falls under it',
    file,
    code: "declare function ok(n: number): boolean; test.each([1])('r', (n) => { expect(ok(n)).toBe(false); });",
    rule: 'rails/negatieve-tabel',
  })),
  ...[
    "test.each([1, 2])('row %s', (n) => { expect(ok(n)).toBe(true); });",
    "test.each([1, 2])('row %s', (n) => { expect(n).toBe(n); });",
    "test('single', () => { expect(ok(1)).toBe(false); });",
    "test('table', () => { expectNegativeTable({ base: 1, check: ok, cases: [{ name: 'zero', change: () => 0 }] }); });",
  ].map((code) => ({
    name: `negatieve-tabel/#401: allowed: ${code}`,
    file: 'test/x.test.ts',
    code: `declare function ok(n: number): boolean; ${code}`,
    rule: null,
  })),
  ...['src/api/x.ts', 'test/support/negative-table.ts'].map((file) => ({
    name: 'negatieve-tabel/#401: outside the scope allowed',
    file,
    code: "declare function ok(n: number): boolean; test.each([1])('r', (n) => { expect(ok(n)).toBe(false); });",
    rule: null,
  })),
  // cage (ADR 0072, kooi/AC-5): a shell with a command text only via inKooi.
  ...[
    "import { spawnSync } from 'node:child_process'; declare const c: string; spawnSync('bash', ['-c', c]);",
    "import { spawnSync } from 'node:child_process'; declare const c: string; spawnSync('/bin/sh', ['-eu', '-c', c]);",
    "import { execFileSync } from 'child_process'; declare const c: string; execFileSync('bash', ['-ec', c]);",
    "import { spawn } from 'node:child_process'; declare const a: string[]; spawn('zsh', a);",
    "import { execFile } from 'node:child_process'; execFile('git', ['status'], { shell: true });",
    "import { spawnSync } from 'node:child_process'; spawnSync('ls', [], { shell: '/bin/bash' });",
    "import { exec } from 'node:child_process'; exec('ls');",
    "import { execSync as x } from 'child_process'; x('ls');",
    "import * as cp from 'node:child_process'; cp.spawnSync('ls');",
    "import cp from 'node:child_process'; cp.spawnSync('ls');",
    "const cp = await import('node:child_process'); cp.spawnSync('ls');",
    "const { execSync } = require('child_process'); execSync('ls');",
    "import { spawnSync as s } from 'node:child_process'; declare const c: string; s('bash', ['-c', c]);",
    "import { spawn as spawnSync } from 'node:child_process'; spawnSync('ls');",
    "import { spawnSync } from 'node:child_process'; spawnSync('ls', [], { 'shell': true });",
    "const cp = await import(`node:child_process`); cp.spawnSync('ls');",
  ].map((code) => ({ name: `kooi: ${code}`, file: 'test/x.test.ts', code, rule: 'rails/kooi' })),
  ...['scripts/kit/x.mjs', 'rails/hooks/lib/x.mjs', 'src/api/x.ts', 'e2e/x.spec.ts', 'deploy/x/x.ts', 'x.mjs'].map(
    (file) => ({
      name: 'kooi: every code path falls under it',
      file,
      code: "import { spawnSync } from 'node:child_process'; declare const c: string; spawnSync('bash', ['-c', c]);",
      rule: 'rails/kooi',
      also: file === 'src/api/x.ts' ? ['rails/netwerk-api'] : [],
    }),
  ),
  ...[
    "import { execFileSync } from 'node:child_process'; execFileSync('git', ['-c', 'user.name=t', 'status']);",
    "import { spawnSync } from 'node:child_process'; spawnSync('bash', ['scripts/runner.sh', 'ui']);",
    "import { spawnSync } from 'node:child_process'; spawnSync('ls', [], { shell: false });",
    "export const m = /a/.exec('a');",
  ].map((code) => ({ name: `kooi: allowed: ${code}`, file: 'test/x.test.ts', code, rule: null })),
  {
    name: 'kooi: the cage itself is allowed',
    file: 'scripts/kit/kooi.mjs',
    code: "import { spawnSync } from 'node:child_process'; spawnSync('bwrap', ['--', 'bash', '-c', 'x']);",
    rule: null,
  },
  // lijstquery (spec lijstpagina, Lijstquery-helpers, AC-21, lesson #662): a route uses decodeListCursor and
  // containsPattern from #core/api/route/list-query.ts and makes the cursor with search.encodeCursor; no own copy in
  // src/api outside tests.
  ...lijstqueryFouten.map((code) => ({
    name: `lijstquery: ${code}`,
    file: 'src/api/routes/x.ts',
    code,
    rule: 'rails/lijstquery',
  })),
  {
    name: `lijstquery: ${lijstqueryImportTemplate}`,
    file: 'src/api/routes/x.ts',
    code: lijstqueryImportTemplate,
    rule: 'rails/lijstquery',
    also: ['rails/import'],
  },
  ...['src/core/api/x.ts', 'src/api/routes/x.test.ts'].map((file) => ({
    name: `lijstquery: outside the scope allowed (only rails/import): ${lijstqueryImportTemplate}`,
    file,
    code: lijstqueryImportTemplate,
    rule: 'rails/import',
  })),
  ...lijstqueryMag.map((code) => ({
    name: `lijstquery: allowed: ${code}`,
    file: 'src/api/routes/x.ts',
    code,
    rule: null,
  })),
  ...lijstqueryFouten.flatMap((code) =>
    ['src/core/api/x.ts', 'src/api/routes/x.test.ts'].map((file) => ({
      name: `lijstquery: outside the scope allowed: ${code}`,
      file,
      code,
      rule: null,
    })),
  ),
];

describe('rails in eslint.config.js', () => {
  test.each(fixtures)('$rule: $name ($file)', async ({ file, code, rule, also = [] }) => {
    const rules = await railsIn(file, code);

    expect(rules.toSorted()).toStrictEqual(rule === null ? [] : [rule, ...also].toSorted());
  });
});

// Spec account-module, PR 1: the rails on the folders of the account module. `elementen` and `query-hooks` cover
// src/core already; `lijstquery` and `hono` have to reach it.
const accountFixtures: Fixture[] = [
  {
    name: 'account-module/AC-7: elementen refuses a raw button in the account module',
    file: 'src/core/web/account/accounts/x.tsx',
    code: 'export const x = <button />;',
    rule: 'rails/elementen',
  },
  {
    name: 'account-module/AC-7: query-hooks refuses useQuery outside queries.ts in the account module',
    file: 'src/core/web/account/accounts/x.tsx',
    code: "import { useQuery } from '@tanstack/react-query'; void useQuery;",
    rule: 'rails/query-hooks',
  },
  {
    name: 'account-module/AC-8: lijstquery refuses an own cursor decoder in core/api/account',
    file: 'src/core/api/account/x.ts',
    code: 'const decodeListCursor = () => null; export const a = decodeListCursor;',
    rule: 'rails/lijstquery',
  },
  {
    name: 'account-module/AC-8: lijstquery refuses the raw cursor function in core/api/account',
    file: 'src/core/api/account/x.ts',
    code: "import { decodeCursor } from '#core/shared/cursor.ts'; export const a = decodeCursor;",
    rule: 'rails/lijstquery',
  },
  {
    name: 'account-module/AC-8: hono is refused in core/api/account',
    file: 'src/core/api/account/x.ts',
    code: "import { Hono } from 'hono'; void Hono;",
    rule: 'rails/hono',
  },
  ...['src/core/api/route/x.ts', 'src/core/api/db/x.ts', 'src/core/web/account/x.ts'].map((file) => ({
    name: 'account-module/AC-8: hono is refused elsewhere in core',
    file,
    code: "import type { Context } from 'hono'; export type C = Context;",
    rule: 'rails/hono',
  })),
  ...['src/core/api/http/x.ts', 'src/core/api/obs/x.ts'].map((file) => ({
    name: 'account-module/AC-8: hono stays allowed in core/api/http and core/api/obs',
    file,
    code: "import { Hono } from 'hono'; void Hono;",
    rule: null,
  })),
];

describe('rails on the account module', () => {
  test.each(accountFixtures)('$name ($file)', async ({ file, code, rule }) => {
    expect(await railsIn(file, code)).toStrictEqual(rule === null ? [] : [rule]);
  });
});
