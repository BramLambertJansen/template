import { logUnexpectedError } from './safe-error-log.ts';
import type { TransactionOutcome } from '../db/types.ts';
import { allowOutbound, forbidOutbound } from '../outbound/marker.ts';

type Effect = () => Promise<unknown>;
type LogContext = Parameters<typeof logUnexpectedError>[0];

// Rollback cleanup may call a partner (compensation): outside the marker, even when it starts from the handler.
async function cleanUp(effect: Effect, context: LogContext): Promise<void> {
  try {
    await allowOutbound(effect);
  } catch (error) {
    logUnexpectedError({ ...context, label: 'route: cleanup na rollback mislukt' }, error);
  }
}

// The transactional boundary lies with withUser: the callbacks never touch a still open app transaction or lent client.
// Rollback cleanup runs in reverse order; an error in it does not hide the original error.
export function createRouteEffects(context: LogContext = {}) {
  const committed: Effect[] = [];
  const rolledBack: Effect[] = [];
  let failed = false;
  let outcome: TransactionOutcome = 'unknown';
  let failure: unknown;
  const unknown = () => {
    logUnexpectedError({ ...context, label: 'route: onbekende transactie-uitkomst, cleanup overgeslagen' }, failure);
  };
  return {
    onTransactionOutcome: (value: TransactionOutcome): void => {
      outcome = value;
    },
    afterCommit: (effect: Effect): void => {
      if (!failed) committed.push(effect);
    },
    afterRollback: (effect: Effect): void => {
      // An external step can still finish after a disconnect: register no lost compensation then either.
      if (failed && outcome === 'rolledBack') void cleanUp(effect, context);
      else if (failed && outcome === 'unknown') unknown();
      else rolledBack.push(effect);
    },
    async run<T>(transaction: () => Promise<T>): Promise<T> {
      let result: T;
      try {
        result = await transaction();
      } catch (error) {
        failed = true;
        failure = error;
        if (outcome === 'rolledBack') {
          for (const cleanup of rolledBack.toReversed()) await cleanUp(cleanup, context);
        } else if (outcome === 'unknown' && (rolledBack.length > 0 || committed.length > 0)) unknown();
        throw error;
      }
      outcome = 'committed';
      // An error after commit may never run rollback compensation on already committed data. afterCommit runs under
      // the marker: the outbound client refuses there (spec uitgaande-client, OV-3).
      const outcomes = await Promise.allSettled(committed.map(async (effect) => forbidOutbound(effect)));
      const rejected = outcomes.find((outcome) => outcome.status === 'rejected');
      if (rejected?.status === 'rejected') throw rejected.reason;
      return result;
    },
  };
}
