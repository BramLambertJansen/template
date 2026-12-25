import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { INTEGRATION_NAME_MAX_LENGTH, INTEGRATION_SWITCH_MAX_AGE_MS } from '../../shared/limits.ts';
import { unsafeCast } from '../../shared/unsafe-cast.ts';
import {
  IntegrationConfigError,
  integrationTraitCatalog,
  registerIntegrations,
  type IntegrationDef,
  type Integrations,
} from './index.ts';

// Spec koppelingsregister, Startup (AC-1): registerIntegrations throws IntegrationConfigError for a registry that is
// not correct; the message names the name and the rule. Also client() with an unknown name. No network and no database.

type Traits = IntegrationDef['traits'];

const TRAITS: Traits = {
  auth: 'none',
  direction: ['read'],
  cadence: ['on-demand'],
  sensitivity: 'normal',
  cost: 'free',
  source: 'partner',
};

const def = (name: string, extra: Partial<IntegrationDef> = {}): IntegrationDef => ({
  name,
  hosts: ['partner.example'],
  traits: TRAITS,
  ...extra,
});

// A definition with traits outside the type (missing, unknown or a value without a building block).
const withTraits = (name: string, traits: Record<string, unknown>): IntegrationDef =>
  def(name, { traits: unsafeCast<Traits>(traits, 'test: traits outside the type') });

// The error of registerIntegrations; null if it does not throw.
function configError(list: readonly IntegrationDef[]): unknown {
  try {
    registerIntegrations(list);
    return null;
  } catch (error) {
    return error;
  }
}

function expectConfigError(list: readonly IntegrationDef[], ...mentions: string[]): void {
  const error = configError(list);
  expect(error).toBeInstanceOf(IntegrationConfigError);
  const message = error instanceof Error ? error.message : '';
  for (const mention of mentions) expect(message).toContain(mention);
}

