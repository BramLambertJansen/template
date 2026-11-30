import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { MAIL_BACKOFF_SECONDS, MAIL_CLAIM_BATCH, MAIL_LEASE_SECONDS, MAIL_MAX_ATTEMPTS } from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import { AccountAlreadyActiveError, AccountNotFoundError } from '../auth/invitations.ts';
import { MailSendError } from '../auth/mail-outcome.ts';
import type { Tx, WithJob, WithJobOptions } from '../db/types.ts';
import { coreJobs } from './core-jobs.ts';
import type { JobDefinition } from './runner.ts';

// De mail-taak `core.mail` (spec mail-outbox, deel B, outbox/AC-47): één rij per claim, `app.claim_mail(1, lease, max)` via de
// try-variant van withJob, verzenden buiten elke transactie, markeren met de wachtende variant en de `attempts` uit de claim.
// Zonder database: een nagebootste withJob legt elke SQL-aanroep vast en antwoordt als de functies uit deel A. De taak wordt via
// `coreJobs` opgehaald (de plek waar de spec hem registreert), zodat de bestandsnaam en exports van mail-job.ts vrij blijven.
// Open in de spec, hier vastgelegd: sendCoreMail gooit AccountNotFoundError, AccountAlreadyActiveError of MailSendError en de
// taak vertaalt die naar NOT_FOUND, ALREADY_ACTIVE en SMTP_ERROR; elke andere fout wordt INTERNAL_ERROR (met backoff).

// De tekst en de parameters van een drizzle-`sql`-object, zonder driver of dialect (core/api/jobs importeert die niet): een
// StringChunk heeft `value: string[]`, een Param `value` + `encoder`, een geneste sql `queryChunks`.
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
  // De rijen die de database nog heeft; elke claim neemt de eerstvolgende.
  readonly waiting: readonly Waiting[];
  // Wat markeren teruggeeft (false: lease verloren).
  readonly marks?: boolean;
  // Een claim die niet draait (andere instantie claimt): ran: false.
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
          // De naam van de kolom hangt van de query af (alias of functienaam): alle gangbare vormen zijn aanwezig.
          return Promise.resolve({ rows: [{ ok: marks, mark_mail_sent: marks, mark_mail_failed: marks }] });
        },
      },
      'test: alleen execute wordt door de mail-taak gebruikt',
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
  if (job === undefined) throw new Error('core.mail ontbreekt in coreJobs');
  return {
    events,
    calls,
    sendCoreMail,
    run: () => job.run({ withJob, signal: new AbortController().signal }),
  };
}

const ok = () => Promise.resolve();
const rows = (count: number, attempts = 1): Waiting[] =>
  Array.from({ length: count }, (_, index) => ({ userId: `u${String(index + 1)}`, attempts }));

// Alles wat de taak naar de console schrijft (de runner logt JSON-regels met console.log).
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  const collect = (...args: unknown[]) => {
    logged.push(args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
  };
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation(collect);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('één rij per claim', () => {
  test('outbox/AC-47: een ronde met 3 wachtende rijen claimt met p_limit 1 en p_max_attempts MAIL_MAX_ATTEMPTS, steeds na het markeren van de vorige', async () => {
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
      'claim', // de eerste claim zonder rij beëindigt de ronde
    ]);
    const claims = calls.filter((call) => call.kind === 'claim');
    expect(claims).toHaveLength(4);
    for (const claim of claims) expect(claim.params).toStrictEqual([1, MAIL_LEASE_SECONDS, MAIL_MAX_ATTEMPTS]);
  });

  test('outbox/AC-47: de ronde stopt na MAIL_CLAIM_BATCH claims, ook als er nog rijen wachten', async () => {
    const { events, sendCoreMail, run } = build({ waiting: rows(MAIL_CLAIM_BATCH + 5) }, ok);

    await run();

    expect(events.filter((event) => event === 'claim')).toHaveLength(MAIL_CLAIM_BATCH);
    expect(sendCoreMail).toHaveBeenCalledTimes(MAIL_CLAIM_BATCH);
  });

  test('outbox/AC-47: zonder wachtende rij: één claim, niets verstuurd, niets gemarkeerd', async () => {
    const { events, sendCoreMail, run } = build({ waiting: [] }, ok);

    await run();

    expect(events).toStrictEqual(['claim']);
    expect(sendCoreMail).not.toHaveBeenCalled();
  });

  test('outbox/AC-47: claimen via de try-variant van withJob, markeren via de wachtende variant ({ wait: true })', async () => {
    const { calls, run } = build({ waiting: rows(1) }, ok);

    await run();

    const claim = calls.find((call) => call.kind === 'claim');
    const sent = calls.find((call) => call.kind === 'sent');
    expect(claim?.options?.wait).not.toBe(true);
    expect(sent?.options?.wait).toBe(true);
  });

  test('outbox/AC-47: een claim die niet draait (andere instantie claimt) slaat de ronde over zonder fout of verzending', async () => {
    const { events, sendCoreMail, run } = build({ waiting: rows(2), claimRuns: false }, ok);

    await expect(run()).resolves.toBeUndefined();

    expect(events).toStrictEqual([]);
    expect(sendCoreMail).not.toHaveBeenCalled();
  });

  test('outbox/AC-47: de verzending krijgt kind en gebruiker van de geclaimde rij en gebeurt buiten elke withJob-transactie', async () => {
    const { events, sendCoreMail, run } = build({ waiting: rows(1) }, ok);

    await run();

    expect(sendCoreMail).toHaveBeenCalledWith({ kind: 'core.invitation', userId: 'u1' });
    // Tussen het einde van de claim-transactie en het begin van de markering: geen enkele SQL tijdens het verzenden.
    expect(events.indexOf('send')).toBe(events.indexOf('claim') + 1);
    expect(events.indexOf('sent')).toBe(events.indexOf('send') + 1);
  });

  test('outbox/AC-47: markeren krijgt de id en de attempts uit de claim als p_attempt', async () => {
    const { calls, run } = build({ waiting: [{ userId: 'u1', attempts: 3 }] }, ok);

    await run();

    const sent = calls.find((call) => call.kind === 'sent');
    expect(sent?.params).toStrictEqual(['1', 3]);
  });
});

