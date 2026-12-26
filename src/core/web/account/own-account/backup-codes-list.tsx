import { useState } from 'react';
import { useAccount } from '../provider.tsx';
import { Button } from '../../ui/button.tsx';
import { useErrorText } from '../../ui/error-texts.tsx';
import { List, ListItem } from '../../ui/list.tsx';
import { Notice } from '../../ui/notice.tsx';

interface BackupCodesListProps {
  readonly codes: readonly string[];
  readonly onDone: () => Promise<void> | void;
}

// The recovery codes, shown once (ADR 0113 point 2): after enrolment (login screen) and after regenerating (/account).
// The button comes after the list, so the focus only reaches "Ik heb ze bewaard" after the codes (spec
// accountbeheer-uitbreiding).
export function BackupCodesList({ codes, onDone }: BackupCodesListProps) {
  const errorText = useErrorText();
  const { texts } = useAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = async () => {
    setBusy(true);
    setError(null);
    try {
      await onDone();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      {error === null ? null : <Notice tone="error">{error}</Notice>}
      <List>
        {codes.map((code) => (
          <ListItem key={code} title={<code>{code}</code>} />
        ))}
      </List>
      <Button busy={busy} onClick={() => void done()}>
        {texts.backupCodes.saved}
      </Button>
    </div>
  );
}
