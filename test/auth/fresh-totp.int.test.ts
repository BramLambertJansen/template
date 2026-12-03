import { expect, test } from 'vitest';
import { freshTotp, totp } from './harness.ts';

// freshTotp() hands out each 30 s step at most once per secret: current, next, and (only with at least 2 s left in the current
// step) the previous one, all inside the server's ±1 step window (src/core/api/auth/totp-claim.ts). It lives in the int
// project because test/auth/harness.ts needs the runner environment at import time.
const STEP = 30_000;
let secretCounter = 0;
function uri(): string {
  secretCounter += 1;
  // Its own label per test: freshTotp() keeps the used steps per URI.
  return `otpauth://totp/fresh-totp-${String(secretCounter)}?secret=JBSWY3DPEHPK3PXP`;
}

test('mid-step: current, then next, then previous step; a fourth code throws', () => {
  const secret = uri();
  const at = 1_000 * STEP + 10_000;

  expect(freshTotp(secret, at)).toBe(totp(secret, 1_000 * STEP));
  expect(freshTotp(secret, at)).toBe(totp(secret, 1_001 * STEP));
  expect(freshTotp(secret, at)).toBe(totp(secret, 999 * STEP));
  expect(() => freshTotp(secret, at)).toThrow(/ensureTotpMargin/);
});

test('less than 2 s left in the step: no previous step, so the third code throws instead of risking the window edge', () => {
  const secret = uri();
  const at = 2_000 * STEP + STEP - 1_999;

  freshTotp(secret, at);
  freshTotp(secret, at);
  expect(() => freshTotp(secret, at)).toThrow(/ensureTotpMargin/);
});

test('exactly 2 s left: the previous step is still handed out', () => {
  const secret = uri();
  const at = 3_000 * STEP + STEP - 2_000;

  freshTotp(secret, at);
  freshTotp(secret, at);
  expect(freshTotp(secret, at)).toBe(totp(secret, 2_999 * STEP));
});
