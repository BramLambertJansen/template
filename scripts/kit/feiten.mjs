// Live facts (framework §8, ADR 0045): every role starts with these, not with what prose says.
// Usage: node scripts/kit/feiten.mjs [gates|adr|specs|migraties|routes|permissies|foutcodes|koppelingen|componenten|tokens|fase|recepten] [--alle] [--json]
//        node scripts/kit/feiten.mjs hoofdstuk <n>: the text before the first `## ` heading of docs/framework.md plus
//        chapter <n> (for 8 also 8a, 8b…; as `pnpm leespad` counts); unknown: error message and exit 1 (ADR 0065).
//        node scripts/kit/feiten.mjs pad <pad>: write level and decision from the path table, with the globs that give them
//        (ADR 0079), and who merges (`merge eigenaar` or `merge hoofdsessie`, spec agent-samenvoegen/AC-13).
// English sections, `path`, `chapter` and `--all` read as the Dutch ones (english-conversion-expand/AC-19, D2).
// Without a section everything; every role asks in step 1 of its agent file only for what it needs (.claude/agents/*.md).
// `specs`, `adr` and `fase` show a capped list with a count line by default; `--alle` shows everything (meting-stuurt/AC-5).
// The sections are in feiten-secties.mjs, rendering and filters in feiten-tekst.mjs; this file is only the CLI.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { toolchainProbleemIn } from './toolchain.mjs';

// The safeguards first (lesson #462): a fresh cloud session that fails on the toolchain also hears that hooks or sandbox
// are missing. Only in Claude Code (AC-1); outside it bewaking.mjs is not even loaded.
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
 * The word table (rails/hooks/lib/bilingual.mjs), loaded dynamically like padtabel.mjs below: a copy of only
 * scripts/kit/ without rails/ (the toolchain tests) must still reach the toolchain message. When the module is missing,
 * null, and only the Dutch words apply; every other error throws.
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
 * The arguments in their Dutch form (D2, english-conversion-expand/AC-19 and AC-35): `--all` reads as `--alle`, an
 * English section or `path`/`chapter` as the Dutch one, so keys and messages stay Dutch. The argument after `pad` or
 * `hoofdstuk` stays as it is; an unknown word too. `--alle` and `--all` together count as `--alle` given twice (D23); a
 * value flag under both names gives the message and exit 2.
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

/** Prints a chapter of the rulebook (leesbudget/AC-4) and stops. @param {string | undefined} n */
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

/** The parsed app file; invalid JSON throws with the name of the file. @param {string} pad @returns {unknown} */
function leesApp(pad) {
  try {
    return JSON.parse(readFileSync(pad, 'utf8'));
  } catch (fout) {
    throw new Error(`${pad}: ${fout instanceof Error ? fout.message : String(fout)}`, { cause: fout });
  }
}

/** Prints the level of one path from the path table (ADR 0079 point 7, spec padtabel AC-13) and stops. @param {string | undefined} rel */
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
    // Spec app-padtabel: the app file from the worktree adds to the path table; an app source is called `<glob> (app)`.
    /** @type {unknown} */
    const app = existsSync(APP_BESTAND) ? leesApp(APP_BESTAND) : null;
    uitApp = app === null ? [] : appGlobs(app, gates);
    const tabel = samengevoegd(gates, app);
    niveau = padNiveau(rel, tabel);
    // Spec agent-samenvoegen/AC-13: who merges, with the same function as the merge script.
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

// `hoofdstuk` and `pad` above load no dependencies and so also work with a broken toolchain: the rulebook and the path
// table stay readable while the agent works out the repair. The Node version check is skipped for them too; they use
// only built-in modules. The sections below load typescript (catalogus.mjs),
// so without node_modules a stack trace otherwise (docs/ENVIRONMENT.md).
// In the cloud the message names the environment cache as the cause (spec cloud-toolchain-zelfherstel/AC-11).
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
  // `--json` gives per spec { spec, status, stand, gebouwd, levend }; the text only name and status (ADR 0104, AC-25).
  specs: () => {
    const json = uitLezer({}).specs();
    return { json, inhoud: specsTekst(json) };
  },
  fase: plain(() => uitLezer({}).fase()),
  // Spec agent-recepten: the recipe card for the own runtime; `--alle` shows both columns.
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
// Lesson #966: the coverage of `specs` reads only tracked files; report what does not count because of that. On stderr:
// stdout stays the facts output itself (JSON with --json; `feitenBytes` in meting-stuurt/AC-4 measures it).
if (names.includes('specs')) {
  const { ongetracktMelding } = await import('./ac-dekking.mjs');
  const melding = ongetracktMelding('.');
  if (melding !== null) console.warn(`⚠ ${melding}`);
}
