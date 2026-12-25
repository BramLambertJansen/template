// check:roadmap (spec docs/template/specs/roadmap-vinkjes.md, framework §8 "Docs horen bij de wijziging"): a new or
// changed `[x]` in docs/roadmap.md must point to evidence (PR number, test path or check name), and a spec that the PR
// fully builds (the AC coverage, ADR 0104) and that names a roadmap id asks for a change of docs/roadmap.md in the same
// PR. It compares with the point where the branch forked from origin/main, not with the head of main. When origin/main
// cannot be read, the check fails: unreadable counts as an error (like check:migrations).
// When the head roadmap has a heading `## Nu`, the structure rules of ADR 0046 apply too (`structuurMeldingen`). When
// the PR closes a phase, it requires a recalibration line in docs/roadmap-archief.md (roadmap-herijking.mjs, ADR 0070
// point 5).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { acDekking } from '../../rails/hooks/lib/ac-dekking.mjs';
import { nederlandseGates } from '../../rails/hooks/lib/padtabel.mjs';
import { globMatch } from '../../rails/hooks/lib/rolhek.mjs';
import { boomOpBasis, boomWerkmap, hernoemingen } from './ac-dekking.mjs';
import { bestandOpBasis, vergelijkingsbasis } from './basis.mjs';
import { doelPad, looksLikePath, packageScripts, pathExists } from './check-docs.mjs';
import { gates } from './gates.mjs';
import { herijkingMeldingen } from './roadmap-herijking.mjs';
import {
  bothHeadings,
  canonicalRoadmapLine,
  fieldValue,
  isDatedState,
  isSectionHeading,
  METRIC,
  ROADMAP_ID,
  roadmapSection,
} from './roadmap-words.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ lees: (pad: string) => string | null, bestanden: readonly string[] }} Bron */
/** @typedef {Bron & { hernoemd: Readonly<Record<string, string>> }} Head */
/** @typedef {import('../../rails/hooks/lib/ac-dekking.mjs').Dekking} Dekking */
/** @typedef {{ basis: ReadonlyMap<string, Dekking>, head: ReadonlyMap<string, Dekking> }} Dekkingen */
/** @typedef {{ regel: number, aangevinkt: boolean, vervallen: boolean, tekst: string, delen: string[] }} Item */
/** @typedef {{ scripts: Readonly<Record<string, unknown>>, testpaden: readonly string[], bestanden: readonly string[], register: ReadonlySet<string> }} Kader */

const BASE = 'refs/remotes/origin/main';
const ROADMAP = 'docs/roadmap.md';
const ARCHIEF = 'docs/roadmap-archief.md';
const SPEC_PAD = /^docs\/(?:template\/)?specs\/[^_/][^/]*\.md$/;
const ITEM = /^(\s*)- \[([ xX])\] (.*)$/;
// `#`, digits, not directly after a word character and not followed by a word character or `-` (so no heading anchor like `(#4-rails)`).
const PR = /(?<!\w)#\d+(?![\w-])/;
// `feiten.mjs specs` uses this recognition too (roadmap/AC-18): the roadmap id of a not or partly built spec.
export const VERWIJZING = ROADMAP_ID;

/**
 * Items of a roadmap: a line `- [ ] ` or `- [x] ` plus the lines indented further (up to an empty line, a heading, a
 * dash at the same or lower indentation or a line in column 0). The text is joined with single spaces.
 * @param {string | null} tekst
 * @returns {Item[]}
 */
export function leesItems(tekst) {
  if (tekst === null) return [];
  const regels = tekst.split('\n');
  /** @type {Item[]} */
  const items = [];
  regels.forEach((regel, index) => {
    const treffer = ITEM.exec(regel);
    if (treffer === null) return;
    const inspring = treffer[1]?.length ?? 0;
    const delen = [treffer[3] ?? ''];
    for (const volgende of regels.slice(index + 1)) {
      if (volgende.trim() === '' || (/^\s*/.exec(volgende)?.[0].length ?? 0) <= inspring) break;
      delen.push(volgende);
    }
    const samen = delen.join(' ').replace(/\s+/g, ' ').trim();
    items.push({
      regel: index + 1,
      aangevinkt: treffer[2] !== ' ',
      vervallen: samen.startsWith('~~'),
      tekst: samen,
      delen,
    });
  });
  return items;
}

