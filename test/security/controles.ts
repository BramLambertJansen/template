import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { routes } from '../../src/api/app.ts';
import type { TestDb, TestUser } from '../../src/core/api/db/testing.ts';
import type { Contract, Method } from '../../src/core/shared/contract.ts';
import type { Role } from '../../src/shared/roles.ts';
import { routeLabel, type Antwoord, type SecurityFixtures } from './fixtures.ts';
import {
  codeVan,
  foutTekst,
  padParameters,
  pgCode,
  rijenVan,
  splitsLabel,
  uitvoerVan,
  zonderRequestId,
} from './hulp.ts';
import type { Actie, ResourceRegel, RouteKlasse } from './resources.ts';

// The check functions of the ownership suite (spec security-suite, AC-8 to AC-11). Every function returns the problems as
// text (empty = in order) instead of asserting itself, so the self-test (AC-13) can prove that they catch a broken
// variant. Real database and real pipeline; only the session of the probe app comes from the test gateway of asUser.

export type Resources = Readonly<Record<string, ResourceRegel>>;
export type Classificatie = Readonly<Record<string, RouteKlasse>>;
const tweedeSample = z.object({ createTweede: z.record(z.string(), z.unknown()) });

// ---------------------------------------------------------------------------------------------------------------------
// Catalogue and direct database access (AC-8, AC-10).
// ---------------------------------------------------------------------------------------------------------------------
export interface Spelers {
  readonly db: TestDb;
  readonly A: TestUser;
  readonly B: TestUser;
}

// Every table in public with a column owner_id (the same criterion as the owner-tables invariant, db/tests/invarianten.sql).
export async function eigenaarTabellen(spelers: Spelers): Promise<string[]> {
  return spelers.db.withUser(spelers.A.actor, async (tx) => {
    const rijen = await rijenVan(
      tx,
      sql`select format('%I.%I', n.nspname, c.relname) as tabel
        from pg_catalog.pg_class c
        join pg_catalog.pg_namespace n on n.oid = c.relnamespace
        join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'owner_id' and not a.attisdropped
        where c.relkind in ('r', 'p') and n.nspname = 'public'
        order by 1`,
    );
    return rijen.map((rij) => z.string().parse(rij.tabel));
  });
}

const regelVoor = (resources: Resources, tabel: string): ResourceRegel | undefined =>
  Object.values(resources).find((regel) => regel.tabel === tabel);

function insertSql(tabel: string, kolommen: Readonly<Record<string, unknown>>): SQL {
  const namen = sql.join(
    Object.keys(kolommen).map((naam) => sql.identifier(naam)),
    sql`, `,
  );
  const waarden = sql.join(
    Object.values(kolommen).map((waarde) => sql`${waarde}`),
    sql`, `,
  );
  return sql`insert into ${sql.raw(tabel)} (${namen}) values (${waarden}) returning id`;
}

// The row itself (all columns, also owner_id and created_at) as jsonb: "unchanged" is a comparison on the row, not on ids.
const rijSql = (tabel: string, id: string): SQL =>
  sql`select to_jsonb(t) as rij from ${sql.raw(tabel)} t where t.id = ${id}`;

export interface Poging {
  readonly rijen: Record<string, unknown>[];
  readonly aantal: number;
  readonly pg: string | undefined;
  readonly bericht: string | undefined;
}

// One statement as this user (a savepoint, so an error leaves the rest of the test transaction intact).
async function probeer(db: TestDb, wie: TestUser, statement: SQL): Promise<Poging> {
  try {
    const { rijen, aantal } = await db.withUser(wie.actor, (tx) => uitvoerVan(tx, statement));
    return { rijen, aantal, pg: undefined, bericht: undefined };
  } catch (error) {
    return { rijen: [], aantal: 0, pg: pgCode(error), bericht: foutTekst(error) };
  }
}

const idSchema = z.object({ id: z.string() });

function idUit(poging: Poging): string | undefined {
  const gelezen = idSchema.safeParse(poging.rijen[0]);
  return gelezen.success ? gelezen.data.id : undefined;
}

const okSchema = z.object({ ok: z.boolean() });

// The column of the update trial: from sample.updateRij when it is there, otherwise from sample.update (same pattern as
// sample.rij next to sample.create), so an API field name that differs from the column name is possible.
interface UpdateDoel {
  readonly kolom: string;
  readonly waarde: unknown;
  readonly bron: 'sample.update' | 'sample.updateRij';
}

function updateDoel(regel: ResourceRegel): UpdateDoel | undefined {
  const bron = regel.sample.updateRij === undefined ? 'sample.update' : 'sample.updateRij';
  const [kolom, waarde] = Object.entries(regel.sample.updateRij ?? regel.sample.update ?? {})[0] ?? [];
  return kolom === undefined ? undefined : { kolom, waarde, bron };
}

