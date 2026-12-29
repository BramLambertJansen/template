import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MAIL_BACKOFF_SECONDS, MAIL_CLAIM_BATCH, MAIL_LEASE_SECONDS, MAIL_MAX_ATTEMPTS } from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { AccountAlreadyActiveError, AccountNotFoundError } from '../auth/invitations.ts';
import { MailSendError } from '../auth/mail-outcome.ts';
import type { Tx, WithJob, WithJobOptions } from '../db/types.ts';
import { coreJobs } from './core-jobs.ts';
import type { JobDefinition } from './runner.ts';

// The mail job `core.mail` (spec mail-outbox, part B, outbox/AC-47): one row per claim, `app.claim_mail(1, lease, max)`
// via the try variant of withJob, sending outside any transaction, marking with the waiting variant and the `attempts`
// from the claim. Without a database: a fake withJob records each SQL call and answers like the functions of part A.
// The job is taken from `coreJobs` (where the spec registers it), so file name and exports of mail-job.ts stay free.
// Open in the spec, fixed here: sendCoreMail throws AccountNotFoundError, AccountAlreadyActiveError or MailSendError
// and the job maps them to NOT_FOUND, ALREADY_ACTIVE and SMTP_ERROR; any other becomes INTERNAL_ERROR (with backoff).

// The text and the parameters of a drizzle `sql` object, without a driver or dialect (core/api/jobs does not import
// them): a StringChunk has `value: string[]`, a Param `value` + `encoder`, a nested sql `queryChunks`.
interface Rendered {
  readonly text: string[];
  readonly params: unknown[];
}
function render(chunk: unknown, out: Rendered): void {
  if (typeof chunk === 'object' && chunk !== null) {
    const nested: unknown = Reflect.get(chunk, 'queryChunks');
    if (Array.isArray(nested)) {
      for (const inner of nested) render(inner, out);
      return;
    }
    const value: unknown = Reflect.get(chunk, 'value');
    if (Array.isArray(value) && value.every((part) => typeof part === 'string')) {
      out.text.push(value.join(''));
      return;
    }
    if (Reflect.has(chunk, 'encoder')) {
      out.params.push(value);
      out.text.push('?');
      return;
    }
  }
  out.params.push(chunk);
  out.text.push('?');
}
function describeQuery(query: unknown): { sql: string; params: unknown[] } {
  const out: Rendered = { text: [], params: [] };
  render(query, out);
  return { sql: out.text.join(''), params: out.params };
}

interface Call {
  readonly kind: 'claim' | 'sent' | 'failed' | 'other';
  readonly params: readonly unknown[];
  readonly options: WithJobOptions | undefined;
}

interface Waiting {
  readonly userId: string;
  readonly attempts: number;
}

interface Harness {
  readonly events: string[];
  readonly calls: Call[];
  readonly run: () => Promise<void>;
  readonly sendCoreMail: ReturnType<typeof vi.fn<(mail: { kind: string; userId: string }) => Promise<void>>>;
}

function kindOf(text: string): Call['kind'] {
  if (text.includes('claim_mail')) return 'claim';
  if (text.includes('mark_mail_sent')) return 'sent';
  if (text.includes('mark_mail_failed')) return 'failed';
  return 'other';
}

interface Options {
  // The rows the database still has; every claim takes the next one.
  readonly waiting: readonly Waiting[];
  // What marking returns (false: lease lost).
  readonly marks?: boolean;
  // A claim that does not run (another instance claims): ran: false.
  readonly claimRuns?: boolean;
}

