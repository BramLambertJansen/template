import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { coreErrorTexts } from '../copy/errors.ts';
import { overrideTexts } from '../copy/override.ts';
import { ErrorTextsProvider, useErrorText } from './error-texts.tsx';

afterEach(cleanup);

test.each(['constructor', 'toString', '__proto__', 'unknown'])(
  'unknown error code %s shows the general text',
  (code) => {
    const { result } = renderHook(useErrorText);

    expect(result.current({ code })).toBe(coreErrorTexts.INTERNAL_ERROR);
  },
);

test('app texts stay available, with their own general error message', () => {
  const { result } = renderHook(useErrorText, {
    wrapper: ({ children }) => (
      <ErrorTextsProvider texts={{ INTERNAL_ERROR: 'Try again later.', APP_ERROR: 'That went wrong.' }}>
        {children}
      </ErrorTextsProvider>
    ),
  });

  expect(result.current({ code: 'APP_ERROR' })).toBe('That went wrong.');
  expect(result.current({ code: 'constructor' })).toBe('Try again later.');
});

test('without a general app text the general core text stays available', () => {
  const { result } = renderHook(useErrorText, {
    wrapper: ({ children }) => <ErrorTextsProvider texts={{}}>{children}</ErrorTextsProvider>,
  });

  expect(result.current(new Error('internal details'))).toBe(coreErrorTexts.INTERNAL_ERROR);
});

test('an explicitly registered error code constructor keeps its app text', () => {
  const { result } = renderHook(useErrorText, {
    wrapper: ({ children }) => (
      <ErrorTextsProvider texts={{ constructor: 'Known app error.' }}>{children}</ErrorTextsProvider>
    ),
  });

  expect(result.current({ code: 'constructor' })).toBe('Known app error.');
});

// Spec uitgaande-client AC-16: the texts for the partner errors, literally.
test.each([
  ['UPSTREAM_INVALID', coreErrorTexts.UPSTREAM_INVALID],
  ['UPSTREAM_UNAVAILABLE', coreErrorTexts.UPSTREAM_UNAVAILABLE],
  ['UPSTREAM_TIMEOUT', coreErrorTexts.UPSTREAM_TIMEOUT],
])('uitgaande-client/AC-16: %s shows the text from coreErrorTexts', (code, text) => {
  const texts: Readonly<Record<string, string>> = coreErrorTexts;
  const { result } = renderHook(useErrorText);

  expect(texts[code]).toBe(text);
  expect(result.current({ code })).toBe(text);
});

test('kit-app-parts/AC-14: an overridden NOT_FOUND gives the own text, FORBIDDEN keeps the kit text', () => {
  const texts = overrideTexts(coreErrorTexts, { NOT_FOUND: 'There is nothing here.' });
  const { result } = renderHook(useErrorText, {
    wrapper: ({ children }) => <ErrorTextsProvider texts={texts}>{children}</ErrorTextsProvider>,
  });

  expect(result.current({ code: 'NOT_FOUND' })).toBe('There is nothing here.');
  expect(result.current({ code: 'FORBIDDEN' })).toBe(coreErrorTexts.FORBIDDEN);
});