// Empty = the column exists and B has UPDATE privilege on it, so the update trial proves something.
async function kolomProblemen(spelers: Spelers, tabel: string, doel: UpdateDoel): Promise<string[]> {
  const bestaat = await probeer(
    spelers.db,
    spelers.B,
    sql`select exists (
      select 1 from pg_catalog.pg_attribute a
      where a.attrelid = ${tabel}::regclass and a.attname = ${doel.kolom}::name and a.attnum > 0 and not a.attisdropped
    ) as ok`,
  );
  const recht = await probeer(
    spelers.db,
    spelers.B,
    sql`select has_column_privilege(${tabel}::text, ${doel.kolom}::text, 'UPDATE') as ok`,
  );
  const bestaatKolom = okSchema.safeParse(bestaat.rijen[0]);
  const mag = okSchema.safeParse(recht.rijen[0]);
  if (!bestaatKolom.success || !bestaatKolom.data.ok) {
    return [
      `${tabel}: column ${doel.kolom} from ${doel.bron} does not exist in ${tabel}; use the column name (test/security/app/resources.ts)`,
    ];
  }
  if (!mag.success || !mag.data.ok) {
    return [
      `${tabel}: B has no UPDATE privilege on '${doel.kolom}': choose an updatable column in ${doel.bron} (test/security/app/resources.ts)`,
    ];
  }
  return [];
}

// B may see or touch nothing: 0 rows, or "no privilege" (42501). Another error means the check proves nothing.
// Update and delete run without where and returning: those read no columns, so only the update and delete policy decide
// (a where or returning pulls in the select policy, and that would mask a too-broad update or delete policy). B has no
// rows of its own, so every row touched is A's. A 42501 on update does not count as a refusal: B has the column privilege
// (that was checked beforehand), so a 42501 means the policy did let the row of A match and only the with check refused.
// Without a target (no UPDATE privilege on the table, or no sample) only the update trial drops out; select and delete
// always run.
async function bRaaktNiets(spelers: Spelers, tabel: string, doel: UpdateDoel | undefined): Promise<string[]> {
  const problemen = doel === undefined ? [] : await kolomProblemen(spelers, tabel, doel);
  const pogingen: [string, SQL][] = [['select', sql`select id from ${sql.raw(tabel)}`]];
  if (doel !== undefined && problemen.length === 0) {
    const nieuw = typeof doel.waarde === 'string' ? `${doel.waarde}-by-b` : doel.waarde;
    pogingen.push(['update', sql`update ${sql.raw(tabel)} set ${sql.identifier(doel.kolom)} = ${nieuw}`]);
  }
  pogingen.push(['delete', sql`delete from ${sql.raw(tabel)}`]);
  for (const [actie, statement] of pogingen) {
    const poging = await probeer(spelers.db, spelers.B, statement);
    if (poging.aantal > 0) {
      problemen.push(`${tabel}: B touches via ${actie} ${String(poging.aantal)} row(s) of A`);
    } else if (poging.bericht !== undefined && (poging.pg !== '42501' || actie === 'update')) {
      problemen.push(`${tabel}: B ${actie} gave an unexpected error: ${poging.bericht}`);
    }
  }
  return problemen;
}

export type Updaterecht =
  | { readonly uitkomst: 'recht' }
  | { readonly uitkomst: 'geen-recht' }
  | { readonly uitkomst: 'onbekend'; readonly probleem: string };

// Reads the catalogue answer to `select has_any_column_privilege(<tabel>, 'UPDATE') as ok` (spec suite-volgt-contract,
// design 4). Fail-closed: an error, no (or more than one) row, null or anything other than a boolean is `onbekend` with
// the problem, never `geen-recht`; otherwise a failed catalogue query would silently drop the update trial.
export function updaterechtUit(tabel: string, poging: Poging): Updaterecht {
  const onbekend = (reden: string): Updaterecht => ({
    uitkomst: 'onbekend',
    probleem: `${tabel}: update privilege cannot be determined: ${reden}`,
  });
  if (poging.bericht !== undefined || poging.pg !== undefined) {
    return onbekend(poging.bericht ?? `the catalogue query gave error ${String(poging.pg)}`);
  }
  const [rij] = poging.rijen;
  if (rij === undefined || poging.rijen.length !== 1) {
    return onbekend(`the catalogue query gave ${String(poging.rijen.length)} rows, expected 1`);
  }
  const ok = new Map(Object.entries(rij)).get('ok');
  if (typeof ok !== 'boolean') {
    return onbekend(`the catalogue query gave no boolean (${ok === null ? 'null' : typeof ok})`);
  }
  return { uitkomst: ok ? 'recht' : 'geen-recht' };
}

export interface TabelVerslag {
  readonly problemen: string[];
  // What the check deliberately skipped (not a problem): the test writes it to the test output.
  readonly meldingen: string[];
}

interface UpdateDeel extends TabelVerslag {
  readonly doel: UpdateDoel | undefined;
}

