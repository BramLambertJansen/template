import type { Auth } from '../auth/auth.ts';
import type { DevLogin } from '../http/create-app.ts';
import type { Roles } from '../../shared/roles.ts';
import { SEED_ADMIN_TOTP_SLEUTEL, SEED_DEMO_WACHTWOORD, type SeedAccount, type SeedAccounts } from './seed-accounts.ts';
import { totpCode } from './totp.ts';

// Dev login (spec accountbeheer, spec rollenregister, ADR 0043): really signs in through Better Auth as the seed
// account of the role, for every admin role of the registry with the TOTP code from the one fixed local secret. Only
// for APP_ENV=local; composeServer (server/compose.ts) does not pass it to buildApp elsewhere.
//
// Through auth.api (server side) and not through the HTTP handler: the same hooks (session_strength 'mfa' after the
// TOTP step), but outside the rate limit of the router. Otherwise every switch counts as a sign-in attempt and Better
// Auth refuses after three switches.

// The two steps; each step returns the Set-Cookie lines. Kept narrow, so the unit test can imitate it.
export interface DevAuthSteps {
  readonly signIn: (email: string, password: string, headers: Headers) => Promise<string[]>;
  readonly verifyTotp: (code: string, headers: Headers) => Promise<string[]>;
}

function failed(path: string, error: unknown): Error {
  return new Error(`dev-login: ${path} failed (is the seed running?)`, { cause: error });
}

export function devAuthSteps(auth: Auth): DevAuthSteps {
  return {
    signIn: async (email, password, headers) => {
      try {
        const result = await auth.api.signInEmail({ body: { email, password }, headers, returnHeaders: true });
        return result.headers.getSetCookie();
      } catch (error) {
        throw failed('/sign-in/email', error);
      }
    },
    verifyTotp: async (code, headers) => {
      try {
        const result = await auth.api.verifyTOTP({ body: { code }, headers, returnHeaders: true });
        return result.headers.getSetCookie();
      } catch (error) {
        throw failed('/two-factor/verify-totp', error);
      }
    },
  };
}

function cookiePairs(setCookie: readonly string[]): string {
  return setCookie.map((line) => line.split(';', 1)[0] ?? '').join('; ');
}

// The headers of the browser (user agent and IP for the session), without its cookies: the switch always starts clean.
function headersWith(incoming: Headers, cookies: readonly string[]): Headers {
  const headers = new Headers(incoming);
  headers.delete('content-length');
  headers.delete('content-type');
  if (cookies.length === 0) headers.delete('cookie');
  else headers.set('cookie', cookiePairs(cookies));
  return headers;
}

// The app's registry and seed accounts (R-LAYER-02: as an argument; src/api/server.ts passes them to runServer).
export interface DevLoginConfig<Name extends string> {
  readonly roles: Roles<Name>;
  readonly seedAccounts: SeedAccounts<Name>;
}

export function createDevLogin<Name extends string>(steps: DevAuthSteps, config: DevLoginConfig<Name>): DevLogin {
  const roles: Roles = config.roles;
  const seedAccounts: Readonly<Record<string, SeedAccount | undefined>> = config.seedAccounts;
  return async (requested, incoming) => {
    const role = roles.parse(requested);
    const account = role === null ? undefined : seedAccounts[role];
    if (account === undefined) throw new Error('dev-login: the role is not in the registry of the app');
    const signedIn = await steps.signIn(account.email, SEED_DEMO_WACHTWOORD, headersWith(incoming, []));
    if (!roles.isBeheer(role)) return signedIn;
    const verified = await steps.verifyTotp(totpCode(SEED_ADMIN_TOTP_SLEUTEL), headersWith(incoming, signedIn));
    return [...signedIn, ...verified];
  };
}
