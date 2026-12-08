// Readiness (roadmap part 7, framework §3): GET /api/ready says whether the API reaches the database, for the load
// balancer or container host. Liveness stays GET /api/health (no dependencies). The response is kept briefly and at
// most one check runs at a time, so a public route cannot load the database.

export interface ReadinessOptions {
  // After this time a check counts as failed; the check itself may keep running, but no second one starts. So the check
  // must be bounded itself (pingDatabase is: connect and query 900 ms each), otherwise readiness stays false.
  readonly timeoutMs: number;
  // For this long the previous outcome holds.
  readonly cacheMs: number;
  // Monotonic clock, so a clock correction (NTP) does not extend the keep time.
  readonly now?: () => number;
}

export type Readiness = () => Promise<boolean>;

function checkOutcome(check: () => Promise<void>): Promise<boolean> {
  try {
    return check().then(
      () => true,
      () => false,
    );
  } catch {
    return Promise.resolve(false);
  }
}

function within(check: Promise<boolean>, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      resolve(false);
    }, timeoutMs);
  });
  return Promise.race([check, timedOut]).finally(() => {
    clearTimeout(timer);
  });
}

export function createReadiness(check: () => Promise<void>, options: ReadinessOptions): Readiness {
  const now = options.now ?? (() => performance.now());
  let last: { readonly ok: boolean; readonly at: number } | undefined;
  let running: Promise<boolean> | undefined;
  let checking = false;

  async function run(): Promise<boolean> {
    checking = true;
    const outcome = checkOutcome(check);
    void outcome.finally(() => {
      checking = false;
    });
    const ok = await within(outcome, options.timeoutMs);
    last = { ok, at: now() };
    return ok;
  }

  return async () => {
    if (last !== undefined && now() - last.at < options.cacheMs) return last.ok;
    // A previous check still hangs (after the timeout): do not open another connection.
    if (running === undefined && checking) return false;
    running ??= run().finally(() => {
      running = undefined;
    });
    return running;
  };
}
