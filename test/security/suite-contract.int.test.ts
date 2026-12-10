import { sql } from 'drizzle-orm';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { defineRoute } from '../../src/api/kit.ts';
import type { Tx } from '../../src/core/api/db/types.ts';
import { decodeCursor, encodeCursor, pageSchema } from '../../src/core/shared/cursor.ts';
import {
  DEFAULT_PAGE_SIZE,
  MAX_CURSOR_LENGTH,
  MAX_PAGE_SIZE,
  MAX_SEARCH_LENGTH,
} from '../../src/core/shared/limits.ts';
import { defineContract } from '../../src/shared/contracts/kit.ts';
import {
  classificatieProblemen,
  eigenaarApiProblemen,
  eigenaarTabellen,
  spoofApiProblemen,
  spoofDbProblemen,
  type Classificatie,
  type EigenaarOpzet,
  type Resources,
  type Spelers,
  type Zender,
} from './controles.ts';
import { pgCode, rijenVan } from './hulp.ts';
import { EIGENAAR_ROUTES, labelsVan, openEigenaarProbe, type EigenaarProbe } from './probe-eigenaar.ts';
import { resources, resourcesBuitenProbe, type ResourceRegel } from './resources.ts';

// The suite follows the contract of the resource (spec suite-volgt-contract, AC-5 to AC-8 and AC-10): the list check reads
// the contract of the list route, the update check on the database first looks whether there is UPDATE privilege, and a
// probe in generator shape (table from the template with only `grant insert (label)`, list with pageSize, no PATCH and no
// GET /:id) passes all checks. Real database and RLS; every variant runs in its own transaction that is rolled back.
// `pnpm test:db`.
//
// New names (`tabelEigenaarVerslag`, `openGeneratorProbe`, `EigenaarOpzet.routes`, `sample.updateRij`) are read so that
// this file compiles before they exist and then fails on an assertion (dynamic import with a schema, a spread without a
// fresh object).
const LANG = 120_000;
const TABEL = 'public.security_probes';
const SELECT_POLICY = 'security_probes_select_own';
const DELETE_POLICY = 'security_probes_delete_own';
const LIJST = 'GET /probes';
const LIJST_PAD = '/probes';
const GEEN_LIMIT = `security_probes: the list contract '${LIJST}' has no limit; give defineListSearch a pageSize (spec suite-volgt-contract)`;
const AFGEBROKEN = 'check aborted';
const GEEN_UPDATERECHT = 'revoke update (label) on public.security_probes from app_authenticated';
const ALLES_ZICHTBAAR = [
  `drop policy ${SELECT_POLICY} on public.security_probes`,
  `create policy ${SELECT_POLICY} on public.security_probes for select to app_authenticated using (true)`,
];
const ALLES_WISBAAR = [
  `drop policy ${DELETE_POLICY} on public.security_probes`,
  `create policy ${DELETE_POLICY} on public.security_probes for delete to app_authenticated using (true)`,
];

// ---------------------------------------------------------------------------------------------------------------------
// The first probe, with a preparation as owner of the schema (like a migration).
// ---------------------------------------------------------------------------------------------------------------------
async function metProbe<T>(voorbereiding: readonly string[], werk: (ep: EigenaarProbe) => Promise<T>): Promise<T> {
  const ep = await openEigenaarProbe();
  try {
    await ep.alsEigenaar(voorbereiding);
    return await werk(ep);
  } finally {
    await ep.sluit();
  }
}

function basisRegel(): ResourceRegel {
  const regel = resources.security_probes;
  if (regel === undefined) throw new Error('resources.security_probes is missing');
  return regel;
}

function metSample(sample: ResourceRegel['sample']): Resources {
  return { ...resourcesBuitenProbe, security_probes: { ...basisRegel(), sample } };
}

// The sample without update and without updateRij.
function sampleZonderUpdate(): ResourceRegel['sample'] {
  const { create, createTweede, spoof } = basisRegel().sample;
  return { create, createTweede, ...(spoof === undefined ? {} : { spoof }) };
}

// An API field name that is not a column, with the column in updateRij (same pattern as sample.rij beside
// sample.create).
function sampleMetUpdateRij(): ResourceRegel['sample'] {
  const extra = { updateRij: { label: 'securitytest-changed' } };
  return { ...sampleZonderUpdate(), update: { titel: 'securitytest-api' }, ...extra };
}

const isFunctie = (waarde: unknown): boolean => typeof waarde === 'function';