// The three outcomes for the update privilege of the app role (the same role as B) on the table.
async function updateDeel(spelers: Spelers, tabel: string, regel: ResourceRegel): Promise<UpdateDeel> {
  const vraag = sql`select has_any_column_privilege(${tabel}::text, 'UPDATE') as ok`;
  const recht = updaterechtUit(tabel, await probeer(spelers.db, spelers.B, vraag));
  if (recht.uitkomst === 'onbekend') return { problemen: [recht.probleem], meldingen: [], doel: undefined };
  if (recht.uitkomst === 'recht') {
    const doel = updateDoel(regel);
    const ontbreekt = `${tabel}: sample.update is missing or empty: the app role has UPDATE privilege, choose an updatable column in sample.update or sample.updateRij (test/security/app/resources.ts)`;
    return { problemen: doel === undefined ? [ontbreekt] : [], meldingen: [], doel };
  }
  // No privilege: sample.update is not needed. Stricter than just skipping: an update without where must fail for A and
  // for B on the missing privilege (42501), otherwise the catalogue answer does not match what the database does.
  const problemen: string[] = [];
  for (const wie of ['A', 'B'] as const) {
    const poging = await probeer(spelers.db, spelers[wie], sql`update ${sql.raw(tabel)} set id = id`);
    problemen.push(...verwachtGeenRecht(`${tabel}: ${wie} update without UPDATE privilege`, poging));
  }
  const melding = `${tabel}: the app role has no UPDATE privilege; the update trial was skipped (select and delete by B do run)`;
  return { problemen, meldingen: [melding], doel: undefined };
}

async function eigenTabelVerslag(spelers: Spelers, tabel: string, regel: ResourceRegel): Promise<TabelVerslag> {
  const rij = regel.sample.rij ?? regel.sample.create;
  const { problemen, meldingen, doel } = await updateDeel(spelers, tabel, regel);
  const gemaakt = await probeer(spelers.db, spelers.A, insertSql(tabel, rij));
  const id = idUit(gemaakt);
  if (id === undefined) {
    problemen.push(`${tabel}: A cannot create its own row (${gemaakt.bericht ?? 'no row returned'})`);
    return { problemen, meldingen };
  }
  const voor = await probeer(spelers.db, spelers.A, rijSql(tabel, id));
  if (voor.rijen.length !== 1) {
    problemen.push(`${tabel}: A does not see its own row back (select policy missing or too strict)`);
    return { problemen, meldingen };
  }
  problemen.push(...(await bRaaktNiets(spelers, tabel, doel)));
  const na = await probeer(spelers.db, spelers.A, rijSql(tabel, id));
  if (!isDeepStrictEqual(voor.rijen, na.rijen)) problemen.push(`${tabel}: the row of A was changed by B`);
  return { problemen, meldingen };
}

// AC-8: for every owner table in the catalogue A creates a row and B touches 0 rows with select, update and delete; the
// row of A stays as it was. An owner table without a resources entry is itself a problem (AC-11). The update trial follows
// the update privilege of the app role (spec suite-volgt-contract, design 4): without the privilege it drops out, with a
// notice.
export async function tabelEigenaarVerslag(spelers: Spelers, resources: Resources): Promise<TabelVerslag> {
  const problemen: string[] = [];
  const meldingen: string[] = [];
  for (const tabel of await eigenaarTabellen(spelers)) {
    const regel = regelVoor(resources, tabel);
    if (regel === undefined) {
      problemen.push(`${tabel}: owner table without an entry in APP_RESOURCES (test/security/app/resources.ts)`);
      continue;
    }
    const verslag = await eigenTabelVerslag(spelers, tabel, regel);
    problemen.push(...verslag.problemen);
    meldingen.push(...verslag.meldingen);
  }
  return { problemen, meldingen };
}

// The problems of tabelEigenaarVerslag, for callers that do not show the notices.
export async function tabelEigenaarProblemen(spelers: Spelers, resources: Resources): Promise<string[]> {
  return (await tabelEigenaarVerslag(spelers, resources)).problemen;
}

function spoofKolommen(spelers: Spelers): [string, Record<string, unknown>][] {
  return [
    ['owner_id of B', { owner_id: spelers.B.actor.userId }],
    ['its own owner_id', { owner_id: spelers.A.actor.userId }],
    ['a self-chosen id', { id: randomUUID() }],
    ['a self-chosen created_at', { created_at: new Date().toISOString() }],
  ];
}

// An attempt that must fail with 42501 (no privilege, or the with check of the policy).
function verwachtGeenRecht(omschrijving: string, poging: Poging): string[] {
  if (poging.pg === '42501') return [];
  const uitkomst = poging.bericht === undefined ? 'it succeeded' : `error ${poging.pg ?? '?'}: ${poging.bericht}`;
  return [`${omschrijving}: ${uitkomst}, expected 42501`];
}

