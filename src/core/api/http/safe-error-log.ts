// Error logging without personal data (framework §6): an unexpected error can carry SQL, parameters or email addresses
// (e.g. a Postgres error with `detail`). So we never log the error object, only a fixed allowlist: requestId, route,
// errorClass, code and label. The function never throws: logging may not break the request.

interface ErrorLogContext {
  readonly label?: string;
  readonly requestId?: string;
  readonly route?: string;
}
type LogWriter = (message: string, entry: Readonly<Record<string, string>>) => void;

// SQLSTATE or a registry code of AppError; free text or driver codes (ECONNRESET) are dropped. A SQLSTATE is 5 digits
// or capitals with at least one digit: without that a driver code such as EPIPE looks like one.
const SQLSTATE = /^(?=[A-Z]*[0-9])[0-9A-Z]{5}$/;
const APP_CODE = /^[A-Z][A-Z0-9_]*$/;
// Also bounds a cause that refers to itself.
const MAX_CAUSE_DEPTH = 3;

// The first SQLSTATE in the error or its causes, with the error that carries it: Drizzle wraps the pg error in `cause`.
// Nothing else of the chain is read.
export function findSqlState(error: unknown): { readonly code: string; readonly carrier: Error } | undefined {
  try {
    let current = error;
    for (let depth = 0; depth <= MAX_CAUSE_DEPTH && current instanceof Error; depth += 1) {
      const code: unknown = Reflect.get(current, 'code');
      if (typeof code === 'string' && SQLSTATE.test(code)) return { code, carrier: current };
      current = current.cause;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function readAppCode(error: unknown): string | undefined {
  try {
    if (!(error instanceof Error) || error.name !== 'AppError') return undefined;
    const code: unknown = Reflect.get(error, 'code');
    return typeof code === 'string' && APP_CODE.test(code) ? code : undefined;
  } catch {
    return undefined;
  }
}

export function readErrorClass(error: unknown): string {
  try {
    if (!(error instanceof Error)) return 'NonError';
    const name: unknown = error.constructor.name;
    return typeof name === 'string' && /^\w{1,64}$/.test(name) ? name : 'Error';
  } catch {
    return 'NonError';
  }
}

function buildEntry(context: ErrorLogContext, error: unknown): Record<string, string> {
  const entry: Record<string, string> = {};
  if (context.requestId !== undefined) entry['requestId'] = context.requestId;
  if (context.route !== undefined) entry['route'] = context.route;
  entry['errorClass'] = readErrorClass(error);
  const code = readAppCode(error) ?? findSqlState(error)?.code;
  if (code !== undefined) entry['code'] = code;
  if (context.label !== undefined) entry['label'] = context.label;
  return entry;
}

// A callback with return type void can still return a promise in JavaScript. Do not wait for it.
export function writeBestEffort<Args extends unknown[]>(write: (...args: Args) => unknown, ...args: Args): void {
  try {
    const result = write(...args);
    if (result !== undefined) void Promise.resolve(result).catch(() => undefined);
  } catch {
    // A log may not make the work it describes fail.
  }
}

export function logUnexpectedError(context: ErrorLogContext, error: unknown, write: LogWriter = console.error): void {
  try {
    writeBestEffort(write, 'unexpected error', buildEntry(context, error));
  } catch {
    // Logging may never cause a new error.
  }
}