describe('koppelingsregister/AC-1: a registry that is not valid gives IntegrationConfigError', () => {
  test('koppelingsregister/AC-1: a valid registry, and an empty registry, do not throw', () => {
    expect(() => registerIntegrations([])).not.toThrow();
    expect(() => registerIntegrations([def('payment-partner'), def('map2')])).not.toThrow();
  });

  test('koppelingsregister/AC-1: a duplicate name; the message names the name', () => {
    expectConfigError([def('twin'), def('twin', { hosts: ['other.example'] })], 'twin');
  });

  test.each([
    ['a capital letter', 'A'],
    ['an underscore', 'a_b'],
    ['a leading digit', '1partner'],
    ['a leading hyphen', '-partner'],
    ['a dot', 'partner.nl'],
    ['an empty name', ''],
  ])('koppelingsregister/AC-1: a name with %s (%j)', (_label, name) => {
    expectConfigError([def(name)]);
  });

  test('koppelingsregister/AC-1: a name longer than INTEGRATION_NAME_MAX_LENGTH; exactly the limit is allowed', () => {
    const atLimit = 'a'.repeat(INTEGRATION_NAME_MAX_LENGTH);
    const overLimit = 'a'.repeat(INTEGRATION_NAME_MAX_LENGTH + 1);

    expect(() => registerIntegrations([def(atLimit)])).not.toThrow();
    expectConfigError([def(overLimit)], overLimit);
  });

  test.each([
    ['`*` as host', ['*']],
    ['a wildcard host', ['*.partner.example']],
    ['an empty list', []],
    ['a scheme', ['https://partner.example']],
    ['a port', ['partner.example:443']],
  ])('koppelingsregister/AC-1: hosts with %s; the message names the name', (_label, hosts) => {
    expectConfigError([def('host-error', { hosts })], 'host-error');
  });

  test.each(Object.keys(TRAITS))(
    'koppelingsregister/AC-1: a missing trait %s; the message names the name and the trait',
    (key) => {
      const traits = Object.fromEntries(Object.entries(TRAITS).filter(([name]) => name !== key));
      expectConfigError([withTraits('without-trait', traits)], 'without-trait', key);
    },
  );

  test('koppelingsregister/AC-1: an unknown trait; the message names the name and the trait', () => {
    expectConfigError([withTraits('extra-trait', { ...TRAITS, kleur: 'blue' })], 'extra-trait', 'kleur');
  });

  test.each([
    ['auth', 'magic'],
    ['sensitivity', 'secret'],
    ['cost', 'costless'],
    ['source', 'elsewhere'],
  ])('koppelingsregister/AC-1: an unknown value for %s (%s)', (key, value) => {
    expectConfigError([withTraits('odd-value', { ...TRAITS, [key]: value })], 'odd-value', key);
  });

  // OV-6: a value without a building block is refused; every later build PR extends the list.
  test.each([
    ['direction', ['write']],
    ['direction', ['read', 'callback']],
    ['sensitivity', 'personal-data'],
    ['auth', 'app-oauth2'],
    ['auth', 'on-behalf-of-user'],
    ['cadence', ['periodic']],
    ['cadence', ['on-demand', 'push']],
  ])('koppelingsregister/AC-1: %s %j has no building block yet (OV-6)', (key, value) => {
    expectConfigError([withTraits('without-block', { ...TRAITS, [key]: value })], 'without-block', key);
  });

  test.each([
    ['auth', 'app-key'],
    ['sensitivity', 'money'],
    ['cost', 'per-app'],
    ['cost', 'per-user'],
    ['cost', 'paid'],
    ['source', 'app'],
    ['source', 'shared'],
  ])('koppelingsregister/AC-1: %s %j is allowed now', (key, value) => {
    expect(() => registerIntegrations([withTraits('allowed', { ...TRAITS, [key]: value })])).not.toThrow();
  });

  test("koppelingsregister/AC-1: client('unknown', …) throws IntegrationConfigError with the name", () => {
    const integrations = registerIntegrations([def('known')]);
    const attempt = () => integrations.client('unknown', { baseUrl: 'https://partner.example', appEnv: 'test' });

    expect(attempt).toThrow(IntegrationConfigError);
    expect(attempt).toThrow(/unknown/);
  });

  test('koppelingsregister/AC-1: client() with a registered name gives a client; hosts come from the registry', () => {
    const integrations = registerIntegrations([def('known')]);

    expect(() => integrations.client('known', { baseUrl: 'https://partner.example', appEnv: 'test' })).not.toThrow();
    // One source for hosts: a baseUrl outside the hosts of the registry is refused.
    expect(() => integrations.client('known', { baseUrl: 'https://ander.example', appEnv: 'test' })).toThrow();
  });
});

describe('koppelingsregister: limits in limits.ts', () => {
  test('INTEGRATION_NAME_MAX_LENGTH is 63 and INTEGRATION_SWITCH_MAX_AGE_MS 30 000 (OV-3)', () => {
    expect(INTEGRATION_NAME_MAX_LENGTH).toBe(63);
    expect(INTEGRATION_SWITCH_MAX_AGE_MS).toBe(30_000);
  });

  // The database proves the limit in test/integrations/name-limit.int.test.ts; here the text of the migration.
  test('INTEGRATION_NAME_MAX_LENGTH equals the CHECK on app.integration_switches.name in the migration', () => {
    const dir = path.join(import.meta.dirname, '../../../../db/migrations');
    const texts = readdirSync(dir)
      .filter((file) => file.endsWith('.sql'))
      .map((file) => readFileSync(path.join(dir, file), 'utf8'))
      .filter((text) => /create table app\.integration_switches\b/i.test(text));
    expect(texts).toHaveLength(1);
    const table = /create table app\.integration_switches\b[\s\S]*?\n\);/i.exec(texts[0] ?? '')?.[0] ?? '';

    expect(table).toMatch(new RegExp(`\\b${String(INTEGRATION_NAME_MAX_LENGTH)}\\b`));
    expect(table).toContain('^[a-z][a-z0-9-]*$');
  });
});