/** @param {string} tekst */
function zonderDoorgehaald(tekst) {
  return tekst.replace(/~~.*?~~/g, ' ');
}

/** @param {string} tekst */
function backtickTokens(tekst) {
  return [...tekst.matchAll(/`([^`]+)`/g)].map(([, token = '']) => token);
}

/**
 * A token with `/` is an exact path or a directory; a bare name goes through `pathExists` as in check-docs.
 * @param {string} token
 * @param {readonly string[]} bestanden
 */
function bestaat(token, bestanden) {
  if (!token.includes('/')) return pathExists(token, bestanden);
  const doel = doelPad(token);
  return bestanden.some((bestand) => bestand === doel || bestand.startsWith(`${doel}/`));
}

/**
 * @param {string} token
 * @param {Kader} kader
 */
function isTestpad(token, kader) {
  const kaal = token.replace(/\/$/, '');
  const map = token.endsWith('/');
  const glob = kader.testpaden.some((patroon) => globMatch(patroon, kaal) || (map && globMatch(patroon, `${kaal}/x`)));
  return glob && bestaat(token, kader.bestanden);
}

/**
 * @param {string} token `pnpm <naam>` of `<naam>`
 * @param {Kader} kader
 */
function isChecknaam(token, kader) {
  const naam = /^(?:pnpm\s+)?([\w:-]+)$/.exec(token)?.[1];
  if (naam === undefined || !Object.hasOwn(kader.scripts, naam)) return false;
  return kader.register.has(naam) || naam === 'gate:fast' || naam === 'gate:slow' || /^(?:check|test):/.test(naam);
}

/**
 * `ADR NNNN` points to an existing ADR in `docs/adr/`, `docs/adr/archief/` or `docs/template/adr/` (framework §10,
 * ADR 0089 point 1).
 * @param {string} tekst
 * @param {Kader} kader
 */
function heeftAdr(tekst, kader) {
  return [...tekst.matchAll(/\bADR (\d{4})\b/g)].some(([, nummer = '']) =>
    kader.bestanden.some((bestand) =>
      new RegExp(`^docs/(?:template/adr|adr(?:/archief)?)/${nummer}-[^/]+\\.md$`).test(bestand),
    ),
  );
}

/**
 * @param {Item} item
 * @param {Kader} kader
 */
export function heeftBewijs(item, kader) {
  if (item.vervallen) return PR.test(item.tekst) || heeftAdr(item.tekst, kader);
  const tekst = zonderDoorgehaald(item.tekst);
  return PR.test(tekst) || backtickTokens(tekst).some((token) => isTestpad(token, kader) || isChecknaam(token, kader));
}

/**
 * @param {Item} item
 * @param {Kader} kader
 * @returns {Violation[]}
 */
function itemMeldingen(item, kader) {
  /** @type {Violation[]} */
  const meldingen = [];
  if (!heeftBewijs(item, kader))
    meldingen.push({
      key: `roadmap:bewijs:${item.regel}`,
      message: `${ROADMAP}:${item.regel}: checkmark without evidence; put a test path, check name (pnpm …) or PR number (#…) after it`,
    });
  const genoemd = new Set(backtickTokens(zonderDoorgehaald(item.tekst)).filter((token) => looksLikePath(token)));
  for (const pad of genoemd)
    if (!bestaat(pad, kader.bestanden))
      meldingen.push({
        key: `roadmap:pad:${item.regel}:${pad}`,
        message: `${ROADMAP}:${item.regel}: checkmark names \`${pad}\`, which does not exist`,
      });
  return meldingen;
}

/**
 * A spec that this PR fully builds (ADR 0104, gebouwd-zonder-nummer/AC-24): state `gebouwd` in the head and on the
 * merge-base `niet`, `deels` or absent (a renamed spec under its old name, `head.hernoemd`). When it names a roadmap id,
 * docs/roadmap.md changes in the same PR. The state comes from `acDekking` (rails/hooks/lib/ac-dekking.mjs).
 * @param {{ basis: Bron, head: Head, dekking: Dekkingen }} bronnen
 * @returns {Violation[]}
 */
