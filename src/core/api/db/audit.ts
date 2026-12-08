import { sql } from 'drizzle-orm';
import type { AuditActions, AuditFn } from '../../shared/audit.ts';
import type { Tx } from './types.ts';

// ctx.audit (ADR 0051, spec audit-log, part C): only a registered action, details parsed strictly, then app.audit in
// the route's own tx, so the row rolls back with the action. The target type comes from the registration, not from the
// caller.
export function createAuditFn(tx: Tx, actions: AuditActions): AuditFn {
  return async (action, targetId, details) => {
    const def = actions[action];
    if (def === undefined) throw new Error(`ctx.audit: actie '${action}' is niet geregistreerd`);
    const parsed = def.details.parse(details);
    await tx.execute(sql`select app.audit(${action}, ${def.target}, ${targetId}, ${JSON.stringify(parsed)}::jsonb)`);
  };
}
