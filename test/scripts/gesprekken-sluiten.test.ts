import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import * as prMerge from '../../scripts/kit/pr-merge.mjs';
import { expectNegativeTable } from '../support/negative-table.ts';

// `expectNegativeTable` fails with the rows that are not guarded (since lesson #875 already as an AssertionError); here
// that becomes an assertion on that message.
function verwachtTabel<B>(tabel: Parameters<typeof expectNegativeTable<B>>[0]): void {
  let melding = '';
  try {
    expectNegativeTable(tabel);
  } catch (error) {
    melding = error instanceof Error ? error.message : String(error);
  }
  expect(melding, 'every row of the negative table is guarded').toBe('');
}

// spec botgesprekken-sluiten (docs/template/specs/botgesprekken-sluiten.md, ADR 0098), tests before the build: the
// script scripts/kit/pr-resolve.mjs (not yet present) closes answered and outdated bot conversations. AC-1 and AC-2
// test the pure function `gesprekRedenen(gesprek)`, AC-3 through AC-5
// `sluitGesprekken({ rest, graphql }, { repo, nummer, head })` with a fake `rest` and a fake `graphql`, AC-6 the output
// and `nummerUit(args, 'pr:resolve')`. AC-7 through AC-11 are in test/hooks/rolhek-gesprekken-sluiten.test.ts; AC-12 is
// withdrawn (process evidence, ADR 0100).
//
// Conventions the build follows (they follow from the spec, but the spec names no exact form):
// - the script is loaded dynamically (like test/rails/codeowners-templateregime.test.ts), so that this file compiles
//   and every test fails on an assertion as long as the script is missing;
// - `gesprekRedenen` returns a list with at most one reason (empty = closable), `sluitGesprekken` returns
//   `{ uit, fout, code }` with `uit` and `fout` as a list of lines (without line ending) and `code` as a number; the
//   outcome may also be a promise;
// - in the fake `graphql` a call is a mutation if the query starts with `mutation` or the variables have `threadId`,
//   and otherwise a read call; a read of page n+1 gets `after` equal to `CURSOR_<n>`;
// - a 404 from GitHub is in the fake `rest` an Error with "HTTP 404" in the message (that is how `gh api` reports it).
const ROOT = path.join(import.meta.dirname, '../..');
const SCRIPT = path.join(ROOT, 'scripts/kit/pr-resolve.mjs');
const REPO = 'BramLambertJansen/template';
const APP = 'eigenaar/app';
const NR = 12;
const HEAD = 'a'.repeat(40);
const MAIN = 'b'.repeat(40);
const ANDERE_HEAD = 'c'.repeat(40);
const NIET_GEVONDEN = new Error('gh: Not Found (HTTP 404)');

type Obj = Record<string, unknown>;
type Wereld = Record<string, unknown>;
type Variabelen = Record<string, unknown>;

function alsObject(ruw: unknown): Obj {
  if (typeof ruw !== 'object' || ruw === null || Array.isArray(ruw)) throw new Error('expected an object');
  return Object.fromEntries(Object.entries(ruw));
}

const b64 = (waarde: unknown) => Buffer.from(JSON.stringify(waarde)).toString('base64');

// The path table of the template: the real gates.json with `onderhoud.repository` equal to REPO and mode niet-kritiek.
// The same table without `onderhoud` is that of an app (as in test/scripts/pr-merge-samenvoegen.test.ts).
const ECHT: unknown = JSON.parse(readFileSync(path.join(ROOT, '.claude/gates.json'), 'utf8'));
const TEMPLATE_TABEL = { ...alsObject(ECHT), merge: 'niet-kritiek', onderhoud: { repository: REPO } };
const APP_TABEL = Object.fromEntries(Object.entries(TEMPLATE_TABEL).filter(([sleutel]) => sleutel !== 'onderhoud'));

// ---------------------------------------------------------------------------------------------------------------------------
// Loading the script, without a static import.

async function laadModule(): Promise<object | null> {
  try {
    const module: unknown = await import(pathToFileURL(SCRIPT).href);
    return typeof module === 'object' ? module : null;
  } catch {
    return null;
  }
}

async function laadExport(naam: string): Promise<(...args: unknown[]) => unknown> {
  const module = await laadModule();
  expect(module, 'scripts/kit/pr-resolve.mjs exists and loads').not.toBeNull();
  const functie: unknown = module === null ? undefined : Reflect.get(module, naam);
  expect(typeof functie, `${naam} is an export of scripts/kit/pr-resolve.mjs`).toBe('function');
  if (typeof functie !== 'function') throw new Error(`${naam} is missing`);
  return (...args) => {
    const uitkomst: unknown = Reflect.apply(functie, undefined, args);
    return uitkomst;
  };
}

function tekstLijst(waarde: unknown, naam: string): string[] {
  expect(Array.isArray(waarde), `${naam} is a list of lines`).toBe(true);
  return Array.isArray(waarde) ? waarde.filter((regel): regel is string => typeof regel === 'string') : [];
}

async function redenenFunctie(): Promise<(gesprek: unknown) => string[]> {
  const functie = await laadExport('gesprekRedenen');
  return (gesprek) => tekstLijst(functie(gesprek), 'gesprekRedenen returns a list; it');
}

interface Uitkomst {
  uit: string[];
  fout: string[];
  code: number;
}

