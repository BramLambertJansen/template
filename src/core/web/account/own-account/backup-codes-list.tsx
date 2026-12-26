import type { ReactNode } from 'react';

interface BackupCodesListProps {
  readonly codes: readonly string[];
  readonly onDone: () => Promise<void> | void;
}

// Stub (spec account-module, PR 5): not built.
export const BackupCodesList: (props: BackupCodesListProps) => ReactNode = () => null;
