import { beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { AppError } from '../errors.ts';
import { OutboundUsageError } from '../outbound/index.ts';
import type * as OutboundTesting from '../outbound/testing.ts';
import { startFakePartner, type FakePartner, type FakeResponse } from '../outbound/testing.ts';
import {
  registerIntegrations,
  type Adapter,
  type IntegrationClientConfig,
  type Integrations,
  type SwitchReading,
} from './index.ts';
import {
  ContractError,
  contractCases,
  contractTarget,
  describeContract,
  type ContractCase,
  type ContractDef,
} from './testing.ts';

// Spec koppelingsvorm, AC-5 to AC-11: the contract test factory with the fictitious integration `proefpartner` (port,
// adapter and schema only in this file). "Call" counts the fake partner. Every fake partner the factory starts ends up
// in `started` via the spy below, so the test can read the counter of each case (also after `close`).

const spy = vi.hoisted(() => ({ started: new Array<FakePartner>() }));
vi.mock('../outbound/testing.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof OutboundTesting>();
  return {
    ...actual,
    startFakePartner: async (routes: OutboundTesting.FakeRoutes): Promise<FakePartner> => {
      const partner = await actual.startFakePartner(routes);
      spy.started.push(partner);
      return partner;
    },
  };
});

const GENERIC = [
  'succeeded',
  'extra field',
  'switched off',
  'time-out',
  'unreachable',
  'temporarily unavailable',
  'server error',
  'no JSON',
  'invalid response',
] as const;

const TRAITS = {
  auth: 'none',
  direction: ['read'],
  cadence: ['on-demand'],
  sensitivity: 'normal',
  cost: 'free',
  source: 'partner',
} as const;

// --- The test partner: port, schema and adapter (shape from the spec, "The fixed shape"). ---

interface ProefItem {
  readonly id: string;
  readonly naam: string;
}

interface ProefpartnerPort {
  // null for an unknown item (404 via expect, edge case "Adapter uses expect: [404]").
  readonly item: (id: string) => Promise<ProefItem | null>;
}

const itemSchema = z.object({ id: z.string(), naam: z.string() });

// Deviations for the faulty adapters from AC-6 and AC-11; without a deviation the correct adapter.
interface Variant {
  readonly strict?: true;
  readonly swallow?: true;
  readonly fixedRequestId?: true;
  readonly twice?: true;
  readonly reading?: (real: SwitchReading) => SwitchReading;
}

// The requestId values the adapter received, one per case (AC-5).
const seen = { requestIds: new Array<string>() };

function proefAdapter(variant: Variant = {}): Adapter<ProefpartnerPort> {
  return (client) => (call) => {
    const fetchItem = async (id: string): Promise<ProefItem | null> => {
      const reading = variant.reading?.(call.reading) ?? call.reading;
      const result = await client.call(reading, {
        requestId: variant.fixedRequestId === true ? 'fixed-request-id' : call.requestId,
        method: 'GET',
        path: '/items/:id',
        params: { id },
        schema: variant.strict === true ? itemSchema.strict() : itemSchema,
        expect: [404],
      });
      if (!result.ok) return null;
      return { id: result.data.id, naam: result.data.naam };
    };
    return {
      item: async (id) => {
        seen.requestIds.push(call.requestId);
        if (variant.twice === true) await fetchItem(id);
        if (variant.swallow !== true) return fetchItem(id);
        try {
          return await fetchItem(id);
        } catch (error) {
          if (error instanceof AppError) return { id, naam: 'default' };
          throw error;
        }
      },
    };
  };
}

const OK: FakeResponse = { status: 200, json: { id: 'i-1', naam: 'Trial' } };

interface ContractOptions {
  readonly adapter?: Adapter<ProefpartnerPort>;
  readonly integrations?: Integrations;
  readonly name?: string;
  readonly ok?: FakeResponse;
  readonly live?: () => IntegrationClientConfig;
}

// The registry of the "app": the test partner with a fictitious host; in fake mode the factory makes a registry itself.
const appIntegrations = registerIntegrations([
  { name: 'proefpartner', hosts: ['api.proefpartner.test'], traits: TRAITS },
]);

