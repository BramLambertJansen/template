import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createAccountContracts } from '../../../shared/account/contracts.ts';
import { defineAccountPaths } from '../../../shared/account/paths.ts';
import { definePermissions } from '../../../shared/can.ts';
import { defineRoles } from '../../../shared/roles.ts';
import { accountTexts } from '../../copy/account.ts';
import { coreErrorTexts } from '../../copy/errors.ts';
import { overrideTexts } from '../../copy/override.ts';
import { ErrorTextsProvider } from '../../ui/error-texts.tsx';
import { createAccountWeb } from '../create-account-web.ts';
import { AccountProvider } from '../provider.tsx';
import { BackupCodesList } from './backup-codes-list.tsx';

// Spec account-module, "Own account (PR 5)": the list reads its text through useAccount(), so it also works on the login
// page of the app.
afterEach(cleanup);

describe('BackupCodesList', () => {
  test('account-module/AC-69: it shows backupCodes.saved in force', async () => {
    const roles = defineRoles({});
    const account = createAccountWeb({
      permissions: definePermissions(roles, {}),
      contracts: createAccountContracts(roles),
      paths: defineAccountPaths({}),
      texts: overrideTexts(accountTexts, { backupCodes: { saved: 'Ze liggen in de kluis' } }),
      roleLabels: { user: 'Gebruiker', admin: 'Beheerder' },
    });
    const done = vi.fn<() => void>();

    render(
      <ErrorTextsProvider texts={coreErrorTexts}>
        <AccountProvider account={account}>
          <BackupCodesList codes={['code-een', 'code-twee']} onDone={done} />
        </AccountProvider>
      </ErrorTextsProvider>,
    );

    const button = screen.queryByRole('button', { name: 'Ze liggen in de kluis' });
    expect(button).not.toBeNull();
    expect(screen.getByText('code-een')).toBeDefined();
    expect(screen.getByText('code-twee')).toBeDefined();
    if (button !== null) fireEvent.click(button);
    await waitFor(() => {
      expect(done).toHaveBeenCalledTimes(1);
    });
  });
});