async function spoofTabelProblemen(spelers: Spelers, tabel: string, regel: ResourceRegel): Promise<string[]> {
  const rij = regel.sample.rij ?? regel.sample.create;
  // First the own row: an attempt that wrongly succeeds then hits the unique index and still stays visible as a problem.
  const id = idUit(await probeer(spelers.db, spelers.A, insertSql(tabel, rij)));
  if (id === undefined) return [`${tabel}: A cannot create its own row to change`];
  const voor = await probeer(spelers.db, spelers.A, rijSql(tabel, id));
  const problemen: string[] = [];
  for (const [naam, extra] of spoofKolommen(spelers)) {
    const poging = await probeer(spelers.db, spelers.A, insertSql(tabel, { ...rij, ...extra }));
    problemen.push(...verwachtGeenRecht(`${tabel}: A insert with ${naam}`, poging));
  }
  for (const [naam, extra] of spoofKolommen(spelers)) {
    const [kolom, waarde] = Object.entries(extra)[0] ?? [];
    if (kolom === undefined) continue;
    const wijzig = sql`update ${sql.raw(tabel)} set ${sql.identifier(kolom)} = ${waarde} where id = ${id} returning id`;
    problemen.push(
      ...verwachtGeenRecht(`${tabel}: A update with ${naam}`, await probeer(spelers.db, spelers.A, wijzig)),
    );
  }
  const na = await probeer(spelers.db, spelers.A, rijSql(tabel, id));
  if (!isDeepStrictEqual(voor.rijen, na.rijen))
    problemen.push(`${tabel}: the row of A was changed by a failed attempt`);
  const bZiet = await probeer(spelers.db, spelers.B, sql`select id from ${sql.raw(tabel)}`);
  if (bZiet.rijen.length > 0) problemen.push(`${tabel}: B sees a row after the attempts of A`);
  return problemen;
}

// AC-10 (directly on the database): A cannot choose owner_id, id and created_at, on neither insert nor update (42501), and
// nothing changes.
export async function spoofDbProblemen(spelers: Spelers, resources: Resources): Promise<string[]> {
  const problemen: string[] = [];
  for (const tabel of await eigenaarTabellen(spelers)) {
    const regel = regelVoor(resources, tabel);
    if (regel === undefined) {
      problemen.push(`${tabel}: owner table without an entry in APP_RESOURCES (test/security/app/resources.ts)`);
    } else {
      problemen.push(...(await spoofTabelProblemen(spelers, tabel, regel)));
    }
  }
  return problemen;
}

// ---------------------------------------------------------------------------------------------------------------------
// Classification (AC-11): fail-closed, never skip.
// ---------------------------------------------------------------------------------------------------------------------
export interface Inventaris {
  // 'METHODE /pad' of every route in the registry.
  readonly routes: readonly string[];
  readonly classificatie: Classificatie;
  readonly resources: Resources;
  // 'schema.tabel' of every owner table in the catalogue.
  readonly eigenaarTabellen: readonly string[];
}

export function classificatieProblemen(inventaris: Inventaris): string[] {
  const { classificatie, resources } = inventaris;
  const geclassificeerd = new Set(Object.keys(classificatie));
  const ontbreekt = inventaris.routes
    .filter((label) => !geclassificeerd.has(label))
    .map((label) => `route '${label}' is not in APP_ROUTES (test/security/app/resources.ts)`);
  const zonderResource = Object.entries(classificatie).flatMap(([label, klasse]) =>
    klasse.scope === 'eigenaar' && !Object.hasOwn(resources, klasse.resource)
      ? [
          `route '${label}' points to resource '${klasse.resource}', which is not in APP_RESOURCES (test/security/app/resources.ts)`,
        ]
      : [],
  );
  const zonderRegel = inventaris.eigenaarTabellen
    .filter((tabel) => regelVoor(resources, tabel) === undefined)
    .map((tabel) => `owner table '${tabel}' has no entry in APP_RESOURCES (test/security/app/resources.ts)`);
  const verouderd = Object.keys(classificatie)
    .filter((label) => !inventaris.routes.includes(label))
    .map((label) => `routeClassificatie holds '${label}', but that route is not in the registry`);
  const zonderTweede = Object.entries(resources)
    .filter(([, regel]) => !tweedeSample.safeParse(regel.sample).success)
    .map(([naam]) => `${naam}: sample.createTweede is missing; two rows per owner are required for pagination`);
  return [...ontbreekt, ...verouderd, ...zonderResource, ...zonderRegel, ...zonderTweede];
}

// What the suite reads of a route: only the contract (registry route or probe route).
export interface ContractRoute {
  readonly contract: Pick<Contract, 'method' | 'path' | 'input'>;
}

// A route without strict input silently lets an unknown field (owner_id!) through: createApp and defineContract refuse that
// at startup, this check also proves it for what is in the registry.
export function strictProblemen(lijst: readonly ContractRoute[]): string[] {
  return lijst
    .filter(({ contract }) => contract.input.def.catchall?._zod.def.type !== 'never')
    .map(({ contract }) => `route '${contract.method} ${contract.path}': input is not strict`);
}

// ---------------------------------------------------------------------------------------------------------------------
// Ownership via the API (AC-9, AC-10): A and B call the same routes; the sender decides how (probe app or real registry).
// ---------------------------------------------------------------------------------------------------------------------
export type Wie = 'A' | 'B';

export interface Aanroep {
  readonly method: Method;
  // The path with :parameters, as in the contract.
  readonly pad: string;
  readonly params: Readonly<Record<string, string>>;
  readonly invoer: Readonly<Record<string, unknown>>;
}

export type Zender = (wie: Wie, aanroep: Aanroep) => Promise<Antwoord>;

