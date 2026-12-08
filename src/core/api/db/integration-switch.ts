import { sql } from 'drizzle-orm';
import type { Tx } from './types.ts';

// The switch of an integration (spec koppelingsregister, OV-1): app.integration_enabled in the transaction of withUser.
// No row = false (OV-2). Own file so the registry does not load the pool; index.ts passes it on. Only
// readSwitch (src/core/api/integrations) turns it into a valid reading.
export async function readIntegrationSwitch(tx: Tx, name: string): Promise<boolean> {
  const { rows } = await tx.execute<{ enabled: boolean }>(sql`select app.integration_enabled(${name}) as enabled`);
  return rows[0]?.enabled === true;
}
