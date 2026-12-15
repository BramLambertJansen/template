import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';

// Spec create-server, AC-9: src/core/api/server/compose.ts does not import #core/api/db. The module
// src/core/api/db/index.ts calls env() on import and creates a pool, so a module that loads it cannot be tested without
// a full environment; that is why compose.ts gets the database as parts from runServer (src/core/api/server.ts). The
// file is read as text. Only the types module of the database (db/types.ts: no pool, no env) is allowed.
const COMPOSE = 'src/core/api/server/compose.ts';
const root = path.join(import.meta.dirname, '../..');

// Every source name of a static import, export-from, side-effect import or dynamic import.
function specifiersOf(code: string): string[] {
  const patterns = [
    /\b(?:import|export)\b[^;'"`]*?\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g,
    /\brequire\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g,
  ];
  return patterns.flatMap((pattern) => [...code.matchAll(pattern)].map(([, specifier = '']) => specifier));
}

const DB_MODULE = /(^|\/)db(\/|$)/;
const DB_TYPES_ONLY = /(^|\/)db\/types\.ts$/;

// The sources that load the database module (with pool and env()): everything under a db directory, except the types
// module.
function databaseImports(code: string): string[] {
  return specifiersOf(code).filter((specifier) => DB_MODULE.test(specifier) && !DB_TYPES_ONLY.test(specifier));
}

const APP_ALIASES = ['#shared/', '#web/', '#api/'];
const APP_DIRECTORIES = ['src/api/', 'src/shared/', 'src/web/'];

// The sources from the app zone, via an alias or a relative path from the directory of compose.ts.
function appImports(code: string): string[] {
  return specifiersOf(code).filter((specifier) => {
    if (APP_ALIASES.some((alias) => specifier.startsWith(alias))) return true;
    if (!specifier.startsWith('.')) return false;
    const resolved = path.posix.join(path.posix.dirname(COMPOSE), specifier);
    return APP_DIRECTORIES.some((directory) => resolved.startsWith(directory));
  });
}

describe('create-server/AC-9: compose.ts does not import #core/api/db', () => {
  test('create-server/AC-9: src/core/api/server/compose.ts exists and imports no database module', () => {
    expect(existsSync(path.join(root, COMPOSE)), `${COMPOSE} exists`).toBe(true);

    expect(databaseImports(readFileSync(path.join(root, COMPOSE), 'utf8'))).toStrictEqual([]);
  });

  test('create-server/AC-9: compose.ts imports nothing from the app (#shared, #web, #api, src/api, src/shared, src/web)', () => {
    expect(existsSync(path.join(root, COMPOSE)), `${COMPOSE} exists`).toBe(true);

    expect(appImports(readFileSync(path.join(root, COMPOSE), 'utf8'))).toStrictEqual([]);
  });
});

describe('create-server/AC-9: the import reader of this test', () => {
  test.each([
    "import { withUser } from '#core/api/db/index.ts';",
    "import { withUser } from '../db/index.ts';",
    "import { withUser } from '../db';",
    "import * as db from '../db/';",
    "import { closeDatabase } from '#core/api/db/index';",
    "export { pingDatabase } from '../db/index.ts';",
    "const m = await import('../db/index.ts');",
    "import '#core/api/db/index.ts';",
    "import { createWithUser } from '../db/with-user.ts';",
  ])('reports %s', (code) => {
    expect(databaseImports(code)).toHaveLength(1);
  });

  test.each([
    "import type { WithUser } from '#core/api/db/types.ts';",
    "import type { Tx } from '../db/types.ts';",
    "import { createApp } from '../http/create-app.ts';",
    "import { guardWithUser } from '../outbound/index.ts';",
    "import { env } from '../env.ts';",
  ])('does not report %s', (code) => {
    expect(databaseImports(code)).toStrictEqual([]);
  });

  test.each([
    "import { roles } from '#shared/roles.ts';",
    "import { x } from '../../../shared/roles.ts';",
    "import { buildApp } from '../../../api/app.ts';",
    "import { y } from '#web/lib/api.ts';",
  ])('reports app import %s', (code) => {
    expect(appImports(code)).toHaveLength(1);
  });

  test.each([
    "import { createApp } from '../http/create-app.ts';",
    "import { unsafeCast } from '../../shared/unsafe-cast.ts';",
    "import { can } from '#core/shared/can.ts';",
  ])('does not report core import %s as an app import', (code) => {
    expect(appImports(code)).toStrictEqual([]);
  });
});
