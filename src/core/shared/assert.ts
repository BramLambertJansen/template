// assert(cond, msg) (framework §4): active in production. In the API onError turns it into INTERNAL_ERROR; in the frontend
// the per-route ErrorBoundary catches it. Reporting to error tracking follows with reportClientError (phase 2).
export class AssertionError extends Error {
  override readonly name = 'AssertionError';
}

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new AssertionError(message);
}