// ---------------------------------------------------------------------------------------------------------------------
// tabelEigenaarVerslag(spelers, resources) -> { problemen, meldingen } (spec design 4).
// ---------------------------------------------------------------------------------------------------------------------
interface Verslag {
  readonly problemen: string[];
  readonly meldingen: string[];
}
const verslagSchema = z.object({ problemen: z.array(z.string()), meldingen: z.array(z.string()) });
const controlesModule = z.object({
  tabelEigenaarVerslag: z.custom<(spelers: Spelers, lijst: Resources) => Promise<unknown>>(isFunctie),
});

async function verslagVan(spelers: Spelers, lijst: Resources): Promise<Verslag> {
  const gelezen = controlesModule.safeParse(await import('./controles.ts'));
  expect(gelezen.success, 'test/security/controles.ts exports tabelEigenaarVerslag(spelers, resources)').toBe(true);
  if (!gelezen.success) throw new Error('test/security/controles.ts does not export tabelEigenaarVerslag');
  const ruw = await gelezen.data.tabelEigenaarVerslag(spelers, lijst);
  const verslag = verslagSchema.safeParse(ruw);
  expect(verslag.success, `tabelEigenaarVerslag gave an unexpected shape: ${JSON.stringify(ruw)}`).toBe(true);
  if (!verslag.success) throw new Error('tabelEigenaarVerslag gave an unexpected shape');
  return verslag.data;
}

// The notice that the update trial for this table was skipped (the spec does not give the sentence literally: table name
// and "overgeslagen").
const isOvergeslagen = (tabel: string) => (melding: string) =>
  melding.includes(tabel) && melding.toLowerCase().includes('skipped');

// ---------------------------------------------------------------------------------------------------------------------
// List variants of the probe app: the same create, read, update and delete as the first probe, with its own list.
// ---------------------------------------------------------------------------------------------------------------------
type Routes = NonNullable<Parameters<EigenaarProbe['opzet']>[0]>;

const [create, , lees, wijzig, verwijder] = EIGENAAR_ROUTES;
const rijSchema = z.object({ id: z.string(), label: z.string() }).strict();
const cursorSleutel = z.object({ id: z.uuid() }).strict();
const uitvoer = pageSchema(rijSchema);
const SELECTEER = sql`select p.id::text as id, p.label from public.security_probes p`;

const zoekterm = z.string().trim().max(MAX_SEARCH_LENGTH).optional();
const cursorVeld = z.string().max(MAX_CURSOR_LENGTH).optional();
const limietVeld = z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE);

interface LijstInvoer {
  readonly q?: string | undefined;
  readonly cursor?: string | undefined;
  readonly limit?: number | undefined;
}

async function leesPagina(tx: Tx, invoer: LijstInvoer): Promise<z.input<typeof uitvoer>> {
  const limit = invoer.limit ?? DEFAULT_PAGE_SIZE;
  const na =
    invoer.cursor === undefined ? sql`` : sql`and p.id > ${decodeCursor(invoer.cursor, cursorSleutel).id}::uuid`;
  const zoek = invoer.q === undefined ? sql`` : sql`and position(lower(${invoer.q}) in lower(p.label)) > 0`;
  const rijen = await rijenVan(tx, sql`${SELECTEER} where true ${na} ${zoek} order by p.id limit ${limit + 1}`);
  const items = rijen.slice(0, limit).map((rij) => rijSchema.parse(rij));
  const laatste = items.at(-1);
  const nextCursor = rijen.length > limit && laatste !== undefined ? encodeCursor({ id: laatste.id }) : null;
  return { items, nextCursor };
}

const lijstContract = <const I extends z.ZodObject>(input: I) =>
  defineContract({ method: 'GET', path: LIJST_PAD, input, output: uitvoer, permission: 'app.use' });

