// Temporary, for the stubs of spec idle-sign-out: it uses the arguments of a function that is not built yet, so the final
// signature passes lint. Goes away with the last stub.
export function notBuilt(...args: readonly unknown[]): number {
  return args.length;
}
