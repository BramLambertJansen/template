// Set the switch per integration without a screen (spec koppelingsregister, OV-7), for whoever has
// MIGRATOR_DATABASE_URL. On a database that is not local or test only a person in their own terminal, who types the host
// name (spec production-database-guard). app.set_integration_enabled writes the audit row (db_role app_migrator, no actor).
// Usage: pnpm integration:switch --name <naam> --on|--off
import { parseArgs } from 'node:util';
import pg from 'pg';
import { guardDatabase } from './db/database-guard.mjs';

/**
 * Sets the switch of a registered integration. A name outside the registry stops before any query.
 * @param {{ query: (sql: string, values: unknown[]) => Promise<unknown> }} pool
 * @param {{ has: (name: string) => boolean }} integrations
 * @param {{ name: string, enabled: boolean }} change
 */
export async function switchIntegration(pool, integrations, { name, enabled }) {
  if (!integrations.has(name)) throw new Error(`Integration ${name} is not in the registry (src/api/integrations)`);
  await pool.query('select app.set_integration_enabled($1, $2)', [name, enabled]);
}

/** @param {string} name */
function required(name) {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is missing`);
  return value;
}

async function main() {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      on: { type: 'boolean', default: false },
      off: { type: 'boolean', default: false },
    },
  });
  const name = values.name?.trim() ?? '';
  if (name === '' || values.on === values.off) {
    console.error('Usage: pnpm integration:switch --name <naam> --on|--off');
    process.exit(2);
  }
  await guardDatabase({
    script: 'integration:switch',
    urls: { MIGRATOR_DATABASE_URL: process.env['MIGRATOR_DATABASE_URL'] },
    allow: 'local-and-test',
    person: true,
  });
  const { integrations } = await import('../src/api/integrations/index.ts');
  if (!integrations.has(name)) {
    console.error(`✗ Integration ${name} is not in the registry (src/api/integrations); nothing changed.`);
    process.exit(1);
  }
  const migrator = new pg.Pool({ connectionString: required('MIGRATOR_DATABASE_URL'), max: 1 });
  try {
    await switchIntegration(migrator, integrations, { name, enabled: values.on });
    console.info(`✓ ${name}: ${values.on ? 'on' : 'off'}`);
  } finally {
    await migrator.end();
  }
}

if (import.meta.main) await main();
