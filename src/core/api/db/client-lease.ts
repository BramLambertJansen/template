import type { PoolClient } from 'pg';

// pg-pool only watches idle clients. During a handler the leased client can drop out without an active query.
// Race that event against the work as well; the broken client is never leased again to another actor.
export function watchClient(client: PoolClient) {
  let broken = false;
  const failure = Promise.withResolvers<never>();
  const onError = (error: Error) => {
    broken = true;
    failure.reject(error);
  };
  client.on('error', onError);
  return {
    run: <T>(work: () => Promise<T>): Promise<T> => Promise.race([failure.promise, work()]),
    broken: () => broken,
    release: (destroy: boolean) => {
      client.release(destroy || broken);
      client.off('error', onError);
    },
  };
}