function specMeldingen({ basis, head, dekking }) {
  const roadmapGewijzigd = basis.lees(ROADMAP) !== head.lees(ROADMAP);
  return head.bestanden
    .filter((bestand) => SPEC_PAD.test(bestand))
    .flatMap((bestand) => {
      if (dekking.head.get(bestand)?.stand !== 'gebouwd') return [];
      if (dekking.basis.get(head.hernoemd[bestand] ?? bestand)?.stand === 'gebouwd') return [];
      const verwijzing = VERWIJZING.exec(head.lees(bestand) ?? '')?.[0];
      if (verwijzing === undefined || roadmapGewijzigd) return [];
      return [
        {
          key: `spec:roadmap:${bestand}`,
          message: `${bestand}: is fully built in this PR and names ${verwijzing}, but ${ROADMAP} does not change in this PR`,
        },
      ];
    });
}

// The headings, fields and words below are read in Dutch and English (spec english-conversion-expand, deel E,
// scripts/kit/roadmap-words.mjs); sections and keys keep their Dutch names.
const VEREISTE_KOPPEN = ['Nu', 'Volgende', 'Geparkeerd', 'Besluiten'];
const MAX_NU_OPEN = 3;
const KOP = /^## (.+?)\s*$/;
/** @param {string} tekst */
const heeftNu = (tekst) => tekst.split('\n').some((regel) => isSectionHeading(regel, 'Nu'));

/**
 * The `## ` heading under which every line falls (index 0 is line 1); empty text before the first heading.
 * @param {readonly string[]} regels
 * @returns {string[]}
 */
function sectiePerRegel(regels) {
  let huidig = '';
  return regels.map((regel) => {
    const kop = KOP.exec(regel);
    if (kop !== null) huidig = roadmapSection(kop[1] ?? '');
    return huidig;
  });
}

/**
 * First line of an item without `- [ ] `, with single spaces; `null` when the line is no item.
 * @param {string} regel
 */