// Spec koppeling-agentlaag (AC-3, AC-4): the catalogue of traits is bound to the real check, and the registry
// returns deeply frozen copies that a later change does not affect.

describe('koppeling-agentlaag/AC-3: the catalogue follows the check of registerIntegrations', () => {
  const catalog = integrationTraitCatalog();
  const cases = catalog.flatMap((info) =>
    info.values.map(({ value, built }) => ({ trait: info.trait, list: info.list, value, built })),
  );

  test('koppeling-agentlaag/AC-3: exactly the six keys in the order auth up to and including source; direction and cadence are lists', () => {
    expect(catalog.map(({ trait }) => trait)).toStrictEqual(Object.keys(TRAITS));
    expect(catalog.filter(({ list }) => list).map(({ trait }) => trait)).toStrictEqual(['direction', 'cadence']);
  });

  test('koppeling-agentlaag/AC-3: the catalogue is deeply frozen and an attempt to change it does not change it', () => {
    const before = JSON.stringify(catalog);

    expect(Object.isFrozen(catalog)).toBe(true);
    for (const info of catalog) {
      expect(Object.isFrozen(info)).toBe(true);
      expect(Object.isFrozen(info.values)).toBe(true);
      for (const item of info.values) expect(Object.isFrozen(item)).toBe(true);
    }
    expectRejectedMutation(() => {
      unsafeCast<{ built: boolean }[]>(catalog[0]?.values, 'test: change attempt on the frozen catalogue').push({
        built: true,
      });
    });
    expectRejectedMutation(() => {
      const first = unsafeCast<{ built: boolean }>(catalog[0]?.values[0], 'test: change attempt on a catalogue value');
      first.built = !first.built;
    });
    expect(JSON.stringify(integrationTraitCatalog())).toBe(before);
  });

  test.each(cases.filter(({ built }) => built))(
    'koppeling-agentlaag/AC-3: $trait $value (built: true) is accepted',
    ({ trait, list, value }) => {
      const traits = { ...TRAITS, [trait]: list ? [value] : value };
      expect(() => registerIntegrations([withTraits('built', traits)])).not.toThrow();
    },
  );

  test.each(cases.filter(({ built }) => !built))(
    'koppeling-agentlaag/AC-3: $trait $value (built: false) throws IntegrationConfigError with "no building block yet"',
    ({ trait, list, value }) => {
      const traits = { ...TRAITS, [trait]: list ? [value] : value };
      expectConfigError([withTraits('without-block', traits)], 'without-block', trait, 'no building block yet');
    },
  );

  test('koppeling-agentlaag/AC-3: the catalogue has values with and without a building block', () => {
    expect(cases.some(({ built }) => built)).toBe(true);
    expect(cases.some(({ built }) => !built)).toBe(true);
  });
});

// A change to a frozen object throws a TypeError in strict mode; on a copy it succeeds without error. Both are allowed,
// as long as the registry does not change.
function expectRejectedMutation(mutate: () => void): void {
  try {
    mutate();
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
  }
}

type MutableTraits = {
  -readonly [K in keyof Traits]: Traits[K] extends readonly (infer U)[] ? U[] : Traits[K];
};

interface MutableDef {
  name: string;
  hosts: string[];
  traits: MutableTraits;
}

const freshTraits = (): MutableTraits => ({
  auth: 'none',
  direction: ['read'],
  cadence: ['on-demand'],
  sensitivity: 'normal',
  cost: 'free',
  source: 'partner',
});

const CLIENT_CONFIG = { baseUrl: 'http://127.0.0.1:1', appEnv: 'test' } as const;
const SNAPSHOT = [
  { name: 'first', hosts: ['127.0.0.1'], traits: freshTraits() },
  { name: 'second', hosts: ['127.0.0.1'], traits: freshTraits() },
];

