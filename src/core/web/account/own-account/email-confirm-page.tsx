import { useSearch } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { useAccount } from '../provider.tsx';
import { Button } from '../../ui/button.tsx';
import { CenteredCard } from '../../ui/centered-card.tsx';
import { useErrorText } from '../../ui/error-texts.tsx';
import { Notice } from '../../ui/notice.tsx';
import { TextLink } from '../../ui/text-link.tsx';
import { useConfirmEmail } from './queries.ts';
import { emailConfirmSearch } from './search.ts';

type Outcome =
  { readonly kind: 'done'; readonly step: 'oud' | 'nieuw' } | { readonly kind: 'error'; readonly text: string };

// Spec eigen-account, AC-8 and AC-11: the link from the mail opens this screen; confirming is a POST on a click
// (framework §6: a GET link confirms nothing). Step 1 (old address) sends the link to the new address, step 2 changes
// the address. No props: the token comes from the address.
export function EmailConfirmPage(): ReactNode {
  const { token } = emailConfirmSearch.parse(useSearch({ strict: false }));
  const { paths, texts: all } = useAccount();
  const confirm = useConfirmEmail();
  const errorText = useErrorText();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const texts = all.account.confirmEmail;

  if (token === undefined) {
    return (
      <CenteredCard title={texts.title}>
        <Notice tone="error">{errorText({ code: 'EMAIL_LINK_INVALID' })}</Notice>
      </CenteredCard>
    );
  }
  const submit = () => {
    confirm.mutateAsync(token).then(
      ({ stap }) => {
        setOutcome({ kind: 'done', step: stap });
      },
      (error: unknown) => {
        setOutcome({ kind: 'error', text: errorText(error) });
      },
    );
  };
  const finished = outcome?.kind === 'done' ? outcome.step : null;
  return (
    <CenteredCard title={texts.title}>
      <div className="flex flex-col gap-4">
        {outcome?.kind === 'error' ? <Notice tone="error">{outcome.text}</Notice> : null}
        {finished === 'oud' ? <Notice>{texts.oldDone}</Notice> : null}
        {finished === 'nieuw' ? (
          <>
            <Notice>{texts.newDone}</Notice>
            <TextLink href={paths.account}>{texts.toAccount}</TextLink>
          </>
        ) : null}
        {finished === null ? (
          <Button disabled={confirm.isPending} onClick={submit}>
            {texts.submit}
          </Button>
        ) : null}
      </div>
    </CenteredCard>
  );
}