// A list without limit: only q and cursor (strict), like a defineListSearch without pageSize.
const lijstZonderLimit = defineRoute(
  lijstContract(z.object({ q: zoekterm, cursor: cursorVeld }).strict()),
  ({ tx, input }) => leesPagina(tx, input),
);
// Same with another mandatory field: the suite does not know that field, and still may not get confused by it.
const lijstZonderLimitMetVerplichtVeld = defineRoute(
  lijstContract(z.object({ q: zoekterm, cursor: cursorVeld, status: z.enum(['open', 'closed']) }).strict()),
  ({ tx, input }) => leesPagina(tx, input),
);
// A list with limit, and another mandatory field: only the field limit counts for the decision.
const lijstMetLimitEnVerplichtVeld = defineRoute(
  lijstContract(
    z.object({ q: zoekterm, cursor: cursorVeld, limit: limietVeld, status: z.enum(['open', 'closed']) }).strict(),
  ),
  ({ tx, input }) => leesPagina(tx, input),
);
// A limit field that refuses the value 1: counts as "accepts no limit".
const lijstLimitWeigertEen = defineRoute(
  lijstContract(
    z
      .object({
        q: zoekterm,
        cursor: cursorVeld,
        limit: z.coerce.number().int().min(5).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
      })
      .strict(),
  ),
  ({ tx, input }) => leesPagina(tx, input),
);
// A list without q: there is no search path to leak, so the q variant drops out.
const lijstZonderQ = defineRoute(
  lijstContract(z.object({ cursor: cursorVeld, limit: limietVeld }).strict()),
  ({ tx, input }) => leesPagina(tx, input),
);
// A list with q that refuses the search term from the sample (longer than 3 characters).
const lijstQWeigertSample = defineRoute(
  lijstContract(z.object({ q: z.string().trim().max(3).optional(), cursor: cursorVeld, limit: limietVeld }).strict()),
  ({ tx, input }) => leesPagina(tx, input),
);
// Deliberately broken: accepts limit, but always gives everything on one page.
const lijstNegeertLimit = defineRoute(
  lijstContract(z.object({ q: zoekterm, cursor: cursorVeld, limit: limietVeld }).strict()),
  ({ tx, input }) => leesPagina(tx, { q: input.q, limit: MAX_PAGE_SIZE }),
);

const metLijst = (lijst: Routes[number]): Routes => [create, lijst, lees, wijzig, verwijder];

// The setup for these routes, with `routes` set explicitly (the spec's design choice: the routes the sender works on).
const metRoutes = (opzet: EigenaarOpzet, routes: Routes) => ({ ...opzet, routes });

// Records the input of every list request, so a test can see what the suite really sends (limit, q).
function opnemend<O extends EigenaarOpzet>(
  opzet: O,
): { readonly opzet: O; readonly verzoeken: Record<string, unknown>[] } {
  const verzoeken: Record<string, unknown>[] = [];
  const zend: Zender = (wie, aanroep) => {
    if (aanroep.method === 'GET' && aanroep.pad === LIJST_PAD) verzoeken.push({ ...aanroep.invoer });
    return opzet.zend(wie, aanroep);
  };
  return { opzet: { ...opzet, zend }, verzoeken };
}

interface LijstUitkomst {
  readonly problemen: string[];
  readonly verzoeken: Record<string, unknown>[];
}

async function lijstUitkomst(routes: Routes): Promise<LijstUitkomst> {
  return metProbe([], async (ep) => {
    const opgenomen = opnemend(metRoutes(ep.opzet(routes), routes));
    return { problemen: await eigenaarApiProblemen(opgenomen.opzet), verzoeken: opgenomen.verzoeken };
  });
}

const stuurtGeen = (verzoeken: readonly Record<string, unknown>[], veld: string): boolean =>
  verzoeken.every((invoer) => !Object.hasOwn(invoer, veld));

