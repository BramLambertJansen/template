import { isRedirect } from '@tanstack/react-router';
import { describe, expect, test } from 'vitest';
import { definePermissions, type CanActor } from '../../shared/can.ts';
import { baseRoles } from '../../shared/roles.ts';
import { ApiError } from './api-client.ts';
import { createGuard, ForbiddenError } from './guard.ts';

// The can() guard of a screen route (framework §5): the same decision as the API.
const permissions = definePermissions(baseRoles, {
  'notes:read': { roles: ['user', 'admin'] },
  'beheer:read': { roles: ['admin'] },
});
const location = { href: '/beheer?tab=2' };

function guardFor(actor: () => Promise<CanActor | null>) {
  return createGuard({ permissions, loadActor: actor, loginPath: '/login' });
}

async function outcome(run: Promise<void>): Promise<unknown> {
  try {
    await run;
    return 'ok';
  } catch (error) {
    if (isRedirect(error)) return error.options.href;
    return error;
  }
}

describe('createGuard', () => {
  test('a role with the permission may pass', async () => {
    const guard = guardFor(() => Promise.resolve({ role: 'user', sessionStrength: 'password' }));

    expect(await outcome(guard('notes:read')({ context: {}, location }))).toBe('ok');
  });

  test.each([
    ['not signed in (null)', () => Promise.resolve(null)],
    ['401 from /me', () => Promise.reject(new ApiError('UNAUTHENTICATED', 401))],
    ['admin without MFA (MFA_REQUIRED from /me)', () => Promise.reject(new ApiError('MFA_REQUIRED', 403))],
    ['admin with a password session', () => Promise.resolve<CanActor>({ role: 'admin', sessionStrength: 'password' })],
  ] as const)('%s: to sign-in, with the way back', async (_, actor) => {
    expect(await outcome(guardFor(actor)('beheer:read')({ context: {}, location }))).toBe(
      '/login?redirect=%2Fbeheer%3Ftab%3D2',
    );
  });

  test('a role without the permission: ForbiddenError for the ErrorBoundary', async () => {
    const guard = guardFor(() => Promise.resolve({ role: 'user', sessionStrength: 'password' }));

    expect(await outcome(guard('beheer:read')({ context: {}, location }))).toBeInstanceOf(ForbiddenError);
  });

  test('another error (e.g. server unreachable) passes unchanged', async () => {
    const down = new ApiError('INTERNAL_ERROR', 500);

    expect(await outcome(guardFor(() => Promise.reject(down))('notes:read')({ context: {}, location }))).toBe(down);
  });
});
