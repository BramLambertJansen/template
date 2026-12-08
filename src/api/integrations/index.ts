import { registerIntegrations } from '#core/api/integrations/index.ts';

// The registry of the app (spec koppelingsregister): each integration once, with name, hosts and properties. Without
// side effects (no env, no network): server.ts, buildApp and `pnpm integration:switch` import it. Template: empty.
export const integrations = registerIntegrations([]);