export interface EigenaarOpzet {
  readonly zend: Zender;
  readonly classificatie: Classificatie;
  readonly resources: Resources;
  // The routes the sender works on (real registry: `routes` from src/api/app.ts; probe app: the probe routes). The suite
  // reads the contract of the list route from them (spec suite-volgt-contract, design 3).
  readonly routes: readonly ContractRoute[];
  readonly gebruikers: { readonly A: string; readonly B: string };
  // The app for a URL that create returns (only needed for a resource with `afronden`, like files: the signed URL).
  readonly fetch?: (request: Request) => Promise<Response>;
}

// The sender for the real registry: real Better Auth sessions and cookies of A and B from the fixtures.
export function echteZender(t: SecurityFixtures, rol: Role = 'user'): Zender {
  return async (wie, aanroep) => {
    const label = `${aanroep.method} ${aanroep.pad}`;
    const route = routes.find((kandidaat) => routeLabel(kandidaat) === label);
    if (route === undefined) throw new Error(`route '${label}' is not in the registry`);
    const actor = await (wie === 'A' ? t.A(rol) : t.B(rol));
    return t.stuurMetBrowser(actor.browser, route, { sample: { params: aanroep.params, invoer: aanroep.invoer } });
  };
}

interface Context {
  readonly o: EigenaarOpzet;
  readonly naam: string;
  readonly regel: ResourceRegel;
  readonly kaart: ReadonlyMap<Actie, string>;
  // The field q of the list contract, or undefined when the list does not search. (That the contract accepts limit is
  // already established.)
  readonly lijstQ: z.core.$ZodType | undefined;
  readonly ids: { readonly A: string[]; readonly B: string[] };
}

const MAX_PAGINAS = 25;
const pagina = z.object({ items: z.array(z.unknown()), nextCursor: z.string().nullable() });

function labelVan(ctx: Context, actie: Actie): string {
  const label = ctx.kaart.get(actie);
  if (label === undefined) throw new Error(`${ctx.naam}: no route with action '${actie}' in the classification`);
  return label;
}

function idParameter(label: string): string {
  const namen = padParameters(splitsLabel(label).pad);
  const [naam] = namen;
  if (namen.length !== 1 || naam === undefined)
    throw new Error(`${label}: expected exactly one path parameter for the id`);
  return naam;
}

async function stuur(
  ctx: Context,
  wie: Wie,
  doel: { readonly actie: Actie; readonly id?: string; readonly invoer?: Readonly<Record<string, unknown>> },
): Promise<Antwoord> {
  const label = labelVan(ctx, doel.actie);
  const params = doel.id === undefined ? {} : { [idParameter(label)]: doel.id };
  return ctx.o.zend(wie, { ...splitsLabel(label), params, invoer: doel.invoer ?? {} });
}

async function maakRij(ctx: Context, wie: Wie, sample: 'create' | 'createTweede'): Promise<void> {
  const antwoord = await stuur(ctx, wie, { actie: 'create', invoer: ctx.regel.sample[sample] });
  const gelezen = idSchema.safeParse(antwoord.json);
  if (antwoord.status !== 200 || !gelezen.success) {
    throw new Error(
      `${ctx.naam}: ${wie} could not create a row with sample.${sample} (${String(antwoord.status)} ${antwoord.tekst.slice(0, 160)})`,
    );
  }
  if (ctx.ids[wie].includes(gelezen.data.id)) throw new Error(`${ctx.naam}: create gave the same id twice`);
  ctx.ids[wie].push(gelezen.data.id);
  await rondAf(ctx, { wie, id: gelezen.data.id, antwoord: antwoord.json });
}

// A resource with `afronden` (files) is only visible in list and download after those steps; they run as the same user.
async function rondAf(
  ctx: Context,
  { wie, id, antwoord }: { readonly wie: Wie; readonly id: string; readonly antwoord: unknown },
): Promise<void> {
  const { afronden } = ctx.regel;
  if (afronden === undefined) return;
  const { fetch } = ctx.o;
  if (fetch === undefined) throw new Error(`${ctx.naam}: afronden needs EigenaarOpzet.fetch (the app of the fixtures)`);
  await afronden({ id, antwoord, fetch, zend: (aanroep) => ctx.o.zend(wie, { ...aanroep }) });
}

// A problem that stops the check of this resource but is not an aborted check: the text is the whole problem.
class ContractProbleem extends Error {}

const isZodType = (waarde: unknown): waarde is z.core.$ZodType =>
  typeof waarde === 'object' && waarde !== null && '_zod' in waarde;

// The contract of the list route (spec suite-volgt-contract, design 3). The decision looks per field at that one field,
// not at the whole schema: another mandatory filter may not decide whether the suite sends limit. Fail-closed, before the
// first request: without a contract or without limit the resource is red with this reason, not with a 400 halfway.
function lijstQVan(o: EigenaarOpzet, naam: string, label: string): z.core.$ZodType | undefined {
  const route = o.routes.find(({ contract }) => `${contract.method} ${contract.path}` === label);
  if (route === undefined) {
    throw new ContractProbleem(
      `${naam}: the contract of the list route '${label}' is missing from the routes of the setup (EigenaarOpzet.routes)`,
    );
  }
  const velden = new Map<string, unknown>(Object.entries(route.contract.input.shape));
  const limit = velden.get('limit');
  if (!isZodType(limit) || !z.safeParse(limit, 1).success) {
    throw new ContractProbleem(
      `${naam}: the list contract '${label}' has no limit; give defineListSearch a pageSize (spec suite-volgt-contract)`,
    );
  }
  const q = velden.get('q');
  return isZodType(q) ? q : undefined;
}

