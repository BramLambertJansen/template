import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import type { z } from 'zod';
import type { sessionItem } from '../../../shared/account/contracts.ts';
import { AsyncView } from '../../ui/async-view.tsx';
import { Button } from '../../ui/button.tsx';
import { Card, CardContent } from '../../ui/card.tsx';
import { ConfirmDialog } from '../../ui/confirm-dialog.tsx';
import { Inline } from '../../ui/inline.tsx';
import { Notice } from '../../ui/notice.tsx';
import { Section } from '../../ui/section.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../ui/table.tsx';
import { Text } from '../../ui/text.tsx';
import { useFormat } from '../../ui/ui-language.tsx';
import { useAccount } from '../provider.tsx';
import { useRevokeOtherSessions, useRevokeSession } from './queries.ts';

type Session = z.output<typeof sessionItem>;
type Message = { readonly tone: 'info'; readonly text: string } | null;

function SessionRow({ session, onRevoke }: { session: Session; onRevoke: (session: Session) => void }) {
  const texts = useAccount().texts.account.sessions;
  const format = useFormat();
  const device = session.device ?? texts.unknownDevice;
  return (
    <TableRow>
      <TableCell>
        <Inline gap="sm">
          <Text as="span" weight="medium">
            {device}
          </Text>
          {session.current ? (
            <Text as="span" tone="muted">
              {texts.current}
            </Text>
          ) : null}
        </Inline>
      </TableCell>
      <TableCell label={texts.createdAt}>{format.dateTime(session.createdAt)}</TableCell>
      <TableCell label={texts.lastActive}>{format.dateTime(session.lastActiveAt)}</TableCell>
      <TableCell>
        {session.current ? null : (
          <Button
            variant="outline"
            aria-label={`${texts.revoke} ${device}`}
            onClick={() => {
              onRevoke(session);
            }}
          >
            {texts.revoke}
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}

function SessionsTable({ items, onRevoke }: { items: readonly Session[]; onRevoke: (session: Session) => void }) {
  const texts = useAccount().texts.account.sessions;
  return (
    <Table cards label={texts.title}>
      <TableHeader>
        <TableRow>
          <TableHead>{texts.device}</TableHead>
          <TableHead>{texts.createdAt}</TableHead>
          <TableHead>{texts.lastActive}</TableHead>
          <TableHead>
            <span className="sr-only">{texts.actions}</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((session) => (
          <SessionRow key={session.id} session={session} onRevoke={onRevoke} />
        ))}
      </TableBody>
    </Table>
  );
}

// A failed attempt shows the ConfirmDialog itself (prop error); the dialog stays open for a retry.
const ignoreShownInDialog = () => undefined;

// Spec eigen-account, AC-6 and AC-7: own sessions without tokens; ending always after confirmation; the own session has
// no button.
export function SessionsSection({ sessions }: { readonly sessions: UseQueryResult<{ readonly items: Session[] }> }) {
  const revoke = useRevokeSession();
  const revokeOthers = useRevokeOtherSessions();
  const [target, setTarget] = useState<Session | null>(null);
  const [othersOpen, setOthersOpen] = useState(false);
  const [message, setMessage] = useState<Message>(null);
  const texts = useAccount().texts.account.sessions;
  const confirmRevoke = (session: Session) => {
    revoke.mutateAsync(session.id).then(() => {
      setTarget(null);
      setMessage({ tone: 'info', text: texts.revokeDialog.done });
    }, ignoreShownInDialog);
  };
  const confirmOthers = () => {
    revokeOthers.mutateAsync().then(() => {
      setOthersOpen(false);
      setMessage({ tone: 'info', text: texts.revokeOthersDialog.done });
    }, ignoreShownInDialog);
  };
  return (
    <Section title={texts.title} landmark={false}>
      <Card>
        <CardContent className="flex flex-col gap-4">
          {message === null ? null : <Notice tone={message.tone}>{message.text}</Notice>}
          <AsyncView query={sessions}>
            {(data) => (
              <div className="flex min-w-0 flex-col gap-4">
                <SessionsTable
                  items={data.items}
                  onRevoke={(session) => {
                    setMessage(null);
                    setTarget(session);
                  }}
                />
                <div>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setMessage(null);
                      setOthersOpen(true);
                    }}
                  >
                    {texts.revokeOthers}
                  </Button>
                </div>
              </div>
            )}
          </AsyncView>
        </CardContent>
      </Card>
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open) setTarget(null);
        }}
        title={texts.revokeDialog.title}
        description={texts.revokeDialog.description(target?.device ?? texts.unknownDevice)}
        confirmLabel={texts.revokeDialog.confirm}
        busy={revoke.isPending}
        error={revoke.error}
        onConfirm={() => {
          if (target !== null) confirmRevoke(target);
        }}
      />
      <ConfirmDialog
        open={othersOpen}
        onOpenChange={setOthersOpen}
        title={texts.revokeOthersDialog.title}
        description={texts.revokeOthersDialog.description}
        confirmLabel={texts.revokeOthersDialog.confirm}
        busy={revokeOthers.isPending}
        error={revokeOthers.error}
        onConfirm={confirmOthers}
      />
    </Section>
  );
}