describe('uitkomsten en backoff', () => {
  test.each([
    [1, MAIL_BACKOFF_SECONDS[0]],
    [2, MAIL_BACKOFF_SECONDS[1]],
    [3, MAIL_BACKOFF_SECONDS[2]],
    [4, MAIL_BACKOFF_SECONDS[3]],
    [5, MAIL_BACKOFF_SECONDS[3]],
    [6, MAIL_BACKOFF_SECONDS[3]],
    [99, MAIL_BACKOFF_SECONDS[3]],
  ])(
    'outbox/AC-47: een mislukte verzending na poging %i geeft backoff %i seconden (nooit undefined)',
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

  test('outbox/AC-47: de backoff na poging 5 of hoger is MAIL_BACKOFF_SECONDS[3]', () => {
    expect(MAIL_BACKOFF_SECONDS).toHaveLength(4);
    expect(MAIL_MAX_ATTEMPTS).toBe(5);
  });

  test.each([
    ['AccountNotFoundError', () => Promise.reject(new AccountNotFoundError()), 'NOT_FOUND'],
    ['AccountAlreadyActiveError', () => Promise.reject(new AccountAlreadyActiveError()), 'ALREADY_ACTIVE'],
    ['MailSendError', () => Promise.reject(new MailSendError()), 'SMTP_ERROR'],
    ['een onverwachte fout', () => Promise.reject(new Error('lock timeout')), 'INTERNAL_ERROR'],
  ])('outbox/AC-47: %s wordt foutcode %s uit de vaste lijst', async (_label, fail, code) => {
    const { calls, run } = build({ waiting: rows(1) }, fail);

    await run();

    expect(calls.filter((call) => call.kind === 'sent')).toHaveLength(0);
    expect(calls.find((call) => call.kind === 'failed')?.params[2]).toBe(code);
  });

  test('outbox/AC-47: een fout bij één rij houdt de ronde niet tegen: de volgende rij wordt nog geclaimd en verstuurd', async () => {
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

describe('lease verloren en logregels', () => {
  test('outbox/AC-37: geeft markeren false, dan logt de taak lease_lost en gaat gewoon verder met de volgende rij', async () => {
    const { events, run } = build({ waiting: rows(2), marks: false }, ok);

    await run();

    expect(logged.join('\n')).toContain('lease_lost');
    expect(events.filter((event) => event === 'send')).toHaveLength(2);
  });

  test('outbox/AC-25: logregels van de taak bevatten geen adres, link, token of tekst van een fout', async () => {
    const secret = '550 rita@example.test: rejected https://app.example.test/uitnodiging?token=geheim';
    const { run } = build({ waiting: rows(2), marks: false }, () => Promise.reject(new Error(secret)));

    await run();

    const text = logged.join('\n');
    for (const forbidden of ['rita@example.test', 'rejected', 'geheim', 'uitnodiging?token', '550']) {
      expect(text).not.toContain(forbidden);
    }
  });

  test('outbox/AC-25: ook bij een geslaagde verzending staat er geen adres of token in de log', async () => {
    const { run } = build({ waiting: rows(1), marks: false }, ok);

    await run();

    const text = logged.join('\n');
    expect(text).not.toContain('@');
    expect(text).not.toContain('token=');
  });
});