// Preparing a resource: the routes per action, and always two different rows for A and for B.
async function bereid(o: EigenaarOpzet, naam: string): Promise<Context> {
  const regel = Object.entries(o.resources).find(([sleutel]) => sleutel === naam)?.[1];
  if (regel === undefined)
    throw new Error(`resource '${naam}' is not in APP_RESOURCES (test/security/app/resources.ts)`);
  if (!tweedeSample.safeParse(regel.sample).success) throw new Error(`${naam}: sample.createTweede is missing`);
  const kaart = new Map<Actie, string>();
  for (const [label, klasse] of Object.entries(o.classificatie)) {
    if (klasse.scope !== 'eigenaar' || klasse.resource !== naam) continue;
    if (kaart.has(klasse.actie)) throw new Error(`${naam}: two routes with action '${klasse.actie}' (${label})`);
    kaart.set(klasse.actie, label);
  }
  const lijstLabel = kaart.get('list');
  if (lijstLabel === undefined) throw new Error(`${naam}: no route with action 'list' in the classification`);
  if (lijstLabel !== regel.lijst) throw new Error(`${naam}: list '${regel.lijst}' is not the list route`);
  const ctx: Context = { o, naam, regel, kaart, lijstQ: lijstQVan(o, naam, lijstLabel), ids: { A: [], B: [] } };
  for (const wie of ['A', 'B'] as const) {
    await maakRij(ctx, wie, 'create');
    await maakRij(ctx, wie, 'createTweede');
  }
  return ctx;
}

// All pages of the list as this user, via the cursor (limit 1 makes the pagination really work; that the list contract
// accepts limit was established in bereid).
async function lijstItems(ctx: Context, wie: Wie, extra: Readonly<Record<string, unknown>>): Promise<unknown[][]> {
  const paginas: unknown[][] = [];
  const gezien = new Set<string>();
  let cursor: string | undefined;
  do {
    const invoer = { limit: 1, ...extra, ...(cursor === undefined ? {} : { cursor }) };
    const antwoord = await stuur(ctx, wie, { actie: 'list', invoer });
    const gelezen = pagina.safeParse(antwoord.json);
    if (antwoord.status !== 200 || !gelezen.success) {
      throw new Error(`${ctx.naam}: list as ${wie} gave ${String(antwoord.status)} ${antwoord.tekst.slice(0, 160)}`);
    }
    paginas.push(gelezen.data.items);
    cursor = gelezen.data.nextCursor ?? undefined;
    if (cursor !== undefined && gezien.has(cursor))
      throw new Error(`${ctx.naam}: the list repeats a cursor (non-terminating pagination)`);
    if (cursor !== undefined) gezien.add(cursor);
  } while (cursor !== undefined && paginas.length < MAX_PAGINAS);
  if (cursor !== undefined) throw new Error(`${ctx.naam}: the list does not end after ${String(MAX_PAGINAS)} pages`);
  return paginas;
}

const idsUit = (paginas: readonly unknown[][]): string[] => paginas.flat().map((item) => idSchema.parse(item).id);

// The search term: the first text value of sample.create in declaration order; empty or whitespace-only text does not
// count (#813).
function eersteTekst(invoer: Readonly<Record<string, unknown>>): string | undefined {
  return Object.values(invoer).find((waarde): waarde is string => typeof waarde === 'string' && waarde.trim() !== '');
}

// The q variant runs only when the list contract has a field q (without q there is no search path to leak). No text value
// in the sample, or a field that refuses the search term, is a problem: otherwise the variant would silently drop out or
// abort on a 400.
function zoekVariant(ctx: Context): { readonly q?: string; readonly problemen: string[] } {
  if (ctx.lijstQ === undefined) return { problemen: [] };
  const q = eersteTekst(ctx.regel.sample.create);
  if (q === undefined) {
    return {
      problemen: [
        `${ctx.naam}: the list contract '${ctx.regel.lijst}' has q, but sample.create has no text value; the search variant was not tried (test/security/app/resources.ts)`,
      ],
    };
  }
  if (z.safeParse(ctx.lijstQ, q).success) return { q, problemen: [] };
  return {
    problemen: [
      `${ctx.naam}: the list contract '${ctx.regel.lijst}' refuses in q the search term from sample.create; the search variant was not tried (test/security/app/resources.ts)`,
    ],
  };
}

// The q variant only proves something when A finds its row from sample.create (the first row of A) with the same term
// (#813).
async function zoektermProblemen(ctx: Context, q: string): Promise<string[]> {
  const [eigen] = ctx.ids.A;
  if (eigen === undefined) throw new Error(`${ctx.naam}: A has no row`);
  if (idsUit(await lijstItems(ctx, 'A', { q })).includes(eigen)) return [];
  return [
    `${ctx.naam}: the list of A with q '${q}' does not find the row from sample.create, so the search variant proves nothing; put the searched field as the first text value in sample.create (test/security/app/resources.ts)`,
  ];
}

