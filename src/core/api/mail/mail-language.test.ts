import { DEFAULT_UI_LANGUAGE } from '../../shared/language.ts';
import { expect, test, vi } from 'vitest';
import { invitationMailTextSets, type AccountMailTexts } from '../../shared/account/mail-texts.ts';
import { defineAccountPaths } from '../../shared/account/paths.ts';
import { INVITATION_TTL_SECONDS, RESET_LINK_TTL_SECONDS, SESSION_IDLE_SECONDS } from '../../shared/limits.ts';
import { defineRoles } from '../../shared/roles.ts';
import { createAuth } from '../auth/index.ts';
import { env } from '../env.ts';
import { createApp } from '../http/create-app.ts';
import { startServer } from '../http/serve.ts';
import { startJobs } from '../jobs/index.ts';
import { runServer, type ServerConfig } from '../server.ts';
import { escapeHtml } from './layout.ts';
import { createSmtpMailer, type Mail, type SendMail } from './smtp.ts';
import { mailTextSets } from './texts.ts';

vi.mock('../auth/index.ts', { spy: true });
vi.mock('../db/index.ts', () => ({
  withUser: vi.fn(),
  withJob: vi.fn(),
  pingDatabase: vi.fn(),
  closeDatabase: vi.fn().mockResolvedValue(undefined),
  checkJobsDatabase: vi.fn().mockResolvedValue(undefined),
  purgeAppTables: vi.fn(),
}));
vi.mock('../env.ts', { spy: true });
vi.mock('../http/serve.ts', { spy: true });
vi.mock('../jobs/index.ts', { spy: true });
vi.mock('./smtp.ts', { spy: true });

const APP = 'Testapp';
const ORIGIN = 'https://app.example.test';
const USER = { name: 'Rita', email: 'rita@example.test' };
const NEW_EMAIL = 'new@example.test';
const URL = `${ORIGIN}/invitation?token=sample`;
const roles = defineRoles({});
const cases = [
  { language: 'en', other: 'nl', locale: 'en-GB' },
  { language: 'nl', other: 'en', locale: 'nl' },
] satisfies readonly { language: keyof typeof mailTextSets; other: keyof typeof mailTextSets; locale: string }[];

async function sentMails(mailLanguage: ServerConfig<object, string>['mailLanguage'], mailTexts: AccountMailTexts = {}) {
  vi.clearAllMocks();
  const sendMail = vi.fn<SendMail>().mockResolvedValue(undefined);
  vi.mocked(createSmtpMailer).mockReturnValue(sendMail);
  vi.mocked(env).mockReturnValue({
    appEnv: 'test',
    appOrigin: ORIGIN,
    apiHost: 'localhost',
    apiPort: 8787,
    shutdownTimeoutMs: 1000,
    databaseUrl: 'postgres://api@db.example.test/app',
    authDatabaseUrl: 'postgres://auth@db.example.test/app',
    jobsDatabaseUrl: 'postgres://jobs@db.example.test/app',
    authBaseUrl: ORIGIN,
    authSecret: 'mail-language-fixture-secret-with-enough-characters',
    smtpUrl: 'smtp://mail.example.test:2525',
    clientIpHeader: undefined,
    webDir: undefined,
  });
  vi.mocked(startJobs).mockReturnValue({ stop: () => Promise.resolve() });
  vi.mocked(startServer).mockResolvedValue({ port: 0, stop: () => Promise.resolve() });

  await runServer({
    appName: APP,
    sessionIdleSeconds: SESSION_IDLE_SECONDS,
    staySignedIn: false,
    devLogin: { roles, seedAccounts: { user: USER, admin: { name: 'Admin', email: 'admin@example.test' } } },
    account: { paths: defineAccountPaths({}), mailTexts },
    ...(mailLanguage === undefined ? {} : { mailLanguage }),
    createServices: () => ({}),
    buildApp: (deps) => createApp({ ...deps, roles }),
  });
  const [config] = vi.mocked(createAuth).mock.calls[0] ?? [];
  const auth = vi.mocked(createAuth).mock.results[0];
  const options = vi.mocked(startServer).mock.calls[0]?.[1];
  try {
    if (config === undefined || auth?.type !== 'return' || auth.value.mailing === null) {
      throw new Error('Expected the server to configure mail');
    }
    const { mailing } = auth.value;
    await mailing.resetPassword(USER, URL);
    await mailing.confirmOld(USER, NEW_EMAIL, 'sample');
    await mailing.verifyNew({ ...USER, email: NEW_EMAIL }, 'sample');
    await mailing.taken(USER, NEW_EMAIL);
    await mailing.changed(USER, NEW_EMAIL);
    await config.sendInvitation({ ...USER, url: URL });
    return sendMail.mock.calls.map(([mail]) => mail);
  } finally {
    await options?.onStopping?.();
    await options?.onStopped();
  }
}

