import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { integrationsOverview, toText } from '../../scripts/kit/feiten-tekst.mjs';
import { ORDER } from '../../scripts/kit/feiten-secties.mjs';
import {
  integrationTraitCatalog,
  registerIntegrations,
  type IntegrationDef,
  type IntegrationTraitInfo,
} from '../../src/core/api/integrations/index.ts';

// Spec koppeling-agentlaag, section `koppelingen` of scripts/kit/feiten.mjs: AC-1 (CLI on the empty template registry),
// AC-2 (koppelingenOverzicht with a fixture registry), AC-5 (no env, database or compiler) and AC-6 (order and choice
// list).
// The expected property lines come from the real catalogue in core, not from a copy.

const REPO = path.join(import.meta.dirname, '../..');
const HEADING =
  '## koppelingen (register src/api/integrations/index.ts; ontbreekt = no building block: stop, skill new-integration)';
const TRAITS = ['auth', 'direction', 'cadence', 'sensitivity', 'cost', 'source'];

function facts(args: readonly string[], options: { env?: NodeJS.ProcessEnv; hook?: string } = {}) {
  const prefix = options.hook === undefined ? [] : ['--import', options.hook];
  return spawnSync(process.execPath, [...prefix, 'scripts/kit/feiten.mjs', ...args], {
    cwd: REPO,
    encoding: 'utf8',
    ...(options.env === undefined ? {} : { env: options.env }),
  });
}

const built = (info: IntegrationTraitInfo): string[] =>
  info.values.filter(({ built }) => built).map(({ value }) => value);
const missing = (info: IntegrationTraitInfo): string[] =>
  info.values.filter(({ built }) => !built).map(({ value }) => value);
const enumeration = (values: readonly string[]): string => (values.length === 0 ? '(none)' : values.join(', '));

// The property line from "Tekst" of the spec, derived from the catalogue.
function traitLine(info: IntegrationTraitInfo): string {
  const name = `${info.trait}${info.list ? ' (list)' : ''}`;
  return `- ${name} · gebouwd: ${enumeration(built(info))} · ontbreekt: ${enumeration(missing(info))}`;
}

function traitJson(info: IntegrationTraitInfo) {
  return { trait: info.trait, list: info.list, built: built(info), missing: missing(info) };
}

// The line of a registered integration from "Tekst" of the spec: list values with `|`.
function integrationLine(def: IntegrationDef): string {
  const { traits } = def;
  const traitList = [
    `auth=${traits.auth}`,
    `direction=${traits.direction.join('|')}`,
    `cadence=${traits.cadence.join('|')}`,
    `sensitivity=${traits.sensitivity}`,
    `cost=${traits.cost}`,
    `source=${traits.source}`,
  ].join(' ');
  return `- ${def.name} · hosts: ${def.hosts.join(', ')} · ${traitList}`;
}

// The lines under the heading: a section as feiten.mjs shows it, without the heading line.
function linesUnderHeading(content: unknown): string[] {
  return toText([{ name: 'koppelingen', content }])
    .split('\n')
    .slice(1);
}

const catalogue = integrationTraitCatalog();

describe('koppeling-agentlaag/AC-1: feiten.mjs koppelingen on the empty template registry', () => {
  test('koppeling-agentlaag/AC-1: exit 0, the heading from "Tekst", (none) under geregistreerd: and six property lines from the catalog', () => {
    const r = facts(['koppelingen']);

    expect(r.status).toBe(0);
    expect(r.stdout.trimEnd().split('\n')).toStrictEqual([
      HEADING,
      'geregistreerd:',
      '(none)',
      'kenmerken:',
      ...catalogue.map(traitLine),
    ]);
  });

  test('koppeling-agentlaag/AC-1: the six property lines in the order auth, direction, cadence, sensitivity, cost, source', () => {
    const r = facts(['koppelingen']);
    const lines = r.stdout.split('\n').filter((line) => / · gebouwd: /.test(line));

    expect(lines.map((line) => /^- (\w+)/.exec(line)?.[1])).toStrictEqual(TRAITS);
    // A property without a missing value shows `ontbreekt: (geen)`.
    for (const info of catalogue.filter((item) => missing(item).length === 0)) {
      expect(lines).toContain(traitLine(info));
      expect(traitLine(info)).toMatch(/ontbreekt: \(none\)$/);
    }
  });

  test('koppeling-agentlaag/AC-1: --json gives the same data', () => {
    const r = facts(['koppelingen', '--json']);

    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toStrictEqual({
      koppelingen: {
        register: 'src/api/integrations/index.ts',
        registered: [],
        traits: catalogue.map(traitJson),
      },
    });
  });
});