// ---------------------------------------------------------------------------------------------------------------------
// AC-5: the list contract decides whether the suite sends limit.
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-5: the list check reads the contract of the list route', { timeout: LANG }, () => {
  test('suitecontract/AC-5: a list that accepts limit gets limit 1 and a cursor, without problems', async () => {
    const uitkomst = await lijstUitkomst(metLijst(EIGENAAR_ROUTES[1]));

    expect(uitkomst.problemen).toStrictEqual([]);
    expect(uitkomst.verzoeken.length).toBeGreaterThan(0);
    expect(uitkomst.verzoeken.every((invoer) => invoer.limit === 1)).toBe(true);
    expect(uitkomst.verzoeken.some((invoer) => typeof invoer.cursor === 'string')).toBe(true);
  });

  test('suitecontract/AC-5: a list that accepts limit but ignores it (two rows of B on one page) is a problem', async () => {
    const uitkomst = await lijstUitkomst(metLijst(lijstNegeertLimit));

    expect(uitkomst.problemen.some((probleem) => probleem.includes('second page'))).toBe(true);
    expect(uitkomst.verzoeken.every((invoer) => invoer.limit === 1)).toBe(true);
  });

  test('suitecontract/AC-5: a list contract without limit gives the problem from the spec, sends no limit and does not abort', async () => {
    const uitkomst = await lijstUitkomst(metLijst(lijstZonderLimit));

    expect(uitkomst.problemen.filter((probleem) => probleem === GEEN_LIMIT)).toStrictEqual([GEEN_LIMIT]);
    expect(uitkomst.problemen.some((probleem) => probleem.includes(AFGEBROKEN))).toBe(false);
    expect(stuurtGeen(uitkomst.verzoeken, 'limit')).toBe(true);
  });

  test('suitecontract/AC-5: a list contract without limit but with another mandatory field gives the same problem and no "check aborted"', async () => {
    const uitkomst = await lijstUitkomst(metLijst(lijstZonderLimitMetVerplichtVeld));

    expect(uitkomst.problemen).toContain(GEEN_LIMIT);
    expect(uitkomst.problemen.some((probleem) => probleem.includes(AFGEBROKEN))).toBe(false);
    expect(stuurtGeen(uitkomst.verzoeken, 'limit')).toBe(true);
  });

  test('suitecontract/AC-5: a limit field that refuses the value 1 counts as "has no limit"', async () => {
    const uitkomst = await lijstUitkomst(metLijst(lijstLimitWeigertEen));

    expect(uitkomst.problemen).toContain(GEEN_LIMIT);
    expect(uitkomst.problemen.some((probleem) => probleem.includes(AFGEBROKEN))).toBe(false);
    expect(stuurtGeen(uitkomst.verzoeken, 'limit')).toBe(true);
  });

  test('suitecontract/AC-5: another mandatory field does not decide the outcome: with a limit field there is no "has no limit" and limit 1 goes along', async () => {
    const uitkomst = await lijstUitkomst(metLijst(lijstMetLimitEnVerplichtVeld));

    expect(uitkomst.problemen.some((probleem) => probleem.includes('has no limit'))).toBe(false);
    expect(uitkomst.verzoeken.every((invoer) => invoer.limit === 1)).toBe(true);
  });

  test('suitecontract/AC-5: a setup without a contract for the list route is a problem with the label of the route', async () => {
    const geen: Routes = [];
    const problemen = await metProbe([], (ep) => eigenaarApiProblemen(metRoutes(ep.opzet(), geen)));

    expect(problemen.some((probleem) => probleem.includes(LIJST))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-6: the q variant follows the contract.
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-6: the q variant runs only when the list contract has q', { timeout: LANG }, () => {
  test('suitecontract/AC-6: a list with q gets the q variant with the search term from the sample, without problems', async () => {
    const zoek = basisRegel().sample.create.label;
    const uitkomst = await lijstUitkomst(metLijst(EIGENAAR_ROUTES[1]));

    expect(typeof zoek).toBe('string');
    expect(uitkomst.problemen).toStrictEqual([]);
    expect(uitkomst.verzoeken.some((invoer) => invoer.q === zoek)).toBe(true);
  });

  test('suitecontract/AC-6: if q refuses the search term from the sample, that is a problem with the name of the resource (no aborted check)', async () => {
    const uitkomst = await lijstUitkomst(metLijst(lijstQWeigertSample));
    const eigen = uitkomst.problemen.filter(
      (probleem) =>
        probleem.startsWith('security_probes: ') && /\bq\b/.test(probleem) && !probleem.includes(AFGEBROKEN),
    );

    expect(eigen.length).toBeGreaterThan(0);
  });

  test('suitecontract/AC-6: a list without q gets no q, no problem and no aborted check', async () => {
    const uitkomst = await lijstUitkomst(metLijst(lijstZonderQ));

    expect(uitkomst.problemen).toStrictEqual([]);
    expect(uitkomst.verzoeken.length).toBeGreaterThan(0);
    expect(stuurtGeen(uitkomst.verzoeken, 'q')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-18 (#813): the search term is the first text value of sample.create and must find the row of A.
// ---------------------------------------------------------------------------------------------------------------------
const NAAM = 'security_probes';
const ZOEKTERM = 'securitytest-a';

interface WieVerzoek {
  readonly wie: 'A' | 'B';
  readonly invoer: Record<string, unknown>;
}

interface WieUitkomst {
  readonly problemen: string[];
  readonly verzoeken: WieVerzoek[];
}

// Like `opnemend`, but also records who made the list request (the existing helper stays unchanged).
function opnemendMetWie<O extends EigenaarOpzet>(opzet: O): { readonly opzet: O; readonly verzoeken: WieVerzoek[] } {
  const verzoeken: WieVerzoek[] = [];
  const zend: Zender = (wie, aanroep) => {
    if (aanroep.method === 'GET' && aanroep.pad === LIJST_PAD) verzoeken.push({ wie, invoer: { ...aanroep.invoer } });
    return opzet.zend(wie, aanroep);
  };
  return { opzet: { ...opzet, zend }, verzoeken };
}

async function lijstUitkomstMetWie(routes: Routes, sample: ResourceRegel['sample']): Promise<WieUitkomst> {
  return metProbe([], async (ep) => {
    const opgenomen = opnemendMetWie({ ...metRoutes(ep.opzet(routes), routes), resources: metSample(sample) });
    return { problemen: await eigenaarApiProblemen(opgenomen.opzet), verzoeken: opgenomen.verzoeken };
  });
}

// The base sample, with a different create and createTweede (update and spoof stay as they are).
function sampleMetCreate(eerste: Record<string, unknown>, tweede: Record<string, unknown>): ResourceRegel['sample'] {
  return { ...basisRegel().sample, create: eerste, createTweede: tweede };
}

// A create route without a text field: only a number; the route itself makes the label of the row.
const createZonderTekst = defineRoute(
  defineContract({
    method: 'POST',
    path: LIJST_PAD,
    input: z.object({ aantal: z.number().int() }).strict(),
    output: rijSchema,
    permission: 'app.use',
  }),
  async ({ tx, input }) => {
    const label = `row-${String(input.aantal)}`;
    const rijen = await rijenVan(
      tx,
      sql`insert into public.security_probes (label) values (${label}) returning id::text as id, label`,
    );
    return rijSchema.parse(rijen[0]);
  },
);

// A list with q that accepts the term, but searches on the id instead of on the label: the row of A is not found.
const lijstQZoektOpId = defineRoute(
  lijstContract(z.object({ q: zoekterm, cursor: cursorVeld, limit: limietVeld }).strict()),
  async ({ tx, input }) => {
    const na =
      input.cursor === undefined ? sql`` : sql`and p.id > ${decodeCursor(input.cursor, cursorSleutel).id}::uuid`;
    const zoek = input.q === undefined ? sql`` : sql`and position(lower(${input.q}) in p.id::text) > 0`;
    const rijen = await rijenVan(tx, sql`${SELECTEER} where true ${na} ${zoek} order by p.id limit ${input.limit + 1}`);
    const items = rijen.slice(0, input.limit).map((rij) => rijSchema.parse(rij));
    const laatste = items.at(-1);
    const nextCursor = rijen.length > input.limit && laatste !== undefined ? encodeCursor({ id: laatste.id }) : null;
    return { items, nextCursor };
  },
);

const isGeenTekstwaarde = (probleem: string): boolean =>
  probleem.startsWith(`${NAAM}: `) && probleem.includes('sample.create') && probleem.includes('no text value');

describe('suitecontract/AC-18: the search term finds the row of A (#813)', { timeout: LANG }, () => {
  test('suitecontract/AC-18: a list with q and a sample.create without a text value gives a problem about sample.create, no aborted check', async () => {
    const sample = sampleMetCreate({ aantal: 1 }, { aantal: 2 });
    const routes: Routes = [createZonderTekst, EIGENAAR_ROUTES[1], lees, wijzig, verwijder];
    const uitkomst = await lijstUitkomstMetWie(routes, sample);

    expect(uitkomst.problemen.filter(isGeenTekstwaarde).length).toBeGreaterThan(0);
    expect(uitkomst.problemen.some((probleem) => probleem.includes(AFGEBROKEN))).toBe(false);
    expect(
      stuurtGeen(
        uitkomst.verzoeken.map(({ invoer }) => invoer),
        'q',
      ),
    ).toBe(true);
  });

  test('suitecontract/AC-18: a sample.create whose only text is whitespace only gives the same problem', async () => {
    const sample = sampleMetCreate({ label: '   ' }, { label: '  ' });
    const uitkomst = await lijstUitkomstMetWie(metLijst(EIGENAAR_ROUTES[1]), sample);

    expect(uitkomst.problemen.filter(isGeenTekstwaarde).length).toBeGreaterThan(0);
    expect(uitkomst.problemen.some((probleem) => probleem.includes(AFGEBROKEN))).toBe(false);
    expect(
      stuurtGeen(
        uitkomst.verzoeken.map(({ invoer }) => invoer),
        'q',
      ),
    ).toBe(true);
  });

  test('suitecontract/AC-18: a list that accepts the term but does not find the row of A gives a problem with sample.create and the term between single quotes', async () => {
    const uitkomst = await lijstUitkomstMetWie(metLijst(lijstQZoektOpId), basisRegel().sample);
    const eigen = uitkomst.problemen.filter(
      (probleem) =>
        probleem.startsWith(`${NAAM}: `) &&
        probleem.includes('sample.create') &&
        probleem.includes(`'${ZOEKTERM}'`) &&
        !probleem.includes(AFGEBROKEN),
    );

    expect(eigen.length).toBeGreaterThan(0);
    expect(uitkomst.verzoeken.some(({ wie, invoer }) => wie === 'B' && invoer.q === ZOEKTERM)).toBe(true);
  });

  test('suitecontract/AC-18: a list that finds the row of A with the term: A requests the list with q and there is no problem', async () => {
    const uitkomst = await lijstUitkomstMetWie(metLijst(EIGENAAR_ROUTES[1]), basisRegel().sample);

    expect(uitkomst.problemen).toStrictEqual([]);
    expect(uitkomst.verzoeken.some(({ wie, invoer }) => wie === 'A' && invoer.q === ZOEKTERM)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-7: the table has UPDATE privilege (the first probe): column from sample.updateRij or sample.update.
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-7: an owner table with UPDATE privilege', { timeout: LANG }, () => {
  test('suitecontract/AC-7: with sample.update there is no problem and no notice about a skipped update trial', async () => {
    const verslag = await metProbe([], (ep) => verslagVan(ep.spelers, resources));

    expect(verslag.problemen).toStrictEqual([]);
    expect(verslag.meldingen.some(isOvergeslagen(TABEL))).toBe(false);
  });

  test('suitecontract/AC-7: the column comes from sample.updateRij when it is there, also when sample.update is an API field name', async () => {
    const verslag = await metProbe([], (ep) => verslagVan(ep.spelers, metSample(sampleMetUpdateRij())));

    expect(verslag.problemen).toStrictEqual([]);
  });

  test('suitecontract/AC-7: sample.updateRij alone (without sample.update) is enough', async () => {
    const extra = { updateRij: { label: 'securitytest-changed' } };
    const verslag = await metProbe([], (ep) =>
      verslagVan(ep.spelers, metSample({ ...sampleZonderUpdate(), ...extra })),
    );

    expect(verslag.problemen).toStrictEqual([]);
  });

  test('suitecontract/AC-7: without updateRij sample.update stays the column: an API field name that is not a column gives a problem', async () => {
    const zonderRij = { ...sampleZonderUpdate(), update: { titel: 'securitytest-api' } };
    const verslag = await metProbe([], (ep) => verslagVan(ep.spelers, metSample(zonderRij)));

    expect(verslag.problemen.some((probleem) => probleem.includes('titel'))).toBe(true);
  });

  test('suitecontract/AC-7: an updateRij with a column without update privilege gives a problem with the column name', async () => {
    const extra = { updateRij: { created_at: '2020-01-01T00:00:00Z' } };
    const verslag = await metProbe([], (ep) =>
      verslagVan(ep.spelers, metSample({ ...sampleZonderUpdate(), ...extra })),
    );

    expect(verslag.problemen.some((probleem) => probleem.includes('created_at'))).toBe(true);
  });

  test('suitecontract/AC-7: if sample.update and sample.updateRij are missing, that is a problem and select, delete and the comparison of the row of A still run', async () => {
    const voorbereiding = [...ALLES_ZICHTBAAR, ...ALLES_WISBAAR];
    const verslag = await metProbe(voorbereiding, (ep) => verslagVan(ep.spelers, metSample(sampleZonderUpdate())));

    expect(verslag.problemen.some((probleem) => probleem.startsWith(TABEL) && probleem.includes('sample.update'))).toBe(
      true,
    );
    expect(verslag.problemen).toContain(`${TABEL}: B touches via select 1 row(s) of A`);
    expect(verslag.problemen).toContain(`${TABEL}: B touches via delete 1 row(s) of A`);
    expect(verslag.problemen).toContain(`${TABEL}: the row of A was changed by B`);
  });

  test('suitecontract/AC-7: if both samples are missing on a good table, that is the only problem', async () => {
    const verslag = await metProbe([], (ep) => verslagVan(ep.spelers, metSample(sampleZonderUpdate())));

    expect(verslag.problemen).toHaveLength(1);
    expect(verslag.problemen[0]).toContain('sample.update');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-8: the table has no UPDATE privilege (the first probe without update grant).
// ---------------------------------------------------------------------------------------------------------------------
describe('suitecontract/AC-8: an owner table without UPDATE privilege', { timeout: LANG }, () => {
  test('suitecontract/AC-8: no problem, and a notice with the table name that the update trial was skipped', async () => {
    const verslag = await metProbe([GEEN_UPDATERECHT], (ep) => verslagVan(ep.spelers, resources));

    expect(verslag.problemen).toStrictEqual([]);
    expect(verslag.meldingen.some(isOvergeslagen(TABEL))).toBe(true);
  });

  test('suitecontract/AC-8: sample.update is not needed (no problem about update privilege or about sample.update)', async () => {
    const verslag = await metProbe([GEEN_UPDATERECHT], (ep) => verslagVan(ep.spelers, metSample(sampleZonderUpdate())));

    expect(verslag.problemen).toStrictEqual([]);
    expect(verslag.meldingen.some(isOvergeslagen(TABEL))).toBe(true);
  });

  test('suitecontract/AC-8: a sample.update with a column that B may not change is no problem either without UPDATE privilege', async () => {
    const regels = metSample({ ...sampleZonderUpdate(), update: { created_at: '2020-01-01T00:00:00Z' } });
    const verslag = await metProbe([GEEN_UPDATERECHT], (ep) => verslagVan(ep.spelers, regels));

    expect(verslag.problemen).toStrictEqual([]);
  });

  test('suitecontract/AC-8: select and delete by B stay: a too broad select and delete policy is still red', async () => {
    const voorbereiding = [GEEN_UPDATERECHT, ...ALLES_ZICHTBAAR, ...ALLES_WISBAAR];
    const verslag = await metProbe(voorbereiding, (ep) => verslagVan(ep.spelers, resources));

    expect(verslag.problemen).toContain(`${TABEL}: B touches via select 1 row(s) of A`);
    expect(verslag.problemen).toContain(`${TABEL}: B touches via delete 1 row(s) of A`);
    expect(verslag.problemen).toContain(`${TABEL}: the row of A was changed by B`);
  });

  test('suitecontract/AC-8: the assumption of the trial holds: without UPDATE privilege "update <tabel> set id = id" fails as A and as B with 42501', async () => {
    const fouten = await metProbe([GEEN_UPDATERECHT], async (ep) => {
      const uitkomsten: Record<string, string | undefined> = {};
      for (const wie of ['A', 'B'] as const) {
        const fout = await ep.spelers.db
          .withUser(ep.spelers[wie].actor, (tx) => tx.execute(sql`update public.security_probes set id = id`))
          .then(
            () => undefined,
            (error: unknown) => error,
          );
        uitkomsten[wie] = pgCode(fout);
      }
      return uitkomsten;
    });

    expect(fouten).toStrictEqual({ A: '42501', B: '42501' });
  });

  test('suitecontract/AC-8: tabelEigenaarProblemen gives the same problems as the report (too broad select and delete policy, sample.update missing)', async () => {
    const voorbereiding = [...ALLES_ZICHTBAAR, ...ALLES_WISBAAR];
    const lijst = metSample(sampleZonderUpdate());
    // Every call gets its own transaction: they all create rows with the same sample (unique index owner_id, label).
    const verslag = await metProbe(voorbereiding, (ep) => verslagVan(ep.spelers, lijst));
    const problemen = await metProbe(voorbereiding, async (ep) => {
      const { tabelEigenaarProblemen } = await import('./controles.ts');
      return tabelEigenaarProblemen(ep.spelers, lijst);
    });

    expect(verslag.problemen.length).toBeGreaterThan(0);
    expect(problemen).toStrictEqual(verslag.problemen);
  });

  test('suitecontract/AC-8: tabelEigenaarProblemen gives the same (empty) problems as the report without UPDATE privilege', async () => {
    const verslag = await metProbe([GEEN_UPDATERECHT], (ep) => verslagVan(ep.spelers, resources));
    const problemen = await metProbe([GEEN_UPDATERECHT], async (ep) => {
      const { tabelEigenaarProblemen } = await import('./controles.ts');
      return tabelEigenaarProblemen(ep.spelers, resources);
    });

    expect(verslag.meldingen.some(isOvergeslagen(TABEL))).toBe(true);
    expect(problemen).toStrictEqual(verslag.problemen);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AC-10: the probe in generator shape (openGeneratorProbe, table security_probes_gen).
// ---------------------------------------------------------------------------------------------------------------------
type GeneratorOpzet = EigenaarOpzet & { readonly routes: Routes };
interface GeneratorProbe {
  readonly spelers: Spelers;
  readonly opzet: () => GeneratorOpzet;
  readonly sluit: () => Promise<void>;
}
const probeModule = z.object({ openGeneratorProbe: z.custom<() => Promise<GeneratorProbe>>(isFunctie) });
const GEN_TABEL = 'public.security_probes_gen';

async function metGeneratorProbe<T>(werk: (gp: GeneratorProbe) => Promise<T>): Promise<T> {
  const gelezen = probeModule.safeParse(await import('./probe-eigenaar.ts'));
  expect(gelezen.success, 'test/security/probe-eigenaar.ts exports openGeneratorProbe()').toBe(true);
  if (!gelezen.success) throw new Error('test/security/probe-eigenaar.ts does not export openGeneratorProbe');
  const gp = await gelezen.data.openGeneratorProbe();
  try {
    return await werk(gp);
  } finally {
    await gp.sluit();
  }
}

function heeftLimit(opzet: GeneratorOpzet): boolean {
  // The probe setup also holds the entries of the real resources (resourcesBuitenProbe); the list contract is that of the
  // own probe.
  const lijst = opzet.resources['security_probes_gen']?.lijst;
  const route = opzet.routes.find((kandidaat) => `${kandidaat.contract.method} ${kandidaat.contract.path}` === lijst);
  const veld: unknown = Object.entries(route?.contract.input.shape ?? {}).find(([naam]) => naam === 'limit')?.[1];
  return veld instanceof z.ZodType && z.safeParse(veld, 1).success;
}

describe('suitecontract/AC-10: the probe in generator shape passes all checks', { timeout: LANG }, () => {
  test('suitecontract/AC-10: the probe has the template table with only insert on label (no update grant) and a list with limit, without PATCH and GET /:id', async () => {
    const uitkomst = await metGeneratorProbe(async (gp) => {
      const opzet = gp.opzet();
      const tabellen = await eigenaarTabellen(gp.spelers);
      const rechten = await gp.spelers.db.withUser(gp.spelers.B.actor, (tx) =>
        rijenVan(
          tx,
          sql`select has_any_column_privilege('public.security_probes_gen', 'UPDATE') as update_recht,
            has_column_privilege('public.security_probes_gen', 'label', 'INSERT') as insert_label`,
        ),
      );
      const acties = Object.values(opzet.classificatie).flatMap((klasse) =>
        klasse.scope === 'eigenaar' ? [klasse.actie] : [],
      );
      return { tabellen, rechten, acties: acties.sort(), labels: labelsVan(opzet.routes), limit: heeftLimit(opzet) };
    });

    expect(uitkomst.tabellen).toContain(GEN_TABEL);
    expect(uitkomst.rechten).toStrictEqual([{ update_recht: false, insert_label: true }]);
    expect(uitkomst.acties).toStrictEqual(['create', 'delete', 'list']);
    expect(uitkomst.labels.some((label) => label.startsWith('PATCH '))).toBe(false);
    expect(uitkomst.labels.some((label) => label.startsWith('GET ') && label.includes(':'))).toBe(false);
    expect(uitkomst.limit).toBe(true);
  });

  test('suitecontract/AC-10: tabelEigenaarVerslag gives no problems and reports the skipped update trial with the table name', async () => {
    const verslag = await metGeneratorProbe((gp) => verslagVan(gp.spelers, gp.opzet().resources));

    expect(verslag.problemen).toStrictEqual([]);
    expect(verslag.meldingen.some(isOvergeslagen(GEN_TABEL))).toBe(true);
  });

  test('suitecontract/AC-10: spoofDbProblemen gives no problems', async () => {
    const problemen = await metGeneratorProbe((gp) => spoofDbProblemen(gp.spelers, gp.opzet().resources));

    expect(problemen).toStrictEqual([]);
  });

  test('suitecontract/AC-10: eigenaarApiProblemen gives no problems', async () => {
    const problemen = await metGeneratorProbe((gp) => eigenaarApiProblemen(gp.opzet()));

    expect(problemen).toStrictEqual([]);
  });

  test('suitecontract/AC-10: spoofApiProblemen gives no problems', async () => {
    const problemen = await metGeneratorProbe((gp) => spoofApiProblemen(gp.opzet()));

    expect(problemen).toStrictEqual([]);
  });

  test('suitecontract/AC-10: the classification check gives no problems (every route classified, every owner table an entry)', async () => {
    const problemen = await metGeneratorProbe(async (gp) => {
      const opzet = gp.opzet();
      const classificatie: Classificatie = opzet.classificatie;
      return classificatieProblemen({
        routes: labelsVan(opzet.routes),
        classificatie,
        resources: opzet.resources,
        eigenaarTabellen: await eigenaarTabellen(gp.spelers),
      });
    });

    expect(problemen).toStrictEqual([]);
  });
});
