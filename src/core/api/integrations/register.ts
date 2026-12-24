import { z } from 'zod';
import { INTEGRATION_NAME_MAX_LENGTH } from '../../shared/limits.ts';
import { readEnv } from '../env.ts';
import { allowedHosts } from '../outbound/config.ts';
import { OutboundConfigError } from '../outbound/errors.ts';
import { createIntegrationClient } from './client.ts';
import { IntegrationConfigError } from './errors.ts';
import type { IntegrationDef, Integrations, IntegrationTraitInfo, IntegrationTraits } from './types.ts';

// The registry (spec koppelingsregister, Startup; ADR 0077 point 1 and 2): checked at startup, every error an
// IntegrationConfigError with name and rule.

const NAME = /^[a-z][a-z0-9-]*$/;

interface TraitRule {
  // A list of values (at least one) instead of one value.
  readonly list: boolean;
  readonly known: readonly string[];
  // Values with a building block (OV-6); every later build PR extends this list.
  readonly built: readonly string[];
}

const TRAITS = {
  auth: { list: false, known: ['none', 'app-key', 'app-oauth2', 'on-behalf-of-user'], built: ['none', 'app-key'] },
  direction: { list: true, known: ['read', 'write', 'callback'], built: ['read'] },
  cadence: { list: true, known: ['on-demand', 'periodic', 'push'], built: ['on-demand'] },
  sensitivity: { list: false, known: ['normal', 'personal-data', 'money'], built: ['normal', 'money'] },
  cost: {
    list: false,
    known: ['free', 'per-app', 'per-user', 'paid'],
    built: ['free', 'per-app', 'per-user', 'paid'],
  },
  source: { list: false, known: ['partner', 'app', 'shared'], built: ['partner', 'app', 'shared'] },
} as const satisfies Record<keyof IntegrationTraits, TraitRule>;

const fail = (name: string, rule: string): never => {
  throw new IntegrationConfigError(`registerIntegrations: integration ${JSON.stringify(name)}: ${rule}`);
};

function checkName(name: string, seen: ReadonlySet<string>): void {
  if (!NAME.test(name)) fail(name, 'name must match /^[a-z][a-z0-9-]*$/');
  if (name.length > INTEGRATION_NAME_MAX_LENGTH) {
    fail(name, `name is longer than INTEGRATION_NAME_MAX_LENGTH (${String(INTEGRATION_NAME_MAX_LENGTH)})`);
  }
  if (seen.has(name)) fail(name, 'duplicate name');
}

function checkHosts(def: IntegrationDef): void {
  try {
    allowedHosts(def.hosts);
  } catch (error) {
    if (!(error instanceof OutboundConfigError)) throw error;
    fail(def.name, `hosts is not valid (${error.message})`);
  }
}

// The error for one trait, or null if the value is allowed.
function traitProblem(rule: TraitRule, value: unknown): string | null {
  const values: readonly unknown[] = rule.list ? (Array.isArray(value) ? Array.from<unknown>(value) : []) : [value];
  if (rule.list && values.length === 0) return 'must be a list with at least one value';
  if (!values.every((item) => typeof item === 'string' && rule.known.includes(item))) return 'unknown value';
  if (!values.every((item) => typeof item === 'string' && rule.built.includes(item))) {
    return 'value has no building block yet (OV-6)';
  }
  return null;
}

function checkTraits(def: IntegrationDef): void {
  const traits: unknown = def.traits;
  if (typeof traits !== 'object' || traits === null) return fail(def.name, 'traits are missing');
  const rules: Readonly<Record<string, TraitRule>> = TRAITS;
  const given = new Map<string, unknown>(Object.entries(traits));
  for (const key of given.keys()) {
    if (!(key in rules)) fail(def.name, `unknown trait ${key}`);
  }
  for (const [key, rule] of Object.entries(rules)) {
    if (!given.has(key)) fail(def.name, `trait ${key} is missing`);
    const problem = traitProblem(rule, given.get(key));
    if (problem !== null) fail(def.name, `trait ${key}: ${problem}`);
  }
}

const PROCESS_ENV = z.object({ APP_ENV: z.string().optional() });

const isLocal = (appEnv: string): boolean => appEnv === 'local' || appEnv === 'test';

// Spec koppelingsregister, Environment: a client with appEnv local or test is refused when APP_ENV of the process is
// set to anything else, also an unknown value. The message never contains the value of APP_ENV.
function checkEnvironment(name: string, appEnv: string): void {
  const processEnv = readEnv(PROCESS_ENV).APP_ENV;
  if (processEnv === undefined || isLocal(processEnv) || !isLocal(appEnv)) return;
  throw new IntegrationConfigError(
    `integrations.client: integration ${JSON.stringify(name)}: appEnv local or test is refused because APP_ENV of the process is not local or test`,
  );
}

const isTraitKey = (key: string): key is keyof IntegrationTraits => Object.hasOwn(TRAITS, key);

// The catalogue of traits (spec koppeling-agentlaag, OV-2): derived from TRAITS, built once and deeply frozen.
const CATALOG: readonly IntegrationTraitInfo[] = Object.freeze(
  Object.entries(TRAITS).flatMap(([trait, rule]: [string, TraitRule]) =>
    isTraitKey(trait)
      ? [
          Object.freeze({
            trait,
            list: rule.list,
            values: Object.freeze(
              rule.known.map((value) => Object.freeze({ value, built: rule.built.includes(value) })),
            ),
          }),
        ]
      : [],
  ),
);

// Per trait the list property and per known value whether there is a building block; frozen, in the order of TRAITS.
export function integrationTraitCatalog(): readonly IntegrationTraitInfo[] {
  return CATALOG;
}

// A deeply frozen copy: a later change of the input object does not change the registry.
function frozenDef(def: IntegrationDef): IntegrationDef {
  const { traits } = def;
  return Object.freeze({
    name: def.name,
    hosts: Object.freeze([...def.hosts]),
    traits: Object.freeze({
      auth: traits.auth,
      direction: Object.freeze([...traits.direction]),
      cadence: Object.freeze([...traits.cadence]),
      sensitivity: traits.sensitivity,
      cost: traits.cost,
      source: traits.source,
    }),
  });
}

// Checks the registry at startup; throws IntegrationConfigError. Without a side effect: no env, no network.
// Only client() reads APP_ENV, each time it makes a client.
export function registerIntegrations(list: readonly IntegrationDef[]): Integrations {
  const defs = new Map<string, IntegrationDef>();
  for (const def of list) {
    checkName(def.name, new Set(defs.keys()));
    checkHosts(def);
    checkTraits(def);
    defs.set(def.name, frozenDef(def));
  }
  const names = Object.freeze([...defs.keys()]);
  return {
    names,
    defs: Object.freeze([...defs.values()]),
    has: (name) => defs.has(name),
    client: (name, config) => {
      const def = defs.get(name);
      if (def === undefined) {
        throw new IntegrationConfigError(
          `integrations.client: integration ${JSON.stringify(name)} is not in the registry`,
        );
      }
      checkEnvironment(name, config.appEnv);
      return createIntegrationClient(def, config);
    },
  };
}
