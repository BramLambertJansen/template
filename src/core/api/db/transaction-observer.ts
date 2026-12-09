import { logUnexpectedError } from '../http/safe-error-log.ts';
import type { TransactionOutcome, WithUserOptions } from './types.ts';

// An observer may not replace a committed result or the original error.
export function reportTransactionOutcome(options: WithUserOptions, outcome: TransactionOutcome): void {
  try {
    options.onTransactionOutcome?.(outcome);
  } catch (error) {
    logUnexpectedError({ requestId: options.requestId, label: 'database: transaction outcome observer failed' }, error);
  }
}
