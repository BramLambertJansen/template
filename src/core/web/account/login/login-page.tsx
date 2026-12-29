import { useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { z } from 'zod';
import { ApiError } from '../../lib/api-client.ts';
import { createAuthApi } from '../../lib/auth.ts';
import { Button } from '../../ui/button.tsx';
import { CenteredCard } from '../../ui/centered-card.tsx';
import { FormCheckboxField } from '../../ui/form-checkbox-field.tsx';
import { Form, FormField, useZodForm } from '../../ui/form.tsx';
import { Input } from '../../ui/input.tsx';
import { Notice } from '../../ui/notice.tsx';
import { PasswordInput } from '../../ui/password-input.tsx';
import { QrCode } from '../../ui/qr-code.tsx';
import { BackupCodesList } from '../own-account/backup-codes-list.tsx';
import { useAccount } from '../provider.tsx';
import { useFinishLogin } from './queries.ts';
import { loginSearch } from './search.ts';
import { useAccountSchemas } from '../use-account-schemas.ts';

// Login (spec accountbeheer) in steps within one route: password → code (admin with TOTP) or enrolment (admin without
// TOTP). Password, TOTP key and recovery codes stay in the memory of this page, never in the URL or storage. Recovery
// codes (ADR 0113): after the first correct code at enrolment the screen "Herstelcodes"; at login a recovery code can
// replace TOTP. When the pending sign-in or the session is gone at a code, the password form returns with that notice.

type Step =
  // `ended`: back here because the sign-in or session was gone.
  | { readonly kind: 'credentials'; readonly ended: boolean }
  | { readonly kind: 'totp' }
  | { readonly kind: 'backupCode' }
  | { readonly kind: 'setup'; readonly totpURI: string; readonly backupCodes: readonly string[] }
  | { readonly kind: 'backupCodes'; readonly codes: readonly string[] };

interface CredentialsProps {
  readonly onStep: (step: Step) => void;
  readonly finish: () => Promise<void>;
  // "Stay signed in on this device" (spec stay-signed-in): kept in the memory of the page for the code that follows.
  readonly choice: RefObject<boolean>;
}

function Credentials({ onStep, finish, choice }: CredentialsProps) {
  const { texts, staySignedIn: offered } = useAccount();
  const { signInInput } = useAccountSchemas();
  const form = useZodForm(signInInput, { email: '', password: '', staySignedIn: false });
  const submit = async ({ email, password, staySignedIn }: z.output<typeof signInInput>) => {
    choice.current = staySignedIn;
    const auth = createAuthApi(window.location.origin);
    if ((await auth.signIn(email, password, staySignedIn)) === 'totp') {
      onStep({ kind: 'totp' });
      return;
    }
    try {
      await finish();
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'MFA_REQUIRED')) throw error;
      // Admin without TOTP (spec accounts/AC-4): enrol first; Better Auth asks for the password for that.
      onStep({ kind: 'setup', ...(await auth.enableTotp(password)) });
    }
  };
  return (
    <Form form={form} onSubmit={submit} submitLabel={texts.login.submit}>
      <FormField form={form} name="email" label={texts.login.email}>
        {(field) => <Input {...field} type="email" autoComplete="username" autoFocus />}
      </FormField>
      <FormField form={form} name="password" label={texts.login.passwordLabel}>
        {(field) => (
          <PasswordInput {...field} autoComplete="current-password" visibilityLabel={texts.login.visibilityLabel} />
        )}
      </FormField>
      {offered ? (
        <FormCheckboxField
          form={form}
          name="staySignedIn"
          label={texts.login.staySignedIn}
          description={texts.login.staySignedInHint}
        />
      ) : null}
    </Form>
  );
}

interface CodeStep {
  // Only that a code was accepted, never the code. Kept by the page, so it holds when the user switches forms.
  readonly accepted: RefObject<boolean>;
  readonly finish: () => Promise<void>;
  readonly onEnded: () => void;
  // The choice of the password form; setting up two-step verification (admins only) does not send it.
  readonly staySignedIn: () => boolean;
}

// The submit of every code form. An accepted code has used up the pending sign-in, so a retry only does what follows.
async function submitCode(send: () => Promise<void>, { accepted, finish, onEnded }: CodeStep): Promise<void> {
  try {
    if (!accepted.current) {
      await send();
      accepted.current = true;
    }
    await finish();
  } catch (error) {
    if (!(error instanceof ApiError && error.code === 'UNAUTHENTICATED')) throw error;
    onEnded();
  }
}

// autoFocus only if the field is the first on the screen (at enrolment the QR code comes first).
function CodeForm({
  submitLabel,
  step,
  autoFocus = true,
}: {
  submitLabel: string;
  step: CodeStep;
  autoFocus?: boolean;
}) {
  const { texts } = useAccount();
  const { totpInput } = useAccountSchemas();
  const form = useZodForm(totpInput, { code: '' });
  const submit = ({ code }: { code: string }) =>
    submitCode(() => createAuthApi(window.location.origin).verifyTotp(code, step.staySignedIn()), step);
  return (
    <Form form={form} onSubmit={submit} submitLabel={submitLabel}>
      <FormField form={form} name="code" label={texts.totp.code}>
        {(field) => (
          <Input {...field} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus={autoFocus} />
        )}
      </FormField>
    </Form>
  );
}

