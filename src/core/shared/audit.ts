import type { z } from 'zod';
import { unsafeCast } from './unsafe-cast.ts';

export interface AuditActionDef {
  readonly target: string;
  readonly details: z.ZodObject;
}

export type AuditActions = Readonly<Record<string, AuditActionDef>>;

export type AuditAction<Audit extends AuditActions> = Extract<keyof Audit, string>;

export type AuditDetails<Audit extends AuditActions, A extends AuditAction<Audit>> = z.input<Audit[A]['details']>;

// An audit row in the route's transaction (ADR 0051): only actions the app registered with defineAuditActions.
export type AuditFn<Audit extends AuditActions = AuditActions> = <A extends AuditAction<Audit>>(
  action: A,
  targetId: string,
  details: AuditDetails<Audit, A>,
) => Promise<void>;

// The same patterns as the CHECKs on app.audit_log (spec audit-log, ADR 0051).
const ACTION_PATTERN = /^[a-z]+(\.[a-z_]+)+$/;
const TARGET_PATTERN = /^[a-z_]+$/;

// An error in the registration throws on creation, so at startup (like defineErrorCodes). `core.` and the target type
// `account` are reserved for core; the database refuses them in app.audit too (22023).
// `details` is parsed strictly: an unknown key fails, so nothing unregistered ends up in the log.
export function defineAuditActions<const Map extends AuditActions>(map: Map): Map {
  const strict = Object.entries(map).map(([action, def]): [string, AuditActionDef] => {
    checkAction(action, def);
    return [action, { ...def, details: def.details.strict() }];
  });
  return unsafeCast<Map>(Object.fromEntries(strict), 'the same keys and target types; only details is made strict');
}

function checkAction(action: string, def: AuditActionDef): void {
  if (!ACTION_PATTERN.test(action)) {
    throw new Error(`defineAuditActions: action '${action}' does not match ${String(ACTION_PATTERN)}`);
  }
  if (action.startsWith('core.')) {
    throw new Error(`defineAuditActions: action '${action}': the prefix core. belongs to core`);
  }
  if (!TARGET_PATTERN.test(def.target) || def.target === 'account') {
    throw new Error(
      `defineAuditActions: target type '${def.target}' of '${action}' is invalid (account belongs to core)`,
    );
  }
}