function alsUitkomst(waarde: unknown): Uitkomst {
  expect(typeof waarde === 'object' && waarde !== null, 'sluitGesprekken returns { uit, fout, code }').toBe(true);
  const uitkomst = typeof waarde === 'object' && waarde !== null ? waarde : {};
  const code: unknown = Reflect.get(uitkomst, 'code');
  expect(typeof code, 'code is a number').toBe('number');
  return {
    uit: tekstLijst(Reflect.get(uitkomst, 'uit'), 'uit'),
    fout: tekstLijst(Reflect.get(uitkomst, 'fout'), 'fout'),
    code: typeof code === 'number' ? code : -1,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// The conversations: the shape of the measured read query on #803 (bot `NONE`, answer `OWNER`, `state` `SUBMITTED`).

const urlVan = (n: number) => `https://github.com/${REPO}/pull/${String(NR)}#discussion_r${String(4000 + n)}`;
const idVan = (n: number) => `PRRT_${String(n)}`;
const padVan = (n: number) => `docs/bestand${String(n)}.md`;

function opmerking(n: number, volgnr: number, auteur: Obj): Obj {
  return {
    url: volgnr === 0 ? urlVan(n) : `${urlVan(n)}-${String(volgnr)}`,
    state: 'SUBMITTED',
    createdAt: `2026-11-18T16:${String(10 + volgnr)}:00Z`,
    authorAssociation: 'NONE',
    author: { __typename: 'Bot', login: 'review-bot' },
    ...auteur,
  };
}

const bot = (n: number, volgnr: number, extra: Obj = {}) => opmerking(n, volgnr, extra);
const gebruiker = (n: number, volgnr: number, extra: Obj = {}) =>
  opmerking(n, volgnr, {
    author: { __typename: 'User', login: 'BramLambertJansen' },
    authorAssociation: 'OWNER',
    ...extra,
  });

function gesprek(n: number, nodes: unknown[], extra: Obj = {}): Obj {
  return {
    id: idVan(n),
    isResolved: false,
    isOutdated: true,
    viewerCanResolve: true,
    path: padVan(n),
    comments: { totalCount: nodes.length, pageInfo: { hasNextPage: false }, nodes },
    ...extra,
  };
}

// A closable conversation: a bot opens, the owner answers, the line is outdated, GitHub allows closing.
const sluitbaar = (n = 1, extra: Obj = {}) => gesprek(n, [bot(n, 0), gebruiker(n, 1)], extra);

function nodesVan(g: Obj): Obj[] {
  const nodes = alsObject(g['comments'])['nodes'];
  if (!Array.isArray(nodes)) throw new Error('comments.nodes is not a list');
  return nodes.map((node: unknown) => alsObject(node));
}

const metNodes = (g: Obj, nodes: unknown[]): Obj => ({
  ...g,
  comments: { ...alsObject(g['comments']), nodes, totalCount: nodes.length },
});
const metComments = (g: Obj, aanpassing: Obj): Obj => ({
  ...g,
  comments: { ...alsObject(g['comments']), ...aanpassing },
});
const metOpmerking = (g: Obj, index: number, patch: Obj): Obj =>
  metNodes(
    g,
    nodesVan(g).map((node, i) => (i === index ? { ...node, ...patch } : node)),
  );

// ---------------------------------------------------------------------------------------------------------------------------
// AC-1 and AC-2: gesprekRedenen.

const NIET_TE_LEZEN = 'cannot be read';
const NIET_BOT = 'not opened by a bot; the owner resolves it';
const GEEN_ANTWOORD = 'no answer after the last comment of a bot';
const NIET_VEROUDERD = 'not outdated: the line did not change';
const KAN_NIET = 'GitHub does not allow resolving';
const MISLUKT = 'resolving failed';

interface Rij {
  naam: string;
  verander: (basis: Obj) => Obj;
  reden: string;
}

const alsMens = { author: { __typename: 'User', login: 'human' }, authorAssociation: 'OWNER' };
const andereBot = { author: { __typename: 'Bot', login: 'other-bot' }, authorAssociation: 'OWNER' };

const AC1_RIJEN: Rij[] = [
  { naam: 'the first comment is from a user', verander: (b) => metOpmerking(b, 0, alsMens), reden: NIET_BOT },
  {
    naam: 'the first comment has no author',
    verander: (b) => metOpmerking(b, 0, { author: null }),
    reden: NIET_BOT,
  },
  {
    naam: 'the first comment has another typename (Organization)',
    verander: (b) => metOpmerking(b, 0, { author: { __typename: 'Organization' } }),
    reden: NIET_BOT,
  },
  { naam: 'there is no answer', verander: (b) => metNodes(b, [bot(1, 0)]), reden: GEEN_ANTWOORD },
  {
    naam: 'the bot replies again after the answer',
    verander: (b) => metNodes(b, [bot(1, 0), gebruiker(1, 1), bot(1, 2)]),
    reden: GEEN_ANTWOORD,
  },
  {
    naam: 'the answer is from another bot (also with association OWNER)',
    verander: (b) => metOpmerking(b, 1, andereBot),
    reden: GEEN_ANTWOORD,
  },
  ...['NONE', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR'].map((associatie) => ({
    naam: `the answer is from a user with association ${associatie}`,
    verander: (b: Obj) => metOpmerking(b, 1, { authorAssociation: associatie }),
    reden: GEEN_ANTWOORD,
  })),
  {
    naam: 'the answer has no author',
    verander: (b) => metOpmerking(b, 1, { author: null }),
    reden: GEEN_ANTWOORD,
  },
  {
    naam: 'the answer has another typename (Organization)',
    verander: (b) => metOpmerking(b, 1, { author: { __typename: 'Organization' } }),
    reden: GEEN_ANTWOORD,
  },
  { naam: 'the line is not outdated', verander: (b) => ({ ...b, isOutdated: false }), reden: NIET_VEROUDERD },
  { naam: 'GitHub does not allow resolving', verander: (b) => ({ ...b, viewerCanResolve: false }), reden: KAN_NIET },
];

