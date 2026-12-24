// The screen paths of the account module (ADR 0124); the app chooses them in src/shared/account.ts.
export interface AccountPaths {
  readonly login: string;
  readonly accounts: string;
  // An app screen, the start after login.
  readonly home: string;
  // An app screen, the start for whoever has accounts:read.
  readonly adminHome: string;
}

export function defineAccountPaths(own: Partial<AccountPaths>): AccountPaths {
  throw new Error('not implemented', { cause: own });
}