describe('koppeling-agentlaag/AC-4: integrations.defs is a frozen copy in registry order', () => {
  test('koppeling-agentlaag/AC-4: defs gives name, hosts and traits in registry order', () => {
    const integrations = registerIntegrations([
      def('second', { hosts: ['127.0.0.1'] }),
      def('first', { hosts: ['127.0.0.1', 'localhost'] }),
    ]);

    expect(integrations.defs).toStrictEqual([
      { name: 'second', hosts: ['127.0.0.1'], traits: TRAITS },
      { name: 'first', hosts: ['127.0.0.1', 'localhost'], traits: TRAITS },
    ]);
    expect(integrations.defs.map(({ name }) => name)).toStrictEqual(integrations.names);
    expect(registerIntegrations([]).defs).toStrictEqual([]);
  });

  test('koppeling-agentlaag/AC-4: defs, every definition, hosts, traits, direction and cadence are frozen', () => {
    const integrations = registerIntegrations([def('frozen', { hosts: ['127.0.0.1'] })]);
    const [first] = integrations.defs;

    expect(Object.isFrozen(integrations.defs)).toBe(true);
    expect(first).toBeDefined();
    for (const part of [first, first?.hosts, first?.traits, first?.traits.direction, first?.traits.cadence]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
  });

  test('koppeling-agentlaag/AC-4: a change through defs (also traits.direction) does not change defs, names or client', () => {
    const integrations = registerIntegrations([
      { name: 'first', hosts: ['127.0.0.1'], traits: freshTraits() },
      { name: 'second', hosts: ['127.0.0.1'], traits: freshTraits() },
    ]);
    const viaDefs = unsafeCast<MutableDef[]>(integrations.defs, 'test: change attempt on the frozen defs');
    const first = viaDefs[0];

    expectRejectedMutation(() => {
      viaDefs.push({ name: 'added', hosts: ['127.0.0.1'], traits: freshTraits() });
    });
    expectRejectedMutation(() => {
      viaDefs.reverse();
    });
    if (first !== undefined) {
      expectRejectedMutation(() => {
        first.name = 'other';
      });
      expectRejectedMutation(() => {
        first.hosts.push('other.example');
      });
      expectRejectedMutation(() => {
        first.traits.direction.push('write');
      });
      expectRejectedMutation(() => {
        first.traits.cadence.push('push');
      });
      expectRejectedMutation(() => {
        first.traits.auth = 'app-oauth2';
      });
      expectRejectedMutation(() => {
        first.traits = { ...freshTraits(), sensitivity: 'personal-data' };
      });
    }

    expect(integrations.defs).toStrictEqual(SNAPSHOT);
    expect(integrations.names).toStrictEqual(['first', 'second']);
    expect(integrations.has('other')).toBe(false);
    expect(integrations.client('first', CLIENT_CONFIG).name).toBe('first');
    expect(() => integrations.client('first', { baseUrl: 'http://ander.example', appEnv: 'test' })).toThrow();
  });

  test('koppeling-agentlaag/AC-4: a change to the input object (also traits and lists) does not change defs, names or client', () => {
    const traits = freshTraits();
    const first: MutableDef = { name: 'first', hosts: ['127.0.0.1'], traits };
    const list: MutableDef[] = [first, { name: 'second', hosts: ['127.0.0.1'], traits: freshTraits() }];
    const integrations = registerIntegrations(list);

    first.name = 'other';
    first.hosts.push('other.example');
    traits.direction.push('write');
    traits.cadence.push('periodic');
    traits.auth = 'on-behalf-of-user';
    traits.sensitivity = 'personal-data';
    first.traits = { ...freshTraits(), source: 'shared' };
    list.push({ name: 'third', hosts: ['127.0.0.1'], traits: freshTraits() });
    list.reverse();

    expect(integrations.defs).toStrictEqual(SNAPSHOT);
    expect(integrations.names).toStrictEqual(['first', 'second']);
    expect(integrations.has('other')).toBe(false);
    expect(integrations.has('third')).toBe(false);
    expect(integrations.client('first', CLIENT_CONFIG).name).toBe('first');
    // The host that was added to the input object later does not apply to the client.
    expect(() => integrations.client('first', { baseUrl: 'http://ander.example', appEnv: 'test' })).toThrow();
    expect(() => integrations.client('other', CLIENT_CONFIG)).toThrow(IntegrationConfigError);
  });
});

// Spec koppelingsregister, Environment (AC-11 to AC-15): client() compares config.appEnv with APP_ENV of the process.

const appConfig = (appEnv: 'local' | 'test' | 'production', baseUrl = 'https://partner.example') => ({
  baseUrl,
  appEnv,
});

// The error of client(); null if it gives a client.
function clientError(integrations: Integrations, appEnv: 'local' | 'test', baseUrl?: string): unknown {
  try {
    integrations.client('env-partner', appConfig(appEnv, baseUrl));
    return null;
  } catch (error) {
    return error;
  }
}

describe('koppelingsregister: APP_ENV of the process and config.appEnv', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test.each([
    ['staging', 'local'],
    ['staging', 'test'],
    ['production', 'local'],
    ['production', 'test'],
  ] as const)(
    'koppelingsregister/AC-11: APP_ENV %s with appEnv %s gives IntegrationConfigError with the name, also with a baseUrl that is not valid',
    (processEnv, appEnv) => {
      const integrations = registerIntegrations([def('env-partner')]);
      vi.stubEnv('APP_ENV', processEnv);

      for (const baseUrl of ['https://partner.example', 'not a url']) {
        const error = clientError(integrations, appEnv, baseUrl);
        expect(error).toBeInstanceOf(IntegrationConfigError);
        expect(error).toHaveProperty('message', expect.stringContaining('env-partner'));
      }
    },
  );

  test.each([
    ['zz-unknown', 'local'],
    ['zz-unknown', 'test'],
    ['Test', 'local'],
    ['Test', 'test'],
  ] as const)(
    'koppelingsregister/AC-12: unknown APP_ENV %s with appEnv %s gives IntegrationConfigError without that value',
    (processEnv, appEnv) => {
      const integrations = registerIntegrations([def('env-partner')]);
      vi.stubEnv('APP_ENV', processEnv);

      const error = clientError(integrations, appEnv);

      expect(error).toBeInstanceOf(IntegrationConfigError);
      expect(error).toHaveProperty('message', expect.not.stringContaining(processEnv));
    },
  );

  test.each(['local', 'test', '', undefined])(
    'koppelingsregister/AC-13: APP_ENV %j gives a client with appEnv local and test',
    (processEnv) => {
      const integrations = registerIntegrations([def('env-partner')]);
      vi.stubEnv('APP_ENV', processEnv);

      expect(integrations.client('env-partner', appConfig('local')).name).toBe('env-partner');
      expect(integrations.client('env-partner', appConfig('test')).name).toBe('env-partner');
    },
  );

  test('koppelingsregister/AC-14: APP_ENV production with appEnv production gives a client', () => {
    const integrations = registerIntegrations([def('env-partner')]);
    vi.stubEnv('APP_ENV', 'production');

    expect(integrations.client('env-partner', appConfig('production')).name).toBe('env-partner');
  });

  test('koppelingsregister/AC-15: with an unknown APP_ENV, registerIntegrations gives a registry', () => {
    vi.stubEnv('APP_ENV', 'zz-unknown');

    expect(registerIntegrations([def('env-partner')]).names).toStrictEqual(['env-partner']);
  });

  test('koppelingsregister/AC-15: a change of APP_ENV after registerIntegrations counts for the next client', () => {
    vi.stubEnv('APP_ENV', 'zz-unknown');
    const integrations = registerIntegrations([def('env-partner')]);

    vi.stubEnv('APP_ENV', 'test');
    expect(clientError(integrations, 'test')).toBeNull();
    vi.stubEnv('APP_ENV', 'production');
    expect(clientError(integrations, 'test')).toBeInstanceOf(IntegrationConfigError);
  });
});
