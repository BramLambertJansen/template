// Live feiten (framework §8, ADR 0045): elke rol begint hiermee, niet met wat in proza staat.
// Gebruik: node scripts/kit/feiten.mjs [gates|adr|specs|migraties|routes|permissies|foutcodes|koppelingen|componenten|tokens|fase|recepten] [--alle] [--json]
//          node scripts/kit/feiten.mjs hoofdstuk <n>: de tekst vóór de eerste `## `-kop van docs/framework.md plus
//          hoofdstuk <n> (bij 8 ook 8a, 8b…; zoals `pnpm leespad` telt); onbekend: foutmelding en exit 1 (ADR 0065).
//          node scripts/kit/feiten.mjs pad <pad>: schrijfniveau en besluit uit de padtabel, met de globs die ze leveren (ADR 0079),
//          en wie merget (`merge eigenaar` of `merge hoofdsessie`, spec agent-samenvoegen/AC-13).
// Engelse secties, `path`, `chapter` en `--all` lezen als de Nederlandse (english-conversion-expand/AC-19, D2).
// Zonder sectie alles; elke rol vraagt in stap 1 van zijn agentbestand alleen wat hij nodig heeft (.claude/agents/*.md).
// `specs`, `adr` en `fase` tonen standaard een begrensde lijst met een telregel; `--alle` toont alles (meting-stuurt/AC-5).
// De secties staan in feiten-secties.mjs, weergave en filters in feiten-tekst.mjs; dit bestand is alleen de CLI.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toolchainProbleemIn } from './toolchain.mjs';

// Eerst de bewaking (leerpunt #462): ook een verse cloudsessie die op de toolchain faalt, hoort dat hooks of sandbox ontbreken.
// Alleen in Claude Code (AC-1); daarbuiten wordt bewaking.mjs niet eens geladen.
if (process.env['CLAUDECODE'] === '1')
  try {
    const { bewakingMeldingIn } = await import('./bewaking.mjs');
    const melding = bewakingMeldingIn(fileURLToPath(new URL('../..', import.meta.url)), process.env, Date.now());
    if (melding !== null) console.error(melding);
  } catch (fout) {
    console.error(`⚠ bewaking niet te controleren: ${fout instanceof Error ? fout.message : String(fout)}`);
  }

/** Node's message when the word table itself is missing, not an import of it. */
const TABLE_MISSING = /Cannot find module '[^']*bilingual\.mjs'/;

/**
 * De woordtabel (rails/hooks/lib/bilingual.mjs), dynamisch geladen zoals padtabel.mjs hieronder: een kopie van alleen
 * scripts/kit/ zonder rails/ (de toolchaintests) moet de toolchainmelding nog halen. Ontbreekt de module, dan null en
 * gelden alleen de Nederlandse woorden; elke andere fout gooit.
 * @returns {Promise<typeof import('../../rails/hooks/lib/bilingual.mjs') | null>}
 */
async function woordtabel() {
  try {
    return await import('../../rails/hooks/lib/bilingual.mjs');
  } catch (fout) {
    // Only when the table itself is missing; a missing import of the table throws (review deel G PR 2).
    if (
      fout instanceof Error &&
      'code' in fout &&
      fout.code === 'ERR_MODULE_NOT_FOUND' &&
      TABLE_MISSING.test(fout.message)
    )
      return null;
    throw fout;
  }
}

/**
 * De argumenten in hun Nederlandse vorm (D2, english-conversion-expand/AC-19 en AC-35): `--all` leest als `--alle`, een
 * Engelse sectie of `path`/`chapter` als de Nederlandse, zodat sleutels en meldingen Nederlands blijven. Het argument na
 * `pad` of `hoofdstuk` blijft zoals het is; een onbekend woord ook. `--alle` en `--all` samen telt als twee keer
 * `--alle` (D23); een waardevlag onder beide namen geeft de melding en exit 2.
 * @param {readonly string[]} ruw @param {typeof import('../../rails/hooks/lib/bilingual.mjs') | null} tabel
 * @returns {string[]}
 */
