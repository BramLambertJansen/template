// Shrink check on norms (ADR 0067, spec krimp-op-normen): every R-id that disappears from the rulebook is on the fixed list
// `docs/normen-vervallen.md`; the byte threshold stays for norms without an R-id. Pure: the git side is in `leesbudget.mjs`.
//  - Definition (AC-1): a line outside a code block and HTML comment that starts exactly with `- **R-<GROEP>-<n>[letter]**`.
//    When a line looks like a definition but does not comply, an R-id is there twice, or an indented continuation line
//    follows, that is red.
//  - List (AC-2, AC-4): explanation before the first `## ` heading, then only `## <pad>`, `- <oud> → <doel>` and empty lines; it
//    never shrinks. A target is a defined R-id, `geschrapt: <reden van minstens drie woorden>`, or an R-id that ends up at one
//    via the list.
//  - Bytes (AC-3): a binding document that shrinks by more than 20 % and at least 1 KB asks for a new line under `## <pad>`.

import { alternation } from '../../rails/hooks/lib/bilingual.mjs';

/** @typedef {{ key: string, message: string }} Violation */
/** @typedef {{ oud: string, doel: string }} Regel */
/** @typedef {{ intro: string[], secties: Map<string, Regel[]>, fouten: string[] }} Lijst */

export const LIJST = 'docs/normen-vervallen.md';
export const REGELBOEK = 'docs/framework.md';
const KB = 1024;

/** The only pattern of a definition (krimp-op-normen/AC-1). */
export const DEFINITIE = /^- \*\*(R-[A-Z]+-\d+[a-z]?)\*\*(?=\s|$)/;
// Also without a bullet, numbered or with `+`: anything a reader can take for a definition.
const LIJKT_OP_DEFINITIE = /^\s*(?:[-*+]|\d+[.)])?\s*(?:\*\*|__)?\s*R-[A-Z]+-\d/;
const R_ID = /^R-[A-Z]+-\d+[a-z]?$/;
const PIJL = ' → ';
// `geschrapt:` or its English word `dropped:` from the shared word table (spec english-conversion-expand, deel J).
const SLEUTELWOORD = new RegExp(`^${alternation('dropped')}`);
const GESCHRAPT = new RegExp(`${SLEUTELWOORD.source}\\s*(.*)$`);

/**
 * The lines outside code blocks (```` ``` ````, `~~~`; a block closes with the same character and at least as long) and outside
 * HTML comments, with their line number. A comment inside a line drops out, the rest of the line stays.
 * @param {string} tekst @returns {{ regels: { regel: string, nr: number }[], verborgen: boolean }}
 */
