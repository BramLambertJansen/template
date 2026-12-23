import { createTransport } from 'nodemailer';

export interface Mail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  // HTML version next to the text (renderMail in layout.ts); without it only text.
  readonly html?: string;
}

export type SendMail = (mail: Mail) => Promise<void>;

// A hanging mail server may not hold a route (and so no transaction or connection).
export const SMTP_TIMEOUTS = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 } as const;

export interface SmtpMailerOptions {
  // Mandatory, so that no caller sends plaintext by omission: only a local mail server may do without TLS.
  readonly requireTls: boolean;
}

// Locally and in the runner: Mailpit (framework §3, port Email). Per app an SMTP service through SMTP_URL.
// With requireTls, sending to a server without STARTTLS fails before the login and the mail.
export function createSmtpMailer(smtpUrl: string, from: string, { requireTls }: SmtpMailerOptions): SendMail {
  const transport = createTransport({ url: smtpUrl, ...SMTP_TIMEOUTS, ...(requireTls ? { requireTLS: true } : {}) });
  return async (mail) => {
    await transport.sendMail({ from, ...mail });
  };
}