function proefContract(options: ContractOptions = {}): ContractDef<ProefpartnerPort> {
  return {
    integrations: options.integrations ?? appIntegrations,
    name: options.name ?? 'proefpartner',
    adapter: options.adapter ?? proefAdapter(),
    probe: { route: 'GET /items/i-1', ok: options.ok ?? OK, run: (port) => port.item('i-1') },
    live:
      options.live ??
      ((): IntegrationClientConfig => {
        throw new Error('test: live() must not be called in fake mode');
      }),
  };
}

// Own cases of the test partner (AC-5, AC-7, AC-9).
const unknownItem: ContractCase<ProefpartnerPort> = {
  name: 'unknown item gives null',
  fake: { 'GET /items/i-9': { status: 404 } },
  run: async (port, partner) => {
    expect(await port.item('i-9')).toBeNull();
    if (partner !== null)
      expect(partner.requests.map((r) => `${r.method} ${r.path}`)).toStrictEqual(['GET /items/i-9']);
  },
  live: true,
};

const namedItem: ContractCase<ProefpartnerPort> = {
  name: 'item with name, unknown field stripped',
  fake: { 'GET /items/i-2': { status: 200, json: { id: 'i-2', naam: 'Two', onbekend: 'x' } } },
  run: async (port) => {
    expect(await port.item('i-2')).toStrictEqual({ id: 'i-2', naam: 'Two' });
  },
};

const OWN = [unknownItem, namedItem] as const;

// The shape that contractCases returns according to the spec.
type Built = readonly { readonly name: string; readonly run: () => Promise<void> }[];

function caseNamed(list: Built, name: string): Built[number] {
  const found = list.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`test: case ${JSON.stringify(name)} is missing from contractCases`);
  return found;
}

// The error of a rejected call (null if it succeeds).
async function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

// Runs one case and returns the fake partners the factory started for it.
async function runCase(list: Built, name: string): Promise<{ error: unknown; partners: FakePartner[] }> {
  spy.started.length = 0;
  const error = await failure(caseNamed(list, name).run());
  return { error, partners: [...spy.started] };
}

beforeEach(() => {
  spy.started.length = 0;
  seen.requestIds.length = 0;
});

// Test plan: one describeContract call for the correct test partner proves that the suite registers itself.
describeContract(proefContract(), OWN);

describe('koppelingsvorm/AC-5: the correct test partner succeeds in fake mode', () => {
  test('koppelingsvorm/AC-5: the case names are the nine generic ones plus the own ones', () => {
    const names = contractCases(proefContract(), OWN, 'fake').map((entry) => entry.name);

    expect([...names].sort()).toStrictEqual([...GENERIC, ...OWN.map((own) => own.name)].sort());
  });

  test('koppelingsvorm/AC-5: all generic and own cases succeed, each with its own fake partner', async () => {
    const list = contractCases(proefContract(), OWN, 'fake');

    for (const entry of list) {
      const { error, partners } = await runCase(list, entry.name);
      expect(error, entry.name).toBeNull();
      expect(partners, entry.name).toHaveLength(1);
    }
  });

  test('koppelingsvorm/AC-5: "succeeded" counts 1 call, "switched off" 0', async () => {
    const list = contractCases(proefContract(), OWN, 'fake');

    const ok = await runCase(list, 'succeeded');
    const off = await runCase(list, 'switched off');

    expect(ok.error).toBeNull();
    expect(ok.partners.map((partner) => partner.requests.length)).toStrictEqual([1]);
    expect(off.error).toBeNull();
    expect(off.partners.map((partner) => partner.requests.length)).toStrictEqual([0]);
  });

  test('koppelingsvorm/AC-5: two cases never have the same requestId (contract-<n>-<random>)', async () => {
    for (let round = 0; round < 2; round += 1) {
      const list = contractCases(proefContract(), OWN, 'fake');
      for (const entry of list) await entry.run();
    }

    expect(seen.requestIds.length).toBeGreaterThanOrEqual(2 * (GENERIC.length + OWN.length));
    expect(new Set(seen.requestIds).size).toBe(seen.requestIds.length);
    for (const requestId of seen.requestIds) expect(requestId).toMatch(/^contract-\d+-\S+$/);
  });
});

