import type { MiddlewareHandler } from 'hono';
import { routePath } from 'hono/route';
import { writeBestEffort } from '../http/safe-error-log.ts';

// One line per request (framework §6). Only these fields: no body, no query, no headers, no PII.
export interface RequestLogEntry {
  readonly time: string;
  readonly requestId: string;
  readonly method: string;
  // The route pattern (`/api/notes/:id`), never the real path: that can contain values.
  readonly route: string;
  readonly status: number;
  readonly durationMs: number;
  // Time inside withUser (taking the connection up to and including commit); null if the request did not touch the
  // database.
  readonly dbMs: number | null;
  readonly userId: string | null;
}

export type RequestLog = (entry: RequestLogEntry) => void;

// Default writer for the Node entry: JSON on stdout, which every container host picks up.
export const writeJsonLine: RequestLog = (entry) => {
  writeBestEffort(console.log.bind(console), JSON.stringify(entry));
};

// What routeHandler fills in during the request; the middleware reads it afterwards.
export interface RequestFacts {
  userId: string | null;
  dbMs: number | null;
}

declare module 'hono' {
  interface ContextVariableMap {
    // undefined without a request log (createApp without log).
    requestFacts: RequestFacts | undefined;
  }
}

const elapsed = (started: number) => Math.round(performance.now() - started);

// Measures the time of one piece of database work and adds it to the request (also if the work fails).
export async function timeDatabase<T>(facts: RequestFacts | undefined, work: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await work();
  } finally {
    if (facts !== undefined) facts.dbMs = (facts.dbMs ?? 0) + elapsed(started);
  }
}

// Right after requestId: the line is also written for requests that CSRF, bodyLimit or onError reject.
export function requestLog(log: RequestLog): MiddlewareHandler {
  return async (c, next) => {
    const started = performance.now();
    const facts: RequestFacts = { userId: null, dbMs: null };
    c.set('requestFacts', facts);
    await next();
    writeBestEffort(log, {
      time: new Date().toISOString(),
      requestId: c.get('requestId'),
      method: c.req.method,
      route: routePath(c, -1),
      status: c.res.status,
      durationMs: elapsed(started),
      dbMs: facts.dbMs,
      userId: facts.userId,
    });
  };
}
