// Registry and switch per integration (spec koppelingsregister, ADR 0077): the app registers each integration once
// (src/api/integrations/index.ts) and makes its client through integrations.client; a route reads the state with
// readSwitch in withUser and passes that reading to call. Off = UPSTREAM_UNAVAILABLE without a network call.

export { IntegrationConfigError } from './errors.ts';
export { readSwitch } from './reading.ts';
export { integrationTraitCatalog, registerIntegrations } from './register.ts';
export type {
  Adapter,
  AdapterCall,
  IntegrationClient,
  IntegrationClientConfig,
  IntegrationDef,
  IntegrationRequest,
  Integrations,
  IntegrationTraitInfo,
  IntegrationTraits,
  SwitchReading,
} from './types.ts';