describe('koppelingsvorm/AC-6: a faulty adapter makes the named case fail with ContractError', () => {
  test('koppelingsvorm/AC-6 (a): schema with .strict() fails on "extra field"; "succeeded" succeeds', async () => {
    const list = contractCases(proefContract({ adapter: proefAdapter({ strict: true }) }), [], 'fake');

    expect((await runCase(list, 'extra field')).error).toBeInstanceOf(ContractError);
    expect((await runCase(list, 'succeeded')).error).toBeNull();
  });

  test.each(GENERIC.filter((name) => name !== 'succeeded' && name !== 'extra field'))(
    'koppelingsvorm/AC-6 (b): adapter that catches every AppError fails on "%s"; no partner body in the message',
    async (name) => {
      const list = contractCases(proefContract({ adapter: proefAdapter({ swallow: true }) }), [], 'fake');

      const { error } = await runCase(list, name);

      expect(error).toBeInstanceOf(ContractError);
      expect(error instanceof Error ? error.message : '').toContain(name);
      expect(error instanceof Error ? error.message : 'partner-secret').not.toContain('partner-secret');
      expect(JSON.stringify(error)).not.toContain('partner-secret');
    },
  );

  test('koppelingsvorm/AC-6 (b): with the catching adapter "succeeded" succeeds', async () => {
    const list = contractCases(proefContract({ adapter: proefAdapter({ swallow: true }) }), [], 'fake');

    expect((await runCase(list, 'succeeded')).error).toBeNull();
  });

  test('koppelingsvorm/AC-6 (c): a fixed requestId fails on "succeeded"', async () => {
    const list = contractCases(proefContract({ adapter: proefAdapter({ fixedRequestId: true }) }), [], 'fake');

    expect((await runCase(list, 'succeeded')).error).toBeInstanceOf(ContractError);
  });

  test('koppelingsvorm/AC-6 (d): two calls of the client fail on "succeeded"', async () => {
    const list = contractCases(proefContract({ adapter: proefAdapter({ twice: true }) }), [], 'fake');

    const { error, partners } = await runCase(list, 'succeeded');

    expect(error).toBeInstanceOf(ContractError);
    expect(partners.map((partner) => partner.requests.length)).toStrictEqual([2]);
  });
});

describe('koppelingsvorm/AC-7: own cases', () => {
  test('koppelingsvorm/AC-7: a failed expect in an own case makes run reject with that error', async () => {
    const thrown: unknown[] = [];
    const wrong: ContractCase<ProefpartnerPort> = {
      name: 'wrong expectation',
      fake: { 'GET /items/i-1': OK },
      run: async (port) => {
        const item = await port.item('i-1');
        try {
          expect(item).toStrictEqual({ id: 'i-1', naam: 'Other' });
        } catch (error) {
          thrown.push(error);
          throw error;
        }
      },
    };
    const list = contractCases(proefContract(), [wrong], 'fake');

    const { error } = await runCase(list, 'wrong expectation');

    expect(thrown).toHaveLength(1);
    expect(error).toBe(thrown[0]);
  });

  test('koppelingsvorm/AC-7: an own case gets the fake partner and sees the requests of the adapter', async () => {
    const given: (FakePartner | null)[] = [];
    const watch: ContractCase<ProefpartnerPort> = {
      name: 'sees the requests',
      fake: { 'GET /items/i-3': { status: 200, json: { id: 'i-3', naam: 'Three' } } },
      run: async (port, partner) => {
        given.push(partner);
        expect(await port.item('i-3')).toStrictEqual({ id: 'i-3', naam: 'Three' });
        expect(partner?.requests.map((r) => `${r.method} ${r.path}`)).toStrictEqual(['GET /items/i-3']);
      },
    };
    const list = contractCases(proefContract(), [watch], 'fake');

    const { error, partners } = await runCase(list, 'sees the requests');

    expect(error).toBeNull();
    expect(partners).toHaveLength(1);
    expect(given).toStrictEqual([partners[0]]);
  });
});

