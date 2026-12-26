import { beforeEach, describe, expect, test, vi } from 'vitest';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type * as authModule from '../auth/index.ts';
import {
  AccountAlreadyActiveError,
  AccountExistsError,
  AccountNotFoundError,
  confirmEmail,
  CurrentSessionError,
  EmailLinkInvalidError,
  inviteUser,
  listOwnSessions,
  reinviteUser,
  renameUser,
  revokeInvitation,
  revokeOtherSessions,
  revokeOwnSession,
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
  // Spec "Own account (PR 5)": the services of the own account stand on these five.
  renameUser: vi.fn(),
  confirmEmail: vi.fn(),
  listOwnSessions: vi.fn(),
  revokeOwnSession: vi.fn(),
  revokeOtherSessions: vi.fn(),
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

const WHO = { userId: 'user-1', sessionId: 'session-1' };

interface OwnCall {
  readonly name: string;
  readonly fail: (error: Error) => void;
  readonly call: (services: AccountServices) => Promise<unknown>;
}

// The two that translate (spec "Own account (PR 5)"), and the three that do not.
const translating: readonly OwnCall[] = [
  {
    name: 'sessions.revoke',
    fail: (error) => vi.mocked(revokeOwnSession).mockRejectedValue(error),
    call: ({ sessions }) => sessions.revoke(WHO, 'session-2'),
  },
  {
    name: 'profile.confirmEmail',
    fail: (error) => vi.mocked(confirmEmail).mockRejectedValue(error),
    call: ({ profile }) => profile.confirmEmail({ ...WHO, name: 'Ada' }, 'token', new Headers()),
  },
];

const passing: readonly OwnCall[] = [
  {
    name: 'profile.rename',
    fail: (error) => vi.mocked(renameUser).mockRejectedValue(error),
    call: ({ profile }) => profile.rename('user-1', 'Ada'),
  },
  {
    name: 'sessions.list',
    fail: (error) => vi.mocked(listOwnSessions).mockRejectedValue(error),
    call: ({ sessions }) => sessions.list(WHO),
  },
  {
    name: 'sessions.revokeOthers',
    fail: (error) => vi.mocked(revokeOtherSessions).mockRejectedValue(error),
    call: ({ sessions }) => sessions.revokeOthers(WHO),
  },
];

const ownClasses: readonly { readonly which: string; readonly thrown: Error; readonly code: string }[] = [
  { which: 'SessionNotFoundError', thrown: new SessionNotFoundError(), code: 'NOT_FOUND' },
  { which: 'CurrentSessionError', thrown: new CurrentSessionError(), code: 'VALIDATION' },
  { which: 'EmailLinkInvalidError', thrown: new EmailLinkInvalidError(), code: 'EMAIL_LINK_INVALID' },
];

describe.each(translating)('$name', ({ fail, call }) => {
  test.each(ownClasses)(
    'account-module/AC-44: $which gives $code with the original as cause',
    async ({ thrown, code }) => {
      fail(thrown);

      const error = await caught(call(createAccountServices(auth)));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code });
      expect(error instanceof AppError && error.cause === thrown).toBe(true);
    },
  );

  test.each([
    { which: 'a plain error', thrown: new Error('connection lost') },
    { which: 'a database error', thrown: Object.assign(new Error('duplicate key'), { code: '23505' }) },
    { which: 'AccountExistsError', thrown: new AccountExistsError() },
    { which: 'AccountNotFoundError', thrown: new AccountNotFoundError() },
    { which: 'AccountAlreadyActiveError', thrown: new AccountAlreadyActiveError() },
  ])('account-module/AC-63: $which leaves as the same object', async ({ thrown }) => {
    fail(thrown);

    expect(await caught(call(createAccountServices(auth)))).toBe(thrown);
  });
});

describe.each(passing)('$name', ({ fail, call }) => {
  test.each([
    { which: 'a plain error', thrown: new Error('connection lost') },
    { which: 'SessionNotFoundError', thrown: new SessionNotFoundError() },
    { which: 'CurrentSessionError', thrown: new CurrentSessionError() },
    { which: 'EmailLinkInvalidError', thrown: new EmailLinkInvalidError() },
  ])('account-module/AC-62: $which leaves as the same object', async ({ thrown }) => {
    fail(thrown);

    expect(await caught(call(createAccountServices(auth)))).toBe(thrown);
  });
});

describe('the groups of createAccountServices', () => {
  test.each([
    { group: 'invitations', member: 'revoke' },
    { group: 'profile', member: 'rename' },
    { group: 'sessions', member: 'revokeAll' },
  ] as const)(
    'account-module/AC-72: Object.assign with an own function on $group throws and the group keeps its function',
    ({ group, member }) => {
      const services = createAccountServices(auth)[group];
      const kit: unknown = Reflect.get(services, member);

      expect(() => Object.assign(services, { [member]: () => Promise.resolve() })).toThrow(TypeError);
      expect(Reflect.get(services, member)).toBe(kit);
    },
  );
});