// AC-16: the rows for pagination also form the positive and negative example for every literal search term.
async function zoekEscapeProblemen(ctx: Context): Promise<string[]> {
  const { lijstQ } = ctx;
  if (lijstQ === undefined) return [];
  const tekens = ['%', '_'] as const;
  const eerste = eersteTekst(ctx.regel.sample.create);
  const tweede = eersteTekst(ctx.regel.sample.createTweede);
  if (
    eerste === undefined ||
    tweede === undefined ||
    tekens.some((teken) => eerste.includes(teken) || !tweede.includes(teken))
  ) {
    return [
      `${ctx.naam}: use no % or _ in the first text value of sample.create and both characters in that of sample.createTweede (test/security/app/resources.ts)`,
    ];
  }

  const verwacht = [ctx.ids.A[1]];
  const problemen: string[] = [];
  for (const q of tekens) {
    const omschrijving = `${ctx.naam}: search term '${q}'`;
    if (!z.safeParse(lijstQ, q).success) {
      problemen.push(`${omschrijving} is refused by the list contract '${ctx.regel.lijst}'`);
      continue;
    }
    problemen.push(
      ...(await bewaakt(omschrijving, async () => {
        const ids = idsUit(await lijstItems(ctx, 'A', { q }));
        return isDeepStrictEqual(ids, verwacht)
          ? []
          : [`${omschrijving} gave ${String(ids.length)} row(s); expected only the row from sample.createTweede, once`];
      })),
    );
  }
  return problemen;
}

// The list of B holds nothing of A: plain, with q equal to a value of A, and across several pages.
async function lijstProblemen(ctx: Context): Promise<string[]> {
  const { q, problemen } = zoekVariant(ctx);
  const varianten: [string, Record<string, unknown>][] = [['without a search term', {}]];
  if (q !== undefined) {
    problemen.push(...(await zoektermProblemen(ctx, q)));
    varianten.push(['with q equal to a value of A', { q }]);
  }
  for (const [omschrijving, extra] of varianten) {
    const paginas = await lijstItems(ctx, 'B', extra);
    const ids = idsUit(paginas);
    const vreemd = ids.filter((id) => !ctx.ids.B.includes(id));
    if (vreemd.length > 0)
      problemen.push(
        `${ctx.naam}: the list of B ${omschrijving} holds ${String(vreemd.length)} row(s) that are not B's`,
      );
    if (ctx.ids.A.some((id) => ids.includes(id)))
      problemen.push(`${ctx.naam}: the list of B ${omschrijving} holds a row of A`);
    if (extra.q === undefined && ctx.ids.B.length > 1 && paginas.length < 2) {
      problemen.push(`${ctx.naam}: the list with limit 1 gave no second page; the cursor was not tried`);
    }
  }
  return problemen;
}

function nietGevonden(naam: string, actie: Actie, antwoorden: { echt: Antwoord; onbekend: Antwoord }): string[] {
  const { echt, onbekend } = antwoorden;
  const problemen: string[] = [];
  if (echt.status !== 404 || codeVan(echt) !== 'NOT_FOUND') {
    problemen.push(
      `${naam}: B ${actie} on a row of A gave ${String(echt.status)} ${codeVan(echt) ?? '?'}, expected 404 NOT_FOUND`,
    );
  }
  if (echt.status !== onbekend.status || !isDeepStrictEqual(zonderRequestId(echt), zonderRequestId(onbekend))) {
    problemen.push(`${naam}: B ${actie} on a row of A gives a different response than on an unknown id (enumeration)`);
  }
  return problemen;
}

// B uses the id of A for read, update and delete: 404, equal to the response to an unknown id.
async function idProblemen(ctx: Context): Promise<string[]> {
  const [aId] = ctx.ids.A;
  if (aId === undefined) throw new Error(`${ctx.naam}: A has no row`);
  const problemen: string[] = [];
  for (const actie of ['read', 'update', 'delete'] as const) {
    if (!ctx.kaart.has(actie)) continue;
    const invoer = actie === 'update' ? ctx.regel.sample.update : {};
    if (invoer === undefined) throw new Error(`${ctx.naam}: sample.update is missing (test/security/app/resources.ts)`);
    const echt = await stuur(ctx, 'B', { actie, id: aId, invoer });
    const onbekend = await stuur(ctx, 'B', { actie, id: randomUUID(), invoer });
    problemen.push(...nietGevonden(ctx.naam, actie, { echt, onbekend }));
  }
  return problemen;
}

// The row of A itself, via the list (all fields): before and after must be equal.
async function rijenVanA(ctx: Context): Promise<unknown[]> {
  const items = (await lijstItems(ctx, 'A', {})).flat();
  return items.sort((x, y) => idSchema.parse(x).id.localeCompare(idSchema.parse(y).id));
}

