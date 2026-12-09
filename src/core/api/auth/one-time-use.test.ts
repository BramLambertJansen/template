import { describe, expect, test } from 'vitest';
import { emailLinkKey, signedPart, totpKey } from './one-time-use.ts';

// Keys for one-time use (ADR 0075, spec inloggat-dichten): never the code or the token itself, a fixed prefix, and
// for an email link the same key for every spelling of the signature. The claim itself: db/tests/one_time_use.sql and
// test/auth/eenmalig.int.test.ts.
const HEADER = 'eyJhbGciOiJIUzI1NiJ9';
const PAYLOAD = 'eyJlbWFpbCI6ImFAYi50ZXN0In0';
const SIGNATURE = 'A'.repeat(42) + 'A';

describe('totpKey', () => {
  test('prefix totp: and a hash, without the code or the user readable', () => {
    const key = totpKey('user-1', '123456');

    expect(key).toMatch(/^totp:[0-9a-f]{64}$/);
    expect(key).not.toContain('123456');
    expect(key).not.toContain('user-1');
  });

  test('the same code of another user gives another key', () => {
    expect(totpKey('a', '123456')).not.toBe(totpKey('b', '123456'));
  });

  test.each([[''], ['12345'], ['1234567'], ['12345a'], [123456], [null], [undefined], [' 123456']])(
    'no code of six digits (%j): no key',
    (code) => {
      expect(totpKey('a', code)).toBeNull();
    },
  );
});

describe('signedPart and emailLinkKey', () => {
  test('a token of the HS256 form gives header.payload', () => {
    expect(signedPart(`${HEADER}.${PAYLOAD}.${SIGNATURE}`)).toBe(`${HEADER}.${PAYLOAD}`);
  });

  test('another spelling of the signature (last character, unused bits) gives the same key', () => {
    const een = signedPart(`${HEADER}.${PAYLOAD}.${'A'.repeat(42)}A`);
    const ander = signedPart(`${HEADER}.${PAYLOAD}.${'A'.repeat(42)}D`);

    expect(een).not.toBeNull();
    expect(emailLinkKey('u', een ?? '')).toBe(emailLinkKey('u', ander ?? ''));
  });

  test.each([
    ['truncated', `${HEADER}.${PAYLOAD}.${'A'.repeat(20)}`],
    ['too long', `${HEADER}.${PAYLOAD}.${'A'.repeat(44)}`],
    ['two parts', `${HEADER}.${PAYLOAD}`],
    ['four parts', `${HEADER}.${PAYLOAD}.${SIGNATURE}.x`],
    ['invalid character', `${HEADER}.${PAYLOAD}.${'A'.repeat(42)}=`],
    ['empty', ''],
  ])('no HS256 form (%s): null', (_naam, token) => {
    expect(signedPart(token)).toBeNull();
  });

  test('prefix email-link:, the actor in the key, never the token', () => {
    const key = emailLinkKey('u', `${HEADER}.${PAYLOAD}`);

    expect(key).toMatch(/^email-link:[0-9a-f]{64}$/);
    expect(key).not.toContain(PAYLOAD);
    expect(emailLinkKey('other', `${HEADER}.${PAYLOAD}`)).not.toBe(key);
  });
});
