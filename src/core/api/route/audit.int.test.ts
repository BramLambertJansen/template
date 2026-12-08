import { describe, expect, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { defineAuditActions, type AuditAction, type AuditDetails } from '../../shared/audit.ts';
import { definePermissions } from '../../shared/can.ts';
import { baseRoles } from '../../shared/roles.ts';
import { createContracts } from '../../shared/contract.ts';
import { createRouteKit, isRouteDef, type RouteContext } from './kit.ts';

// The registration of an app reaches ctx.audit without changing src/core (spec audit-log AC-30). The database side
// (row with actor and request_id, nothing on an error) is in test/audit/ctx-audit.int.test.ts: a file under
// src/core may not read process.env (rails/process-env), so the test kit with the real database cannot start here.
const audit = defineAuditActions({
  'note.archive': { target: 'note', details: z.object({ reason: z.string() }) },
});
const permissions = definePermissions(baseRoles, { 'notes:write': { roles: ['user', 'admin'] } });
const { defineContract } = createContracts(permissions);

describe('createRouteKit met de auditacties van een app', () => {
  test('ctx.audit is getypt op de acties die de app registreerde', () => {
    expectTypeOf<AuditAction<typeof audit>>().toEqualTypeOf<'note.archive'>();
    expectTypeOf<RouteContext<object, unknown, typeof audit>['audit']>().parameter(0).toEqualTypeOf<'note.archive'>();
  });

  test('de details van ctx.audit volgen de z.input van het schema van de registratie', () => {
    expectTypeOf<AuditDetails<typeof audit, 'note.archive'>>().toEqualTypeOf<{ reason: string }>();
  });

  test('een kit zonder app-acties kent geen enkele sleutel', () => {
    const none = defineAuditActions({});

    expect(Object.keys(none)).toStrictEqual([]);
    expectTypeOf<AuditAction<typeof none>>().toEqualTypeOf<never>();
  });

  test('een route met de auditacties van de app is een gewone route uit defineRoute', () => {
    const { defineRoute } = createRouteKit({ permissions, audit });
    const route = defineRoute(
      defineContract({
        method: 'POST',
        path: '/notes/archive',
        input: z.object({ id: z.string() }).strict(),
        output: z.null(),
        permission: 'notes:write',
      }),
      () => null,
    );

    expect(isRouteDef(route)).toBe(true);
  });

  test('het schema van de registratie is te gebruiken door de app zelf (strict)', () => {
    expect(audit['note.archive'].details.safeParse({ reason: 'dubbel' }).success).toBe(true);
    expect(audit['note.archive'].details.safeParse({ reason: 'dubbel', extra: 1 }).success).toBe(false);
  });
});
