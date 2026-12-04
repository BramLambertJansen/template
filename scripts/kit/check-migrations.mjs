// check:migrations (AGENTS.md "Wijzig nooit een gecommitte migratie", framework §10, spec template-update): ten opzichte van
// het punt waar de branch van origin/main afsplitste mag een migratie alleen bijkomen; wijzigen, verwijderen of hernoemen
// faalt. Elke naam is `<14 cijfers>_<naam>.sql` en elk versienummer komt één keer voor (dbmate-tijdstempels).
// Volgorde: een toegevoegde migratie is strikt later dan de nieuwste versie op het afsplitspunt, anders draait ze in productie
// na een nieuwere en op een verse database ervoor. Staat HEAD op origin/main met een schone werkmap, dan is "bestaand" de
// eerste ouder van HEAD (controle achteraf op elke commit op main; zonder ouder geen vergelijking; scripts/kit/basis.mjs). Uitzondering, alleen in een app (geen
// `onderhoud.repository` in `.claude/gates.json`): een oudere migratie die met dezelfde naam en inhoud in de template staat
// (lokaal refs/remotes/template/main; ontbreekt die, dan haalt de CLI-ingang de template op van `template.repository` in
// `origin/main:.claude/gates.json`, spec template-repo). Is origin/main of een benodigde template niet te lezen, dan faalt
// de check: onleesbaar telt als fout.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { nederlandseGates } from '../../rails/hooks/lib/padtabel.mjs';
import { vergelijkingsbasis } from './basis.mjs';
import { templateUrl } from './check-core.mjs';
import { downRegel, statements, upDeel } from './check-secdef.mjs';

export const DIR = 'db/migrations';
export const BASE = 'refs/remotes/origin/main';
export const NAAM = /^(\d{14})_[a-z0-9_]+\.sql$/;
const TEMPLATE_REF = 'refs/remotes/template/main';
const OPGEHAALDE_REF = 'refs/check-migrations/template';

/** @typedef {{ status: string, pad: string }} Wijziging */
/** @typedef {{ fouten: string[], templateOntbreekt: boolean }} Oordeel `templateOntbreekt`: de template-ref was nodig en is niet te lezen. */
/** @typedef {{ bestaand: string, opMain: boolean, templateRef: string }} Vergelijking `bestaand`: de commit met de bestaande migraties. */

/**
 * @param {readonly Wijziging[]} wijzigingen uit `git diff --name-status --no-renames <afsplitsing>` op db/migrations
 * @param {readonly string[]} bestanden de namen in db/migrations nu
 * @returns {string[]}
 */
export function migratieRegels(wijzigingen, bestanden) {
  const gewijzigd = wijzigingen
    .filter(({ status }) => status !== 'A')
    .map(
      ({ status, pad }) =>
        `${pad}: ${status === 'D' ? 'verwijderd' : 'gewijzigd'}; maak een nieuwe migratie (expand/contract)`,
    );
  const sql = bestanden.filter((naam) => naam.endsWith('.sql'));
  const naamFouten = sql
    .filter((naam) => !NAAM.test(naam))
    .map((naam) => `${DIR}/${naam}: naam is niet <14 cijfers>_<naam>.sql (dbmate new <naam>)`);
  const versies = sql.map((naam) => NAAM.exec(naam)?.[1]).filter((versie) => versie !== undefined);
  const dubbel = [...new Set(versies.filter((versie, i) => versies.indexOf(versie) !== i))].map(
    (versie) => `versie ${versie} komt meer dan één keer voor`,
  );
  return [...gewijzigd, ...naamFouten, ...dubbel];
}

// De vorm van een migratie (spec migratiepoorten, deel B): letterlijke meldingen, in de vorm
// `db/migrations/<bestand>:<regel>: <wat>; toegestaan: <vorm> (<R-id>)`.
const DOWN_SQL =
  'na -- migrate:down staat SQL; toegestaan: alleen commentaar en witruimte, een migratie heeft geen down (R-DB-07)';
const RLS_UIT =
  'disable row level security is niet toegestaan; toegestaan: RLS blijft aan en geforceerd, zet het niet uit (R-DB-05)';
const NO_FORCE =
  'no force row level security is niet toegestaan; toegestaan: alleen op app.retention als `alter table app.retention no force row level security;`, daarna alleen `insert into app.retention …;`, daarna `alter table app.retention force row level security;`, in dezelfde migratie en in die volgorde (R-DB-17)';
const ZONDER_TRANSACTIE =
  'no force row level security in een migratie met `transaction:false`; toegestaan: de uitzondering van R-DB-17 alleen binnen de migratietransactie, laat `transaction:false` weg (R-DB-17)';
const RETENTION = String.raw`(?:only\s+)?app\.retention`;

