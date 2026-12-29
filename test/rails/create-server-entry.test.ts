import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec create-server (docs/template/specs/create-server.md), AC-1: src/api/server.ts is only configuration and
// registrations; the wiring between core parts is in core (runServer). The file is read as text: the test starts
// nothing and does not load the environment.
const source = readFileSync(path.join(import.meta.dirname, '../../src/api/server.ts'), 'utf8');

// Forbidden text according to the spec (literal): the wiring no longer belongs in the app zone.
const FORBIDDEN = [
  'createAuth',
  'createSmtpMailer',
  'createReadiness',
  'createDevLogin',
  'createWebApp',
  'startServer',
  'pingDatabase',
  'closeDatabase',
  'env(',
];

interface Import {
  readonly names: readonly string[];
  readonly from: string;
}

// `import { a, type B as C } from 'x'` → names a and B (the name in the source, not the local alias);
// `import d from 'x'` → d.
function importsOf(code: string): Import[] {
  const statements = code.matchAll(/^import\s+(?:type\s+)?([^;]*?)\s+from\s+['"]([^'"]+)['"]/gm);
  return [...statements].map(([, clause = '', from = '']) => ({
    from,
    names: clause
      .replace(/[{}]/g, ',')
      .split(',')
      .map(
        (part) =>
          part
            .trim()
            .replace(/^type\s+/, '')
            .split(/\s+as\s+/)[0] ?? '',
      )
      .filter((name) => name !== ''),
  }));
}

const fromCore = importsOf(source).filter(({ from }) => from.startsWith('#core/') || from.includes('/core/'));

describe('create-server/AC-1: src/api/server.ts imports only runServer from core', () => {
  test.each(FORBIDDEN)('create-server/AC-1: the text of src/api/server.ts does not contain %s', (token) => {
    expect(source).not.toContain(token);
  });

  test('create-server/AC-1: every import from core is exactly { runServer } from #core/api/server.ts', () => {
    expect(fromCore).toStrictEqual([{ from: '#core/api/server.ts', names: ['runServer'] }]);
  });

  test('create-server/AC-1: the file calls runServer with await', () => {
    expect(source).toMatch(/^await runServer\(/m);
  });
});

describe('create-server/AC-1: the import reader of this test', () => {
  test('reads names, type imports and aliases from the import lines', () => {
    const code =
      "import { a, type B as C } from '#core/x.ts';\nimport type { D } from '../core/y.ts';\nimport e from './z.ts';\n";

    expect(importsOf(code)).toStrictEqual([
      { from: '#core/x.ts', names: ['a', 'B'] },
      { from: '../core/y.ts', names: ['D'] },
      { from: './z.ts', names: ['e'] },
    ]);
  });
});