const AC2_RIJEN: Rij[] = [
  { naam: 'id is empty', verander: (b) => ({ ...b, id: '' }), reden: NIET_TE_LEZEN },
  { naam: 'id is not text', verander: (b) => ({ ...b, id: 7 }), reden: NIET_TE_LEZEN },
  { naam: 'id is missing', verander: (b) => ({ ...b, id: undefined }), reden: NIET_TE_LEZEN },
  { naam: 'isResolved is true', verander: (b) => ({ ...b, isResolved: true }), reden: NIET_TE_LEZEN },
  { naam: 'isResolved is text', verander: (b) => ({ ...b, isResolved: 'false' }), reden: NIET_TE_LEZEN },
  { naam: 'isResolved is missing', verander: (b) => ({ ...b, isResolved: undefined }), reden: NIET_TE_LEZEN },
  { naam: 'isOutdated is text', verander: (b) => ({ ...b, isOutdated: 'true' }), reden: NIET_TE_LEZEN },
  { naam: 'isOutdated is missing', verander: (b) => ({ ...b, isOutdated: undefined }), reden: NIET_TE_LEZEN },
  { naam: 'viewerCanResolve is null', verander: (b) => ({ ...b, viewerCanResolve: null }), reden: NIET_TE_LEZEN },
  { naam: 'viewerCanResolve is text', verander: (b) => ({ ...b, viewerCanResolve: 'true' }), reden: NIET_TE_LEZEN },
  { naam: 'path is not text', verander: (b) => ({ ...b, path: 7 }), reden: NIET_TE_LEZEN },
  { naam: 'path is missing', verander: (b) => ({ ...b, path: undefined }), reden: NIET_TE_LEZEN },
  { naam: 'comments is missing', verander: (b) => ({ ...b, comments: undefined }), reden: NIET_TE_LEZEN },
  {
    naam: 'comments.nodes is not a list',
    verander: (b) => metComments(b, { nodes: 'not a list' }),
    reden: NIET_TE_LEZEN,
  },
  { naam: 'comments.nodes is empty', verander: (b) => metNodes(b, []), reden: NIET_TE_LEZEN },
  {
    naam: 'totalCount is greater than the number of nodes',
    verander: (b) => metComments(b, { totalCount: 3 }),
    reden: NIET_TE_LEZEN,
  },
  { naam: 'totalCount is missing', verander: (b) => metComments(b, { totalCount: undefined }), reden: NIET_TE_LEZEN },
  {
    naam: 'there are more than 100 comments (hasNextPage true)',
    verander: (b) => metComments(b, { pageInfo: { hasNextPage: true } }),
    reden: NIET_TE_LEZEN,
  },
  { naam: 'hasNextPage is missing', verander: (b) => metComments(b, { pageInfo: {} }), reden: NIET_TE_LEZEN },
  { naam: 'url is not text', verander: (b) => metOpmerking(b, 1, { url: 7 }), reden: NIET_TE_LEZEN },
  { naam: 'url is missing', verander: (b) => metOpmerking(b, 1, { url: undefined }), reden: NIET_TE_LEZEN },
  {
    naam: 'authorAssociation is not text',
    verander: (b) => metOpmerking(b, 1, { authorAssociation: 7 }),
    reden: NIET_TE_LEZEN,
  },
  {
    naam: 'authorAssociation is missing',
    verander: (b) => metOpmerking(b, 0, { authorAssociation: undefined }),
    reden: NIET_TE_LEZEN,
  },
  {
    naam: 'createdAt is not an ISO time',
    verander: (b) => metOpmerking(b, 1, { createdAt: 'yesterday' }),
    reden: NIET_TE_LEZEN,
  },
  { naam: 'createdAt is empty', verander: (b) => metOpmerking(b, 1, { createdAt: '' }), reden: NIET_TE_LEZEN },
  { naam: 'createdAt is a number', verander: (b) => metOpmerking(b, 1, { createdAt: 12345 }), reden: NIET_TE_LEZEN },
  { naam: 'createdAt is missing', verander: (b) => metOpmerking(b, 1, { createdAt: undefined }), reden: NIET_TE_LEZEN },
  {
    naam: 'createdAt has a month 13',
    verander: (b) => metOpmerking(b, 1, { createdAt: '2026-13-45T00:00:00Z' }),
    reden: NIET_TE_LEZEN,
  },
  { naam: 'author is an empty object', verander: (b) => metOpmerking(b, 1, { author: {} }), reden: NIET_TE_LEZEN },
  {
    naam: 'author.__typename is not text',
    verander: (b) => metOpmerking(b, 0, { author: { __typename: 5 } }),
    reden: NIET_TE_LEZEN,
  },
  {
    naam: 'author is text',
    verander: (b) => metOpmerking(b, 1, { author: 'BramLambertJansen' }),
    reden: NIET_TE_LEZEN,
  },
  {
    naam: 'state is PENDING (draft comment)',
    verander: (b) => metOpmerking(b, 1, { state: 'PENDING' }),
    reden: NIET_TE_LEZEN,
  },
  { naam: 'state is missing', verander: (b) => metOpmerking(b, 1, { state: undefined }), reden: NIET_TE_LEZEN },
  {
    naam: 'createdAt descends in the order of nodes',
    verander: (b) => metOpmerking(b, 1, { createdAt: '2026-11-18T15:00:00Z' }),
    reden: NIET_TE_LEZEN,
  },
];

describe('botgesprekken-sluiten/AC-1 gesprekRedenen: the first reason that fails', () => {
  test('botgesprekken-sluiten/AC-1: a resolvable thread gives no reason', async () => {
    const redenen = await redenenFunctie();
    expect(redenen(sluitbaar())).toStrictEqual([]);
  });

  test.each(['OWNER', 'MEMBER', 'COLLABORATOR'])(
    'botgesprekken-sluiten/AC-1: an answer from a user with association %s resolves the thread',
    async (associatie) => {
      const redenen = await redenenFunctie();
      expect(redenen(metOpmerking(sluitbaar(), 1, { authorAssociation: associatie }))).toStrictEqual([]);
    },
  );

  test.each([
    ['a second bot comment before the answer', [bot(1, 0), bot(1, 1), gebruiker(1, 2)]],
    ['an answer after the second bot comment', [bot(1, 0), gebruiker(1, 1), bot(1, 2), gebruiker(1, 3)]],
    ['two answers', [bot(1, 0), gebruiker(1, 1), gebruiker(1, 2, { authorAssociation: 'NONE' })]],
  ])('botgesprekken-sluiten/AC-1: %s: no reason', async (_naam, nodes) => {
    const redenen = await redenenFunctie();
    expect(redenen(metNodes(sluitbaar(), nodes))).toStrictEqual([]);
  });

  test.each(AC1_RIJEN.map((rij) => [rij.naam, rij.verander, rij.reden] as const))(
    'botgesprekken-sluiten/AC-1: %s: exactly that one reason',
    async (_naam, verander, reden) => {
      const redenen = await redenenFunctie();
      expect(redenen(verander(sluitbaar()))).toStrictEqual([reden]);
    },
  );

  test('botgesprekken-sluiten/AC-1: every condition makes the thread unresolvable (negative table)', async () => {
    const redenen = await redenenFunctie();
    verwachtTabel({
      base: sluitbaar(),
      check: (gesprek) => redenen(gesprek).length === 0,
      cases: AC1_RIJEN.map((rij) => ({ name: rij.naam, change: rij.verander })),
    });
  });

  test('botgesprekken-sluiten/AC-1: with several failing conditions only the first counts, in the fixed order', async () => {
    const redenen = await redenenFunctie();
    const nietTeLezen = {
      ...metOpmerking(sluitbaar(), 0, alsMens),
      id: '',
      isOutdated: false,
      viewerCanResolve: false,
    };
    const nietBot = { ...metOpmerking(sluitbaar(), 0, alsMens), isOutdated: false, viewerCanResolve: false };
    const zonderAntwoord = { ...metNodes(sluitbaar(), [bot(1, 0)]), isOutdated: false, viewerCanResolve: false };
    const nietVerouderd = { ...sluitbaar(), isOutdated: false, viewerCanResolve: false };
    expect(redenen(nietTeLezen)).toStrictEqual([NIET_TE_LEZEN]);
    expect(redenen(nietBot)).toStrictEqual([NIET_BOT]);
    expect(redenen(zonderAntwoord)).toStrictEqual([GEEN_ANTWOORD]);
    expect(redenen(nietVerouderd)).toStrictEqual([NIET_VEROUDERD]);
  });
});