export function zichtbareRegels(tekst) {
  /** @type {{ regel: string, nr: number }[]} */
  const regels = [];
  const staat = { blok: '', commentaar: false, verborgen: false };
  tekst.split('\n').forEach((regel, index) => {
    const hek = /^\s*(`{3,}|~{3,})/.exec(regel)?.[1] ?? '';
    // A closing fence has nothing but whitespace after the characters; ```` ```voorbeeld ```` inside a block does not close it.
    const sluitend = /^\s*(?:`{3,}|~{3,})\s*$/.test(regel);
    if (!staat.commentaar && hek !== '' && (staat.blok === '' || (sluitend && sluit(staat.blok, hek)))) {
      staat.blok = staat.blok === '' ? hek : '';
      staat.verborgen = true;
    } else if (staat.blok !== '') staat.verborgen = true;
    else {
      const rest = zonderCommentaar(regel, staat);
      if (rest !== null) regels.push({ regel: rest, nr: index + 1 });
    }
  });
  return { regels, verborgen: staat.verborgen };
}

/** Whether `hek` closes the block that began with `open`. @param {string} open @param {string} hek */
const sluit = (open, hek) => hek[0] === open[0] && hek.length >= open.length;

/**
 * The line without HTML comments, or null when nothing of it is left; tracks whether a comment continues.
 * @param {string} regel @param {{ commentaar: boolean, verborgen: boolean }} staat
 */
function zonderCommentaar(regel, staat) {
  let rest = regel;
  if (staat.commentaar) {
    const einde = rest.indexOf('-->');
    if (einde === -1) return null;
    rest = rest.slice(einde + 3);
    staat.commentaar = false;
  }
  // From left to right, without replacing: what is left after a `-->` is read again (no `<!<!---->--` trick).
  let zichtbaar = '';
  for (let open = rest.indexOf('<!--'); open !== -1; open = rest.indexOf('<!--')) {
    staat.verborgen = true;
    zichtbaar += rest.slice(0, open);
    const einde = rest.indexOf('-->', open + 4);
    if (einde === -1) {
      staat.commentaar = true;
      rest = '';
      break;
    }
    rest = rest.slice(einde + 3);
  }
  rest = zichtbaar + rest;
  return rest.trim() === '' && regel.trim() !== '' ? null : rest;
}

/**
 * The R-ids that the rulebook defines (with their line) and the errors of AC-1.
 * @param {string} tekst @returns {{ ids: Map<string, string>, fouten: string[] }}
 */
export function definities(tekst) {
  /** @type {Map<string, string>} */
  const ids = new Map();
  /** @type {string[]} */
  const fouten = [];
  const ruw = tekst.split('\n');
  for (const { regel, nr } of zichtbareRegels(tekst).regels) {
    const id = DEFINITIE.exec(regel)?.[1];
    // The raw next line: an indented code block or comment directly under a definition also counts as a continuation.
    if (id !== undefined && /^\s+\S/.test(ruw[nr] ?? ''))
      fouten.push(`line ${String(nr + 1)}: continuation line under a definition; a definition spans one line`);
    if (id === undefined) {
      if (LIJKT_OP_DEFINITIE.test(regel))
        fouten.push(`line ${String(nr)}: looks like a definition but does not match \`- **R-<GROEP>-<n>**\``);
      continue;
    }
    if (ids.has(id)) fouten.push(`${id} is defined more than once`);
    ids.set(id, regel);
  }
  return { ids, fouten };
}

/**
 * Reads the list (AC-4): explanation up to the first `## ` heading, then headings, list lines and empty lines.
 * @param {string} tekst @returns {Lijst}
 */
export function leesLijst(tekst) {
  /** @type {Lijst} */
  const lijst = { intro: [], secties: new Map(), fouten: [] };
  const { regels: zichtbaar, verborgen } = zichtbareRegels(tekst);
  if (verborgen) lijst.fouten.push('holds a code block or HTML comment');
  /** @type {Regel[] | null} */
  let sectie = null;
  for (const { regel, nr } of zichtbaar) {
    const kop = /^## (\S.*?)\s*$/.exec(regel)?.[1];
    if (kop !== undefined) sectie = lijst.secties.get(kop) ?? lijst.secties.set(kop, []).get(kop) ?? [];
    else if (sectie === null) lijst.intro.push(regel);
    else sectieRegel(regel, { sectie, nr, fouten: lijst.fouten });
  }
  if (lijst.intro.some((regel) => /^\s*[-*]\s/.test(regel)))
    lijst.fouten.push('the explanation before the first heading holds list lines');
  return lijst;
}

/** @param {string} regel @param {{ sectie: Regel[], nr: number, fouten: string[] }} waar */
function sectieRegel(regel, { sectie, nr, fouten }) {
  if (regel.trim() === '') return;
  const inhoud = /^- (.+)$/.exec(regel)?.[1];
  const pijl = inhoud?.indexOf(PIJL) ?? -1;
  if (inhoud === undefined || pijl <= 0) {
    fouten.push(`line ${String(nr)}: only \`## <pad>\` and \`- <oud> → <doel>\` belong after the explanation`);
    return;
  }
  const oud = inhoud.slice(0, pijl).trim();
  if (oud === '') {
    fouten.push(`line ${String(nr)}: the old norm before \`${PIJL}\` is empty`);
    return;
  }
  sectie.push({ oud, doel: canoniekDoel(inhoud.slice(pijl + PIJL.length).trim()) });
}

/**
 * The target with `dropped:` read as `geschrapt:` (D2), so a row keeps its identity when only the keyword changes language.
 * @param {string} doel
 */
function canoniekDoel(doel) {
  return doel.replace(SLEUTELWOORD, 'geschrapt:');
}

/**
 * Why a target is invalid, or null (AC-2). An R-id target follows the chain in the rulebook section.
 * @param {string} doel @param {{ gedefinieerd: ReadonlySet<string>, keten: ReadonlyMap<string, string> }} stand
 */
export function doelProbleem(doel, { gedefinieerd, keten }) {
  /** @type {Set<string>} */
  const gezien = new Set();
  let huidig = doel;
  while (R_ID.test(huidig)) {
    if (gedefinieerd.has(huidig)) return null;
    if (gezien.has(huidig)) return `circular reference via ${huidig}`;
    gezien.add(huidig);
    const volgend = keten.get(huidig);
    if (volgend === undefined) return `${huidig} is not defined and is not on the list`;
    huidig = volgend;
  }
  const geschrapt = GESCHRAPT.exec(huidig);
  if (geschrapt !== null)
    return (geschrapt[1] ?? '').split(/\s+/).filter((woord) => /\p{L}/u.test(woord)).length >= 3
      ? null
      : 'the reason for dropping has fewer than three words';
  return `"${huidig}" is no R-id and no "geschrapt: <reden>"`;
}

/** @param {string} detail @param {string} message @returns {Violation} */
const fout = (detail, message) => ({
  key: `docs:normen:${detail}`,
  message: `${message} (ADR 0067, spec krimp-op-normen)`,
});

/**
 * The list itself (AC-2, AC-4): shape, targets, duplicate and still defined R-ids, and shrink against the base.
 * @param {{ lijst: Lijst, basis: Lijst | null, gedefinieerd: ReadonlySet<string> }} stand
 * @returns {Violation[]}
 */
export function lijstViolations({ lijst, basis, gedefinieerd }) {
  const boek = lijst.secties.get(REGELBOEK) ?? [];
  const keten = new Map(boek.map(({ oud, doel }) => [oud, doel]));
  // Under the rulebook a norm without an R-id may also stand (AC-3); only R-ids on the left count for chain and duplicate.
  const links = boek.map(({ oud }) => oud).filter((oud) => R_ID.test(oud));
  return [
    ...lijst.fouten.map((tekst) => fout(`vorm:${tekst}`, `${LIJST}: ${tekst}`)),
    ...[...new Set(links.filter((id, i) => links.indexOf(id) !== i))].map((id) =>
      fout(`dubbel:${id}`, `${LIJST}: ${id} is there twice`),
    ),
    ...links
      .filter((id) => gedefinieerd.has(id))
      .map((id) => fout(`bestaat:${id}`, `${LIJST}: ${id} is still defined in ${REGELBOEK}`)),
    ...[...lijst.secties].flatMap(([pad, regels]) =>
      regels.flatMap(({ oud, doel }) => {
        const probleem = doelProbleem(doel, { gedefinieerd, keten });
        return probleem === null ? [] : [fout(`doel:${pad}:${oud}`, `${LIJST}: ${oud} (${pad}): ${probleem}`)];
      }),
    ),
    ...krimpVanLijst(lijst, basis),
  ];
}

/** Every heading and line of the base is still there, under the same heading (AC-4). @param {Lijst} lijst @param {Lijst | null} basis */
function krimpVanLijst(lijst, basis) {
  if (basis === null) return [];
  return [...basis.secties].flatMap(([pad, regels]) => {
    const nu = lijst.secties.get(pad);
    if (nu === undefined)
      return [fout(`weg:${pad}`, `${LIJST}: the heading "## ${pad}" disappeared; the list never shrinks`)];
    // What the base had and is missing now (as a multiset): gone or changed.
    return nieuweRegels(nu, regels).map((r) =>
      fout(
        `weg:${pad}:${r.oud}`,
        `${LIJST}: the line "${r.oud} → ${r.doel}" disappeared or changed; the list never shrinks`,
      ),
    );
  });
}

/**
 * Lines of `na` that are not in `voor` (as a multiset): what this PR adds.
 * @param {readonly Regel[]} voor @param {readonly Regel[]} na
 */
export function nieuweRegels(voor, na) {
  /** @type {Map<string, number>} */
  const tel = new Map();
  for (const r of voor) tel.set(`${r.oud}${PIJL}${r.doel}`, (tel.get(`${r.oud}${PIJL}${r.doel}`) ?? 0) + 1);
  return na.filter((r) => {
    const sleutel = `${r.oud}${PIJL}${r.doel}`;
    const over = tel.get(sleutel) ?? 0;
    if (over > 0) tel.set(sleutel, over - 1);
    return over === 0;
  });
}

/** A binding document (ADR 0067 point 3). @param {string} file */
export function bindend(file) {
  return [REGELBOEK, 'AGENTS.md', 'CLAUDE.md', 'docs/dod.md'].includes(file) || file.startsWith('.claude/rules/');
}

/**
 * Binding documents that shrank by more than 20 % and at least 1 KB without a new line under their heading (AC-3).
 * @param {{ oud: Record<string, number>, nieuw: Record<string, number> }} bytes @param {{ lijst: Lijst, basis: Lijst | null }} lijsten
 * @returns {Violation[]}
 */
export function byteViolations({ oud, nieuw }, { lijst, basis }) {
  return Object.entries(oud)
    .filter(
      ([file, voor]) => bindend(file) && (voor - (nieuw[file] ?? 0)) * 5 > voor && voor - (nieuw[file] ?? 0) >= KB,
    )
    .filter(([file]) => nieuweRegels(basis?.secties.get(file) ?? [], lijst.secties.get(file) ?? []).length === 0)
    .map(([file, voor]) =>
      fout(
        `krimp:${file}`,
        `${file}: shrinks from ${String(voor)} to ${String(nieuw[file] ?? 0)} bytes (more than 20 % and 1 KB) without a new line under "## ${file}" in ${LIJST}`,
      ),
    );
}

/**
 * All violations of AC-1 up to and including AC-4, pure. `boek` and `lijst` are the texts (null: the file is missing).
 * @param {{ boek: { oud: string | null, nieuw: string | null }, lijst: { oud: string | null, nieuw: string | null }, bytes: { oud: Record<string, number>, nieuw: Record<string, number> } }} invoer
 * @returns {Violation[]}
 */
export function normViolations({ boek, lijst, bytes }) {
  const nu = definities(boek.nieuw ?? '');
  const toen = definities(boek.oud ?? '');
  const lijstNu = leesLijst(lijst.nieuw ?? '');
  const basis = lijst.oud === null ? null : leesLijst(lijst.oud);
  const gedefinieerd = new Set(nu.ids.keys());
  const opLijst = new Set((lijstNu.secties.get(REGELBOEK) ?? []).map(({ oud }) => oud));
  return [
    ...nu.fouten.map((tekst) => fout(`definitie:${tekst}`, `${REGELBOEK}: ${tekst}`)),
    ...[...toen.ids.keys()]
      .filter((id) => !gedefinieerd.has(id) && !opLijst.has(id))
      .map((id) =>
        fout(
          `vervallen:${id}`,
          `${REGELBOEK}: ${id} disappeared without a line "${id} → <R-id>" or "${id} → geschrapt: <reden>" under "## ${REGELBOEK}" in ${LIJST}`,
        ),
      ),
    ...lijstViolations({ lijst: lijstNu, basis, gedefinieerd }),
    ...byteViolations(bytes, { lijst: lijstNu, basis }),
  ];
}

/**
 * Notices (AC-6): every R-id whose definition line changed; never a violation.
 * @param {{ oud: string | null, nieuw: string | null }} boek @returns {string[]}
 */
export function normMeldingen(boek) {
  if (boek.oud === null || boek.nieuw === null) return [];
  const nu = definities(boek.nieuw).ids;
  return [...definities(boek.oud).ids]
    .filter(([id, regel]) => nu.has(id) && nu.get(id) !== regel)
    .map(
      ([id]) =>
        `note: the text of ${id} changed; the reviewer checks that the norm was not hollowed out (krimp-op-normen/AC-6)`,
    );
}