function nederlandseArgs(ruw, tabel) {
  if (tabel === null) return [...ruw];
  const { canonical, dutchFlags } = tabel;
  /** @type {string[]} */
  let vlaggen;
  try {
    vlaggen = dutchFlags('feiten.mjs', ruw, ['factsFlags']);
  } catch (fout) {
    console.error(fout instanceof Error ? fout.message : String(fout));
    process.exit(2);
  }
  /** @param {string} woord */
  const subcommando = (woord) => canonical('factsSubcommands', woord) ?? woord;
  const [eerste = '', ...rest] = vlaggen;
  if (['pad', 'hoofdstuk'].includes(subcommando(eerste))) return [subcommando(eerste), ...rest];
  return vlaggen.map((woord) => {
    const sectie = woord.startsWith('-') ? woord : subcommando(woord);
    return ['pad', 'hoofdstuk'].includes(sectie) ? woord : sectie;
  });
}

const args = nederlandseArgs(process.argv.slice(2), await woordtabel());

/** Drukt een hoofdstuk van het regelboek af (leesbudget/AC-4) en stopt. @param {string | undefined} n */
async function hoofdstuk(n) {
  const { hoofdstukTekst } = await import('./leespad.mjs');
  const boek = existsSync('docs/framework.md') ? readFileSync('docs/framework.md', 'utf8') : null;
  const tekst = boek === null || n === undefined ? null : hoofdstukTekst(boek, n);
  if (tekst === null) {
    console.error(
      `Onbekend hoofdstuk: ${n ?? '(geen)'}. Gebruik: node scripts/kit/feiten.mjs hoofdstuk <n>, met <n> een \`## <n>.\`-kop van docs/framework.md`,
    );
    process.exit(1);
  }
  await new Promise((klaar) => process.stdout.write(tekst, klaar));
  process.exit(0);
}

if (args[0] === 'hoofdstuk') await hoofdstuk(args[1]);

/** Het geparste app-bestand; ongeldige JSON gooit met de naam van het bestand. @param {string} pad @returns {unknown} */
function leesApp(pad) {
  try {
    return JSON.parse(readFileSync(pad, 'utf8'));
  } catch (fout) {
    throw new Error(`${pad}: ${fout instanceof Error ? fout.message : String(fout)}`, { cause: fout });
  }
}

/** Drukt het niveau van één pad uit de padtabel af (ADR 0079 punt 7, spec padtabel AC-13) en stopt. @param {string | undefined} rel */
async function padRegel(rel) {
  if (rel === undefined || rel === '') {
    console.error('Gebruik: node scripts/kit/feiten.mjs pad <pad>');
    process.exit(1);
  }
  const { APP_BESTAND, appGlobs, padNiveau, samengevoegd } = await import('../../rails/hooks/lib/padtabel.mjs');
  /** @type {ReturnType<typeof padNiveau>} */
  let niveau;
  /** @type {string[]} */
  let uitApp = [];
  let merge = '';
  try {
    /** @type {unknown} */
    const gates = JSON.parse(readFileSync('.claude/gates.json', 'utf8'));
    // Spec app-padtabel: het app-bestand uit de werkmap vult de padtabel aan; een app-bron heet `<glob> (app)`.
    /** @type {unknown} */
    const app = existsSync(APP_BESTAND) ? leesApp(APP_BESTAND) : null;
    uitApp = app === null ? [] : appGlobs(app, gates);
    const tabel = samengevoegd(gates, app);
    niveau = padNiveau(rel, tabel);
    // Spec agent-samenvoegen/AC-13: wie merget, met dezelfde functie als het mergescript.
    const { mergeDoor } = await import('./merge-door.mjs');
    merge = mergeDoor(rel, tabel);
  } catch (fout) {
    const tekst = fout instanceof Error ? fout.message : String(fout);
    console.error(tekst.startsWith(APP_BESTAND) ? tekst : `.claude/gates.json: ${tekst}`);
    process.exit(1);
  }
  /** @param {string[]} globs */
  const bronnen = (globs) => globs.map((glob) => (uitApp.includes(glob) ? `${glob} (app)` : glob)).join(', ');
  const regel = `${rel}: schrijven ${niveau.schrijven} (${bronnen(niveau.bronnen.schrijven)}), besluit ${niveau.besluit} (${bronnen(niveau.bronnen.besluit)}), merge ${merge}\n`;
  await new Promise((klaar) => process.stdout.write(regel, klaar));
  process.exit(0);
}

