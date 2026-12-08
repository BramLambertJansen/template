// Error logging without personal data (framework §6): an unexpected error can carry SQL, parameters or email addresses
// (e.g. a Postgres error with `detail`). So we never log the error object, only a fixed allowlist: requestId, route,
// errorClass, code and label. The function never throws: logging may not break the request.

interface ErrorLogContext {
  readonly label?: string;
  readonly requestId?: string;
  readonly route?: string;
}
type LogWriter = (message: string, entry: Readonly<Record<string, string>>) => void;

// SQLSTATE (5 characters) or a registry code of AppError; free text or driver codes (ECONNRESET) are dropped.
const SQLSTATE = /^[0-9A-Z]{5}$/;
const APP_CODE = /^[A-Z][A-Z0-9_]*$/;

function readCode(error: unknown): string | undefined {
  try {
    if (!(error instanceof Error)) return undefined;
    const code: unknown = Reflect.get(error, 'code');
    if (typeof code !== 'string') return undefined;
    const isAppCode = error.name === 'AppError' && APP_CODE.test(code);
    return SQLSTATE.test(code) || isAppCode ? code : undefined;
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
  const code = readCode(error);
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