describe('botgesprekken-sluiten/AC-2 gesprekRedenen: cannot be read', () => {
  test.each(AC2_RIJEN.map((rij) => [rij.naam, rij.verander] as const))(
    'botgesprekken-sluiten/AC-2: %s: cannot be read',
    async (_naam, verander) => {
      const redenen = await redenenFunctie();
      expect(redenen(verander(sluitbaar()))).toStrictEqual([NIET_TE_LEZEN]);
    },
  );

  test('botgesprekken-sluiten/AC-2: every read condition makes the thread unresolvable (negative table)', async () => {
    const redenen = await redenenFunctie();
    verwachtTabel({
      base: sluitbaar(),
      check: (gesprek) => redenen(gesprek).length === 0,
      cases: AC2_RIJEN.map((rij) => ({ name: rij.naam, change: rij.verander })),
    });
  });

  test('botgesprekken-sluiten/AC-2: a comment without author and an equal createdAt are readable', async () => {
    const redenen = await redenenFunctie();
    const zonderAuthor = metNodes(sluitbaar(), [bot(1, 0), gebruiker(1, 1), gebruiker(1, 2, { author: null })]);
    expect(redenen(zonderAuthor)).toStrictEqual([]);
    expect(redenen(metOpmerking(sluitbaar(), 1, { createdAt: '2026-11-18T16:10:00Z' }))).toStrictEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// The fake APIs for sluitGesprekken.

const sleutel = (rest: string, repo = REPO) => `repos/${repo}/${rest}`;
const bestanden = (...paden: string[]) => paden.map((filename) => ({ filename, status: 'modified' }));
const zet = (wereld: Wereld, endpoint: string, waarde: unknown): Wereld => ({ ...wereld, [endpoint]: waarde });

// What the script and `padRedenen` read: the head of main, gates.json and gates.app.json at that SHA and the files of
// the PR.
function restWereld(repo = REPO, tabel: unknown = TEMPLATE_TABEL): Wereld {
  return {
    [sleutel('branches/main', repo)]: { commit: { sha: MAIN } },
    [sleutel(`contents/.claude/gates.json?ref=${MAIN}`, repo)]: { content: b64(tabel) },
    [sleutel(`contents/.claude/gates.app.json?ref=${MAIN}`, repo)]: NIET_GEVONDEN,
    [sleutel(`pulls/${String(NR)}/files`, repo)]: bestanden('src/web/x.tsx'),
  };
}

function nepRest(wereld: Wereld, gelezen: string[]) {
  return (endpoint: string): unknown => {
    const zonderPagina = endpoint.replace(/[?&]per_page=100&page=\d+$/, '');
    gelezen.push(zonderPagina);
    if (!(zonderPagina in wereld)) throw new Error(`unknown endpoint ${zonderPagina}`);
    const waarde = wereld[zonderPagina];
    if (waarde instanceof Error) throw waarde;
    return waarde;
  };
}

const lukt = (variabelen: Variabelen): unknown => ({
  data: { resolveReviewThread: { thread: { id: variabelen['threadId'], isResolved: true } } },
});

interface NepGraphql {
  graphql: (query: string, variabelen: unknown) => unknown;
  leest: Variabelen[];
  mutaties: Variabelen[];
  volgorde: string[];
  leesTeksten: string[];
  sluitTeksten: string[];
}

// Page n+1 belongs to `after` equal to `CURSOR_<n>`; `null` is page 1. An Error in `paginas` is thrown.
function paginaIndex(after: unknown): number {
  if (after === null) return 0;
  const cursor = typeof after === 'string' ? /^CURSOR_(\d+)$/.exec(after)?.[1] : undefined;
  if (cursor === undefined) throw new Error('unknown cursor');
  return Number(cursor) + 1;
}

function nepGraphql(paginas: readonly unknown[], mutatie: (v: Variabelen) => unknown = lukt): NepGraphql {
  const nep: NepGraphql = {
    graphql: () => undefined,
    leest: [],
    mutaties: [],
    volgorde: [],
    leesTeksten: [],
    sluitTeksten: [],
  };
  nep.graphql = (query, variabelen) => {
    const v = alsObject(variabelen);
    if (/^\s*mutation\b/.test(query) || 'threadId' in v) {
      nep.mutaties.push(v);
      nep.volgorde.push('resolve');
      nep.sluitTeksten.push(query);
      return mutatie(v);
    }
    nep.leest.push(v);
    nep.volgorde.push('read');
    nep.leesTeksten.push(query);
    const pagina = paginas[paginaIndex(v['after'])];
    if (pagina instanceof Error) throw pagina;
    return pagina;
  };
  return nep;
}

interface Aanpas {
  pr?: Obj;
  threads?: Obj;
  pageInfo?: Obj;
}

// One page of the answer to the read query, in the measured shape.
function pagina(nodes: unknown[], aanpas: Aanpas = {}): Obj {
  const { pr = {}, threads = {}, pageInfo = {} } = aanpas;
  return {
    data: {
      repository: {
        pullRequest: {
          state: 'OPEN',
          isCrossRepository: false,
          baseRefName: 'main',
          headRefOid: HEAD,
          reviewThreads: {
            totalCount: nodes.length,
            pageInfo: { hasNextPage: false, endCursor: 'END', ...pageInfo },
            nodes,
            ...threads,
          },
          ...pr,
        },
      },
    },
  };
}

// More pages: `groepen[i]` are the conversations of page i+1; `aanpas(i)` adjusts page i+1.
function metPaginas(groepen: unknown[][], aanpas: (index: number) => Aanpas = () => ({})): unknown[] {
  const totaal = groepen.flat().length;
  return groepen.map((nodes, index) => {
    const extra = aanpas(index);
    return pagina(nodes, {
      pr: extra.pr ?? {},
      threads: { totalCount: totaal, ...extra.threads },
      pageInfo: { hasNextPage: index < groepen.length - 1, endCursor: `CURSOR_${String(index)}`, ...extra.pageInfo },
    });
  });
}

interface Opties {
  paginas?: readonly unknown[];
  wereld?: Wereld;
  head?: string;
  repo?: string;
  mutatie?: (v: Variabelen) => unknown;
}

interface Run extends NepGraphql {
  uitkomst: Uitkomst;
  gelezen: string[];
}

async function draai(opties: Opties = {}): Promise<Run> {
  const sluit = await laadExport('sluitGesprekken');
  const repo = opties.repo ?? REPO;
  const gelezen: string[] = [];
  const nep = nepGraphql(opties.paginas ?? [pagina([sluitbaar(1), sluitbaar(2)])], opties.mutatie);
  const rest = nepRest(opties.wereld ?? restWereld(repo, repo === APP ? APP_TABEL : TEMPLATE_TABEL), gelezen);
  const uitkomst = alsUitkomst(
    await sluit({ rest, graphql: nep.graphql }, { repo, nummer: NR, head: opties.head ?? HEAD }),
  );
  return { ...nep, uitkomst, gelezen };
}

const KOP = 'No thread resolved (ADR 0098):';
const gesloten = (n: number) => `- resolved: ${padVan(n)} (${urlVan(n)})`;
const open = (n: number, reden: string) => `- open: ${padVan(n)} (${urlVan(n)}): ${reden}`;
const slot = (gesloten: number, open: number, was: number) =>
  `PR #${String(NR)}: ${String(gesloten)} resolved, ${String(open)} open, ${String(was)} were already resolved.`;

// A stop: the heading and per reason a line on stderr, nothing on stdout, exit 1 and zero mutations.
function verwachtStop(run: Run, ...redenen: string[]): void {
  expect(run.uitkomst.fout).toStrictEqual([KOP, ...redenen.map((reden) => `- ${reden}`)]);
  expect(run.uitkomst.uit).toStrictEqual([]);
  expect(run.uitkomst.code).toBe(1);
  expect(run.mutaties).toStrictEqual([]);
}

// ---------------------------------------------------------------------------------------------------------------------------
// AC-3: the three stages before any mutation.

const GEEN_HEAD = 'no valid local HEAD';
const GEEN_MAIN = 'the tip of main cannot be read';
const MODUS = 'the mode on main is not "niet-kritiek": the owner resolves the threads';
const ONLEESBAAR_PR = 'the PR or the threads cannot be read';
const TE_VEEL = 'more than 1000 threads: the owner resolves them';
const NIET_OPEN = 'the PR is not open';
const BASIS = 'the base is not main';
const FORK = 'the head is not in this repository (fork)';
const kopVan = (prHead: string) => `the head of the PR (${prHead}) is not the local HEAD (${HEAD.slice(0, 7)})`;
const beschermd = (paden: string) => `touches a protected path (${paden}): the owner lands it`;
const PAD_ONLEESBAAR = 'the files of the PR or the path table on main cannot be read: the owner lands it';

describe('botgesprekken-sluiten/AC-3 stage 1: local HEAD, tip of main and mode', () => {
  test.each([
    ['empty', ''],
    ['too short', 'abc'],
    ['without hex characters', 'g'.repeat(40)],
    ['41 characters', 'a'.repeat(41)],
  ])(
    'botgesprekken-sluiten/AC-3: a local HEAD that is %s is no valid local HEAD, without reading anything',
    async (_naam, head) => {
      const run = await draai({ head });
      verwachtStop(run, GEEN_HEAD);
      expect(run.gelezen).toStrictEqual([]);
      expect(run.leest).toStrictEqual([]);
    },
  );

  test.each([
    ['rest throws', new Error('gh: HTTP 502')],
    ['the answer is empty', {}],
    ['not an object', null],
    ['the sha is too short', { commit: { sha: 'abc' } }],
    ['the sha has no hex characters', { commit: { sha: 'z'.repeat(40) } }],
  ])('botgesprekken-sluiten/AC-3: the tip of main cannot be read when %s', async (_naam, antwoord) => {
    const run = await draai({ wereld: zet(restWereld(), sleutel('branches/main'), antwoord) });
    verwachtStop(run, GEEN_MAIN);
    expect(run.leest).toStrictEqual([]);
  });

  const gatesOp = (waarde: unknown) => zet(restWereld(), sleutel(`contents/.claude/gates.json?ref=${MAIN}`), waarde);
  const zonderModus = Object.fromEntries(Object.entries(TEMPLATE_TABEL).filter(([naam]) => naam !== 'merge'));

  test.each([
    ['merge is "eigenaar"', { content: b64({ ...TEMPLATE_TABEL, merge: 'eigenaar' }) }],
    ['merge is missing', { content: b64(zonderModus) }],
    ['gates.json is not JSON', { content: Buffer.from('{ broken').toString('base64') }],
    ['gates.json cannot be read', new Error('gh: HTTP 500')],
  ])('botgesprekken-sluiten/AC-3: the mode on main is not niet-kritiek when %s', async (_naam, antwoord) => {
    const run = await draai({ wereld: gatesOp(antwoord) });
    verwachtStop(run, MODUS);
    expect(run.leest).toStrictEqual([]);
  });

  test('botgesprekken-sluiten/AC-3: stage 1 stops at the first reason that fails', async () => {
    const kapot = zet(restWereld(), sleutel('branches/main'), {});
    verwachtStop(await draai({ head: 'abc', wereld: kapot }), GEEN_HEAD);
    verwachtStop(await draai({ wereld: kapot }), GEEN_MAIN);
    const geenModus = zet(restWereld(), sleutel(`contents/.claude/gates.json?ref=${MAIN}`), new Error('HTTP 500'));
    verwachtStop(await draai({ wereld: geenModus }), MODUS);
  });
});

describe('botgesprekken-sluiten/AC-3 stage 3: the PR, the path check and the mode together', () => {
  const metPr = (pr: Obj, bestandenLijst: unknown = bestanden('src/web/x.tsx')) => ({
    paginas: [pagina([sluitbaar(1), sluitbaar(2)], { pr })],
    wereld: zet(restWereld(), sleutel(`pulls/${String(NR)}/files`), bestandenLijst),
  });

  test('botgesprekken-sluiten/AC-3: an open PR with free files gives no stop', async () => {
    const run = await draai(metPr({}));
    expect(run.uitkomst.code).toBe(0);
    expect(run.uitkomst.fout).toStrictEqual([]);
  });

  test.each([
    ['the PR is closed', { state: 'CLOSED' }, NIET_OPEN],
    ['the PR is merged', { state: 'MERGED' }, NIET_OPEN],
    ['the base is develop', { baseRefName: 'develop' }, BASIS],
    ['the head is in a fork', { isCrossRepository: true }, FORK],
    ['the head of the PR differs from the local HEAD', { headRefOid: ANDERE_HEAD }, kopVan('ccccccc')],
    ['headRefOid cannot be read (a number)', { headRefOid: 7 }, kopVan('?')],
    ['headRefOid is missing', { headRefOid: undefined }, kopVan('?')],
  ])('botgesprekken-sluiten/AC-3: %s: exactly that reason, zero mutations', async (_naam, pr, reden) => {
    verwachtStop(await draai(metPr(pr)), reden);
  });

  test('botgesprekken-sluiten/AC-3: all reasons together, in the order open, base, fork, head, path', async () => {
    const pr = { state: 'CLOSED', baseRefName: 'develop', isCrossRepository: true, headRefOid: ANDERE_HEAD };
    const run = await draai(metPr(pr, bestanden('docs/roadmap.md', 'src/web/x.tsx')));
    verwachtStop(run, NIET_OPEN, BASIS, FORK, kopVan('ccccccc'), beschermd('docs/roadmap.md'));
  });

  test('botgesprekken-sluiten/AC-3: a protected path gives the reason of padRedenen, with at most five paths and "and <n> more"', async () => {
    verwachtStop(await draai(metPr({}, bestanden('src/web/x.tsx', 'package.json'))), beschermd('package.json'));
    const zeven = [
      'docs/roadmap.md',
      'package.json',
      'scripts/a.mjs',
      'scripts/b.mjs',
      'scripts/c.mjs',
      'scripts/d.mjs',
      'scripts/e.mjs',
    ];
    const run = await draai(metPr({}, bestanden(...zeven)));
    verwachtStop(
      run,
      beschermd('docs/roadmap.md, package.json, scripts/a.mjs, scripts/b.mjs, scripts/c.mjs, and 2 more'),
    );
  });

  test.each([
    ['the list is not a list', 'broken'],
    ['the call for the list fails', new Error('gh: HTTP 502')],
    ['a file without filename', [{ status: 'modified' }]],
  ])('botgesprekken-sluiten/AC-3: %s: the files cannot be read', async (_naam, lijst) => {
    verwachtStop(await draai(metPr({}, lijst)), PAD_ONLEESBAAR);
  });

  test('botgesprekken-sluiten/AC-3: a gates.app.json that cannot be read (no 404) cannot be read, a 404 counts as empty', async () => {
    const appBestand = sleutel(`contents/.claude/gates.app.json?ref=${MAIN}`);
    verwachtStop(await draai({ wereld: zet(restWereld(), appBestand, new Error('gh: HTTP 500')) }), PAD_ONLEESBAAR);
    expect((await draai({ wereld: zet(restWereld(), appBestand, NIET_GEVONDEN) })).uitkomst.code).toBe(0);
  });

  test('botgesprekken-sluiten/AC-3: the path check reads the tip of main, gates.json and gates.app.json at that SHA and the files of the PR', async () => {
    const run = await draai();
    expect(run.gelezen).toStrictEqual(
      expect.arrayContaining([
        sleutel('branches/main'),
        sleutel(`contents/.claude/gates.json?ref=${MAIN}`),
        sleutel(`contents/.claude/gates.app.json?ref=${MAIN}`),
        sleutel(`pulls/${String(NR)}/files`),
      ]),
    );
  });

  test('botgesprekken-sluiten/AC-3: in an app the same path check counts: a core path is protected, a roadmap path free', async () => {
    const wereld = (lijst: unknown) =>
      zet(restWereld(APP, APP_TABEL), sleutel(`pulls/${String(NR)}/files`, APP), lijst);
    const geraakt = await draai({ repo: APP, wereld: wereld(bestanden('src/web/x.tsx', 'src/core/api/auth/x.ts')) });
    verwachtStop(geraakt, beschermd('src/core/api/auth/x.ts'));
    const vrij = await draai({ repo: APP, wereld: wereld(bestanden('docs/roadmap.md', 'src/x.test.ts')) });
    expect(vrij.uitkomst.code).toBe(0);
    expect(vrij.mutaties.map((m) => m['threadId'])).toStrictEqual([idVan(1), idVan(2)]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// AC-4: pagination and a PR that cannot be read (stage 2).

describe('botgesprekken-sluiten/AC-4 pagination', () => {
  test('botgesprekken-sluiten/AC-4: the next page gets after equal to endCursor, page 1 after null; all pages are resolved', async () => {
    const paginas = metPaginas([[sluitbaar(1), sluitbaar(2)], [sluitbaar(3)], [sluitbaar(4)]]);
    const run = await draai({ paginas });
    const basis = { owner: 'BramLambertJansen', name: 'template', number: NR };
    expect(run.leest).toStrictEqual([
      { ...basis, after: null },
      { ...basis, after: 'CURSOR_0' },
      { ...basis, after: 'CURSOR_1' },
    ]);
    expect(run.mutaties).toStrictEqual([1, 2, 3, 4].map((n) => ({ threadId: idVan(n) })));
    expect(run.uitkomst.uit).toStrictEqual([gesloten(1), gesloten(2), gesloten(3), gesloten(4), slot(4, 0, 0)]);
  });

  test('botgesprekken-sluiten/AC-4: every page is read before the first mutation (writing only after all pages)', async () => {
    const run = await draai({ paginas: metPaginas([[sluitbaar(1)], [sluitbaar(2)], [sluitbaar(3)]]) });
    expect(run.volgorde).toStrictEqual(['read', 'read', 'read', 'resolve', 'resolve', 'resolve']);
  });

  test('botgesprekken-sluiten/AC-4: exactly ten pages of 100 threads can be read (1000 threads, already resolved)', async () => {
    const groepen = Array.from({ length: 10 }, (_, p) =>
      Array.from({ length: 100 }, (_, i) => sluitbaar(p * 100 + i + 1, { isResolved: true })),
    );
    const run = await draai({ paginas: metPaginas(groepen) });
    expect(run.leest).toHaveLength(10);
    expect(run.mutaties).toStrictEqual([]);
    expect(run.uitkomst.fout).toStrictEqual([]);
    expect(run.uitkomst.uit).toStrictEqual([slot(0, 0, 1000)]);
    expect(run.uitkomst.code).toBe(0);
  });

  test('botgesprekken-sluiten/AC-4: after ten pages still hasNextPage true: more than 1000 threads, no eleventh page, zero mutations', async () => {
    const groepen = Array.from({ length: 10 }, (_, p) =>
      Array.from({ length: 100 }, (_, i) => sluitbaar(p * 100 + i + 1)),
    );
    const paginas = metPaginas(groepen, (index) => ({
      threads: { totalCount: 1100 },
      pageInfo: { hasNextPage: true, endCursor: `CURSOR_${String(index)}` },
    }));
    const run = await draai({ paginas });
    verwachtStop(run, TE_VEEL);
    expect(run.leest).toHaveLength(10);
  });
});

describe('botgesprekken-sluiten/AC-4 a PR or threads that cannot be read: zero mutations', () => {
  const geldig = () => pagina([sluitbaar(1), sluitbaar(2)]);
  const tweePaginas = (tweede: Aanpas) => metPaginas([[sluitbaar(1)], [sluitbaar(2)]], (i) => (i === 1 ? tweede : {}));

  const RIJEN: [string, readonly unknown[]][] = [
    ['graphql throws on the first page', [new Error('network')]],
    [
      'graphql throws on the second page',
      [...metPaginas([[sluitbaar(1)], [sluitbaar(2)]]).slice(0, 1), new Error('network')],
    ],
    ['the body has errors and no data', [{ errors: [{ message: 'Could not resolve' }] }]],
    ['the body has errors next to data', [{ ...geldig(), errors: [{ message: 'partial' }] }]],
    ['data has no repository', [{ data: {} }]],
    ['pullRequest is null', [{ data: { repository: { pullRequest: null } } }]],
    ['pullRequest is text', [{ data: { repository: { pullRequest: 'x' } } }]],
    ['the body is not an object', ['broken']],
    ['reviewThreads.nodes is not a list', [pagina([sluitbaar(1)], { threads: { nodes: 'x' } })]],
    ['hasNextPage is text', [pagina([sluitbaar(1)], { pageInfo: { hasNextPage: 'yes' } })]],
    ['hasNextPage is missing', [pagina([sluitbaar(1)], { pageInfo: { hasNextPage: undefined } })]],
    [
      'hasNextPage is true without endCursor (null)',
      [pagina([sluitbaar(1)], { pageInfo: { hasNextPage: true, endCursor: null } })],
    ],
    [
      'hasNextPage is true with an empty endCursor',
      [pagina([sluitbaar(1)], { pageInfo: { hasNextPage: true, endCursor: '' } })],
    ],
    [
      'hasNextPage is true with an endCursor that is missing',
      [pagina([sluitbaar(1)], { pageInfo: { hasNextPage: true, endCursor: undefined } })],
    ],
    ['the number of threads read is less than totalCount', [pagina([sluitbaar(1)], { threads: { totalCount: 2 } })]],
    [
      'the number of threads read is greater than totalCount',
      [pagina([sluitbaar(1), sluitbaar(2)], { threads: { totalCount: 1 } })],
    ],
    ['the second page has another state', tweePaginas({ pr: { state: 'CLOSED' } })],
    ['the second page has another baseRefName', tweePaginas({ pr: { baseRefName: 'develop' } })],
    ['the second page has another isCrossRepository', tweePaginas({ pr: { isCrossRepository: true } })],
    ['the second page has another headRefOid', tweePaginas({ pr: { headRefOid: ANDERE_HEAD } })],
    ['the second page has another totalCount', tweePaginas({ threads: { totalCount: 3 } })],
    [
      'the total over the pages differs from totalCount',
      metPaginas([[sluitbaar(1)], [sluitbaar(2)]], () => ({ threads: { totalCount: 5 } })),
    ],
  ];

  test.each(RIJEN)('botgesprekken-sluiten/AC-4: %s: cannot be read, zero mutations', async (_naam, paginas) => {
    verwachtStop(await draai({ paginas }), ONLEESBAAR_PR);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// AC-5: writing, and AC-6: output, channel and exit code.

describe('botgesprekken-sluiten/AC-5 writing', () => {
  test('botgesprekken-sluiten/AC-5: per resolvable thread one call with exactly { threadId }, and no other; already resolved counts under "were already resolved"', async () => {
    const paginas = [
      pagina([sluitbaar(1), sluitbaar(2, { isOutdated: false }), sluitbaar(3, { isResolved: true }), sluitbaar(4)]),
    ];
    const run = await draai({ paginas });
    expect(run.mutaties).toStrictEqual([{ threadId: idVan(1) }, { threadId: idVan(4) }]);
    expect(run.uitkomst.uit).toStrictEqual([gesloten(1), open(2, NIET_VEROUDERD), gesloten(4), slot(2, 1, 1)]);
    expect(run.uitkomst.fout).toStrictEqual([]);
    expect(run.uitkomst.code).toBe(1);
  });

  test('botgesprekken-sluiten/AC-5: the query and the mutation are fixed text, never built from input', async () => {
    const run = await draai({ paginas: metPaginas([[sluitbaar(1)], [sluitbaar(2)]]) });
    expect(new Set(run.leesTeksten).size).toBe(1);
    expect(new Set(run.sluitTeksten).size).toBe(1);
    const invoer = [idVan(1), idVan(2), 'CURSOR_0', 'BramLambertJansen', 'template'];
    for (const tekst of [...run.leesTeksten, ...run.sluitTeksten]) {
      expect(invoer.filter((waarde) => tekst.includes(waarde))).toStrictEqual([]);
    }
    expect(run.sluitTeksten[0]).toMatch(/resolveReviewThread/);
  });

  test('botgesprekken-sluiten/AC-5: the read query asks for the fields of the contract', async () => {
    const run = await draai();
    const tekst = run.leesTeksten[0] ?? '';
    const velden = [
      'state',
      'isCrossRepository',
      'baseRefName',
      'headRefOid',
      'totalCount',
      'hasNextPage',
      'endCursor',
    ];
    const gesprekVelden = [
      'isResolved',
      'isOutdated',
      'viewerCanResolve',
      'path',
      'url',
      'createdAt',
      'authorAssociation',
      '__typename',
    ];
    expect([...velden, ...gesprekVelden].filter((veld) => !tekst.includes(veld))).toStrictEqual([]);
    expect(tekst).toMatch(/reviewThreads\(\s*first:\s*100/);
    expect(tekst).toMatch(/comments\(\s*first:\s*100/);
  });

  const mislukkingen: [string, (id: string) => unknown][] = [
    [
      'graphql throws',
      () => {
        throw new Error('network');
      },
    ],
    ['the body has errors', () => ({ errors: [{ message: 'Resource not accessible' }] })],
    [
      'the body has errors next to data',
      (id) => ({ ...alsObject(lukt({ threadId: id })), errors: [{ message: 'partial' }] }),
    ],
    ['isResolved is false', (id) => ({ data: { resolveReviewThread: { thread: { id, isResolved: false } } } })],
    [
      'the id is another thread',
      () => ({ data: { resolveReviewThread: { thread: { id: 'PRRT_other', isResolved: true } } } }),
    ],
    ['there is no thread', () => ({ data: { resolveReviewThread: null } })],
    ['data is null', () => ({ data: null })],
  ];

  test.each(mislukkingen)(
    'botgesprekken-sluiten/AC-5: %s: that thread is open with "resolving failed", the others go on, exit 1',
    async (_naam, antwoord) => {
      const mutatie = (v: Variabelen) => (v['threadId'] === idVan(1) ? antwoord(idVan(1)) : lukt(v));
      const run = await draai({ mutatie });
      expect(run.mutaties).toStrictEqual([{ threadId: idVan(1) }, { threadId: idVan(2) }]);
      expect(run.uitkomst.uit).toStrictEqual([open(1, MISLUKT), gesloten(2), slot(1, 1, 0)]);
      expect(run.uitkomst.fout).toStrictEqual([]);
      expect(run.uitkomst.code).toBe(1);
    },
  );
});

describe('botgesprekken-sluiten/AC-6 output, channel and exit code', () => {
  test('botgesprekken-sluiten/AC-6: all resolved: one line per thread, the closing line, nothing on stderr, exit 0', async () => {
    const run = await draai({ paginas: [pagina([sluitbaar(1), sluitbaar(2), sluitbaar(3, { isResolved: true })])] });
    expect(run.uitkomst.uit).toStrictEqual([gesloten(1), gesloten(2), slot(2, 0, 1)]);
    expect(run.uitkomst.fout).toStrictEqual([]);
    expect(run.uitkomst.code).toBe(0);
  });

  test('botgesprekken-sluiten/AC-6: a PR without threads gives only the closing line and exit 0', async () => {
    const run = await draai({ paginas: [pagina([])] });
    expect(run.uitkomst.uit).toStrictEqual([slot(0, 0, 0)]);
    expect(run.uitkomst.fout).toStrictEqual([]);
    expect(run.uitkomst.code).toBe(0);
    expect(run.mutaties).toStrictEqual([]);
  });

  test('botgesprekken-sluiten/AC-6: only already resolved threads: no line per thread, exit 0', async () => {
    const run = await draai({
      paginas: [pagina([sluitbaar(1, { isResolved: true }), sluitbaar(2, { isResolved: true })])],
    });
    expect(run.uitkomst.uit).toStrictEqual([slot(0, 0, 2)]);
    expect(run.uitkomst.code).toBe(0);
    expect(run.mutaties).toStrictEqual([]);
  });

  test('botgesprekken-sluiten/AC-6: every open reason stands literally after "- open: <path> (<url>)", exit 1 and zero mutations', async () => {
    const paginas = [
      pagina([
        sluitbaar(1, { id: '' }),
        metOpmerking(sluitbaar(2), 0, alsMens),
        metNodes(sluitbaar(3), [bot(3, 0)]),
        sluitbaar(4, { isOutdated: false }),
        sluitbaar(5, { viewerCanResolve: false }),
      ]),
    ];
    const run = await draai({ paginas });
    expect(run.uitkomst.uit).toStrictEqual([
      open(1, NIET_TE_LEZEN),
      open(2, NIET_BOT),
      open(3, GEEN_ANTWOORD),
      open(4, NIET_VEROUDERD),
      open(5, KAN_NIET),
      slot(0, 5, 0),
    ]);
    expect(run.uitkomst.fout).toStrictEqual([]);
    expect(run.uitkomst.code).toBe(1);
    expect(run.mutaties).toStrictEqual([]);
  });

  test('botgesprekken-sluiten/AC-6: an unreadable path or unreadable url becomes "?", the other threads are checked as usual', async () => {
    const paginas = [
      pagina([
        sluitbaar(1, { path: 7 }),
        metNodes(sluitbaar(2), []),
        metOpmerking(sluitbaar(3), 0, { url: 7 }),
        sluitbaar(4),
      ]),
    ];
    const run = await draai({ paginas });
    expect(run.uitkomst.uit).toStrictEqual([
      `- open: ? (${urlVan(1)}): ${NIET_TE_LEZEN}`,
      `- open: ${padVan(2)} (?): ${NIET_TE_LEZEN}`,
      `- open: ${padVan(3)} (?): ${NIET_TE_LEZEN}`,
      gesloten(4),
      slot(1, 3, 0),
    ]);
    expect(run.mutaties).toStrictEqual([{ threadId: idVan(4) }]);
    expect(run.uitkomst.code).toBe(1);
  });
});

describe('botgesprekken-sluiten/AC-6 nummerUit(args, "pr:resolve")', () => {
  const GEBRUIK = 'Usage: pnpm pr:resolve <nummer>';

  function nummerUit(args: string[], script?: string): unknown {
    const functie: unknown = Reflect.get(prMerge, 'nummerUit');
    expect(typeof functie, 'nummerUit is an export of scripts/kit/pr-merge.mjs').toBe('function');
    if (typeof functie !== 'function') return undefined;
    return Reflect.apply(functie, undefined, script === undefined ? [args] : [args, script]);
  }

  test.each([[[]], [['0']], [['012']], [['12a']], [['7', '8']]])(
    'botgesprekken-sluiten/AC-6: invalid argument %j gives its own usage line',
    (args) => {
      expect(() => nummerUit(args, 'pr:resolve')).toThrow(new Error(GEBRUIK));
    },
  );

  test('botgesprekken-sluiten/AC-6: a valid number becomes a number', () => {
    expect(nummerUit(['12'], 'pr:resolve')).toBe(12);
  });

  test('botgesprekken-sluiten/AC-6: without a second parameter the message of the merge script stays the same', () => {
    expect(() => nummerUit(['0'])).toThrow(new Error('Usage: pnpm pr:merge <nummer>'));
  });
});

describe('botgesprekken-sluiten/AC-6 the script itself: usage and base on stderr, exit 1', () => {
  const MAPPEN: string[] = [];

  afterAll(() => {
    for (const map of MAPPEN.splice(0)) rmSync(map, { recursive: true, force: true });
  });

  // Hermetic: an empty worktree, no git and no gh in PATH, so no GitHub call.
  function draaiScript(args: string[]) {
    const map = mkdtempSync(path.join(tmpdir(), 'gesprekken-sluiten-'));
    MAPPEN.push(map);
    return spawnSync(process.execPath, [SCRIPT, ...args], {
      cwd: map,
      encoding: 'utf8',
      env: { PATH: path.dirname(process.execPath) },
      timeout: 20_000,
    });
  }

  test.each([[[]], [['0']], [['12a']], [['7', '8']]])(
    'botgesprekken-sluiten/AC-6: wrong usage %j: "Usage: pnpm pr:resolve <nummer>" on stderr, nothing on stdout, exit 1',
    (args) => {
      const uit = draaiScript(args);
      expect(uit.stderr.trim()).toBe('Usage: pnpm pr:resolve <nummer>');
      expect(uit.stdout).toBe('');
      expect(uit.status).toBe(1);
    },
  );

  test('botgesprekken-sluiten/AC-6: without a readable anchor: "No readable trusted base" on stderr, nothing on stdout, exit 1', () => {
    const uit = draaiScript(['12']);
    expect(uit.stderr.trim()).toBe('No readable trusted base');
    expect(uit.stdout).toBe('');
    expect(uit.status).toBe(1);
  });
});
