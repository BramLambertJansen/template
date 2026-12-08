import type { z } from 'zod';
import { runCall } from './client.ts';
import { resolveConfig } from './config.ts';
import type { OutboundClient, OutboundConfig, OutboundRequest, OutboundResult } from './types.ts';

// Makes an outbound client (spec uitgaande-client). Only inside src/core/api (depcruise
// uitgaande-client-alleen-in-core): the app makes its clients through the registry, integrations.client (spec
// koppelingsregister), so that name and hosts have one source and the switch always applies.

// Checks the configuration at startup (OutboundConfigError) and returns the client.
export function createOutboundClient(config: OutboundConfig): OutboundClient {
  const target = resolveConfig(config);
  return {
    call: async <S extends z.ZodType, const E extends number = never>(
      request: OutboundRequest<S, E>,
    ): Promise<OutboundResult<S, E>> => runCall(target, request),
  };
}