function expected(language: keyof typeof mailTextSets) {
  const texts = mailTextSets[language];
  const invitation = invitationMailTextSets[language];
  const greeting = texts.greeting(USER.name);
  const fallback = texts.linkFallback;
  const hours = RESET_LINK_TTL_SECONDS / 3600;
  const days = INVITATION_TTL_SECONDS / 86_400;
  return [
    {
      subject: texts.passwordReset.subject(APP),
      body: [greeting, texts.passwordReset.intro(hours)],
      htmlOnly: [texts.passwordReset.action, fallback],
    },
    {
      subject: texts.confirmOld.subject,
      body: [greeting, texts.confirmOld.intro(APP, NEW_EMAIL), texts.confirmOld.action],
      htmlOnly: [fallback],
    },
    {
      subject: texts.verifyNew.subject,
      body: [greeting, texts.verifyNew.intro(APP), texts.verifyNew.action],
      htmlOnly: [fallback],
    },
    { subject: texts.addressTaken.subject, body: [greeting, texts.addressTaken.intro(APP, NEW_EMAIL)], htmlOnly: [] },
    { subject: texts.emailChanged.subject, body: [greeting, texts.emailChanged.intro(APP, NEW_EMAIL)], htmlOnly: [] },
    {
      subject: invitation.subject(APP),
      body: [invitation.greeting(USER.name), invitation.intro(APP), invitation.closing(days)],
      htmlOnly: [invitation.action, fallback],
    },
  ];
}

function expectMail(mail: Mail | undefined, copy: ReturnType<typeof expected>[number], locale: string): void {
  expect(mail?.subject).toBe(copy.subject);
  expect(mail?.html).toContain(`<html lang="${locale}">`);
  for (const text of copy.body) expect(mail?.text).toContain(text);
  for (const text of [...copy.body, ...copy.htmlOnly]) expect(mail?.html).toContain(escapeHtml(text));
}

test.each(cases)(
  'ui-language/AC-5: runServer sends all six mails in $language',
  async ({ language, other, locale }) => {
    const mails = await sentMails({
      texts: mailTextSets[language],
      invitationTexts: invitationMailTextSets[language],
      locale,
    });
    expect(mails).toHaveLength(6);
    expected(language).forEach((copy, index) => {
      expectMail(mails[index], copy, locale);
    });
    for (const mail of mails) {
      for (const { subject, body, htmlOnly } of expected(other)) {
        for (const text of [subject, ...body, ...htmlOnly]) {
          expect(mail.subject).not.toContain(text);
          expect(mail.text).not.toContain(text);
          expect(mail.html).not.toContain(escapeHtml(text));
        }
      }
    }
  },
);

test('ui-language/AC-5: app wording overrides the selected invitation set', async () => {
  const subject = (appName: string) => `Join ${appName}`;
  const mails = await sentMails(
    { texts: mailTextSets.en, invitationTexts: invitationMailTextSets.en, locale: 'en-GB' },
    { subject },
  );
  const invitation = expected('en').at(-1);
  if (invitation === undefined) throw new Error('Expected invitation copy');
  expectMail(mails.at(-1), { ...invitation, subject: subject(APP) }, 'en-GB');
});

test('ui-language/AC-5: an app without mailLanguage sends the mails of the default language', async () => {
  const defaults = await sentMails(undefined);
  const named = await sentMails({
    texts: mailTextSets[DEFAULT_UI_LANGUAGE],
    invitationTexts: invitationMailTextSets[DEFAULT_UI_LANGUAGE],
    locale: DEFAULT_UI_LANGUAGE,
  });
  expect(defaults).toStrictEqual(named);
});
