// Stub (spec account-module, PR 6): not built.
export const useFinishLogin: (redirect: string | undefined) => () => Promise<void> = () => () =>
  Promise.reject(new Error('not built'));