function eersteRegel(regel) {
  const treffer = ITEM.exec(regel);
  return treffer === null ? null : (treffer[3] ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * A trigger points to a PR/issue (`#12`), an existing path between backticks or a metric.
 * @param {readonly string[]} regels the lines of the item
 * @param {readonly string[]} bestanden
 */
function heeftAanleiding(regels, bestanden) {
  const deel = fieldValue('aanleiding:', regels);
  if (deel === undefined) return false;
  return PR.test(deel) || METRIC.test(deel) || backtickTokens(deel).some((token) => bestaat(token, bestanden));
}

/**
 * @param {number} regel
 * @param {string} key
 * @param {string} tekst
 * @returns {Violation}
 */
function regelMelding(regel, key, tekst) {
  return { key: `roadmap:${key}:${regel}`, message: `${ROADMAP}:${regel}: ${tekst}` };
}

/**
 * R1 and R2: at most three open items under `## Nu` (also indented, e.g. after an empty line), and `terug als:` with text
 * on every parked item.
 * @param {{ items: readonly Item[], secties: readonly string[] }} roadmap
 * @returns {Violation[]}
 */
function sectieMeldingen({ items, secties }) {
  /** @type {Violation[]} */
  const meldingen = [];
  const open = items.filter((item) => secties[item.regel - 1] === 'Nu' && !item.aangevinkt);
  if (open.length > MAX_NU_OPEN)
    meldingen.push({
      key: 'roadmap:nu-open',
      message: `${ROADMAP}: ${open.length} open items under ## Now, at most ${MAX_NU_OPEN}; finish something first or move it to ## Next`,
    });
  for (const item of items)
    if (secties[item.regel - 1] === 'Geparkeerd' && !/\S/.test(fieldValue('terug als:', item.delen) ?? ''))
      meldingen.push(regelMelding(item.regel, 'geparkeerd', 'parked item without `terug als:` with a condition'));
  return meldingen;
}

/**
 * R4: a new open item under `## Nu` or `## Volgende` (first line not in the base) has a trigger with a reference.
 * @param {{ items: readonly Item[], regels: readonly string[], secties: readonly string[] }} roadmap
 * @param {string | null} basisTekst
 * @param {readonly string[]} bestanden
 * @returns {Violation[]}
 */
function aanleidingMeldingen({ items, regels, secties }, basisTekst, bestanden) {
  // An item is the same when its first line only differs by a translated keyword (D2): both sides compare in Dutch.
  const gelijk = (/** @type {string} */ regel) => {
    const eerste = eersteRegel(regel);
    return eerste === null ? null : canonicalRoadmapLine(eerste);
  };
  const eerder = new Set((basisTekst ?? '').split('\n').map(gelijk));
  return items
    .filter((item) => !item.aangevinkt && ['Nu', 'Volgende'].includes(secties[item.regel - 1] ?? ''))
    .filter((item) => !eerder.has(gelijk(regels[item.regel - 1] ?? '')))
    .filter((item) => !heeftAanleiding(item.delen, bestanden))
    .map((item) =>
      regelMelding(
        item.regel,
        'aanleiding',
        'new open item without `aanleiding:` with a #number, an existing path or metrics',
      ),
    );
}

/**
 * Structure rules (ADR 0046): only active when the head roadmap has `## Nu`; when that heading disappears, that is an error.
 * @param {{ basis: Bron, head: Head }} bronnen
 * @returns {Violation[]}
 */
function structuurMeldingen({ basis, head }) {
  const tekst = head.lees(ROADMAP) ?? '';
  const basisTekst = basis.lees(ROADMAP);
  if (!heeftNu(tekst))
    return heeftNu(basisTekst ?? '')
      ? [{ key: 'roadmap:structuur', message: `${ROADMAP}: structure removed; no heading ## Now (ADR 0046)` }]
      : [];
  const regels = tekst.split('\n');
  const roadmap = { items: leesItems(tekst), regels, secties: sectiePerRegel(regels) };
  const koppen = new Set(regels.map((regel) => roadmapSection(KOP.exec(regel)?.[1] ?? '')));
  return [
    ...VEREISTE_KOPPEN.filter((naam) => !koppen.has(naam)).map((naam) => ({
      key: `roadmap:kop:${naam}`,
      message: `${ROADMAP}: required heading ## ${naam} is missing (ADR 0046)`,
    })),
    ...bothHeadings(ROADMAP, regels),
    ...sectieMeldingen(roadmap),
    ...regels.flatMap((regel, index) =>
      isDatedState(regel)
        ? [regelMelding(index + 1, 'stand', 'dated status prose (State <date>); status belongs in the PR')]
        : [],
    ),
    ...aanleidingMeldingen(roadmap, basisTekst, head.bestanden),
  ];
}

/**
 * Pure core: no git, no fs. `dekking` is the AC coverage on the merge-base and in the head (third source, ADR 0104);
 * without that source the core computes it from the two sources itself (a Bron is also a Boom).
 * @param {{ basis: Bron, head: Head, dekking?: Dekkingen, scripts: Readonly<Record<string, unknown>>, testpaden: readonly string[] }} invoer
 * @returns {Violation[]}
 */
export function roadmapMeldingen({ basis, head, dekking, scripts, testpaden }) {
  const kader = { scripts, testpaden, bestanden: head.bestanden, register: new Set(gates.map((gate) => gate.script)) };
  const dekkingen = dekking ?? { basis: acDekking(basis), head: acDekking(head) };
  const eerder = new Set(
    leesItems(basis.lees(ROADMAP))
      .filter((item) => item.aangevinkt)
      .map((item) => item.tekst),
  );
  const nieuw = leesItems(head.lees(ROADMAP)).filter((item) => item.aangevinkt && !eerder.has(item.tekst));
  return [
    ...nieuw.flatMap((item) => itemMeldingen(item, kader)),
    ...specMeldingen({ basis, head, dekking: dekkingen }),
    ...structuurMeldingen({ basis, head }),
    ...herijkingMeldingen({
      basisRoadmap: basis.lees(ROADMAP),
      roadmap: head.lees(ROADMAP),
      basisArchief: basis.lees(ARCHIEF),
      archief: head.lees(ARCHIEF),
    }),
  ];
}

/**
 * @param {string} root
 * @param {readonly string[]} args
 */
function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/**
 * A package.json that is not JSON gives no check names (the caller catches the error of `packageScripts`).
 * @param {string | null} tekst
 * @returns {Record<string, unknown>}
 */
function leesScripts(tekst) {
  try {
    return packageScripts(tekst ?? '');
  } catch {
    return {};
  }
}

/**
 * Thin git layer: fills `basis` (fork point with base) and `head` (git ls-files with the content from disk) for `roadmapMeldingen`.
 * @param {string} [root]
 * @param {string} [base]
 * @returns {Violation[]}
 */
export function roadmapVanRepo(root = '.', base = BASE) {
  // The shared base (spec gate-basis): on main the first parent of HEAD, so a commit on main is checked afterwards.
  const { basis: afsplitsing, fout } = vergelijkingsbasis(root, base);
  if (fout !== null)
    return [
      {
        key: 'roadmap:basis',
        message: `${base.replace(/^refs\/remotes\//, '')} cannot be read; roadmap checkmarks not checked (git fetch origin main or fetch-depth: 0)`,
      },
    ];
  // A first commit without a parent: nothing to compare.
  if (afsplitsing === null) return [];
  /** @param {string} pad */
  const leesHead = (pad) => (existsSync(path.join(root, pad)) ? readFileSync(path.join(root, pad), 'utf8') : null);
  // The two files the core reads on the base. A failed read is not "missing" (lesson #1171): then nothing is compared.
  const opBasis = new Map([ROADMAP, ARCHIEF].map((pad) => [pad, bestandOpBasis(root, afsplitsing, pad)]));
  const leesfout = [...opBasis.values()].find((gelezen) => gelezen.fout !== null)?.fout;
  if (leesfout !== undefined)
    return [
      {
        key: 'roadmap:unreadable-base',
        message: `the base cannot be read; roadmap checkmarks not checked: ${leesfout}`,
      },
    ];
  const leesBasis = (/** @type {string} */ pad) => opBasis.get(pad)?.tekst ?? null;
  const bestanden = (/** @type {string[]} */ args) => git(root, args).split('\0').filter(Boolean);
  const head = {
    lees: leesHead,
    bestanden: bestanden(['ls-files', '-z']).filter((pad) => existsSync(path.join(root, pad))),
    hernoemd: hernoemingen(root, afsplitsing),
  };
  const basis = { lees: leesBasis, bestanden: bestanden(['ls-tree', '-r', '--name-only', '-z', afsplitsing]) };
  /** @type {unknown} */
  const gatesJson = nederlandseGates(
    JSON.parse(readFileSync(path.join(import.meta.dirname, '../../.claude/gates.json'), 'utf8')),
  );
  const testpaden =
    typeof gatesJson === 'object' &&
    gatesJson !== null &&
    'testpaden' in gatesJson &&
    Array.isArray(gatesJson.testpaden)
      ? gatesJson.testpaden.map(String)
      : [];
  // The coverage from one `git cat-file --batch` on the base and the worktree, not per file through `git show` (ADR 0104).
  const dekking = { basis: acDekking(boomOpBasis(root, afsplitsing)), head: acDekking(boomWerkmap(root)) };
  return roadmapMeldingen({
    basis,
    head,
    dekking,
    scripts: leesScripts(head.lees('package.json')),
    testpaden,
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const meldingen = roadmapVanRepo();
  const voorvoegsel = process.env.GITHUB_ACTIONS === 'true' ? '::error::' : '✗ check:roadmap: ';
  if (meldingen.length > 0) {
    for (const { message } of meldingen) console.error(`${voorvoegsel}${message}`);
    process.exit(1);
  }
  console.info('✓ check:roadmap: every new checkmark and every built spec points to evidence');
}
