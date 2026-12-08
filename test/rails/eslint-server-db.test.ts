import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { expect, test } from 'vitest';

// Spec create-server, AC-11 (R-LAYER-06): pingDatabase and closeDatabase may only be imported from
// src/core/api/server.ts and src/core/api/db/**. The rule is no-restricted-imports (on the names, not on the path) in
// eslint.config.js; dependency-cruiser works per module and cannot do that. Without type information, like the other
// rail tests.
const eslint = new ESLint({ cwd: process.cwd(), overrideConfig: [tseslint.configs.disableTypeChecked] });

const RULE = 'no-restricted-imports';

// Number of messages of the rule (the @typescript-eslint variant counts too) for this code on this path.
async function restrictedImports(filePath: string, code: string): Promise<number> {
  const [result] = await eslint.lintText(code, { filePath });
  const messages = result?.messages ?? [];
  return messages.filter(({ ruleId }) => ruleId?.endsWith(RULE) === true).length;
}

const DB = '#core/api/db/index.ts';
const PING = `import { pingDatabase } from '${DB}';\nexport const p = pingDatabase;\n`;
const CLOSE = `import { closeDatabase } from '${DB}';\nexport const c = closeDatabase;\n`;

interface Fixture {
  readonly name: string;
  readonly file: string;
  readonly code: string;
}

// Outside the two places: an import of either of the two names fails, also via an alias, a re-export or both at once.
const WEIGERT: Fixture[] = [
  { name: 'pingDatabase in de app (src/api/x.ts)', file: 'src/api/x.ts', code: PING },
  { name: 'closeDatabase in de app (src/api/x.ts)', file: 'src/api/x.ts', code: CLOSE },
  { name: 'closeDatabase in src/api/server.ts', file: 'src/api/server.ts', code: CLOSE },
  { name: 'pingDatabase in src/core/api/http/x.ts', file: 'src/core/api/http/x.ts', code: PING },
  {
    name: 'pingDatabase via een relatief pad in core',
    file: 'src/core/api/http/x.ts',
    code: "import { pingDatabase } from '../db/index.ts';\nexport const p = pingDatabase;\n",
  },
  { name: 'pingDatabase in src/core/api/server/compose.ts', file: 'src/core/api/server/compose.ts', code: PING },
  {
    name: 'beide namen in één import',
    file: 'src/api/x.ts',
    code: `import { closeDatabase, pingDatabase } from '${DB}';\nexport const x = [closeDatabase, pingDatabase];\n`,
  },
  {
    name: 'pingDatabase onder een andere naam',
    file: 'src/api/x.ts',
    code: `import { pingDatabase as ping } from '${DB}';\nexport const p = ping;\n`,
  },
  {
    name: 're-export van closeDatabase',
    file: 'src/api/x.ts',
    code: `export { closeDatabase } from '${DB}';\n`,
  },
  {
    name: 'pingDatabase in src/core/api/auth (naast db, niet erin)',
    file: 'src/core/api/auth/x.ts',
    code: PING,
  },
];

// The allowed places: src/core/api/server.ts and everything under src/core/api/db/.
const TOEGESTAAN: Fixture[] = [
  {
    name: 'beide namen in src/core/api/server.ts',
    file: 'src/core/api/server.ts',
    code: `import { closeDatabase, pingDatabase } from '${DB}';\nexport const x = [closeDatabase, pingDatabase];\n`,
  },
  {
    name: 'pingDatabase in src/core/api/db/x.ts',
    file: 'src/core/api/db/x.ts',
    code: "import { pingDatabase } from './index.ts';\nexport const p = pingDatabase;\n",
  },
  {
    name: 'closeDatabase in een submap van src/core/api/db',
    file: 'src/core/api/db/sub/y.ts',
    code: "import { closeDatabase } from '../index.ts';\nexport const c = closeDatabase;\n",
  },
];

// Control that the rule looks at the names and not at the whole module: the rest of db/index.ts stays freely
// importable.
const VRIJ: Fixture[] = [
  {
    name: 'withUser uit dezelfde module in de app',
    file: 'src/api/x.ts',
    code: `import { withUser } from '${DB}';\nexport const w = withUser;\n`,
  },
  {
    name: 'createAuditFn en readIntegrationSwitch uit dezelfde module in core',
    file: 'src/core/api/http/x.ts',
    code: `import { createAuditFn, readIntegrationSwitch } from '${DB}';\nexport const a = [createAuditFn, readIntegrationSwitch];\n`,
  },
  // For ESLint a namespace import counts as an import of every name: the rule may only apply to the database module.
  {
    name: 'een namespace-import uit een andere module',
    file: 'src/api/x.ts',
    code: "import * as path from 'node:path';\nexport const p = path.sep;\n",
  },
  {
    name: 'een namespace-import uit een andere core-module',
    file: 'src/core/api/http/x.ts',
    code: "import * as limits from '#core/shared/limits.ts';\nexport const l = limits;\n",
  },
];

// The detour via a namespace import of the database module itself does fall under the rule.
test('create-server/AC-11: een namespace-import van de databasemodule faalt', async () => {
  const code = `import * as db from '${DB}';\nexport const p = db.pingDatabase;\n`;
  expect(await restrictedImports('src/api/x.ts', code)).toBeGreaterThan(0);
});

test.each(WEIGERT)('create-server/AC-11: een import van $name faalt', async ({ file, code }) => {
  expect(await restrictedImports(file, code)).toBeGreaterThan(0);
});

test.each(TOEGESTAAN)('create-server/AC-11: toegestaan: $name', async ({ file, code }) => {
  expect(await restrictedImports(file, code)).toBe(0);
});

test.each(VRIJ)('create-server/AC-11: de regel is naamgebonden: $name geeft geen melding', async ({ file, code }) => {
  expect(await restrictedImports(file, code)).toBe(0);
});