describe('koppelingsvorm/AC-8: contractTarget chooses the target', () => {
  test.each([
    ['not set', {}, 'fake'],
    ['empty', { CONTRACT_LIVE: '' }, 'fake'],
    ['empty, CI set', { CONTRACT_LIVE: '', CI: 'true' }, 'fake'],
    ['equal to the name, CI not set', { CONTRACT_LIVE: 'proefpartner' }, 'live'],
    ['equal to the name, CI empty', { CONTRACT_LIVE: 'proefpartner', CI: '' }, 'live'],
    ['another valid name', { CONTRACT_LIVE: 'other-partner' }, 'fake'],
  ] as const)('koppelingsvorm/AC-8: CONTRACT_LIVE %s gives %s', (_label, vars, target) => {
    expect(contractTarget('proefpartner', vars)).toBe(target);
  });

  test.each([
    ['outside the name pattern', { CONTRACT_LIVE: 'Trial!' }],
    ['equal to the name with CI', { CONTRACT_LIVE: 'proefpartner', CI: 'true' }],
    ['another name with CI', { CONTRACT_LIVE: 'other-partner', CI: '1' }],
  ] as const)('koppelingsvorm/AC-8: CONTRACT_LIVE %s gives ContractError', (_label, vars) => {
    expect(() => contractTarget('proefpartner', vars)).toThrow(ContractError);
  });

  test('koppelingsvorm/AC-8: with CI the message says that the manual run never runs in CI', () => {
    expect(() => contractTarget('proefpartner', { CONTRACT_LIVE: 'proefpartner', CI: 'true' })).toThrow(
      'manual run never in CI',
    );
  });
});

describe('koppelingsvorm/AC-9: live mode', () => {
  // The partner's test environment is here a second fake partner on 127.0.0.1, in a registry with that host.
  const liveIntegrations = registerIntegrations([{ name: 'proefpartner', hosts: ['127.0.0.1'], traits: TRAITS }]);

  async function startSecond(): Promise<FakePartner> {
    const second = await startFakePartner({
      'GET /items/i-1': OK,
      'GET /items/i-2': { status: 200, json: { id: 'i-2', naam: 'Two' } },
      'GET /items/i-9': { status: 404 },
    });
    spy.started.length = 0;
    return second;
  }

  function liveConfig(second: FakePartner, appEnv: IntegrationClientConfig['appEnv']): IntegrationClientConfig {
    return { baseUrl: second.url, appEnv, timeoutMs: 250, maxAttempts: 1, log: () => undefined };
  }

  test('koppelingsvorm/AC-9: only cases with live: true run, against the second partner, with partner null', async () => {
    const second = await startSecond();
    const given: (FakePartner | null)[] = [];
    const liveCase: ContractCase<ProefpartnerPort> = {
      ...unknownItem,
      run: async (port, partner) => {
        given.push(partner);
        await unknownItem.run(port, partner);
      },
    };
    try {
      const contract = proefContract({ integrations: liveIntegrations, live: () => liveConfig(second, 'test') });
      const list = contractCases(contract, [liveCase, namedItem], 'live');

      expect(list.map((entry) => entry.name)).toStrictEqual([`live: ${liveCase.name}`]);
      for (const entry of list) await entry.run();

      expect(given).toStrictEqual([null]);
      expect(second.requests.map((r) => `${r.method} ${r.path}`)).toStrictEqual(['GET /items/i-9']);
      expect(spy.started).toHaveLength(0);
    } finally {
      await second.close();
    }
  });

  test.each(['local', 'staging', 'production'] as const)(
    'koppelingsvorm/AC-9: live() with appEnv %s gives ContractError before any call',
    async (appEnv) => {
      const second = await startSecond();
      try {
        const contract = proefContract({ integrations: liveIntegrations, live: () => liveConfig(second, appEnv) });

        expect(() => contractCases(contract, OWN, 'live')).toThrow(ContractError);
        expect(second.requests).toHaveLength(0);
      } finally {
        await second.close();
      }
    },
  );

  test('koppelingsvorm/AC-9: without a case with live: true live mode gives ContractError before any call', async () => {
    const second = await startSecond();
    try {
      const contract = proefContract({ integrations: liveIntegrations, live: () => liveConfig(second, 'test') });

      expect(() => contractCases(contract, [namedItem], 'live')).toThrow(ContractError);
      expect(second.requests).toHaveLength(0);
    } finally {
      await second.close();
    }
  });

  test('koppelingsvorm/AC-9: in fake mode live() is not called', async () => {
    const second = await startSecond();
    const live = vi.fn((): IntegrationClientConfig => liveConfig(second, 'test'));
    try {
      const list = contractCases(proefContract({ live }), OWN, 'fake');
      for (const entry of list) await entry.run();

      expect(live).toHaveBeenCalledTimes(0);
      expect(second.requests).toHaveLength(0);
    } finally {
      await second.close();
    }
  });
});

