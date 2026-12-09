// Outbound client for integrations with a partner (ADR 0077, spec uitgaande-client). Network traffic to an external
// service goes only through here (R-CODE-12). The app makes one client per integration through the registry
// (src/core/api/integrations, spec koppelingsregister); createOutboundClient itself is in create.ts, only for core.

export { OutboundConfigError, OutboundForbiddenError, OutboundUsageError } from './errors.ts';
export { guardWithUser } from './marker.ts';
export type {
  OutboundClient,
  OutboundConfig,
  OutboundLog,
  OutboundLogEntry,
  OutboundMethod,
  OutboundRequest,
  OutboundResult,
} from './types.ts';