/**
 * Een statement zonder strings, met namen zonder aanhalingstekens, in kleine letters en met enkele spaties.
 * @param {string} tekst
 */
function vlak(tekst) {
  return tekst
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"((?:[^"]|"")+)"/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * De zoektekst voor de verboden zinnen: zonder commentaar maar mét strings en bodies, zodat dynamische SQL
 * (`execute '…'`, `format(…)`, een geneste dollar-quote) en tekst in een string ook tellen (fail-closed, review B1). Alleen
 * zichtbare ASCII blijft staan; de bodymarkeringen worden spaties.
 * @param {string} tekst
 */
function zoektekst(tekst) {
  return tekst
    .replace(/[^ -~]/g, ' ')
    .replace(/"((?:[^"]|"")+)"/g, '$1')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Is `no force` op index `i` de uitzondering van R-DB-17: op app.retention, gevolgd door alleen inserts in app.retention en
 * dan `force` op app.retention?
 * @param {readonly string[]} vlakke
 * @param {number} i
 */
function retentionUitzondering(vlakke, i) {
  if (!new RegExp(String.raw`^alter table ${RETENTION} no force row level security$`).test(vlakke[i] ?? ''))
    return false;
  let j = i + 1;
  while (new RegExp(String.raw`^insert into ${RETENTION}[\s(]`).test(vlakke[j] ?? '')) j += 1;
  return new RegExp(String.raw`^alter table ${RETENTION} force row level security$`).test(vlakke[j] ?? '');
}

/**
 * De regels voor de up-sectie: geen `disable` en geen `no force` buiten de uitzondering van R-DB-17.
 * @param {string} sql
 * @returns {{ regel: number, melding: string }[]}
 */
function rlsFouten(sql) {
  const up = statements(upDeel(sql));
  const vlakke = up.map(({ tekst }) => vlak(tekst));
  const zonderTransactie = /^--\s*migrate:up\b[^\n]*\btransaction:false\b/m.test(sql);
  return up.flatMap(({ regel, tekst: ruw }, i) => {
    const tekst = zoektekst(ruw);
    if (/\bdisable row level security\b/.test(tekst)) return [{ regel, melding: RLS_UIT }];
    if (!/\bno force row level security\b/.test(tekst)) return [];
    if (!retentionUitzondering(vlakke, i)) return [{ regel, melding: NO_FORCE }];
    return zonderTransactie ? [{ regel, melding: ZONDER_TRANSACTIE }] : [];
  });
}

/**
 * Het eerste statement na de down-markering, of geen.
 * @param {string} sql
 * @returns {{ regel: number, melding: string }[]}
 */
function downFouten(sql) {
  const index = downRegel(sql);
  if (index === -1) return [];
  const eerste = statements(
    sql
      .split('\n')
      .slice(index + 1)
      .join('\n'),
  )[0];
  return eerste === undefined ? [] : [{ regel: index + 1 + eerste.regel, melding: DOWN_SQL }];
}

/**
 * De vorm van elke migratie (spec migratiepoorten, regel 4 en 5): geen SQL na de down-markering, geen RLS uit, geen
 * `no force` buiten de uitzondering van R-DB-17, en die uitzondering alleen binnen de migratietransactie.
 * @param {readonly { naam: string, sql: string }[]} bestanden
 * @returns {string[]}
 */
export function migratieVormRegels(bestanden) {
  return bestanden.flatMap(({ naam, sql }) =>
    [...downFouten(sql), ...rlsFouten(sql)]
      .toSorted((a, b) => a.regel - b.regel)
      .map(({ regel, melding }) => `${DIR}/${naam}:${String(regel)}: ${melding}`),
  );
}

/**
 * @param {string} root
 * @returns {string[]} de vormfouten van alle migraties in de werkmap
 */
function vormFouten(root) {
  const dir = path.join(root, DIR);
  const bestanden = readdirSync(dir)
    .filter((naam) => naam.endsWith('.sql'))
    .toSorted()
    .map((naam) => ({ naam, sql: readFileSync(path.join(dir, naam), 'utf8') }));
  return migratieVormRegels(bestanden);
}

/**
 * @param {string} root
 * @param {readonly string[]} args
 */
function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/**
 * Als `git`, maar undefined als het commando faalt (een ref of pad dat niet bestaat).
 * @param {string} root
 * @param {readonly string[]} args
 */
function gitOf(root, args) {
  try {
    return git(root, args).trim();
  } catch {
    return undefined;
  }
}

/**
 * @param {string} root
 * @param {string} commit
 * @returns {Wijziging[]} de wijzigingen in db/migrations van `commit` naar de werkmap
 */
