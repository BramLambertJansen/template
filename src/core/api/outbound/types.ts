import type { z } from 'zod';
import type { Env } from '../env.ts';

// Public types of the outbound client (spec uitgaande-client); index.ts exports them.

export type OutboundMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type UpstreamCode = 'UPSTREAM_INVALID' | 'UPSTREAM_UNAVAILABLE' | 'UPSTREAM_TIMEOUT';

// One line per attempt; only these fields: never headers, body, query or secrets.
export interface OutboundLogEntry {
  readonly time: string;
  readonly requestId: string;
  readonly outbound: string;
  readonly method: OutboundMethod;
  // The template (`/items/:id`), never the real path.
  readonly path: string;
  // null without a response (network error or timeout before the headers).
  readonly status: number | null;
  readonly durationMs: number;
  // 0 for DISABLED: the switch is off, no attempt was made (spec koppelingsregister).
  readonly attempt: number;
  readonly outcome: 'OK' | 'EXPECTED' | 'DISABLED' | UpstreamCode;
  // Another attempt follows.
  readonly retry: boolean;
}

export type OutboundLog = (entry: OutboundLogEntry) => void;

export interface OutboundConfig {
  readonly name: string;
  readonly baseUrl: string;
  readonly hosts: readonly string[];
  readonly appEnv: Env['appEnv'];
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly budgetMs?: number;
  readonly maxAttempts?: number;
  readonly maxResponseBytes?: number;
  readonly log?: OutboundLog;
}

export interface OutboundRequest<S extends z.ZodType, E extends number> {
  readonly requestId: string;
  readonly method: OutboundMethod;
  readonly path: string;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly query?: Readonly<Record<string, string | number | boolean>>;
  readonly body?: unknown;
  readonly schema: S;
  readonly idempotencyKey?: string;
  readonly expect?: readonly E[];
}

export type OutboundResult<S extends z.ZodType, E extends number> =
  | { readonly ok: true; readonly status: number; readonly data: z.output<S> }
  | { readonly ok: false; readonly status: E };

export interface OutboundClient {
  readonly call: <S extends z.ZodType, const E extends number = never>(
    request: OutboundRequest<S, E>,
  ) => Promise<OutboundResult<S, E>>;
}