function build(options: Options, send: (mail: { kind: string; userId: string }) => Promise<void>): Harness {
  const events: string[] = [];
  const calls: Call[] = [];
  const queue = [...options.waiting];
  let nextId = 1;
  const marks = options.marks ?? true;
  const withJob: WithJob = async <T>(
    _job: unknown,
    work: (tx: Tx) => Promise<T>,
    withOptions?: WithJobOptions,
  ): Promise<{ ran: true; value: T } | { ran: false }> => {
    if (options.claimRuns === false && withOptions?.wait !== true) return { ran: false };
    const tx = unsafeCast<Tx>(
      {
        execute: (query: unknown) => {
          const { sql: text, params } = describeQuery(query);
          const kind = kindOf(text);
          calls.push({ kind, params, options: withOptions });
          events.push(kind);
          if (kind === 'claim') {
            const row = queue.shift();
            if (row === undefined) return Promise.resolve({ rows: [] });
            const id = String(nextId);
            nextId += 1;
            return Promise.resolve({
              rows: [{ id, kind: 'core.invitation', user_id: row.userId, recipient: null, attempts: row.attempts }],
            });
          }
          // The column name depends on the query (alias or function name): all common forms are present.
          return Promise.resolve({ rows: [{ ok: marks, mark_mail_sent: marks, mark_mail_failed: marks }] });
        },
      },
      'test: only execute is used by the mail job',
    );
    return { ran: true, value: await work(tx) };
  };
  const sendCoreMail = vi.fn<(mail: { kind: string; userId: string }) => Promise<void>>(async (mail) => {
    events.push('send');
    await send(mail);
  });
  const job = coreJobs({
    purgeExpired: () => Promise.resolve({}),
    purgeAppTables: () => Promise.resolve({}),
    sendCoreMail,
  }).find((candidate): candidate is JobDefinition => candidate.name === 'core.mail');
  if (job === undefined) throw new Error('core.mail is missing from coreJobs');
  return {
    events,
    calls,
    sendCoreMail,
    run: () => job.run({ withJob, signal: new AbortController().signal, log }),
  };
}

const ok = () => Promise.resolve();
const rows = (count: number, attempts = 1): Waiting[] =>
  Array.from({ length: count }, (_, index) => ({ userId: `u${String(index + 1)}`, attempts }));