// Log in with a recovery code instead of TOTP; the same completion as after a TOTP code.
function BackupCodeForm({ step, onStep }: { step: CodeStep; onStep: (step: Step) => void }) {
  const { texts } = useAccount();
  const { backupCodeInput } = useAccountSchemas();
  const form = useZodForm(backupCodeInput, { code: '' });
  const submit = ({ code }: { code: string }) =>
    submitCode(() => createAuthApi(window.location.origin).verifyBackupCode(code, step.staySignedIn()), step);
  return (
    <div className="flex flex-col gap-4">
      <Form form={form} onSubmit={submit} submitLabel={texts.backupCode.submit}>
        <FormField form={form} name="code" label={texts.backupCode.code}>
          {(field) => <Input {...field} autoComplete="off" autoCapitalize="off" spellCheck={false} autoFocus />}
        </FormField>
      </Form>
      <Button
        variant="ghost"
        onClick={() => {
          onStep({ kind: 'totp' });
        }}
      >
        {texts.backupCode.useTotp}
      </Button>
    </div>
  );
}

function TotpSetup({ totpURI, step }: { totpURI: string; step: CodeStep }) {
  const { texts } = useAccount();
  const [showKey, setShowKey] = useState(false);
  const secret = new URL(totpURI).searchParams.get('secret') ?? '';
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-center">
        <QrCode value={totpURI} label={texts.totpSetup.qrLabel} />
      </div>
      {showKey ? (
        <Notice>
          {texts.totpSetup.keyLabel}: <code className="break-all">{secret}</code>
        </Notice>
      ) : (
        <Button
          variant="ghost"
          onClick={() => {
            setShowKey(true);
          }}
        >
          {texts.totpSetup.showKey}
        </Button>
      )}
      <CodeForm submitLabel={texts.totpSetup.submit} step={step} autoFocus={false} />
    </div>
  );
}

// One notice: an ended sign-in goes first; otherwise the first that the address asks for, in a fixed order.
function SignInCard({ ended, ...credentials }: CredentialsProps & { readonly ended: boolean }) {
  const { texts } = useAccount();
  const { ingesteld: enrolled, gewijzigd: changed, sessie: session } = loginSearch.parse(useSearch({ strict: false }));
  const fromAddress =
    enrolled === true
      ? texts.login.passwordSet
      : changed === true
        ? texts.login.passwordChanged
        : session === 'verlopen'
          ? texts.login.sessionExpired
          : null;
  const notice = ended ? texts.login.sessionExpired : fromAddress;
  const status = useRef<HTMLParagraphElement>(null);

  // The form the user was on is gone: the focus goes to the reason (spec accountbeheer, accessibility). As an effect it
  // runs after the autoFocus of the email field.
  useEffect(() => {
    if (ended) status.current?.focus();
  }, [ended]);

  return (
    <CenteredCard title={texts.login.title}>
      <div className="flex flex-col gap-6">
        {notice === null ? null : <Notice focusRef={ended ? status : undefined}>{notice}</Notice>}
        <Credentials {...credentials} />
      </div>
    </CenteredCard>
  );
}

// No props: the input comes from the address and useAccount().
export function LoginPage(): ReactNode {
  const { texts } = useAccount();
  const { redirect } = loginSearch.parse(useSearch({ strict: false }));
  const [step, setStep] = useState<Step>({ kind: 'credentials', ended: false });
  const finish = useFinishLogin(redirect);
  const accepted = useRef(false);
  const onEnded = () => {
    accepted.current = false;
    setStep({ kind: 'credentials', ended: true });
  };
  const choice = useRef(false);
  const codeStep: CodeStep = { accepted, finish, onEnded, staySignedIn: () => choice.current };

  if (step.kind === 'totp') {
    return (
      <CenteredCard title={texts.totp.title} description={texts.totp.explanation}>
        <div className="flex flex-col gap-4">
          <CodeForm submitLabel={texts.totp.submit} step={codeStep} />
          <Button
            variant="ghost"
            onClick={() => {
              setStep({ kind: 'backupCode' });
            }}
          >
            {texts.totp.useBackupCode}
          </Button>
        </div>
      </CenteredCard>
    );
  }
  if (step.kind === 'backupCode') {
    return (
      <CenteredCard title={texts.backupCode.title} description={texts.backupCode.explanation}>
        <BackupCodeForm step={codeStep} onStep={setStep} />
      </CenteredCard>
    );
  }
  if (step.kind === 'setup') {
    const { backupCodes } = step;
    // Only after the first correct TOTP code: then TOTP is active and the codes apply.
    const showCodes = () => {
      setStep({ kind: 'backupCodes', codes: backupCodes });
      return Promise.resolve();
    };
    return (
      <CenteredCard title={texts.totpSetup.title} description={texts.totpSetup.explanation}>
        <TotpSetup totpURI={step.totpURI} step={{ ...codeStep, finish: showCodes, staySignedIn: () => false }} />
      </CenteredCard>
    );
  }
  if (step.kind === 'backupCodes') {
    return (
      <CenteredCard title={texts.backupCodes.title} description={texts.backupCodes.explanation}>
        <BackupCodesList codes={step.codes} onDone={finish} />
      </CenteredCard>
    );
  }
  return <SignInCard ended={step.ended} onStep={setStep} finish={finish} choice={choice} />;
}
