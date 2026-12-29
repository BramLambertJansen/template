import { expect, test } from 'vitest';
import { defineRoute } from '../../src/api/kit.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import { ownerApiProblems, type OwnerSetup, type Sender } from './controles.ts';
import { OWNER_ROUTES, openOwnerProbe, openGeneratorProbe } from './probe-eigenaar.ts';

const LANG = 120_000;

async function searchOutcome(setup: OwnerSetup, path: string) {
  const searchTerms: unknown[] = [];
  const send: Sender = (who, call) => {
    if (who === 'A' && call.method === 'GET' && call.path === path) searchTerms.push(call.input.q);
    return setup.send(who, call);
  };
  return { problems: await ownerApiProblems({ ...setup, send }), searchTerms: searchTerms };
}

test.each([
  { naam: 'owner probe', open: openOwnerProbe, pad: '/probes' },
  { naam: 'generator probe', open: openGeneratorProbe, pad: '/probes-gen' },
])(
  'security/AC-16: the $naam searches the list of A separately for % and _',
  async ({ open, pad: path }) => {
    const probe = await open();
    try {
      const { problems, searchTerms: searchTerms } = await searchOutcome(probe.setup(), path);

      expect(problems).toStrictEqual([]);
      expect(searchTerms).toContain('%');
      expect(searchTerms).toContain('_');
    } finally {
      await probe.close();
    }
  },
  LANG,
);

test(
  'security/AC-16: a refused plain search term lets both literal searches go ahead',
  async () => {
    const [create, list, ...otherRoutes] = OWNER_ROUTES;
    const { contract } = list;
    const input = contract.input.extend({ q: contract.input.shape.q.unwrap().max(3).optional() });
    const shortSearchList = defineRoute(defineContract({ ...contract, input }), list.handler);
    const probe = await openOwnerProbe();
    try {
      const setup = probe.setup([create, shortSearchList, ...otherRoutes]);
      const { problems, searchTerms: searchTerms } = await searchOutcome(setup, contract.path);

      expect(problems).toEqual([expect.stringMatching(/^security_probes: .*refuses in q .*sample\.create\b/)]);
      expect(searchTerms).toContain('%');
      expect(searchTerms).toContain('_');
    } finally {
      await probe.close();
    }
  },
  LANG,
);

test(
  'security/AC-16: a refusal of % is reported and _ and the plain search term are requested',
  async () => {
    const [create, list, ...otherRoutes] = OWNER_ROUTES;
    const { contract } = list;
    const q = contract.input.shape.q.unwrap().refine((term) => term !== '%');
    const input = contract.input.extend({ q: q.optional() });
    const listWithoutPercentTerm = defineRoute(defineContract({ ...contract, input }), list.handler);
    const probe = await openOwnerProbe();
    try {
      const setup = probe.setup([create, listWithoutPercentTerm, ...otherRoutes]);
      const plainTerm = setup.resources['security_probes']?.sample.create['label'];
      if (typeof plainTerm !== 'string') throw new Error('Probe search term is missing');
      const { problems, searchTerms: searchTerms } = await searchOutcome(setup, contract.path);

      expect(problems).toStrictEqual([
        `security_probes: search term '%' is refused by the list contract '${contract.method} ${contract.path}'`,
      ]);
      expect(searchTerms).not.toContain('%');
      expect(searchTerms).toContain('_');
      expect(searchTerms).toContain(plainTerm);
    } finally {
      await probe.close();
    }
  },
  LANG,
);

test.each([
  { omschrijving: 'without % and _', label: 'securitytest-other-row' },
  { omschrijving: 'with whitespace only', label: '   ' },
])(
  'security/AC-16: a second row $omschrijving gives a problem about sample.createSecond',
  async ({ label }) => {
    const probe = await openOwnerProbe();
    try {
      const setup = probe.setup();
      const entry = setup.resources['security_probes'];
      if (entry === undefined) throw new Error('Probe resource is missing');
      const createSecond = { label };
      const problems = await ownerApiProblems({
        ...setup,
        resources: { ...setup.resources, security_probes: { ...entry, sample: { ...entry.sample, createSecond } } },
      });

      expect(problems).toContainEqual(expect.stringMatching(/^security_probes: .*sample\.createSecond/));
    } finally {
      await probe.close();
    }
  },
  LANG,
);
