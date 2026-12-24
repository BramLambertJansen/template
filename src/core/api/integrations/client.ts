import type { z } from 'zod';
import { AppError } from '../errors.ts';
import { createOutboundClient } from '../outbound/create.ts';
import { OutboundForbiddenError, OutboundUsageError } from '../outbound/errors.ts';
import { safeLog, writeOutboundLine } from '../outbound/log.ts';
import { outboundForbidden } from '../outbound/marker.ts';
import { checkTemplate } from '../outbound/url.ts';
import type { OutboundMethod, OutboundResult } from '../outbound/types.ts';
import { assertReading } from './reading.ts';
import type {
  IntegrationClient,
  IntegrationClientConfig,
  IntegrationDef,
  IntegrationRequest,
  SwitchReading,
} from './types.ts';

// Spec koppelingsregister, Direction: what an integration without `write` may send. onlyReads counts only for POST
// and only when it is exactly true.
function onlyReading(method: OutboundMethod, onlyReads: unknown): boolean {
  return method === 'GET' || method === 'HEAD' || (method === 'POST' && onlyReads === true);
}

// The client of one integration (spec koppelingsregister, Order in IntegrationClient.call), each time without a call:
// 1) under the marker OutboundForbiddenError; 2) a reading that is not valid OutboundUsageError; 3) a request that
// traits.direction does not allow OutboundUsageError, no log line; 4) state off first the path template like the
// ordinary client (OutboundUsageError, no log line), then UPSTREAM_UNAVAILABLE with one log line DISABLED; so a query
// or secret in the path never ends up in the log. Then the ordinary outbound client, without onlyReads.
export function createIntegrationClient(def: IntegrationDef, config: IntegrationClientConfig): IntegrationClient {
  const outbound = createOutboundClient({ ...config, name: def.name, hosts: def.hosts });
  const log = config.log ?? writeOutboundLine;
  const writes = def.traits.direction.includes('write');
  return {
    name: def.name,
    call: async <S extends z.ZodType, const E extends number = never, const P extends string = string>(
      reading: SwitchReading,
      request: IntegrationRequest<S, E, P>,
    ): Promise<OutboundResult<S, E>> => {
      if (outboundForbidden()) {
        throw new OutboundForbiddenError('client.call: no partner call inside withUser or afterCommit (R-CODE-12)');
      }
      assertReading(reading, def.name);
      const { onlyReads, ...sent } = request;
      if (!writes && !onlyReading(sent.method, onlyReads)) {
        throw new OutboundUsageError(
          `client.call: the direction of integration '${def.name}' has no write: only GET, HEAD, or with onlyReads a POST that changes nothing there`,
        );
      }
      if (!reading.enabled) {
        checkTemplate(sent.path);
        safeLog(log, {
          time: new Date().toISOString(),
          requestId: sent.requestId,
          outbound: def.name,
          method: sent.method,
          path: sent.path,
          status: null,
          durationMs: 0,
          attempt: 0,
          outcome: 'DISABLED',
          retry: false,
        });
        throw new AppError('UPSTREAM_UNAVAILABLE', { cause: undefined });
      }
      return outbound.call(sent);
    },
  };
}
