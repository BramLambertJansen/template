// Test files only (dependency-cruiser: testing-alleen-in-tests; rail test/rails/test-password-hashing.test.ts). A cheap
// scrypt for integration tests (spec test-password-hashing, Werking 3); production keeps Better Auth's default.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { verifyPassword } from 'better-auth/crypto';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import type { TestPasswordHashing } from './password-hashing.ts';

const PREFIX = 'test-scrypt$';
const SALT_BYTES = 16;
const KEY_BYTES = 64;
const COST = { N: 1024, r: 8, p: 1 } as const;
const HEX = /^(?:[0-9a-f]{2})+$/;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY_BYTES, COST, (error, key) => {
      if (error === null) resolve(key);
      else reject(error);
    });
  });
}

async function hash(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt);
  return `${PREFIX}${salt.toString('hex')}$${key.toString('hex')}`;
}

// Malformed test hashes give false, never an exception; a hash without the prefix goes to Better Auth's default.
async function verify(input: { hash: string; password: string }): Promise<boolean> {
  if (!input.hash.startsWith(PREFIX)) return verifyPassword(input);
  const parts = input.hash.slice(PREFIX.length).split('$');
  if (parts.length !== 2) return false;
  const [saltHex = '', keyHex = ''] = parts;
  if (!HEX.test(saltHex) || !HEX.test(keyHex)) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(keyHex, 'hex');
  if (salt.length !== SALT_BYTES || expected.length !== KEY_BYTES) return false;
  return timingSafeEqual(await derive(input.password, salt), expected);
}

export const testPasswordHashing = unsafeCast<TestPasswordHashing>(
  { hash, verify },
  'the only TestPasswordHashing value: the brand keeps production code from building one (spec test-password-hashing)',
);
