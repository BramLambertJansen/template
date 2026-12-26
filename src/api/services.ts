import { type AccountServices, createAccountServices } from '#core/api/account/services.ts';
import type { Auth } from '#core/api/auth/index.ts';
import { createFileService, type FileService } from '#core/api/storage/index.ts';

// What handlers get via ctx.services (ADR 0040): those of the account module plus the app's own. Spread the account
// services unchanged: the server does not start with another service under one of their names; an own one gets a name
// of its own.
export interface AppServices extends AccountServices {
  // File storage (spec bestandsopslag): the service from createFileService; that one already translates every adapter
  // error to STORAGE_UNAVAILABLE, so no second translation here. runServer passes it via
  // createServices(auth, { files }).
  readonly files: FileService;
}

// deps.files: the service that runServer composes from config.files (spec create-server, AC-13); without it, a service
// without an adapter (STORAGE_UNAVAILABLE).
export function createServices(auth: Auth, deps: { readonly files?: FileService } = {}): AppServices {
  return { ...createAccountServices(auth), files: deps.files ?? createFileService(undefined) };
}
