import { defineAuditActions } from '#core/shared/audit.ts';

// Audit actions of the app (ADR 0051, ADR 0040): key `<topic>.<action>`, never with the prefix `core.`.
export const auditActions = defineAuditActions({});
