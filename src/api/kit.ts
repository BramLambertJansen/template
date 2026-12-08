import { createRouteKit } from '#core/api/route/kit.ts';
import { auditActions } from '#shared/audit.ts';
import { permissions, type Permission } from '#shared/permissions.ts';
import type { AppServices } from './services.ts';

// Composition root (ADR 0040): defineRoute and definePartnerRoute (spec partnerstap) with the permission table (and
// with it the role registry, `permissions.roles`), the audit actions and the services of the app.
export const { defineRoute, definePartnerRoute } = createRouteKit<Permission, AppServices, typeof auditActions>({
  permissions,
  audit: auditActions,
});
