import { expect, test } from 'vitest';
import { z } from 'zod';
import { decodeCursor, encodeCursor } from './cursor.ts';

const key = z.tuple([z.literal('naam-az'), z.string(), z.string()]);

test.each(['\xff', '\xc3', '\xc0\xaf'])('invalid UTF-8 in a cursor is refused: %j', (bytes) => {
  const cursor = btoa(`["naam-az","${bytes}","id-1"]`).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

  expect(() => decodeCursor(cursor, key)).toThrow(z.ZodError);
});

test.each(['ü-é-漢', '\ufffd'])('valid UTF-8 stays unchanged: %s', (name) => {
  const value = ['naam-az', name, 'id-1'];

  expect(decodeCursor(encodeCursor(value), key)).toStrictEqual(value);
});
