import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { createAccountContracts } from '../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { validationTextSets } from '../../shared/account/validation-texts.ts';
import { definePermissions } from '../../shared/can.ts';
import { defineRoles } from '../../shared/roles.ts';
import { accountTexts } from '../copy/account.ts';
import { createQueryClient } from '../lib/query.ts';
import { ToastProvider } from '../ui/toast.tsx';
import { createAccountWeb } from './create-account-web.ts';
import { NameSection } from './own-account/name-section.tsx';
import { AccountProvider } from './provider.tsx';
import { useAccountSchemas } from './use-account-schemas.ts';

afterEach(cleanup);

function provider(language: 'en' | 'nl') {
  const roles = defineRoles({});
  const account = createAccountWeb({
    permissions: definePermissions(roles, {}),
    contracts: createAccountContracts(roles, validationTextSets[language]),
    paths: defineAccountPaths({}),
    texts: accountTexts,
    roleLabels: {},
  });
  return ({ children }: { readonly children: ReactNode }) => (
    <AccountProvider account={account}>
      <QueryClientProvider client={createQueryClient()}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    </AccountProvider>
  );
}

describe('ui-language/AC-6: the account screens validate with the texts of the registered contracts', () => {
  test.each(['en', 'nl'] as const)('the form schemas are made from the %s set of the contracts', (language) => {
    const { result } = renderHook(useAccountSchemas, { wrapper: provider(language) });

    const issues = result.current.loginInput.safeParse({ email: '', password: 'p' }).error?.issues;
    expect(issues?.map((issue) => issue.message)).toStrictEqual([validationTextSets[language].email]);
  });

  test('the schemas are the same objects on the next render', () => {
    const { result, rerender } = renderHook(useAccountSchemas, { wrapper: provider('en') });
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
  });

  test.each(['en', 'nl'] as const)('the name form shows the field error of the %s set', async (language) => {
    const Wrapper = provider(language);
    render(
      <Wrapper>
        <NameSection name="Bea" />
      </Wrapper>,
    );

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button'));

    expect(await screen.findByText(validationTextSets[language].name)).toBeDefined();
  });
});
