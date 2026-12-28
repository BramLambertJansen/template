import { expect, test } from 'vitest';
import { UI_LANGUAGES } from '#core/shared/language.ts';
import * as app from './app.ts';

test('ui-language/AC-1: the app names one of the shipped UI languages in APP_LANGUAGE', () => {
  expect(UI_LANGUAGES).toStrictEqual(['en', 'nl']);
  expect(UI_LANGUAGES).toContain(Reflect.get(app, 'APP_LANGUAGE'));
});