describe('koppelingsvorm/AC-10: build errors give ContractError before any call', () => {
  const duplicate: ContractCase<ProefpartnerPort> = { ...namedItem };
  const genericName: ContractCase<ProefpartnerPort> = { ...namedItem, name: 'succeeded' };

  test.each([
    ['a name that is not in integrations', proefContract({ name: 'unknown-partner' }), OWN],
    ['probe.ok with status 404', proefContract({ ok: { status: 404, json: { id: 'i-1', naam: 'Trial' } } }), OWN],
    ['probe.ok.json is a text', proefContract({ ok: { status: 200, json: 'text' } }), OWN],
    ['probe.ok.json is an empty list', proefContract({ ok: { status: 200, json: [] } }), OWN],
    ['probe.ok.json is a list with a text', proefContract({ ok: { status: 200, json: ['text'] } }), OWN],
    ['an own case with the name of a generic case', proefContract(), [genericName]],
    ['a duplicate case name', proefContract(), [namedItem, duplicate]],
  ] as const)('koppelingsvorm/AC-10: %s', (_label, contract, cases) => {
    expect(() => contractCases(contract, cases, 'fake')).toThrow(ContractError);
    expect(spy.started).toHaveLength(0);
  });
});

describe('koppelingsvorm/AC-11: the test reading', () => {
  // An own case that calls port.item('i-1') and returns the outcome to the test.
  function probeCase(outcome: unknown[]): ContractCase<ProefpartnerPort> {
    return {
      name: 'reading',
      fake: { 'GET /items/i-1': OK },
      run: async (port) => {
        outcome.push(await failure(port.item('i-1')));
      },
    };
  }

  test('koppelingsvorm/AC-11: IntegrationClient.call accepts the test reading from testing.ts', async () => {
    const outcome: unknown[] = [];
    const list = contractCases(proefContract(), [probeCase(outcome)], 'fake');

    const { error, partners } = await runCase(list, 'reading');

    expect(error).toBeNull();
    expect(outcome).toStrictEqual([null]);
    expect(partners.map((partner) => partner.requests.length)).toStrictEqual([1]);
  });

  test.each([
    ['a copy', (real: SwitchReading): SwitchReading => ({ ...real })],
    [
      'a forged object',
      (real: SwitchReading): SwitchReading => ({ name: real.name, enabled: true, readAt: performance.now() }),
    ],
  ] as const)(
    'koppelingsvorm/AC-11: %s of the test reading gives OutboundUsageError, 0 calls',
    async (_label, forge) => {
      const outcome: unknown[] = [];
      const list = contractCases(
        proefContract({ adapter: proefAdapter({ reading: forge }) }),
        [probeCase(outcome)],
        'fake',
      );

      await runCase(list, 'reading');

      expect(outcome).toHaveLength(1);
      expect(outcome[0]).toBeInstanceOf(OutboundUsageError);
      expect(spy.started.map((partner) => partner.requests.length)).toStrictEqual([0]);
    },
  );
});
