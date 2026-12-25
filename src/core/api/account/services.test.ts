import { beforeEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type * as authModule from '../auth/index.ts';
import {
  AccountAlreadyActiveError,
  AccountExistsError,
  AccountNotFoundError,
  CurrentSessionError,
  EmailLinkInvalidError,
  inviteUser,
  reinviteUser,
  revokeInvitation,
  sendResetLink,
  SessionNotFoundError,
  type Auth,
} from '../auth/index.ts';
import { AppError } from '../errors.ts';
import { type AccountServices, createAccountServices } from './services.ts';

// Spec account-module, "Account actions (PR 3)", error translation. The four functions of core auth are replaced; the
// error classes stay the real ones.
vi.mock('../auth/index.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof authModule>()),
  inviteUser: vi.fn(),
  reinviteUser: vi.fn(),
  revokeInvitation: vi.fn(),
  sendResetLink: vi.fn(),
}));

const deleteUserSessions = vi.fn<(userId: string) => Promise<void>>();
const auth = unsafeCast<Auth>(
  { $context: Promise.resolve({ internalAdapter: { deleteUserSessions } }) },
  'stand-in: the services only read the internal adapter of $context',
);

interface Invitation {
  readonly name: string;
  readonly fail: (error: Error) => void;
  readonly call: (services: AccountServices) => Promise<unknown>;
}

const invitations: readonly Invitation[] = [
  {
    name: 'invite',
    fail: (error) => vi.mocked(inviteUser).mockRejectedValue(error),
    call: ({ invitations: own }) => own.invite({ name: 'Ada', email: 'ada@example.com' }, () => Promise.resolve()),
  },
  {
    name: 'reinvite',
    fail: (error) => vi.mocked(reinviteUser).mockRejectedValue(error),
    call: ({ invitations: own }) => own.reinvite('user-1'),
  },
  {
    name: 'revoke',
    fail: (error) => vi.mocked(revokeInvitation).mockRejectedValue(error),
    call: ({ invitations: own }) => own.revoke('user-1'),
  },
  {
    name: 'sendResetLink',
    fail: (error) => vi.mocked(sendResetLink).mockRejectedValue(error),
    call: ({ invitations: own }) => own.sendResetLink('user-1'),
  },
];

const caught = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => 'resolved',
    (error: unknown) => error,
  );

beforeEach(() => {
  vi.resetAllMocks();
});

describe.each(invitations)('invitations.$name', ({ fail, call }) => {
  test.each<{ thrown: Error; code: string }>([
    { thrown: new AccountExistsError(), code: 'ALREADY_EXISTS' },
    { thrown: new AccountNotFoundError(), code: 'NOT_FOUND' },
    { thrown: new AccountAlreadyActiveError(), code: 'ALREADY_ACTIVE' },
  ])('account-module/AC-21: $thrown.message gives $code with the original as cause', async ({ thrown, code }) => {
    fail(thrown);

    const error = await caught(call(createAccountServices(auth)));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code });
    expect(error instanceof AppError && error.cause === thrown).toBe(true);
  });

  test.each([
    { which: 'a plain error', thrown: new Error('connection lost') },
    { which: 'a database error', thrown: Object.assign(new Error('duplicate key'), { code: '23505' }) },
    { which: 'SessionNotFoundError', thrown: new SessionNotFoundError() },
    { which: 'CurrentSessionError', thrown: new CurrentSessionError() },
    { which: 'EmailLinkInvalidError', thrown: new EmailLinkInvalidError() },
  ])('account-module/AC-42: $which leaves as the same object', async ({ thrown }) => {
    fail(thrown);

    expect(await caught(call(createAccountServices(auth)))).toBe(thrown);
  });
});

describe('sessions.revokeAll', () => {
  test.each([
    { which: 'a plain error', thrown: new Error('connection lost') },
    { which: 'AccountExistsError', thrown: new AccountExistsError() },
    { which: 'AccountNotFoundError', thrown: new AccountNotFoundError() },
    { which: 'AccountAlreadyActiveError', thrown: new AccountAlreadyActiveError() },
    { which: 'SessionNotFoundError', thrown: new SessionNotFoundError() },
  ])('account-module/AC-42: sessions.revokeAll passes $which on untranslated', async ({ thrown }) => {
    deleteUserSessions.mockRejectedValue(thrown);

    expect(await caught(createAccountServices(auth).sessions.revokeAll('user-1'))).toBe(thrown);
  });
});
