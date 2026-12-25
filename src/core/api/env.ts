import { z } from 'zod';
import { senderAddress } from './mail/sender.ts';

// The only place with process.env (framework §4). The schema runs at startup: `env()` fails with all errors at once.
// An app extends it with `readEnv(eigenSchema)` or `readEnv((ctx) => …)` with `secret(ctx)` from src/api/env.ts
// (ADR 0040, 0077).

const DEFAULT_API_PORT = 8787;
// Locally reachable only from this machine; a container image sets API_HOST=0.0.0.0 explicitly.
const DEFAULT_API_HOST = '127.0.0.1';
// One deadline for the whole stop (drain, runner and pools together, src/core/api/http/serve.ts); well within the usual
// 30 s a container host gives after SIGTERM.
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;
const MAX_SHUTDOWN_TIMEOUT_MS = 120_000;
const MIN_SECRET_BYTES = 32;

// Demo values from .env.example, db/init and compose: refused outside local/test (framework §6, Secrets).
// Deliberately a list here, not read from .env.example: an agent can change that file.
export const DEMO_SECRET_PARTS: readonly string[] = ['demo', 'change-per-environment', 'changeme', 'change-me'];
export const DEMO_DB_PASSWORDS: readonly string[] = [
  'postgres',
  'app_migrator',
  'api_user',
  'auth_service',
  'app_jobs',
  'password',
];

