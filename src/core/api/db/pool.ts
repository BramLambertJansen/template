import pg from 'pg';
import { logUnexpectedError } from '../http/safe-error-log.ts';

// Small pool per process (framework §2): API and database are in the same region, a request holds a connection
// for only one transaction.
const POOL_SIZE = 5;
const IDLE_TIMEOUT_MS = 10_000;
// Waiting for a connection (new or from the full pool) takes at most 10 s; after that the request fails
// (INTERNAL_ERROR) instead of hanging until the OS TCP timeout (minutes) when the database is unreachable.
const CONNECT_TIMEOUT_MS = 10_000;
// TCP keepalive after 10 s of silence: without this value pg uses the OS default (Linux: only after 2 hours).
const KEEPALIVE_DELAY_MS = 10_000;

// An idle connection that drops (restart or failover of the database or the pooler) is reported by pg-pool as 'error'
// on the pool; without a listener that stops the whole process. The pool discards the connection itself; the next
// request connects again.
function ignoreIdleErrors(pool: pg.Pool): pg.Pool {
  pool.on('error', (error) => {
    logUnexpectedError({ label: 'database: idle verbinding verbroken' }, error, console.warn);
  });
  return pool;
}

export interface PoolOptions {
  // Recognisable in pg_stat_activity; default 'api'.
  readonly applicationName?: string;
  // Default POOL_SIZE; the pool of withJob is smaller (src/core/api/db/index.ts).
  readonly max?: number;
}

export function createPool(connectionString: string, options: PoolOptions = {}): pg.Pool {
  return ignoreIdleErrors(
    new pg.Pool({
      connectionString,
      max: options.max ?? POOL_SIZE,
      idleTimeoutMillis: IDLE_TIMEOUT_MS,
      connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
      // A dead connection (half-open TCP) is detected instead of leaving a request hanging.
      keepAlive: true,
      keepAliveInitialDelayMillis: KEEPALIVE_DELAY_MS,
      application_name: options.applicationName ?? 'api',
    }),
  );
}

// Readiness (framework §3, ADR 0049): can the API reach the database? An own connection (max 1), separate from the
// pool of withUser(): a full pool under load does not make the instance "not ready", and a hanging ping does not hold
// a slot of a request. Connecting and the query are each bounded by timeoutMs; after an error the connection is
// discarded, so a half-open connection never stays hanging. Runs as api_user without withUser(); `select 1` touches no
// table.
export interface Ping {
  readonly ping: () => Promise<void>;
  readonly end: () => Promise<void>;
}

export function createPing(connectionString: string, timeoutMs: number): Ping {
  const pool = new pg.Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: timeoutMs,
    query_timeout: timeoutMs,
    idleTimeoutMillis: IDLE_TIMEOUT_MS,
    keepAlive: true,
    keepAliveInitialDelayMillis: KEEPALIVE_DELAY_MS,
    // Recognisable in pg_stat_activity (and in the integration test).
    application_name: 'readiness',
  });
  ignoreIdleErrors(pool);
  return {
    ping: async () => {
      const client = await pool.connect();
      try {
        await client.query('select 1');
        client.release();
      } catch (error) {
        client.release(true);
        throw error;
      }
    },
    end: async () => {
      await pool.end();
    },
  };
}
