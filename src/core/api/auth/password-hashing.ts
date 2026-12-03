// Spec test-password-hashing (Werking 1): only the type. The single value lives in ./testing.ts (tests only); without the
// brand below, code elsewhere cannot type a plain `{ hash, verify }` as this without its own visible unsafeCast.
declare const brand: unique symbol;

export type TestPasswordHashing = {
  readonly hash: (password: string) => Promise<string>;
  readonly verify: (input: { hash: string; password: string }) => Promise<boolean>;
} & { readonly [brand]: 'TestPasswordHashing' };
