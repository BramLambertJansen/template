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
  { naam: 'eigenaarprobe', open: openEigenaarProbe, pad: '/probes' },
  { naam: 'generatorprobe', open: openGeneratorProbe, pad: '/probes-gen' },
])(
  'security/AC-16: de $naam doorzoekt de lijst van A afzonderlijk op % en _',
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
  'security/AC-16: een geweigerde gewone zoekterm laat beide letterlijke zoekopdrachten doorgaan',
  async () => {
    const [create, lijst, ...overigeRoutes] = EIGENAAR_ROUTES;
    const { contract } = lijst;
    const input = contract.input.extend({ q: contract.input.shape.q.unwrap().max(3).optional() });
    const korteZoeklijst = defineRoute(defineContract({ ...contract, input }), lijst.handler);
    const probe = await openEigenaarProbe();
    try {
      const opzet = probe.opzet([create, korteZoeklijst, ...overigeRoutes]);
      const { problemen, zoektermen } = await zoekUitkomst(opzet, contract.path);

      expect(problemen).toEqual([expect.stringMatching(/^security_probes: .*weigert in q .*sample\.create\b/)]);
      expect(zoektermen).toContain('%');
      expect(zoektermen).toContain('_');
    } finally {
      await probe.sluit();
    }
  },
  LANG,
);

test(
  'security/AC-16: weigering van % wordt gemeld en _ en de gewone zoekterm worden aangevraagd',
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
      if (typeof gewoneZoekterm !== 'string') throw new Error('Probe-zoekterm ontbreekt');
      const { problemen, zoektermen } = await zoekUitkomst(opzet, contract.path);

      expect(problemen).toStrictEqual([
        `security_probes: zoekterm '%' wordt geweigerd door het lijstcontract '${contract.method} ${contract.path}'`,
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
  { omschrijving: 'zonder % en _', label: 'beveiligingstest-andere-rij' },
  { omschrijving: 'met alleen witruimte', label: '   ' },
])(
  'security/AC-16: een tweede rij $omschrijving geeft een probleem over sample.createTweede',
  async ({ label }) => {
    const probe = await openEigenaarProbe();
    try {
      const opzet = probe.opzet();
      const regel = opzet.resources['security_probes'];
      if (regel === undefined) throw new Error('Probe-resource ontbreekt');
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
