import { expect, test } from 'vitest';
import { defineRoute } from '../../src/api/kit.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import { eigenaarApiProblemen, type EigenaarOpzet, type Zender } from './controles.ts';
import { EIGENAAR_ROUTES, openEigenaarProbe, openGeneratorProbe } from './probe-eigenaar.ts';

const LANG = 120_000;

async function zoekUitkomst(opzet: EigenaarOpzet, pad: string) {
  const zoektermen: unknown[] = [];
  const zend: Zender = (wie, aanroep) => {
    if (wie === 'A' && aanroep.method === 'GET' && aanroep.pad === pad) zoektermen.push(aanroep.invoer.q);
    return opzet.zend(wie, aanroep);
  };
  return { problemen: await eigenaarApiProblemen({ ...opzet, zend }), zoektermen };
}

test.each([
  { naam: 'owner probe', open: openEigenaarProbe, pad: '/probes' },
  { naam: 'generator probe', open: openGeneratorProbe, pad: '/probes-gen' },
])(
  'security/AC-16: the $naam searches the list of A separately for % and _',
  async ({ open, pad }) => {
    const probe = await open();
    try {
      const { problemen, zoektermen } = await zoekUitkomst(probe.opzet(), pad);

      expect(problemen).toStrictEqual([]);
      expect(zoektermen).toContain('%');
      expect(zoektermen).toContain('_');
    } finally {
      await probe.sluit();
    }
  },
  LANG,
);

test(
  'security/AC-16: a refused plain search term lets both literal searches go ahead',
  async () => {
    const [create, lijst, ...overigeRoutes] = EIGENAAR_ROUTES;
    const { contract } = lijst;
    const input = contract.input.extend({ q: contract.input.shape.q.unwrap().max(3).optional() });
    const korteZoeklijst = defineRoute(defineContract({ ...contract, input }), lijst.handler);
    const probe = await openEigenaarProbe();
    try {
      const opzet = probe.opzet([create, korteZoeklijst, ...overigeRoutes]);
      const { problemen, zoektermen } = await zoekUitkomst(opzet, contract.path);

      expect(problemen).toEqual([expect.stringMatching(/^security_probes: .*refuses in q .*sample\.create\b/)]);
      expect(zoektermen).toContain('%');
      expect(zoektermen).toContain('_');
    } finally {
      await probe.sluit();
    }
  },
  LANG,
);

test(
  'security/AC-16: a refusal of % is reported and _ and the plain search term are requested',
  async () => {
    const [create, lijst, ...overigeRoutes] = EIGENAAR_ROUTES;
    const { contract } = lijst;
    const q = contract.input.shape.q.unwrap().refine((term) => term !== '%');
    const input = contract.input.extend({ q: q.optional() });
    const lijstZonderProcentzoekterm = defineRoute(defineContract({ ...contract, input }), lijst.handler);
    const probe = await openEigenaarProbe();
    try {
      const opzet = probe.opzet([create, lijstZonderProcentzoekterm, ...overigeRoutes]);
      const gewoneZoekterm = opzet.resources['security_probes']?.sample.create['label'];
      if (typeof gewoneZoekterm !== 'string') throw new Error('Probe search term is missing');
      const { problemen, zoektermen } = await zoekUitkomst(opzet, contract.path);

      expect(problemen).toStrictEqual([
        `security_probes: search term '%' is refused by the list contract '${contract.method} ${contract.path}'`,
      ]);
      expect(zoektermen).not.toContain('%');
      expect(zoektermen).toContain('_');
      expect(zoektermen).toContain(gewoneZoekterm);
    } finally {
      await probe.sluit();
    }
  },
  LANG,
);

test.each([
  { omschrijving: 'without % and _', label: 'securitytest-other-row' },
  { omschrijving: 'with whitespace only', label: '   ' },
])(
  'security/AC-16: a second row $omschrijving gives a problem about sample.createTweede',
  async ({ label }) => {
    const probe = await openEigenaarProbe();
    try {
      const opzet = probe.opzet();
      const regel = opzet.resources['security_probes'];
      if (regel === undefined) throw new Error('Probe resource is missing');
      const createTweede = { label };
      const problemen = await eigenaarApiProblemen({
        ...opzet,
        resources: { ...opzet.resources, security_probes: { ...regel, sample: { ...regel.sample, createTweede } } },
      });

      expect(problemen).toContainEqual(expect.stringMatching(/^security_probes: .*sample\.createTweede/));
    } finally {
      await probe.sluit();
    }
  },
  LANG,
);
