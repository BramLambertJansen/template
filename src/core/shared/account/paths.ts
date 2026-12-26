// The screen paths of the account module (ADR 0124); the app chooses them in src/shared/account.ts.
export interface AccountPaths {
  readonly login: string;
  readonly invitation: string;
  readonly account: string;
  readonly emailConfirm: string;
  readonly accounts: string;
  // An app screen, the start after login.
  readonly home: string;
  // An app screen, the start for whoever has accounts:read.
  readonly adminHome: string;
}

const DEFAULTS: AccountPaths = {
  login: '/login',
  invitation: '/uitnodiging',
  account: '/account',
  emailConfirm: '/email-bevestigen',
  accounts: '/admin/accounts',
  home: '/',
  adminHome: '/admin',
};

// Segments of a-z, 0-9 and -, without a trailing slash; only `home` may be the root.
const SEGMENTS = /^(\/[a-z0-9-]+)+$/;
// The server answers these itself, so a screen there never opens.
const RESERVED = /^\/(api|assets)(\/|$)/;

function isScreenPath(key: string, value: string): boolean {
  if (key === 'home' && value === '/') return true;
  return SEGMENTS.test(value) && !RESERVED.test(value);
}

export function defineAccountPaths(own: Partial<AccountPaths>): AccountPaths {
  const paths = { ...DEFAULTS, ...own };
  const used = new Map<string, string>();
  for (const [key, value] of Object.entries(paths)) {
    if (!isScreenPath(key, value)) {
      throw new Error(`defineAccountPaths: '${value}' is not a valid path for '${key}'`);
    }
    const other = used.get(value);
    if (other !== undefined) throw new Error(`defineAccountPaths: '${key}' and '${other}' both use '${value}'`);
    used.set(value, key);
  }
  return paths;
}