function wijzigingenSinds(root, commit) {
  const velden = git(root, ['diff', '--name-status', '-z', '--no-renames', commit, '--', DIR]).split('\0');
  /** @type {Wijziging[]} */
  const wijzigingen = [];
  for (let i = 0; i + 1 < velden.length; i += 2)
    wijzigingen.push({ status: velden[i] ?? '', pad: velden[i + 1] ?? '' });
  return wijzigingen;
}

/**
 * De template zelf heeft `onderhoud.repository` (of `maintenance.repository`) in `.claude/gates.json` (`pnpm app:init` haalt
 * die regel weg). Een onleesbaar bestand, ook met beide namen van één sleutel, telt als template: dan geldt de uitzondering niet.
 * @param {string} root
 */
function isTemplate(root) {
  try {
    /** @type {unknown} */
    const ruw = nederlandseGates(JSON.parse(readFileSync(path.join(root, '.claude/gates.json'), 'utf8')));
    const onderhoud = typeof ruw === 'object' && ruw !== null && 'onderhoud' in ruw ? ruw.onderhoud : undefined;
    return (
      typeof onderhoud === 'object' &&
      onderhoud !== null &&
      'repository' in onderhoud &&
      typeof onderhoud.repository === 'string'
    );
  } catch {
    return true;
  }
}

/**
 * @param {string} root
 * @param {string} commit
 * @returns {string | undefined} de nieuwste migratieversie in `commit`, undefined als er geen is
 */
function nieuwsteVersie(root, commit) {
  const versies = git(root, ['ls-tree', '-z', '--name-only', commit, '--', `${DIR}/`])
    .split('\0')
    .map((pad) => NAAM.exec(path.posix.basename(pad))?.[1])
    .filter((versie) => versie !== undefined);
  return versies.toSorted().at(-1);
}

/**
 * Staat de migratie met dezelfde naam en inhoud in de template-ref?
 * @param {string} root
 * @param {string} templateRef
 * @param {string} pad
 */
function inTemplate(root, templateRef, pad) {
  const blob = gitOf(root, ['rev-parse', '--verify', '--quiet', `${templateRef}:${pad}`]);
  return blob !== undefined && blob === gitOf(root, ['hash-object', '--', pad]);
}

/**
 * De selectie van de volgorderegel, zonder de uitzondering voor een templatemigratie: de toegevoegde migraties die niet
 * later zijn dan de nieuwste versie in `bestaand`. Ook gebruikt door migratie-volgorde.mjs (de tweede bouw van check:snapshot).
 * @param {string} root
 * @param {string} bestaand de commit met de bestaande migraties
 * @returns {{ nieuwste: string | undefined, ouder: string[], toegevoegd: string[] }} paden; `toegevoegd` is elke toegevoegde
 *   migratie, `ouder` het deel dat niet later is dan `nieuwste`; beide leeg als `bestaand` geen migraties heeft
 */
export function ouderToegevoegd(root, bestaand) {
  const nieuwste = nieuwsteVersie(root, bestaand);
  if (nieuwste === undefined) return { nieuwste, ouder: [], toegevoegd: [] };
  const toegevoegd = wijzigingenSinds(root, bestaand)
    .filter(({ status }) => status === 'A')
    .map(({ pad }) => pad);
  const ouder = toegevoegd.filter((pad) => (NAAM.exec(path.posix.basename(pad))?.[1] ?? '99999999999999') <= nieuwste);
  return { nieuwste, ouder, toegevoegd };
}

/**
 * De volgorderegel: elke toegevoegde migratie is strikt later dan de nieuwste versie in `bestaand`.
 * @param {string} root
 * @param {Vergelijking} vergelijking
 * @returns {Oordeel}
 */
function volgorde(root, { bestaand, opMain, templateRef }) {
  const { nieuwste, ouder: geselecteerd } = ouderToegevoegd(root, bestaand);
  if (nieuwste === undefined) return { fouten: [], templateOntbreekt: false };
  const herstel = opMain
    ? 'hernoemen kan op main niet meer, herstel met een nieuwe migratie'
    : 'geef je eigen, nog niet gemergde migratie een nieuw tijdstempel (hernoem het bestand)';
  let ouder = geselecteerd;
  if (ouder.length > 0 && !isTemplate(root)) {
    if (gitOf(root, ['rev-parse', '--verify', '--quiet', `${templateRef}^{commit}`]) === undefined) {
      const fout = `${templateRef} is niet te lezen, dus niet te zien of ${ouder.join(', ')} (niet later dan de nieuwste bestaande versie ${nieuwste}) ongewijzigd uit de template komt; haal de template op (git fetch template main), of: ${herstel}`;
      return { fouten: [fout], templateOntbreekt: true };
    }
    ouder = ouder.filter((pad) => !inTemplate(root, templateRef, pad));
  }
  const fouten = ouder.map(
    (pad) => `${pad}: de versie is niet later dan de nieuwste bestaande versie ${nieuwste}; ${herstel}`,
  );
  return { fouten, templateOntbreekt: false };
}

