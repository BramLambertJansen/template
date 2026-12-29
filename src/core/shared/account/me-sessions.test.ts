import { describe, expect, test } from 'vitest';
import {
  confirmEmailContract,
  revokeOtherSessionsContract,
  revokeSessionContract,
  sessionItem,
  sessionsListContract,
} from './contracts.ts';

// Spec eigen-account: the contracts of sessions and email confirmation (limits, strict, no tokens in the output).
describe('revokeSessionContract', () => {
  test('an ID of 1 to 200 characters', () => {
    expect(revokeSessionContract.input.safeParse({ id: 'a' }).success).toBe(true);
    expect(revokeSessionContract.input.safeParse({ id: 'a'.repeat(200) }).success).toBe(true);
    expect(revokeSessionContract.input.safeParse({ id: '' }).success).toBe(false);
    expect(revokeSessionContract.input.safeParse({ id: 'a'.repeat(201) }).success).toBe(false);
  });

  test('strict: no userId or token alongside', () => {
    expect(revokeSessionContract.input.safeParse({ id: 'a', userId: 'other' }).success).toBe(false);
    expect(revokeSessionContract.input.safeParse({ id: 'a', token: 'x' }).success).toBe(false);
  });
});

test('revokeOtherSessionsContract: empty, strict input', () => {
  expect(revokeOtherSessionsContract.input.safeParse({}).success).toBe(true);
  expect(revokeOtherSessionsContract.input.safeParse({ userId: 'other' }).success).toBe(false);
});

describe('confirmEmailContract', () => {
  test('a token of 1 to 2000 characters, strict', () => {
    expect(confirmEmailContract.input.safeParse({ token: 'a' }).success).toBe(true);
    expect(confirmEmailContract.input.safeParse({ token: 'a'.repeat(2000) }).success).toBe(true);
    expect(confirmEmailContract.input.safeParse({ token: '' }).success).toBe(false);
    expect(confirmEmailContract.input.safeParse({ token: 'a'.repeat(2001) }).success).toBe(false);
    expect(confirmEmailContract.input.safeParse({ token: 'a', newEmail: 'x@y.test' }).success).toBe(false);
  });

  test('eigen-account/AC-52: the output is exactly step "old" or "new", never the Dutch key or values', () => {
    expect(confirmEmailContract.output.safeParse({ step: 'old' }).success).toBe(true);
    expect(confirmEmailContract.output.safeParse({ step: 'new' }).success).toBe(true);
    for (const refused of [
      { stap: 'old' },
      { step: 'oud' },
      { step: 'nieuw' },
      { step: 'old', stap: 'old' },
      { step: 'two' },
    ]) {
      expect(confirmEmailContract.output.safeParse(refused).success, JSON.stringify(refused)).toBe(false);
    }
  });
});

describe('sessionsListContract', () => {
  const item = {
    id: 's1',
    device: 'Firefox on Windows',
    createdAt: '2026-10-11T10:00:00Z',
    lastActiveAt: '2026-10-11T11:00:00Z',
    current: true,
  };

  test('an item has exactly id, device, createdAt, lastActiveAt and current', () => {
    expect(sessionItem.safeParse(item).success).toBe(true);
    expect(Object.keys(sessionItem.shape).sort()).toStrictEqual([
      'createdAt',
      'current',
      'device',
      'id',
      'lastActiveAt',
    ]);
  });

  test('eigen-account/AC-45: device is a text or null', () => {
    expect(sessionItem.safeParse({ ...item, device: 'Firefox, Windows' }).success).toBe(true);
    expect(sessionItem.safeParse({ ...item, device: null }).success).toBe(true);
    expect(sessionsListContract.output.safeParse({ items: [{ ...item, device: null }] }).success).toBe(true);
  });

  test.each([
    ['a number', 1],
    ['a boolean', false],
    ['an object', { browser: 'Firefox', system: 'Windows' }],
    ['undefined', undefined],
  ])('eigen-account/AC-45: device as %s is refused', (_, device) => {
    const refused = sessionItem.safeParse({ ...item, device });

    expect(refused.error?.issues.map((issue) => issue.path)).toStrictEqual([['device']]);
  });

  test('eigen-account/AC-45: an item without device is refused', () => {
    const { device, ...without } = item;

    expect(device).toBe('Firefox on Windows');
    expect(sessionItem.safeParse(without).error?.issues.map((issue) => issue.path)).toStrictEqual([['device']]);
  });

  test('no token, IP or user agent to the browser: strict', () => {
    expect(sessionItem.safeParse({ ...item, token: 'secret' }).success).toBe(false);
    expect(sessionItem.safeParse({ ...item, ipAddress: '10.0.0.1' }).success).toBe(false);
    expect(sessionsListContract.output.safeParse({ items: [{ ...item, userAgent: 'x' }] }).success).toBe(false);
  });
});
