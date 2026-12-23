import { beforeEach, expect, test, vi } from 'vitest';

const createTransport = vi.hoisted(() => vi.fn((...options: unknown[]) => ({ options, sendMail: vi.fn() })));
vi.mock('nodemailer', () => ({ createTransport }));

import { SMTP_TIMEOUTS, createSmtpMailer } from './smtp.ts';

beforeEach(() => {
  createTransport.mockClear();
});

test('the SMTP timeouts are positive, finite numbers', () => {
  expect(SMTP_TIMEOUTS).toBeDefined();
  const timeouts: Readonly<Record<string, number>> = SMTP_TIMEOUTS;
  expect(Object.keys(timeouts).toSorted()).toStrictEqual(['connectionTimeout', 'greetingTimeout', 'socketTimeout']);
  for (const value of Object.values(timeouts)) expect(Number.isFinite(value) && value > 0).toBe(true);
});

test('createSmtpMailer passes url and timeouts as one transport options object to nodemailer', () => {
  createSmtpMailer('smtp://localhost:1025', 'app@example.test', { requireTls: false });
  expect(createTransport).toHaveBeenCalledTimes(1);
  expect(createTransport.mock.calls[0]).toHaveLength(1);
  expect(createTransport.mock.calls[0]?.[0]).toStrictEqual({ url: 'smtp://localhost:1025', ...SMTP_TIMEOUTS });
});