// Everything the job writes via deps.log (the runner passes the same log as config.log), as JSON text.
let logged: string[] = [];
const log = (line: Readonly<Record<string, unknown>>): void => {
  logged.push(JSON.stringify(line));
};
beforeEach(() => {
  logged = [];
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('one row per claim', () => {
  test('outbox/AC-47: a round with 3 waiting rows claims with p_limit 1 and p_max_attempts MAIL_MAX_ATTEMPTS, each time after marking the previous one', async () => {
    const { events, calls, run } = build({ waiting: rows(3) }, ok);

    await run();

    expect(events).toStrictEqual([
      'claim',
      'send',
      'sent',
      'claim',
      'send',
      'sent',
      'claim',
      'send',
      'sent',
      'claim', // the first claim without a row ends the round
    ]);
    const claims = calls.filter((call) => call.kind === 'claim');
    expect(claims).toHaveLength(4);
    for (const claim of claims) expect(claim.params).toStrictEqual([1, MAIL_LEASE_SECONDS, MAIL_MAX_ATTEMPTS]);
  });

  test('outbox/AC-47: the round stops after MAIL_CLAIM_BATCH claims, even if rows are still waiting', async () => {
    const { events, sendCoreMail, run } = build({ waiting: rows(MAIL_CLAIM_BATCH + 5) }, ok);

    await run();

    expect(events.filter((event) => event === 'claim')).toHaveLength(MAIL_CLAIM_BATCH);
    expect(sendCoreMail).toHaveBeenCalledTimes(MAIL_CLAIM_BATCH);
  });

  test('outbox/AC-47: without a waiting row: one claim, nothing sent, nothing marked', async () => {
    const { events, sendCoreMail, run } = build({ waiting: [] }, ok);

    await run();

    expect(events).toStrictEqual(['claim']);
    expect(sendCoreMail).not.toHaveBeenCalled();
  });

  test('outbox/AC-47: claiming via the try variant of withJob, marking via the waiting variant ({ wait: true })', async () => {
    const { calls, run } = build({ waiting: rows(1) }, ok);

    await run();

    const claim = calls.find((call) => call.kind === 'claim');
    const sent = calls.find((call) => call.kind === 'sent');
    expect(claim?.options?.wait).not.toBe(true);
    expect(sent?.options?.wait).toBe(true);
  });

  test('outbox/AC-47: a claim that does not run (another instance claims) skips the round without an error or a send', async () => {
    const { events, sendCoreMail, run } = build({ waiting: rows(2), claimRuns: false }, ok);

    await expect(run()).resolves.toBeUndefined();

    expect(events).toStrictEqual([]);
    expect(sendCoreMail).not.toHaveBeenCalled();
  });

  test('outbox/AC-47: the send gets kind and user of the claimed row and happens outside any withJob transaction', async () => {
    const { events, sendCoreMail, run } = build({ waiting: rows(1) }, ok);

    await run();

    expect(sendCoreMail).toHaveBeenCalledWith({ kind: 'core.invitation', userId: 'u1' });
    // Between the end of the claim transaction and the start of marking: no SQL at all during sending.
    expect(events.indexOf('send')).toBe(events.indexOf('claim') + 1);
    expect(events.indexOf('sent')).toBe(events.indexOf('send') + 1);
  });

  test('outbox/AC-47: marking gets the id and the attempts from the claim as p_attempt', async () => {
    const { calls, run } = build({ waiting: [{ userId: 'u1', attempts: 3 }] }, ok);

    await run();

    const sent = calls.find((call) => call.kind === 'sent');
    expect(sent?.params).toStrictEqual(['1', 3]);
  });
});

describe('outcomes and backoff', () => {
  test.each([
    [1, MAIL_BACKOFF_SECONDS[0]],
    [2, MAIL_BACKOFF_SECONDS[1]],
    [3, MAIL_BACKOFF_SECONDS[2]],
    [4, MAIL_BACKOFF_SECONDS[3]],
    [5, MAIL_BACKOFF_SECONDS[3]],
    [6, MAIL_BACKOFF_SECONDS[3]],
    [99, MAIL_BACKOFF_SECONDS[3]],
  ])(
    'outbox/AC-47: a failed send after attempt %i gives backoff %i seconds (never undefined)',
    async (attempts, backoff) => {
      const { calls, run } = build({ waiting: [{ userId: 'u1', attempts }] }, () =>
        Promise.reject(new MailSendError()),
      );

      await run();

      const failed = calls.find((call) => call.kind === 'failed');
      expect(backoff).toBeTypeOf('number');
      expect(failed?.params).toStrictEqual(['1', attempts, 'SMTP_ERROR', MAIL_MAX_ATTEMPTS, backoff]);
    },
  );

  test('outbox/AC-47: the backoff after attempt 5 or higher is MAIL_BACKOFF_SECONDS[3]', () => {
    expect(MAIL_BACKOFF_SECONDS).toHaveLength(4);
    expect(MAIL_MAX_ATTEMPTS).toBe(5);
  });

  test.each([
    ['AccountNotFoundError', () => Promise.reject(new AccountNotFoundError()), 'NOT_FOUND'],
    ['AccountAlreadyActiveError', () => Promise.reject(new AccountAlreadyActiveError()), 'ALREADY_ACTIVE'],
    ['MailSendError', () => Promise.reject(new MailSendError()), 'SMTP_ERROR'],
    ['an unexpected error', () => Promise.reject(new Error('lock timeout')), 'INTERNAL_ERROR'],
  ])('outbox/AC-47: %s becomes error code %s from the fixed list', async (_label, fail, code) => {
    const { calls, run } = build({ waiting: rows(1) }, fail);

    await run();

    expect(calls.filter((call) => call.kind === 'sent')).toHaveLength(0);
    expect(calls.find((call) => call.kind === 'failed')?.params[2]).toBe(code);
  });

  test('outbox/AC-47: an error on one row does not stop the round: the next row is still claimed and sent', async () => {
    let first = true;
    const { events, run } = build({ waiting: rows(2) }, () => {
      if (!first) return Promise.resolve();
      first = false;
      return Promise.reject(new MailSendError());
    });

    await run();

    expect(events).toStrictEqual(['claim', 'send', 'failed', 'claim', 'send', 'sent', 'claim']);
  });
});

describe('lease lost and log lines', () => {
  test('outbox/AC-37: if marking gives false, the job logs lease_lost and simply goes on with the next row', async () => {
    const { events, run } = build({ waiting: rows(2), marks: false }, ok);

    await run();

    expect(logged.join('\n')).toContain('lease_lost');
    expect(events.filter((event) => event === 'send')).toHaveLength(2);
  });

  test('outbox/AC-25: log lines of the job contain no address, link, token or text of an error', async () => {
    const secret = '550 rita@example.test: rejected https://app.example.test/uitnodiging?token=mail-token-value';
    const { run } = build({ waiting: rows(2), marks: false }, () => Promise.reject(new Error(secret)));

    await run();

    const text = logged.join('\n');
    for (const forbidden of ['rita@example.test', 'rejected', 'mail-token-value', 'uitnodiging?token', '550 rita']) {
      expect(text).not.toContain(forbidden);
    }
  });

  test('outbox/AC-25: also after a successful send there is no address or token in the log', async () => {
    const { run } = build({ waiting: rows(1), marks: false }, ok);

    await run();

    const text = logged.join('\n');
    expect(text).not.toContain('@');
    expect(text).not.toContain('token=');
  });
});
