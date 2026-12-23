import type { PoolClient } from 'pg';

// Postgres answers `commit` with the command ROLLBACK, without an error, when an earlier statement in the transaction
// failed and the code caught that error (spec veilige-runtime-logging, "A commit that became a rollback").
export class CommitRolledBackError extends Error {
  constructor() {
    super('commit became a rollback: an earlier statement in the transaction failed');
  }
}

export async function commit(client: PoolClient): Promise<void> {
  const { command } = await client.query('commit');
  if (command === 'ROLLBACK') throw new CommitRolledBackError();
}