describe('koppeling-agentlaag/AC-2: koppelingenOverzicht with the fixture registry', () => {
  // Two fictitious integrations on 127.0.0.1, deliberately registered out of alphabetical order.
  const fixture = registerIntegrations([
    {
      name: 'south-source',
      hosts: ['127.0.0.1'],
      traits: {
        auth: 'none',
        direction: ['read'],
        cadence: ['on-demand'],
        sensitivity: 'normal',
        cost: 'free',
        source: 'partner',
      },
    },
    {
      name: 'north-source',
      hosts: ['127.0.0.1', 'localhost'],
      traits: {
        auth: 'app-key',
        direction: ['read'],
        cadence: ['on-demand'],
        sensitivity: 'money',
        cost: 'paid',
        source: 'shared',
      },
    },
  ]);

  test('koppeling-agentlaag/AC-2: per integration in registry order the line with hosts and all six properties', () => {
    const overview = integrationsOverview(fixture.defs, catalogue);

    expect(linesUnderHeading(overview.content)).toStrictEqual([
      'geregistreerd:',
      '- south-source · hosts: 127.0.0.1 · auth=none direction=read cadence=on-demand sensitivity=normal cost=free source=partner',
      '- north-source · hosts: 127.0.0.1, localhost · auth=app-key direction=read cadence=on-demand sensitivity=money cost=paid source=shared',
      'kenmerken:',
      ...catalogue.map(traitLine),
    ]);
  });

  test('koppeling-agentlaag/AC-2: the same values in JSON', () => {
    const overview = integrationsOverview(fixture.defs, catalogue);

    expect(overview.json).toStrictEqual({
      register: 'src/api/integrations/index.ts',
      registered: [
        {
          name: 'south-source',
          hosts: ['127.0.0.1'],
          traits: {
            auth: 'none',
            direction: ['read'],
            cadence: ['on-demand'],
            sensitivity: 'normal',
            cost: 'free',
            source: 'partner',
          },
        },
        {
          name: 'north-source',
          hosts: ['127.0.0.1', 'localhost'],
          traits: {
            auth: 'app-key',
            direction: ['read'],
            cadence: ['on-demand'],
            sensitivity: 'money',
            cost: 'paid',
            source: 'shared',
          },
        },
      ],
      traits: catalogue.map(traitJson),
    });
  });

  // The pure function also gets definitions outside the registry: that way a list with more than one value can be
  // shown, even though only `read` and `on-demand` have a building block now.
  test('koppeling-agentlaag/AC-2: list values with `|`', () => {
    const def: IntegrationDef = {
      name: 'list-source',
      hosts: ['127.0.0.1'],
      traits: {
        auth: 'none',
        direction: ['read', 'write'],
        cadence: ['on-demand', 'periodic'],
        sensitivity: 'normal',
        cost: 'free',
        source: 'app',
      },
    };
    const lines = linesUnderHeading(integrationsOverview([def], catalogue).content);

    expect(lines).toContain(integrationLine(def));
    expect(integrationLine(def)).toContain('direction=read|write cadence=on-demand|periodic');
  });

  test('koppeling-agentlaag/AC-2: an empty registry gives (none) under geregistreerd:', () => {
    const lines = linesUnderHeading(integrationsOverview([], catalogue).content);

    expect(lines.slice(0, 3)).toStrictEqual(['geregistreerd:', '(none)', 'kenmerken:']);
  });
});