if (args[0] === 'pad') await padRegel(args[1]);

// `hoofdstuk` en `pad` hierboven laden geen dependencies en werken dus ook met een kapotte toolchain: het regelboek en de
// padtabel blijven leesbaar terwijl de agent het herstel uitzoekt. Ook de Node-versiecontrole vervalt voor hen; ze
// gebruiken alleen ingebouwde modules. De secties hieronder laden typescript (catalogus.mjs),
// dus zonder node_modules anders een stacktrace (docs/ENVIRONMENT.md).
// In de cloud noemt de melding de omgevingscache als oorzaak (spec cloud-toolchain-zelfherstel/AC-11).
const probleem = toolchainProbleemIn(fileURLToPath(new URL('../..', import.meta.url)), {
  cloud: process.env['CLAUDE_CODE_REMOTE'] === 'true',
});
if (probleem !== null) {
  console.error(probleem);
  process.exit(1);
}

const { specsTekst, toText } = await import('./feiten-tekst.mjs');
const { codeSecties, gereserveerdeAdrNummers, lezerSecties, plain, VOLGORDE, werkmap } =
  await import('./feiten-secties.mjs');

const alle = args.includes('--alle');
const uitLezer = (/** @type {import('./feiten-secties.mjs').Gereserveerd} */ gereserveerd) =>
  lezerSecties(werkmap, { alle, gereserveerd });

/** @type {Record<string, () => Promise<import('./feiten-secties.mjs').Result> | import('./feiten-secties.mjs').Result>} */
const sections = {
  ...codeSecties,
  adr: plain(async () => uitLezer(await gereserveerdeAdrNummers()).adr()),
  // `--json` geeft per spec { spec, status, stand, gebouwd, levend }; de tekst alleen naam en status (ADR 0104, AC-25).
  specs: () => {
    const json = uitLezer({}).specs();
    return { json, inhoud: specsTekst(json) };
  },
  fase: plain(() => uitLezer({}).fase()),
  // Spec agent-recepten: de receptenkaart voor de eigen runtime; `--alle` toont beide kolommen.
  recepten: async () => {
    const { KAART, receptenSectie } = await import('./recepten.mjs');
    return receptenSectie(werkmap.lees(KAART), { cloud: process.env['CLAUDE_CODE_REMOTE'] === 'true', alle });
  },
};

const wanted = args.filter((arg) => !arg.startsWith('--'));
const unknown = wanted.filter((name) => !(name in sections));
if (unknown.length > 0) {
  console.error(`Onbekende sectie: ${unknown.join(', ')}. Kies uit: ${VOLGORDE.join(', ')}`);
  process.exit(2);
}
const names = wanted.length > 0 ? wanted : VOLGORDE;
const results = await Promise.all(names.map(async (naam) => ({ naam, ...(await sections[naam]?.()) })));
const json = args.includes('--json');
if (json) {
  console.info(JSON.stringify(Object.fromEntries(results.map(({ naam, json }) => [naam, json])), null, 2));
} else {
  console.info(
    toText(results.map(({ naam, kop, inhoud }) => ({ naam, ...(kop === undefined ? {} : { kop }), inhoud }))),
  );
}
// Leerpunt #966: de dekking van `specs` leest alleen getrackte bestanden; meld wat daardoor niet meetelt. Op stderr:
// stdout blijft de feitenuitvoer zelf (JSON bij --json; `feitenBytes` in meting-stuurt/AC-4 meet die).
if (names.includes('specs')) {
  const { ongetracktMelding } = await import('./ac-dekking.mjs');
  const melding = ongetracktMelding('.');
  if (melding !== null) console.warn(`⚠ ${melding}`);
}