/**
 * Waarmee de werkmap vergeleken wordt. Ook gebruikt door migratie-volgorde.mjs.
 * @param {string} root
 * @param {string} base
 * @returns {{ afsplitsing: string, bestaand: string | undefined, opMain: boolean } | undefined} undefined: geen basis
 *   (`base` niet te lezen, geen merge-base of een ondiepe kloon). `bestaand`: de commit met de bestaande migraties en het
 *   punt waartegen gewijzigd en verwijderd getoetst wordt; undefined op main bij een eerste commit zonder ouder.
 */
export function vergelijkingspunt(root, base) {
  // De gedeelde basis (spec gate-basis): de merge-base, of op main met een schone werkmap de eerste ouder van HEAD, ook bij
  // een herhaalde run van een oudere main-push (leerpunt #809). Zo toetst een commit op main achteraf ook gewijzigde
  // migraties tegen zijn ouder.
  const { basis, opMain, fout } = vergelijkingsbasis(root, base);
  if (fout !== null) return undefined;
  if (basis !== null) return { afsplitsing: basis, bestaand: basis, opMain };
  const head = gitOf(root, ['rev-parse', 'HEAD']);
  return head === undefined ? undefined : { afsplitsing: head, bestaand: undefined, opMain };
}

/** @param {string} base */
export function baseOnleesbaar(base) {
  return `${base.replace(/^refs\/remotes\//, '')} is niet te lezen; haal hem op (git fetch origin main) of gebruik in CI fetch-depth: 0`;
}

/**
 * @param {string} [root]
 * @param {string} [base]
 * @param {string} [templateRef] de ref van de template; alleen gelezen in een app met een oudere toegevoegde migratie
 * @returns {Oordeel}
 */
export function migratieOordeel(root = '.', base = BASE, templateRef = TEMPLATE_REF) {
  const punt = vergelijkingspunt(root, base);
  if (punt === undefined) return { fouten: [baseOnleesbaar(base)], templateOntbreekt: false };
  const { afsplitsing, bestaand, opMain } = punt;
  const regels = migratieRegels(wijzigingenSinds(root, afsplitsing), readdirSync(path.join(root, DIR)));
  if (bestaand === undefined) return { fouten: regels, templateOntbreekt: false };
  const { fouten, templateOntbreekt } = volgorde(root, { bestaand, opMain, templateRef });
  return { fouten: [...regels, ...fouten], templateOntbreekt };
}

/**
 * @param {string} [root]
 * @param {string} [base]
 * @param {string} [templateRef]
 * @returns {string[]}
 */
export function migratieFouten(root = '.', base = BASE, templateRef = TEMPLATE_REF) {
  return migratieOordeel(root, base, templateRef).fouten;
}

/**
 * De template-URL uit `origin/main:.claude/gates.json` (spec template-repo AC-8), niet uit de werkmap: die komt van de PR.
 * Ontbrekend, onleesbaar of ongeldig: undefined.
 */
function vertrouwdeTemplateUrl() {
  const gates = gitOf('.', ['show', `${BASE}:.claude/gates.json`]);
  if (gates === undefined) return undefined;
  try {
    return templateUrl(gates);
  } catch {
    return undefined;
  }
}

/** De CLI-ingang: alleen als de lokale template-ref nodig is en ontbreekt (zoals in CI), de template zelf ophalen. */
function main() {
  let { fouten, templateOntbreekt } = migratieOordeel();
  if (templateOntbreekt) {
    const url = vertrouwdeTemplateUrl();
    if (url === undefined) {
      fouten = [...fouten, `template.repository ontbreekt of is ongeldig in origin/main:.claude/gates.json`];
    } else {
      try {
        git('.', ['fetch', '--no-tags', '--quiet', url, `+refs/heads/main:${OPGEHAALDE_REF}`]);
        ({ fouten } = migratieOordeel('.', BASE, OPGEHAALDE_REF));
      } catch {
        fouten = [...fouten, `${url} is niet op te halen (privé of onbereikbaar)`];
      }
    }
  }
  fouten = [...fouten, ...vormFouten('.')];
  if (fouten.length > 0) {
    console.error(`✗ check:migrations\n${fouten.map((fout) => `  - ${fout}`).join('\n')}`);
    process.exit(1);
  }
  console.info(
    `✓ check:migrations: geen gewijzigde of verwijderde migraties ten opzichte van origin/main, versies uniek, nieuwe migraties later dan de bestaande, geen SQL na migrate:down, RLS nergens uit of ongeforceerd buiten de vorm van R-DB-17`,
  );
}

if (import.meta.main) main();
