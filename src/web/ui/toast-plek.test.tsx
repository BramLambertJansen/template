import { expect, test } from 'vitest';
import * as barrel from './index.ts';

// One place for notices (spec schillen): the barrel no longer exports Toaster; an own <Toaster /> fails the typecheck.
// The shell switch itself is tested by src/core/web/ui/toast.test.tsx.
test('schillen/AC-15: Toaster is not an export of src/web/ui/index.ts', () => {
  expect(Object.keys(barrel)).not.toContain('Toaster');
  expect(Object.keys(barrel)).toContain('ToastProvider');
});