// CHANGED (koppeling-agentlaag/AC-5, koppelingsregister/AC-11): src/core/api/env.ts may load, the registry reads
// APP_ENV through it; loading it reads no variable. src/api/env.ts stays refused.
describe('koppeling-agentlaag/AC-5: without env, database, TypeScript compiler or catalog', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'feiten-koppelingen-'));
  const hook = path.join(dir, 'block-imports.mjs');
  writeFileSync(
    hook,
    `import { registerHooks } from 'node:module';
const BLOCKED = ['/src/api/env.ts', '/src/core/api/db/index.ts', '/catalogus.mjs'];
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === 'pg' || specifier.startsWith('pg/')) throw new Error('BLOCKED_IMPORT pg');
  if (specifier === 'typescript' || specifier.startsWith('typescript/')) throw new Error('BLOCKED_IMPORT typescript');
  const result = nextResolve(specifier, context);
  const blocked = BLOCKED.find((end) => result.url.endsWith(end));
  if (blocked !== undefined) throw new Error('BLOCKED_IMPORT ' + blocked);
  return result;
} });
`,
  );
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const WITHOUT = new Set(['DATABASE_URL', 'AUTH_SECRET', 'APP_ENV']);
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !WITHOUT.has(key)));

  test('koppeling-agentlaag/AC-5: feiten.mjs koppelingen --json gives exit 0 with the section', () => {
    const r = facts(['koppelingen', '--json'], { env, hook });

    expect(r.stderr).not.toContain('BLOCKED_IMPORT');
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toHaveProperty('koppelingen.register', 'src/api/integrations/index.ts');
  });

  test.each([
    ['src/api/env.ts', "import('./src/api/env.ts')"],
    ['src/core/api/db/index.ts', "import('./src/core/api/db/index.ts')"],
    ['pg', "import('pg')"],
  ])('koppeling-agentlaag/AC-5: the import probe does refuse %s', (_label, code) => {
    const r = spawnSync(process.execPath, ['--import', hook, '--input-type=module', '-e', `await ${code};`], {
      cwd: REPO,
      encoding: 'utf8',
      env,
    });

    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('BLOCKED_IMPORT');
  });
});

describe('koppeling-agentlaag/AC-6: place in the order and in the choice list', () => {
  test('koppeling-agentlaag/AC-6: feiten.mjs without a section shows ## koppelingen right after ## foutcodes', () => {
    const r = facts([]);
    const headings = [...r.stdout.matchAll(/^## (\S+)/gm)].map((match) => match[1]);

    expect(r.status).toBe(0);
    expect(headings).toContain('koppelingen');
    expect(headings.indexOf('koppelingen')).toBe(headings.indexOf('foutcodes') + 1);
  });

  test('koppeling-agentlaag/AC-6: VOLGORDE puts koppelingen right after foutcodes', () => {
    expect(ORDER.indexOf('koppelingen')).toBe(ORDER.indexOf('foutcodes') + 1);
  });

  test('koppeling-agentlaag/AC-6: an unknown section names koppelingen in the choice list', () => {
    const r = facts(['unknown']);
    const choiceList = /Choose from: (.+)$/m.exec(r.stderr)?.[1] ?? '';

    expect(r.status).toBe(2);
    expect(choiceList.split(', ')).toContain('koppelingen');
  });

  test('koppeling-agentlaag/AC-6: the usage line of feiten.mjs names koppelingen', () => {
    const source = readFileSync(path.join(REPO, 'scripts/kit/feiten.mjs'), 'utf8');
    // CHANGED (english-conversion-comments/AC-14): the usage comment of feiten.mjs is translated, so the matcher keys on
    // the English word `Usage:` (D11).
    const usage = /^\/\/ Usage: node scripts\/kit\/feiten\.mjs \[([^\]]+)\]/m.exec(source)?.[1] ?? '';

    expect(usage.split('|')).toContain('koppelingen');
  });
});