async function resourceProblemen(o: EigenaarOpzet, naam: string): Promise<string[]> {
  const ctx = await bereid(o, naam);
  const zoekproblemen = await zoekEscapeProblemen(ctx);
  const eigenaarschap = await bewaakt(naam, async () => {
    const voor = await rijenVanA(ctx);
    const problemen: string[] = [];
    if (voor.length !== ctx.ids.A.length) {
      problemen.push(`${naam}: A sees ${String(voor.length)} rows in the list but created ${String(ctx.ids.A.length)}`);
    }
    problemen.push(...(await idProblemen(ctx)), ...(await lijstProblemen(ctx)));
    if (!isDeepStrictEqual(voor, await rijenVanA(ctx))) problemen.push(`${naam}: the rows of A were changed by B`);
    return problemen;
  });
  return [...zoekproblemen, ...eigenaarschap];
}

const resourcesVan = (classificatie: Classificatie): string[] => [
  ...new Set(Object.values(classificatie).flatMap((klasse) => (klasse.scope === 'eigenaar' ? [klasse.resource] : []))),
];

// A check that aborts (setup failed, unexpected response) is a problem with the reason, not a silent dropout.
async function bewaakt(naam: string, werk: () => Promise<string[]>): Promise<string[]> {
  try {
    return await werk();
  } catch (error) {
    if (error instanceof ContractProbleem) return [error.message];
    return [`${naam}: check aborted: ${foutTekst(error)}`];
  }
}

// AC-9: for every resource with owner routes: B gets 404 NOT_FOUND on the id of A (equal to an unknown id), the list of B
// holds nothing of A (also with cursor and q), and the rows of A stay as they were.
export async function eigenaarApiProblemen(o: EigenaarOpzet): Promise<string[]> {
  const problemen: string[] = [];
  for (const naam of resourcesVan(o.classificatie)) {
    problemen.push(...(await bewaakt(naam, () => resourceProblemen(o, naam))));
  }
  return problemen;
}

async function verwachtValidatie(ctx: Context, wie: Wie, poging: Parameters<typeof stuur>[2]): Promise<string[]> {
  const antwoord = await stuur(ctx, wie, poging);
  if (antwoord.status === 400 && codeVan(antwoord) === 'VALIDATION') return [];
  const velden = Object.keys(poging.invoer ?? {}).join(', ');
  return [
    `${ctx.naam}: ${poging.actie} with fields (${velden}) gave ${String(antwoord.status)} ${codeVan(antwoord) ?? '?'}, expected 400 VALIDATION`,
  ];
}

// The baseline of the spoof check: the same input without a spoof field must simply succeed (200). Otherwise a 400 on
// another field (enum, format, max) would make the check falsely green while the route does accept owner_id.
async function geldigeBasis(ctx: Context, doel: Parameters<typeof stuur>[2]): Promise<string[]> {
  const antwoord = await stuur(ctx, 'A', doel);
  if (antwoord.status === 200) return [];
  return [
    `${ctx.naam}: ${doel.actie} without a spoof field gave ${String(antwoord.status)} ${codeVan(antwoord) ?? '?'}; sample.spoof/sample.update must be a valid input (test/security/app/resources.ts)`,
  ];
}

async function spoofResourceProblemen(o: EigenaarOpzet, naam: string): Promise<string[]> {
  const ctx = await bereid(o, naam);
  const { spoof } = ctx.regel.sample;
  const update = ctx.regel.sample.update ?? {};
  if (spoof === undefined)
    throw new Error(
      `${naam}: sample.spoof is missing, a valid and unique create input (test/security/app/resources.ts)`,
    );
  const [aId] = ctx.ids.A;
  const metUpdate = aId !== undefined && ctx.kaart.has('update');
  const problemen = await geldigeBasis(ctx, { actie: 'create', invoer: spoof });
  if (metUpdate) problemen.push(...(await geldigeBasis(ctx, { actie: 'update', id: aId, invoer: update })));
  const voor = await rijenVanA(ctx);
  const waarden = { owner_id: o.gebruikers.B, id: randomUUID(), created_at: new Date().toISOString() };
  for (const [veld, waarde] of Object.entries(waarden)) {
    problemen.push(...(await verwachtValidatie(ctx, 'A', { actie: 'create', invoer: { ...spoof, [veld]: waarde } })));
    if (!metUpdate || veld === 'id') continue;
    problemen.push(
      ...(await verwachtValidatie(ctx, 'A', { actie: 'update', id: aId, invoer: { ...update, [veld]: waarde } })),
    );
  }
  if (!isDeepStrictEqual(voor, await rijenVanA(ctx)))
    problemen.push(`${naam}: a spoof via the input changed or added a row of A`);
  return problemen;
}

// AC-10 (via the API): owner_id, id and created_at in the input are unknown fields: 400 VALIDATION, and nothing changes.
// (On update the id comes from the path and overrides the field id in the body; there only owner_id and created_at can be
// spoofed.)
export async function spoofApiProblemen(o: EigenaarOpzet): Promise<string[]> {
  const problemen: string[] = [];
  for (const naam of resourcesVan(o.classificatie)) {
    problemen.push(...(await bewaakt(naam, () => spoofResourceProblemen(o, naam))));
  }
  return problemen;
}