export function parsePort(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Invalid port: ${value}`);
  }
  return port;
}

const url = z.string().refine((value) => URL.canParse(value), 'not a valid URL');
const origin = url.refine(
  (value) => new URL(value).origin === value,
  'only scheme, host and port, without a trailing slash',
);
// An empty value in a .env file counts as unset, just like for API_PORT.
const unsetIfEmpty = (value: unknown): unknown => (value === '' ? undefined : value);
// URL.canParse first: zod runs this refine even when `url` already failed (empty value), and new URL would then throw
// instead of giving a message for the variable.
const databaseUrl = url.refine(
  (value) => URL.canParse(value) && /^postgres(ql)?:$/.test(new URL(value).protocol),
  'not a postgres URL',
);

// Entries as Better Auth splits them: on commas, then on the first colon. Without a colon there is no secret.
function splitRotationSecrets(value: string): { version: string; secret: string | undefined }[] {
  return value.split(',').map((part) => {
    const entry = part.trim();
    const colon = entry.indexOf(':');
    if (colon === -1) return { version: entry, secret: undefined };
    return { version: entry.slice(0, colon), secret: entry.slice(colon + 1).trim() };
  });
}

// Stricter than the library, which keeps only the leading digits (`1x` and `01` are 1).
const isVersion = (value: string): boolean => /^\d+$/.test(value) && String(Number(value)) === value;

// A message holds the position, never the value or version: in a wrong shape that text can be the secret.
function checkRotationShape(value: string, ctx: z.RefinementCtx): void {
  const used = new Set<string>();
  splitRotationSecrets(value).forEach(({ version, secret }, index) => {
    const issue = (rule: string): void => {
      ctx.addIssue({ code: 'custom', message: `entry ${String(index + 1)}: ${rule}` });
    };
    if (secret === undefined) {
      issue('not in the form <version>:<secret>');
      return;
    }
    if (!isVersion(version)) issue('version is not a whole number without leading zeros');
    else if (used.has(version)) issue('version already used by an earlier entry');
    else used.add(version);
    if (secret === '') issue('secret is empty');
  });
}

const baseSchema = z.object({
  // Only read for the APP_ENV rule below; the Dockerfile sets it to production.
  NODE_ENV: z.string().optional(),
  APP_ENV: z.enum(['local', 'test', 'staging', 'production']),
  APP_ORIGIN: origin,
  API_HOST: z.preprocess(unsetIfEmpty, z.union([z.ipv4(), z.ipv6(), z.hostname()]).default(DEFAULT_API_HOST)),
  API_PORT: z
    .string()
    .optional()
    .transform((value, ctx) => {
      try {
        return parsePort(value, DEFAULT_API_PORT);
      } catch {
        ctx.addIssue({ code: 'custom', message: `invalid port: ${String(value)}` });
        return z.NEVER;
      }
    }),
  SHUTDOWN_TIMEOUT_MS: z.preprocess(
    unsetIfEmpty,
    z.coerce.number().int().min(1).max(MAX_SHUTDOWN_TIMEOUT_MS).default(DEFAULT_SHUTDOWN_TIMEOUT_MS),
  ),
  DATABASE_URL: databaseUrl,
  AUTH_DATABASE_URL: databaseUrl,
  // The role app_jobs for background jobs (ADR 0050 point 5): mandatory, without it the server does not start
  // (spec achtergrondtaken, OV-B1).
  JOBS_DATABASE_URL: databaseUrl,
  AUTH_BASE_URL: origin,
  AUTH_SECRET: z.string().min(1),
  // Rotation secrets (spec geheimen-in-env). Better Auth reads the variable itself, so Env has no field; the shape
  // rules sit here so that they also report when another variable is missing.
  BETTER_AUTH_SECRETS: z.preprocess(unsetIfEmpty, z.string().superRefine(checkRotationShape).optional()),
  SMTP_URL: url,
  // Sender of every mail; its rule is below, the default is in senderAddress (mail/sender.ts).
  MAIL_FROM: z.preprocess(unsetIfEmpty, z.string().optional()),
  // Directory with the build of the SPA (dist/web); set = the server serves the SPA next to /api on one origin
  // (ADR 0049). Empty locally: then Vite serves the SPA.
  WEB_DIR: z.preprocess(unsetIfEmpty, z.string().min(1).optional()),
  // Header with the client IP that the host sets and the client cannot forge (framework §6, Verharding); for the rate
  // limit. The host must set it to exactly one address: with two or more, no address counts and all users share one
  // login limit.
  CLIENT_IP_HEADER: z
    .string()
    .regex(/^[a-z0-9-]+$/, 'lowercase letters, digits and hyphens')
    .optional(),
  // The commit the image was built from (spec release-versie): the Dockerfile sets it from a build arg, GET /api/health
  // shows it. Empty locally and in tests.
  BUILD_SHA: z.preprocess(
    unsetIfEmpty,
    z
      .string()
      .regex(/^[0-9a-f]{7,40}$/, '7 to 40 lowercase hexadecimal characters')
      .optional(),
  ),
});

type RawEnv = z.infer<typeof baseSchema>;
type Issue = (path: keyof RawEnv, message: string) => void;

type AppEnvName = RawEnv['APP_ENV'];

export interface SecretRules {
  readonly minBytes: number;
  readonly livePattern?: RegExp | undefined;
  readonly testPattern?: RegExp | undefined;
}

// One rule set for every secret (spec geheimen-in-env, ADR 0077): messages name the rule, never the value or pattern.
export function secretIssues(value: string, appEnv: AppEnvName, rules: SecretRules): string[] {
  const issues: string[] = [];
  const strict = appEnv === 'staging' || appEnv === 'production';
  if (strict && Buffer.byteLength(value) < rules.minBytes) issues.push(`shorter than ${String(rules.minBytes)} bytes`);
  const lower = value.toLowerCase();
  if (strict && DEMO_SECRET_PARTS.some((part) => lower.includes(part))) issues.push('contains a demo value');
  if (appEnv !== 'production' && rules.livePattern?.test(value) === true) issues.push('live key outside production');
  if (appEnv === 'production' && rules.testPattern?.test(value) === true) issues.push('test key in production');
  return issues;
}

// Only entry 1 signs and encrypts: a weak later entry must stay, or what it encrypted is lost.
function checkSigningSecret(raw: RawEnv, issue: Issue): void {
  const signing = splitRotationSecrets(raw.BETTER_AUTH_SECRETS ?? '')[0]?.secret;
  if (signing !== undefined && signing !== '') {
    for (const message of secretIssues(signing, raw.APP_ENV, { minBytes: MIN_SECRET_BYTES })) {
      issue('BETTER_AUTH_SECRETS', `entry 1: ${message}`);
    }
  }
}

function checkSecrets(raw: RawEnv, issue: Issue): void {
  for (const message of secretIssues(raw.AUTH_SECRET, raw.APP_ENV, { minBytes: MIN_SECRET_BYTES })) {
    issue('AUTH_SECRET', message);
  }
  checkSigningSecret(raw, issue);
  for (const key of ['DATABASE_URL', 'AUTH_DATABASE_URL', 'JOBS_DATABASE_URL'] as const) {
    // An invalid URL already has a message from the field itself; zod runs this check anyway.
    if (!URL.canParse(raw[key])) continue;
    const parsed = new URL(raw[key]);
    const password = decodeURIComponent(parsed.password);
    if (password === '' || password === decodeURIComponent(parsed.username) || DEMO_DB_PASSWORDS.includes(password)) {
      issue(key, 'empty or demo password');
    }
  }
  for (const key of ['APP_ORIGIN', 'AUTH_BASE_URL'] as const) {
    if (URL.canParse(raw[key]) && new URL(raw[key]).protocol !== 'https:') issue(key, 'must be https');
  }
  if (raw.AUTH_BASE_URL !== raw.APP_ORIGIN) issue('AUTH_BASE_URL', 'must equal APP_ORIGIN');
  if (raw.CLIENT_IP_HEADER === undefined)
    issue('CLIENT_IP_HEADER', 'mandatory: otherwise the rate limit does not work');
}

// nodemailer puts the query of the URL over our own options (?requireTLS=false, ?service=), so no query at all.
function checkSmtpUrl(value: string, issue: Issue): void {
  // An invalid URL already has a message from the field itself.
  if (!URL.canParse(value)) return;
  const { protocol, hostname } = new URL(value);
  if (!/^smtps?:$/.test(protocol) || hostname === '') {
    issue('SMTP_URL', 'must be an smtp: or smtps: URL with a host');
  } else if (/[?#]/.test(value)) {
    issue('SMTP_URL', 'no query or fragment: a parameter can turn TLS off');
  }
}

// The rules that apply in every APP_ENV.
function checkEverywhere(raw: RawEnv, issue: Issue): void {
  if (raw.NODE_ENV === 'production' && (raw.APP_ENV === 'local' || raw.APP_ENV === 'test')) {
    issue('APP_ENV', 'local and test are refused when NODE_ENV is production');
  }
  if (raw.MAIL_FROM !== undefined && senderAddress(raw.APP_ORIGIN, raw.MAIL_FROM) === null) {
    issue('MAIL_FROM', 'must be a plain email address, without a name');
  }
}

// Outside local and test the secrets and SMTP rules apply (framework §6); locally the demo values are exactly the intent.
export const envSchema = baseSchema.superRefine((raw, ctx) => {
  const issue: Issue = (path, message) => {
    ctx.addIssue({ code: 'custom', path: [path], message });
  };
  checkEverywhere(raw, issue);
  if (raw.APP_ENV === 'local' || raw.APP_ENV === 'test') return;
  checkSecrets(raw, issue);
  checkSmtpUrl(raw.SMTP_URL, issue);
});

export interface Env {
  readonly appEnv: RawEnv['APP_ENV'];
  readonly appOrigin: string;
  readonly apiHost: string;
  readonly apiPort: number;
  readonly shutdownTimeoutMs: number;
  readonly databaseUrl: string;
  readonly authDatabaseUrl: string;
  readonly jobsDatabaseUrl: string;
  readonly authBaseUrl: string;
  readonly authSecret: string;
  readonly smtpUrl: string;
  // MAIL_FROM; optional in the type, like buildSha: without it the default of senderAddress (mail/sender.ts) applies.
  readonly mailFrom?: string | undefined;
  readonly clientIpHeader: string | undefined;
  readonly webDir: string | undefined;
  // Optional in the type: an env object without this field (tests) is an environment without a build SHA.
  readonly buildSha?: string | undefined;
}

function describe(error: z.ZodError): string {
  return error.issues.map((issue) => `- ${issue.path.join('.') || '(env)'}: ${issue.message}`).join('\n');
}

export function parseEnv(source: Readonly<Record<string, string | undefined>>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) throw new Error(`Invalid environment (env):\n${describe(result.error)}`);
  const raw = result.data;
  return {
    appEnv: raw.APP_ENV,
    appOrigin: raw.APP_ORIGIN,
    apiHost: raw.API_HOST,
    apiPort: raw.API_PORT,
    shutdownTimeoutMs: raw.SHUTDOWN_TIMEOUT_MS,
    databaseUrl: raw.DATABASE_URL,
    authDatabaseUrl: raw.AUTH_DATABASE_URL,
    jobsDatabaseUrl: raw.JOBS_DATABASE_URL,
    authBaseUrl: raw.AUTH_BASE_URL,
    authSecret: raw.AUTH_SECRET,
    smtpUrl: raw.SMTP_URL,
    mailFrom: raw.MAIL_FROM,
    clientIpHeader: raw.CLIENT_IP_HEADER,
    webDir: raw.WEB_DIR,
    buildSha: raw.BUILD_SHA,
  };
}

// Reads and checks process.env; call only at startup (runServer in server.ts, db/index.ts), not per request.
export function env(): Env {
  return parseEnv(process.env);
}

export interface SignalHost {
  readonly once: (signal: NodeJS.Signals, listener: () => void) => unknown;
  readonly exit: (code: number) => void;
}

const processHost: SignalHost = {
  once: (signal, listener) => process.once(signal, listener),
  exit: (code) => process.exit(code),
};

// Signals from the host (SIGTERM) and Ctrl+C (SIGINT) for startServer: process only here (framework §4). After
// handling, the process ends explicitly (0, or 1 on an error), even when a connection is still open. The same signal a
// second time stops at once (default behaviour of Node). host is only for tests.
export function onProcessSignal(
  signal: NodeJS.Signals,
  handle: () => Promise<void>,
  host: SignalHost = processHost,
): void {
  host.once(signal, () => {
    handle().then(
      () => {
        host.exit(0);
      },
      (error: unknown) => {
        console.error(`${signal}: handling failed`, error);
        host.exit(1);
      },
    );
  });
}

// Only readEnv creates a context, so an app cannot pass a fixed environment (spec geheimen-in-env).
class EnvContext {
  readonly #appEnv: AppEnvName;
  constructor(appEnv: AppEnvName) {
    this.#appEnv = appEnv;
  }
  get appEnv(): AppEnvName {
    return this.#appEnv;
  }
}
export type { EnvContext };

const HIDDEN = '[secret]';

// Secret of an integration: the value lives only in the private field and comes out only through reveal().
export class Secret {
  readonly #value: string;
  constructor(value: string) {
    this.#value = value;
  }
  reveal(): string {
    return this.#value;
  }
  toString(): string {
    return HIDDEN;
  }
  toJSON(): string {
    return HIDDEN;
  }
  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return HIDDEN;
  }
}

export interface SecretOptions {
  readonly minBytes?: number;
  readonly livePattern?: RegExp;
  readonly testPattern?: RegExp;
}

function assertSecretOptions(options: SecretOptions): void {
  const { minBytes } = options;
  if (minBytes !== undefined && (!Number.isInteger(minBytes) || minBytes < MIN_SECRET_BYTES)) {
    throw new Error(`secret(): minBytes lower than ${String(MIN_SECRET_BYTES)}`);
  }
  for (const pattern of [options.livePattern, options.testPattern]) {
    if (pattern !== undefined && (pattern.global || pattern.sticky))
      throw new Error('secret(): pattern with flag g or y');
  }
}

// The only schema for a secret of an integration (ADR 0077): mandatory everywhere, beyond that the secretIssues rules.
export function secret(ctx: EnvContext, options: SecretOptions = {}): z.ZodType<Secret> {
  assertSecretOptions(options);
  const appEnv = ctx.appEnv;
  const rules: SecretRules = {
    minBytes: options.minBytes ?? MIN_SECRET_BYTES,
    livePattern: options.livePattern,
    testPattern: options.testPattern,
  };
  return z
    .string({ error: 'mandatory' })
    .min(1, { error: 'mandatory', abort: true })
    .superRefine((value, refine) => {
      for (const message of secretIssues(value, appEnv, rules)) refine.addIssue({ code: 'custom', message });
    })
    .transform((value) => new Secret(value));
}

const appEnvSchema = z.object({ APP_ENV: baseSchema.shape.APP_ENV });

// The environment for an app schema: an empty value counts as unset, just like unsetIfEmpty in the core schema
// (`KEY=` in a .env file); a mandatory variable then fails as missing.
function appEnvInput(): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(process.env).map(([key, value]) => [key, value === '' ? undefined : value]));
}

// Extension point for the app (ADR 0040): src/api/env.ts passes its own schema, or a function that gets an EnvContext.
// An empty value counts as unset (appEnvInput).
// Plain Error without cause and without reportInput: a message never contains a value (spec geheimen-in-env).
export function readEnv<T>(schema: z.ZodType<T> | ((ctx: EnvContext) => z.ZodType<T>)): T {
  if (typeof schema === 'function') {
    const context = appEnvSchema.safeParse(appEnvInput());
    if (!context.success) throw new Error(`Invalid environment (app-env):\n${describe(context.error)}`);
    return readEnv(schema(new EnvContext(context.data.APP_ENV)));
  }
  const result = schema.safeParse(appEnvInput());
  if (!result.success) throw new Error(`Invalid environment (app-env):\n${describe(result.error)}`);
  return result.data;
}
