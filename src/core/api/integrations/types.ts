import type { z } from 'zod';
import type { OutboundConfig, OutboundRequest, OutboundResult } from '../outbound/types.ts';

// Public types of the integration registry (spec koppelingsregister, ADR 0077 point 1 and 2); index.ts exports them.

export interface IntegrationTraits {
  readonly auth: 'none' | 'app-key' | 'app-oauth2' | 'on-behalf-of-user';
  readonly direction: readonly ('read' | 'write' | 'callback')[];
  readonly cadence: readonly ('on-demand' | 'periodic' | 'push')[];
  readonly sensitivity: 'normal' | 'personal-data' | 'money';
  readonly cost: 'free' | 'per-app' | 'per-user' | 'paid';
  readonly source: 'partner' | 'app' | 'shared';
}

// One integration: name and hosts live only here (one source), the client gets them from the registry.
export interface IntegrationDef {
  readonly name: string;
  readonly hosts: readonly string[];
  readonly traits: IntegrationTraits;
}

// What the app chooses itself per client; name and hosts come from the registry.
export type IntegrationClientConfig = Omit<OutboundConfig, 'name' | 'hosts'>;

// A reading of the switch, made by readSwitch inside withUser. Only a reading that core made is valid.
export interface SwitchReading {
  readonly name: string;
  readonly enabled: boolean;
  // performance.now() at the time of reading; a reading is valid for INTEGRATION_SWITCH_MAX_AGE_MS.
  readonly readAt: number;
}

// Only a literal or a union of literals: never for a member with an open part (string, `/items/${string}`), because
// a record with such a key has an index signature and so no required property.
type LiteralPath<P extends string> = P extends unknown
  ? Partial<Record<P, unknown>> extends Record<P, unknown>
    ? never
    : P
  : never;

// The request of one call (spec koppelingsregister, Path and Direction). The way out for a built path is unsafeCast.
export type IntegrationRequest<S extends z.ZodType, E extends number, P extends string> = Omit<
  OutboundRequest<S, E>,
  'path'
> & {
  readonly path: P & LiteralPath<P>;
  // A POST that only reads (a search); allows it for an integration without direction write.
  readonly onlyReads?: true;
};

export interface IntegrationClient {
  readonly name: string;
  readonly call: <S extends z.ZodType, const E extends number = never, const P extends string = string>(
    reading: SwitchReading,
    request: IntegrationRequest<S, E, P>,
  ) => Promise<OutboundResult<S, E>>;
}

// One trait from the catalogue (spec koppeling-agentlaag): derived from TRAITS in register.ts, the only list.
export interface IntegrationTraitInfo {
  // In the order of TRAITS.
  readonly trait: keyof IntegrationTraits;
  readonly list: boolean;
  // In the order of known; built says whether the value has a building block.
  readonly values: readonly { readonly value: string; readonly built: boolean }[];
}

export interface Integrations {
  // The registered names, in the order of the registry (for the script and later the admin screens, M7).
  readonly names: readonly string[];
  // The registered integrations in registry order, deeply frozen copies (for the facts section integrations).
  readonly defs: readonly IntegrationDef[];
  readonly has: (name: string) => boolean;
  // Throws IntegrationConfigError for an unknown name or an appEnv that does not fit APP_ENV of the process (spec
  // koppelingsregister, Environment), OutboundConfigError for a configuration that is not right.
  readonly client: (name: string, config: IntegrationClientConfig) => IntegrationClient;
}

// What an adapter gets per call (spec koppelingsvorm): the reading from readSwitch and the requestId of the route.
export interface AdapterCall {
  readonly reading: SwitchReading;
  readonly requestId: string;
}

// The fixed shape of adapter.ts: the client comes from the composition root, the port is created per call.
export type Adapter<Port> = (client: IntegrationClient) => (call: AdapterCall) => Port;
