import { expect, test } from 'vitest';
import { ensureTotpMargin, freshTotp, totp } from './harness.ts';

// freshTotp() hands out each 30 s step at most once per secret: current, then next, and the previous step only after
// ensureTotpMargin() for that secret and only with at least 2 s left in the step, all inside the server's ±1 step window
// (Better Auth's default, src/core/api/auth/options.ts). It lives in the int project because test/auth/harness.ts needs the
// runner environment at import time.
const STEP = 30_000;
let secretCounter = 0;
function uri(): string {
  secretCounter += 1;
  // Its own label per test: freshTotp() keeps the used steps per URI.
  return `otpauth://totp/fresh-totp-${String(secretCounter)}?secret=JBSWY3DPEHPK3PXP`;
}

test('without ensureTotpMargin: current, then next step; the third code always throws', () => {
  const secret = uri();
  const at = 1_000 * STEP + 10_000;

  expect(freshTotp(secret, at)).toBe(totp(secret, 1_000 * STEP));
  expect(freshTotp(secret, at)).toBe(totp(secret, 1_001 * STEP));
  expect(() => freshTotp(secret, at)).toThrow(/ensureTotpMargin/);
});

test('after ensureTotpMargin mid-step: no wait, the third code is the previous step, a fourth throws', async () => {
  const secret = uri();
  const at = 2_000 * STEP + 10_000;
  freshTotp(secret, at);
  freshTotp(secret, at);

  expect(await ensureTotpMargin(secret, () => at)).toBe(0);
  expect(freshTotp(secret, at)).toBe(totp(secret, 1_999 * STEP));
  expect(() => freshTotp(secret, at)).toThrow(/ensureTotpMargin/);
});

test('after ensureTotpMargin, less than 2 s left in the step: no previous step', async () => {
  const secret = uri();
  const at = 3_000 * STEP + STEP - 1_999;
  freshTotp(secret, at);
  freshTotp(secret, at);

  await ensureTotpMargin(secret, () => 3_000 * STEP + 10_000);
  expect(() => freshTotp(secret, at)).toThrow(/ensureTotpMargin/);
});

test('after ensureTotpMargin, exactly 2 s left: the previous step is still handed out', async () => {
  const secret = uri();
  const at = 4_000 * STEP + STEP - 2_000;
  freshTotp(secret, at);
  freshTotp(secret, at);

  await ensureTotpMargin(secret, () => 4_000 * STEP + 10_000);
  expect(freshTotp(secret, at)).toBe(totp(secret, 3_999 * STEP));
});

test('the allowance is for one step: in a later step the previous step is not handed out', async () => {
  const secret = uri();
  await ensureTotpMargin(secret, () => 5_000 * STEP + 10_000);
  const later = 5_001 * STEP + 10_000;
  freshTotp(secret, later);
  freshTotp(secret, later);

  expect(() => freshTotp(secret, later)).toThrow(/ensureTotpMargin/);
});

test('ensureTotpMargin with less than 5 s left waits until the next step', async () => {
  const secret = uri();
  let clock = 6_000 * STEP + STEP - 100;
  const now = () => clock;
  const waiting = ensureTotpMargin(secret, now);
  clock = 6_001 * STEP + 50;

  expect(await waiting).toBe(150);
});
