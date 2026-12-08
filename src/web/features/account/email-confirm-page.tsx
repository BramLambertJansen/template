import { useState } from 'react';
import { errorTexts } from '#web/copy/errors.ts';
import { copy } from '#web/copy/ui.ts';
import { Button, CenteredCard, Notice, TextLink, useErrorText } from '#web/ui/index.ts';
import { useConfirmEmail } from './queries.ts';

type Outcome =
  { readonly kind: 'done'; readonly step: 'oud' | 'nieuw' } | { readonly kind: 'error'; readonly text: string };

// Spec eigen-account, AC-8 and AC-11: the link from the mail opens this screen; confirming is a POST on a click
// (framework §6: a GET link confirms nothing). Step 1 (old address) sends the link to the new address, step 2 changes
// the address.
export function EmailConfirmPage({ token }: { readonly token: string | undefined }) {
  const confirm = useConfirmEmail();
  const errorText = useErrorText();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const texts = copy.account.confirmEmail;

  if (token === undefined) {
    return (
      <CenteredCard title={texts.title}>
        <Notice tone="error">{errorTexts.EMAIL_LINK_INVALID}</Notice>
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
            <TextLink href="/account">{texts.toAccount}</TextLink>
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
