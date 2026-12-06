// Rolhek (framework §8, ADR 0045): beslist per toolgebruik of het mag (allow), de eigenaar moet kiezen (ask) of het
// verboden is (deny). Puur: alles wat van de schijf of git komt, zit in `ctx`, zodat test/hooks/rolhek.test.ts elke regel
// met echte payloads kan bewijzen. De stdin/stdout-kant staat in rails/hooks/rolhek.mjs.
// Een nieuwe weigerregel krijgt een lid in de union en een basisrij in test/hooks/rolhek-aanvalscorpus.ts, zodat elke
// shellvorm uit het corpus ook tegen die regel draait (spec rolhek-aanvalscorpus).
import path from 'node:path';
import { gitSubcommand, globTekstRegex, heredocsBeide, ONZEKERE_TEKST, parseCommands, programName, splitCommand, tmpdirLetterlijk, tmpdirWoord, tokenize, tokensBeide, writeTargets, zetVariabele } from './shell.mjs';
import { GIT_VORMEN, gitLeesvorm, insideRepo, lezerPaden, pathspecBinnen } from './rolhek-lezers.mjs';
import { gebouwdRegel } from './ac-dekking.mjs';
import { canonical, conceptOf } from './bilingual.mjs';
import { A4_MELDING, archiefBron, beslisOvergang, documentInfo, documentKind, isArchief, isHerschrijving } from './document-state.mjs';
import { canRecordStatus } from './task-authority.mjs';
import { automaticRunner } from './runner-authority.mjs';
import { isCoreUiSource, testChangeRisk } from './functional-ui.mjs';
import { staleBranchStart } from './verse-main.mjs';
import { zelfladend } from './zelfladend.mjs';
import { afgeleid, globMatch, nederlandseGates, onderhoudVan, samengevoegd, templateVan } from './padtabel.mjs';

/**
 * @typedef {{ gates: string[], testpaden: string[], jsonGates: Record<string, string[]>, gegenereerd: string[],
 *   migraties: string[], schrijfrecht: Record<string, string[]>, mcpLezen: string[], voorReview?: string[] | undefined,
 *   altijdVragen?: string[] | undefined, kritiek?: string[] | undefined, zelfladend?: string[] | undefined, onderhoud?: { repository: string } | undefined,
 *   template?: { repository: string } | undefined }} Config
 * De lijsten komen uit `afgeleid` (rails/hooks/lib/padtabel.mjs, ADR 0079); alleen in de oude vorm kunnen ze ontbreken:
 * `voorReview` ontbreekt → elke gate telt als voorReview (faalt dicht). `altijdVragen` ontbreekt → in onderhoud blijft elk
 * voorReview-pad een gate (faalt dicht). `onderhoud`: de repository waarin de onderhoudsmodus geldt (ADR 0045 punt 8).
 * `template`: de repository van de template, ook in een app (spec template-repo); ontbreekt hij, dan geen leerpuntdoel.
 * @typedef {{ root: string, cwd: string, config: Config, read: (rel: string) => string | null,
 *   committed: (rel: string) => boolean | 'zonder-origin', bestaand?: (rel: string) => boolean | 'zonder-origin',
 *   isDir: (rel: string) => boolean, branch: string,
 *   authority?: import('./task-authority.mjs').Authority | null, runnerTrusted?: boolean | (() => boolean),
 *   mergeTrusted?: boolean | (() => boolean), kitTrusted?: boolean | (() => boolean),
 *   ankerVerouderd?: boolean | ((modus: 'merge' | 'kit') => boolean),
 *   onbekendeRol?: boolean, onderhoud?: boolean, files?: (rel: string) => string[],
 *   gevolgd?: (paden: readonly string[]) => Set<string>, werkmappen?: () => string[], netwerkvormen?: readonly string[],
 *   lokaleNetwerkvormen?: readonly string[] | undefined }} Ctx
 * `netwerkvormen`: de patronen uit `sandbox.excludedCommands` (`git push origin HEAD`, `git commit *`) uit de vertrouwde basis
 * (spec cloud-netwerkvorm); ontbreekt hij, dan raakt de regel netwerkvorm niets.
 * `lokaleNetwerkvormen`: dezelfde lijst uit de settings in `CLAUDE_PROJECT_DIR` (spec rolhek-leerpunten/AC-6); alleen voor de
 * meldingstekst bij een weigering, nooit voor de uitslag. Ontbreekt hij, dan geen tekst.
 * `files`: bestanden (getrackt en niet-genegeerd) onder een map, repo-relatief; `''` is de hele repo.
 * `gevolgd`: de doorgegeven paden (zoals getypt, tegen `cwd`) die git volgt als gewoon bestand, ook na `realpath` (spec
 * rolhek-lezen/AC-11); ontbreekt hij of gooit hij, dan telt geen pad. `werkmappen`: de roots uit `git worktree list
 * --porcelain` (AC-15); ontbreekt hij of gooit hij, dan telt alleen `root`. Beide roept het rolhek hooguit één keer per beslissing aan.
 * `onderhoud`: de onderhoudsmodus is actief (vertrouwde configuratie en origin is die repository, ADR 0045 punt 8–9).
 * `onbekendeRol`: een subagent zonder bekende rol; telt als reviewer (alleen lezen).
 * `committed`: staat in de tip van het anker of van origin/main, los van HEAD (leerpunt #927); 'zonder-origin' = beide
 * onleesbaar en het bestand staat op schijf of in HEAD (faalt dicht).
 * `bestaand`: staat in de tip van het anker of van origin/main, los van HEAD (leerpunt #887): alleen dan is een testbestand
 * een bestaande test; 'zonder-origin' = beide onleesbaar. Ontbreekt hij, dan telt elk testbestand op schijf als bestaand.
 * @typedef {{ deny: string[], ask: string[], context: string[], allow?: boolean }} Decision
 * @typedef {{ kind: 'write' | 'delete', after: string | null }} Change
 * @typedef {import('./shell.mjs').Command} Command
 */

const SUBAGENT_ROLES = new Set(['architect', 'developer', 'tester', 'reviewer', 'docs']);

/**
 * Leest .claude/gates.json; een ontbrekende of verkeerde sleutel is een fout (de hook faalt dan dicht). `appText` is de tekst van
 * het app-bestand `.claude/gates.app.json` of null (spec app-padtabel); de padtabel wordt dan eerst samengevoegd. Ongeldige JSON
 * of een app-bestand zonder object-`paden` gooit. Engelse sleutels en waarden tellen als de Nederlandse; beide namen van één
 * sleutel gooit (spec english-conversion-expand, deel F).
 * @param {string} text
 * @param {string | null} [appText]
 * @returns {Config}
 */
export function loadConfig(text, appText = null) {
  /** @type {unknown} */
  const raw = samengevoegd(nederlandseGates(JSON.parse(text)), appText === null ? null : JSON.parse(appText));
  const value = (/** @type {string} */ key) =>
    typeof raw === 'object' && raw !== null ? Object.entries(raw).find(([name]) => name === key)?.[1] : undefined;
  const list = (/** @type {string} */ key) => {
    const found = value(key);
    if (!Array.isArray(found) || !found.every((item) => typeof item === 'string'))
      throw new Error(`.claude/gates.json: ${key} is geen lijst`);
    return found.map(String);
  };
  const optionalList = (/** @type {string} */ key) => (value(key) === undefined ? undefined : list(key));
  const record = (/** @type {string} */ key) => {
    const found = value(key);
    if (typeof found !== 'object' || found === null || Array.isArray(found))
      throw new Error(`.claude/gates.json: ${key} is geen object`);
    return Object.fromEntries(Object.entries(found).map(([name, items]) => [name, Array.isArray(items) ? items.map(String) : []]));
  };
  // Spec padtabel (ADR 0079): gates, voorReview, altijdVragen en kritiek komen uit de padtabel (of de oude vorm); beide vormen gooit.
  const lijsten = afgeleid(raw);
  return {
    gates: lijsten.gates,
    testpaden: list('testpaden'),
    gegenereerd: list('gegenereerd'),
    migraties: list('migraties'),
    mcpLezen: list('mcpLezen'),
    jsonGates: record('jsonGates'),
    schrijfrecht: record('schrijfrecht'),
    voorReview: lijsten.voorReview,
    altijdVragen: lijsten.altijdVragen,
    kritiek: lijsten.kritiek,
    zelfladend: optionalList('zelfladend'),
    onderhoud: onderhoudVan(value('onderhoud')),
    template: templateVan(value('template')),
  };
}

// De parsers van `onderhoud` en `template` wonen in padtabel.mjs (zonder imports), zodat app:init en check-core ze in een
// kopie zonder de rest van het rolhek laden; ze blijven hier geëxporteerd (spec template-repo: één parser).
export { onderhoudVan, templateUitGates, templateVan } from './padtabel.mjs';

/**
 * @param {unknown} payload
 * @param {Ctx} ctx
 * @returns {Decision}
 */
export function decide(payload, ctx) {
  /** @type {Decision} */
  const decision = { deny: [], ask: [], context: [] };
  const tool = field(payload, 'tool_name');
  const input = objectField(payload, 'tool_input');
  const role = roleOf(field(payload, 'agent_type'));
  // Een onbekende subagent leest geen statusbesluit uit main.
  const namedRole = field(payload, 'agent_type');
  const context = ['', 'developer', 'architect'].includes(namedRole)
    ? ctx
    : { ...ctx, authority: null, onbekendeRol: !SUBAGENT_ROLES.has(namedRole) };
  if (tool.startsWith('mcp__')) {
    // Spec cloud-netwerkvorm (Ontwerp punt 3): een MCP-bestandsschrijftool slaat lefthook over, ook als hij in mcpLezen staat.
    if (MCP_SCHRIJVEN.test(tool)) gate(decision, role, MCP_SCHRIJVEN_REDEN);
    decideMcp({ tool, role }, context, decision);
  } else if (tool === 'Bash') {
    const command = field(input, 'command');
    decideBash({ command, role, feiten: leesFeiten(command, context) }, context, decision);
    // Vóór de automatische runner-allow en decidePrMerge: een deny van de netwerkvorm wint (spec cloud-netwerkvorm, punt 2).
    decideNetwerkvorm(command, ctx, decision);
    if (RUNNER_VLAGGEN.some((vlag) => command.includes(vlag))) decision.deny.push('De agent omzeilt de hostcontrole van de runner nooit; gebruik voor gewijzigd railwerk de CI-runner');
    if (ctx.cwd === ctx.root && automaticRunner(command) && decision.ask.length + decision.deny.length === 0 && runnerIsTrusted(ctx))
      decision.allow = true;
    decidePrMerge({ command, role }, ctx, decision);
    overnameRoute({ command, role }, decision);
  }
  else if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    decideEdit({ tool, input, role }, context, decision);
    if (decision.context.some((reason) => reason.startsWith('Status uit main:')) && decision.ask.length + decision.deny.length === 0)
      decision.allow = true;
  }
  return decision;
}

// Spec rolhek-leerpunten/AC-9 (#960): de route voor de developer na een weigering van deze git-subcommando's.
const OVERNAME_SUBS = new Set(['cherry-pick', 'apply', 'format-patch', 'merge']);
const OVERNAME_ROUTE =
  'overnemen uit een commit kan met git checkout <sha> -- <paden> (expliciete paden), anders doet de hoofdsessie het (spec rolhek-leerpunten/AC-9)';

/**
 * Alleen extra tekst, nooit een andere uitslag: bij een weigering voor de developer van een commando met een git-segment
 * `cherry-pick`, `apply`, `format-patch` of `merge` (ook in een substitutie) komt de route één keer achter de laatste weigering.
 * @param {{ command: string, role: string }} target @param {Decision} decision
 */
function overnameRoute({ command, role }, decision) {
  const laatste = decision.deny.length - 1;
  if (role !== 'developer' || laatste < 0) return;
  const raakt = netwerkSegmenten(command).map(netwerkKern).some(({ programma, sub }) => programma === 'git' && OVERNAME_SUBS.has(sub));
  if (raakt) decision.deny[laatste] = `${decision.deny[laatste] ?? ''}; ${OVERNAME_ROUTE}`;
}

/**
 * Alleen `true` telt als vertrouwd (fail-closed); een functie wordt pas hier uitgevoerd (de aanroeper memoïseert).
 * @param {{ runnerTrusted?: boolean | (() => boolean) }} ctx
 */
function runnerIsTrusted(ctx) {
  const value = typeof ctx.runnerTrusted === 'function' ? ctx.runnerTrusted() : ctx.runnerTrusted;
  return value === true;
}

/**
 * De scripts die de hoofdsessie alleen als precies `pnpm <script> <nr>` draait, met het anker als vertrouwde basis:
 * `pnpm pr:merge` (ADR 0069 punt 4) en `pnpm pr:resolve` (ADR 0098). Per script de exacte vorm en, als vangnet op de tekst
 * zonder `\`, `'` en `"` (zoals bij gh), elke andere manier om het te starten: het scriptwoord overal, en de bestandsnaam naast
 * elk programma dat geen bekend leesprogramma is (`/usr/bin/node …`, `sh -c "…"`, `env node …`). Vals positief (`grep
 * pr:merge package.json`) is bewust geaccepteerd; lezen kan met de leestools.
 * @typedef {{ exact: RegExp, script: RegExp, bestand: RegExp, doelen: string[], subagent: string, vorm: string, basis: string,
 *   vertrouwd: 'merge' | 'kit' }} KitScript
 * @type {KitScript[]}
 */
const KIT_SCRIPTS = [
  kitScript({ naam: 'merge', bron: 'ADR 0069', subagent: 'Mergen via pnpm pr:merge doet alleen de hoofdsessie (ADR 0069)', vorm: 'Het mergescript draait alleen als precies `pnpm pr:merge <nummer>` (ADR 0069)' }),
  kitScript({ naam: 'resolve', bron: 'ADR 0098', subagent: 'Gesprekken sluiten via pnpm pr:resolve doet alleen de hoofdsessie (ADR 0098)', vorm: 'Het sluitscript draait alleen als precies `pnpm pr:resolve <nummer>` (ADR 0098)' }),
  // ADR 0102: alleen lezen, dus de ankertoets zonder de modus; de bestandsnaam alleen als hele naam (`pr-login` raakt niet).
  kitScript({ naam: 'log', bron: 'ADR 0102', subagent: 'De CI-log via pnpm pr:log leest alleen de hoofdsessie (ADR 0102)', vorm: 'Het logscript draait alleen als precies `pnpm pr:log <nummer>` (ADR 0102)', vertrouwd: 'kit' }),
];

/**
 * @param {{ naam: string, bron: string, subagent: string, vorm: string, vertrouwd?: 'merge' | 'kit' }} script
 * @returns {KitScript}
 */
function kitScript({ naam, bron, subagent, vorm, vertrouwd = 'merge' }) {
  const bestand = `pr-${naam}.mjs`;
  const modus = vertrouwd === 'merge' ? 'met modus "niet-kritiek" in het anker en ' : 'met ';
  return {
    exact: new RegExp(`^pnpm pr:${naam} [1-9]\\d*$`),
    script: new RegExp(`(?:^|[^\\w.-])pr:${naam}(?=$|[^\\w.-])`),
    bestand: new RegExp(vertrouwd === 'merge' ? `pr-${naam}` : `pr-${naam}(?![\\w-])`),
    doelen: [bestand, `pr:${naam}`, `scripts/kit/${bestand}`, `./scripts/kit/${bestand}`],
    subagent,
    vorm,
    basis: `pnpm pr:${naam} alleen vanuit de repo-root, ${modus}scripts, rails en hostbestanden (package.json, .npmrc, …) gelijk aan het anker (${bron})`,
    vertrouwd,
  };
}
// Alleen programma's die niets starten; `rg --pre`, `less` (LESSOPEN) en een git-alias kunnen dat wel.
const PR_MERGE_LEZERS = new Set(['cat', 'head', 'tail', 'grep', 'wc', 'ls', 'diff', 'stat']);
// `ls-files` en `grep` lezen ook alleen (spec rolhek-lezen/AC-8: `git ls-files -- 'docs/**'`); `git grep -O` is voor elke rol dicht (AC-2).
const PR_MERGE_GIT = new Set(['log', 'show', 'diff', 'blame', 'ls-files', 'grep']);

/**
 * Een segment dat alleen leest, voor elke rol (spec rolhek-lezen/AC-17): een leesprogramma, `sed` in de vorm uit AC-11, of
 * `git log|show|diff|blame|ls-files|grep` en `git worktree|branch|tag|ls-tree|cat-file|rev-parse` in de vorm uit AC-13 en
 * AC-14 (dezelfde toets als voor de reviewer), zonder `-c`, pad-wrapper of variabele vóór het commando. Het pad telt hier niet.
 * @param {Command} segment
 */
function leestAlleen(segment) {
  const { assignments, argv, pathWrappers } = splitCommand(segment.words);
  const [woord = '', ...args] = argv;
  if (assignments.length + pathWrappers.length > 0) return false;
  const programma = programName(woord);
  // Een lezer telt alleen als kaal woord of onder /usr/bin/ of /bin/; `./sed` of `./git` is een ander programma (AC-17).
  if (![programma, `/usr/bin/${programma}`, `/bin/${programma}`].includes(woord)) return false;
  if (programma === 'sed') return lezerPaden('sed', alsWoorden(args, segment)) !== null;
  if (programma !== 'git') return PR_MERGE_LEZERS.has(programma);
  const { subcommand, rest, config } = gitSubcommand(args);
  if (config.length > 0) return false;
  return PR_MERGE_GIT.has(subcommand) || (GIT_VORMEN.has(subcommand) && gitLeesvorm(subcommand, alsWoorden(rest, segment)));
}

// AC-17: git-subcommando's die de naam van een kitscript alleen als pad, patroon of berichttekst krijgen.
const GIT_TEKST = new Set(['add', 'commit', 'rm', 'mv', 'restore', 'switch', 'branch', 'tag']);

/**
 * Een uitvoerredirect (elk doel in `Command.redirects` behalve precies `/dev/null`) of een optie die een bestand schrijft
 * (`--output`, ook als afkorting, zoals `gitWriteOptions`); een kopie van een descriptor (`2>&1`) telt niet (AC-17).
 * @param {Command} segment
 */
function uitvoerRedirect({ words, redirects }) {
  return redirects.some((doel) => doel !== '/dev/null') || words.some((woord) => abbreviates(woord, '--output', 3));
}

/**
 * Het segment start niets (AC-17): geen uitvoerredirect, en een lezer uit `leestAlleen` of `git add|commit|rm|mv|restore|
 * switch|branch|tag` zonder `-c`, pad-wrapper of variabele vóór het commando.
 * @param {Command} segment
 */
function startNiets(segment) {
  if (uitvoerRedirect(segment)) return false;
  if (leestAlleen(segment)) return true;
  const { assignments, argv, pathWrappers } = splitCommand(segment.words);
  const [woord = '', ...args] = argv;
  if (assignments.length + pathWrappers.length > 0 || woord !== 'git') return false;
  const { subcommand, config } = gitSubcommand(args);
  return config.length === 0 && GIT_TEKST.has(subcommand);
}

// AC-17: met een substitutie of een heredoc (`<<`) telt elke vermelding van de naam (de regel van voor AC-17). `eval`, `source`
// en elk ander programma buiten `startNiets` vallen onder de regel voor het hele commando.
const KIT_ONZEKER = /\$\(|`|<\(|>\(|<</;

// Een groep of compound: de operator na `)`, `}` of `done` (`|`, `&`, een redirect) hangt niet aan een segment, dus dan telt
// elke vermelding van de naam, zoals vóór AC-17.
const COMPOUND_BEGIN = new Set(['{', '}', 'do', 'done', 'fi', 'esac', 'then', 'else']);

/** Heeft het commando een groep (`(`, `)`) of een compound (`{ …; }`, `for`/`if`/`case`)? @param {string} command @param {readonly Command[]} segmenten */
function heeftGroep(command, segmenten) {
  if (tokensBeide(command).some(({ kind, value }) => kind === 'op' && (value === '(' || value === ')'))) return true;
  return segmenten.some(({ words }) => COMPOUND_BEGIN.has(words[0] ?? ''));
}

/**
 * Een glob-woord (`pr-mer*.mjs`, `scripts/kit/pr-*`) dat een van de `doelen` (het script of zijn scriptwoord) kan raken.
 * @param {string} woord @param {readonly string[]} doelen
 */
function globRaakt(woord, doelen) {
  // Een glob met `/` aan het einde (`.claude/worktrees/*/`) breidt alleen uit tot mappen: nooit het script of zijn scriptwoord.
  if (!/[*?[]/.test(woord) || woord.endsWith('/')) return false;
  try {
    return doelen.some((doel) => path.matchesGlob(doel, woord) || path.matchesGlob(path.basename(doel), path.basename(woord)));
  } catch {
    // `path.matchesGlob` gooit op sommige patronen (`\ [[:alpha:]]h`); geen interne fout, maar dicht.
    return true;
  }
}

/**
 * Start het commando het script op een andere manier dan de exacte vorm (spec rolhek-lezen/AC-17)? AC-17 toetst het hele
 * commando: een vermelding van de naam (scriptwoord, bestandsnaam of een glob die er een raakt, ook in een redirectdoel) telt
 * niet alleen als élk segment `startNiets` is, er geen groep of compound is, er geen substitutie of heredoc in staat en geen
 * segment met de naam een geëxpandeerd woord heeft. Zo kan geen ander segment shelltoestand zetten (`exec >f`, `hash -p`,
 * `PATH=…`, `alias`) die een lezer verandert. Een segment zonder programma, met alleen toewijzingen, is geen `startNiets`.
 * @param {string} command @param {KitScript} script
 */
function startKitScript(command, script) {
  const tekst = command.replace(/[\\'"]/g, '');
  const segmenten = parseCommands(command);
  const raakt = (/** @type {string} */ woord) => script.script.test(woord) || script.bestand.test(woord) || globRaakt(woord, script.doelen);
  const noemt = (/** @type {Command} */ { words, redirects, inputs = [] }) => [...words, ...redirects, ...inputs].some(raakt);
  if (!script.script.test(tekst) && !script.bestand.test(tekst) && !segmenten.some(noemt)) return false;
  if (KIT_ONZEKER.test(command) || heeftGroep(command, segmenten)) return true;
  return !segmenten.every(startNiets) || segmenten.some((segment) => noemt(segment) && (segment.expanded ?? []).length > 0);
}

/**
 * `pnpm pr:merge <nr>` (ADR 0069 punt 4, spec agent-samenvoegen AC-9) en `pnpm pr:resolve <nr>` (ADR 0098, spec
 * botgesprekken-sluiten AC-7 en AC-8): alleen de hoofdsessie, alleen precies die vorm, en zonder prompt alleen als modus en
 * `MERGE_FILES` uit het anker kloppen; anders een weigering met de reden.
 * @param {{ command: string, role: string }} bash @param {Ctx} ctx @param {Decision} decision
 */
function decidePrMerge({ command, role }, ctx, decision) {
  for (const script of KIT_SCRIPTS) decideKitScript({ command, role }, { ctx, script }, decision);
}

/**
 * @param {{ command: string, role: string }} bash @param {{ ctx: Ctx, script: KitScript }} doel @param {Decision} decision
 */
function decideKitScript({ command, role }, { ctx, script }, decision) {
  const tekst = command.trim().replace(/ +/g, ' ');
  const exact = script.exact.test(tekst);
  if (!exact && !startKitScript(command, script)) return;
  const route = alsBestandsnaam(command, script) ? `. ${KIT_ROUTE}` : '';
  if (role !== 'hoofdsessie') decision.deny.push(`${script.subagent}${route}`);
  else if (!exact) decision.deny.push(`${script.vorm}${route}`);
  else if (decision.deny.length + decision.ask.length > 0) return;
  else if (ctx.cwd === ctx.root && (script.vertrouwd === 'kit' ? kitIsTrusted(ctx) : mergeIsTrusted(ctx))) decision.allow = true;
  else {
    const achter = ctx.cwd === ctx.root && ankerLooptAchter(ctx, script.vertrouwd);
    decision.deny.push(achter ? `${script.basis}. ${ANKER_ACHTER}` : script.basis);
  }
}

// Spec rolhek-weigerroute (Ontwerp punt 3): alleen de tekst groeit, de regel van rolhek-lezen/AC-17 blijft.
const KIT_ROUTE = 'Noemt het commando de bestandsnaam als pad (een test, lint of formattering), dan telt dat als starten (spec ' +
  'rolhek-lezen/AC-17). Route: test of lint de map (pnpm exec vitest run test/scripts, pnpm exec eslint scripts/kit), of ' +
  'lees met de Read-, Grep- of Glob-tool (spec rolhek-weigerroute/AC-3)';
const TEST_LINT_PROGRAMMAS = new Set(['vitest', 'eslint', 'prettier', 'tsc']);

/**
 * Noemt het commando het script alleen als bestandsnaam (ook via een glob) en niet als scriptwoord, met een test-, lint- of
 * formatteertool als programma (kaal of na `pnpm exec`)? Dan krijgt de weigering de maproute (spec rolhek-weigerroute/AC-3).
 * @param {string} command @param {KitScript} script
 */
function alsBestandsnaam(command, script) {
  if (script.script.test(command.replace(/[\\'"]/g, ''))) return false;
  const bestanden = script.doelen.filter((doel) => !script.script.test(doel));
  const raakt = (/** @type {string} */ woord) => script.bestand.test(woord) || globRaakt(woord, bestanden);
  const segmenten = parseCommands(command);
  const noemt = segmenten.some(({ words, redirects, inputs = [] }) => [...words, ...redirects, ...inputs].some(raakt));
  return noemt && segmenten.some(({ words }) => {
    const [eerste = '', tweede = '', derde = ''] = words;
    return TEST_LINT_PROGRAMMAS.has(eerste === 'pnpm' && tweede === 'exec' ? derde : eerste);
  });
}

// Leerpunt #888: alleen een uitleg bij de weigering, geen uitzondering.
const ANKER_ACHTER = 'Hier wijkt alleen het anker af: het anker loopt achter op origin/main, want main kreeg na de ' +
  'sessiestart een merge die scripts of rails wijzigt. Een nieuwe sessie, /clear of /compact zet het anker opnieuw; ' +
  'anders doet de eigenaar het zelf';

/**
 * Alleen `true` telt.
 * @param {{ ankerVerouderd?: boolean | ((modus: 'merge' | 'kit') => boolean) }} ctx @param {'merge' | 'kit'} modus
 */
function ankerLooptAchter(ctx, modus) {
  const value = typeof ctx.ankerVerouderd === 'function' ? ctx.ankerVerouderd(modus) : ctx.ankerVerouderd;
  return value === true;
}

/** @param {{ mergeTrusted?: boolean | (() => boolean) }} ctx */
function mergeIsTrusted(ctx) {
  const value = typeof ctx.mergeTrusted === 'function' ? ctx.mergeTrusted() : ctx.mergeTrusted;
  return value === true;
}

/** Alleen `true` telt (fail-closed), zoals `mergeIsTrusted` (ADR 0102). @param {{ kitTrusted?: boolean | (() => boolean) }} ctx */
function kitIsTrusted(ctx) {
  const value = typeof ctx.kitTrusted === 'function' ? ctx.kitTrusted() : ctx.kitTrusted;
  return value === true;
}

/**
 * Hoofdsessie zonder agent_type; een onbekende subagent krijgt de strengste rol, de reviewer (R-ROLE-02): alleen lezen.
 * Schrijfwerk gaat via een benoemde rol uit .claude/agents.
 * @param {string} agentType
 */
export function roleOf(agentType) {
  if (agentType === '') return 'hoofdsessie';
  return SUBAGENT_ROLES.has(agentType) ? agentType : 'reviewer';
}

/**
 * @param {unknown} value
 * @param {string} key
 */
function field(value, key) {
  if (typeof value !== 'object' || value === null || !(key in value)) return '';
  const found = Object.entries(value).find(([name]) => name === key)?.[1];
  return typeof found === 'string' ? found : '';
}

/**
 * @param {unknown} value
 * @param {string} key
 * @returns {unknown}
 */
function objectField(value, key) {
  if (typeof value !== 'object' || value === null) return {};
  return Object.entries(value).find(([name]) => name === key)?.[1] ?? {};
}

/**
 * Een gate die de eigenaar mag doorlaten: voor de hoofdsessie `ask`, voor een subagent `deny`.
 * @param {Decision} decision
 * @param {string} role
 * @param {string} reason
 */
function gate(decision, role, reason) {
  if (role === 'hoofdsessie') decision.ask.push(reason);
  else decision.deny.push(reason);
}

/**
 * MCP-tools (WS-06): alleen exacte namen uit mcpLezen mogen door; anders vraagt de hoofdsessie de eigenaar en weigert een
 * subagent (ook een onbekende), want een connector kan buiten de repo schrijven (framework §10).
 * @param {{ tool: string, role: string }} call
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function decideMcp({ tool, role }, ctx, decision) {
  if (ctx.config.mcpLezen.includes(tool)) return;
  gate(decision, role, `${tool} staat niet in mcpLezen (.claude/gates.json): MCP alleen read-only (AGENTS.md)`);
}

// ---------- bestanden ----------

/**
 * @param {{ tool: string, input: unknown, role: string }} call
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function decideEdit({ tool, input, role }, ctx, decision) {
  const file = field(input, 'file_path') || field(input, 'notebook_path');
  if (inGitMap(file)) {
    decision.deny.push(gitMapMelding(file));
    return;
  }
  ctx = scopedContext(ctx, file);
  const rel = relative(ctx, file);
  if (rel === null) return;
  const before = ctx.read(rel);
  const after = tool === 'NotebookEdit' ? null : simulate(tool, input, before);
  decideFile({ rel, change: { kind: 'write', after }, role }, ctx, decision);
}

/** Een weggewerkte parentcomponent kan via een symlink naar een ander fysiek bestand wijzen.
 * @param {Ctx} ctx @param {string} file */
function scopedContext(ctx, file) {
  const parent = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
  return parent.test(file) || parent.test(ctx.cwd) ? { ...ctx, authority: null } : ctx;
}

/**
 * De inhoud na Edit/MultiEdit/Write; null als hij niet te bepalen is.
 * @param {string} tool
 * @param {unknown} input
 * @param {string | null} before
 * @returns {string | null}
 */
export function simulate(tool, input, before) {
  if (tool === 'Write') return field(input, 'content');
  if (before === null) return null;
  const edits = tool === 'MultiEdit' ? objectField(input, 'edits') : [input];
  if (!Array.isArray(edits)) return null;
  return edits.reduce((text, edit) => {
    const from = field(edit, 'old_string');
    const to = field(edit, 'new_string');
    const all = typeof edit === 'object' && edit !== null && 'replace_all' in edit && edit.replace_all === true;
    return all ? text.split(from).join(to) : text.replace(from, () => to);
  }, before);
}

/**
 * Pad relatief aan de repo (posix), of null als het erbuiten ligt.
 * @param {Ctx} ctx
 * @param {string} file
 */
export function relative(ctx, file) {
  if (file === '') return null;
  const rel = path.relative(ctx.root, path.resolve(ctx.cwd, file)).split(path.sep).join('/');
  return rel === '' || rel.startsWith('..') || path.isAbsolute(rel) ? null : rel;
}

/**
 * @param {{ rel: string, change: Change, role: string }} target
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function decideFile({ rel, change, role }, ctx, decision) {
  const { config } = ctx;
  const matches = (/** @type {readonly string[]} */ globs) => globs.some((glob) => globMatch(glob, rel));
  if (matches(config.gegenereerd)) {
    decision.deny.push(`${rel} is gegenereerd: draai het script dat hem maakt (pnpm db:generate, de router-plugin)`);
    return;
  }
  const committed = matches(config.migraties) ? ctx.committed(rel) : false;
  if (committed !== false) {
    const hint = committed === 'zonder-origin' ? ' (origin/main en het anker onleesbaar, daarom telt elke bestaande migratie als gecommit: draai git fetch origin)' : '';
    decision.deny.push(`${rel} is een gecommitte migratie: wijzig hem nooit, maak een nieuwe (AGENTS.md)${hint}`);
    return;
  }
  // A4 en de overgang vergelijken met main (de vertrouwde basis); alleen zonder authority is de werkmap de terugval. Alleen
  // een ADR of spec heeft een basis nodig: een ander pad (ook een geheim) wordt niet gelezen.
  const docPad = documentKind(rel) !== null || inSpecMap(rel);
  const basis = !docPad ? null : ctx.authority == null ? ctx.read(rel) : ctx.authority.trusted(rel);
  const overgang = change.after === null || documentKind(rel) === null ? null : beslisOvergang(rel, basis, change.after);
  const beslisrol = ['hoofdsessie', 'architect'].includes(role);
  // A4 (ADR 0046 punt 2): alleen architect en hoofdsessie herschrijven een geaccepteerd ADR of verwijderen een ADR met een
  // eigenaarstatus. De herzieningsregel en (in een app) de besluit-PR toetst geen check: de goedkeuring van de eigenaar
  // op de PR is het besluit (ADR 0046 punt 2, R-CI-05).
  // Een gearchiveerd ADR wijzigt en verdwijnt voor geen enkele rol, ook niet in een besluit-PR (framework §10).
  const a4Toegestaan = beslisrol && !isArchief(rel) &&
    (isHerschrijving(rel, basis, change.after) || adrMetEigenaarstatusWeg(rel, basis, change));
  const archiefWeg = isArchief(rel) && change.kind === 'delete';
  if (!a4Toegestaan && (['a4', 'herzien'].includes(overgang?.uitslag ?? '') || archiefWeg || adrMetEigenaarstatusWeg(rel, basis, change))) {
    decision.deny.push(`${rel}: ${A4_MELDING}`);
    return;
  }
  // ADR 0104: gebouwd volgt uit de AC-dekking op main; een gebouwd-regel die niet letterlijk in de basis staat, weigert het
  // rolhek elke rol, vóór elk besluit en vóór "status uit main" (gebouwd-zonder-nummer/AC-20).
  if (nieuweGebouwdRegel(rel, change, basis)) {
    decision.deny.push(`${rel}: status: gebouwd schrijft niemand meer; gebouwd volgt uit de AC-dekking op main (ADR 0104)`);
    return;
  }
  // ADR 0046 punt 6: architect en hoofdsessie schrijven de eigenaarstatus in het voorstel; de merge van de eigenaar beslist.
  const eigenaarstatus = beslisrol && (a4Toegestaan || ['besluit', 'vrij'].includes(overgang?.uitslag ?? ''));
  if (!eigenaarstatus && statusZonderBesluit({ rel, change, role, overgang, basis }, ctx, decision)) return;
  if (role === 'developer' && developerSpec(rel, change, basis)) {
    decision.deny.push(`${rel}: de developer schrijft geen spec; dat doet de architect (R-WORK-07, ADR 0068 punt 4)`);
    return;
  }
  // Leerpunt #887: bestaand is wat op de tip van origin/main of het anker staat; een nieuw testbestand op de branch niet.
  // 'zonder-origin' (beide onleesbaar) en een ctx zonder `bestaand` tellen als bestaand: faalt dicht.
  if (matches(config.testpaden) && ctx.read(rel) !== null && (ctx.bestaand?.(rel) ?? true) !== false) {
    existingTest({ rel, change, role }, ctx, decision);
  }
  decideByRole({ rel, change, role }, ctx, decision);
}

/**
 * Een statusregel die met `status: gebouwd` begint en niet letterlijk zo in de basis staat, ook in een nieuw bestand (ADR 0104).
 * @param {string} rel @param {Change} change @param {string | null} basis
 */
function nieuweGebouwdRegel(rel, change, basis) {
  if (!inSpecMap(rel) || change.after === null) return false;
  const regel = gebouwdRegel(change.after);
  return regel !== null && regel !== gebouwdRegel(basis ?? '');
}

/** De specmap van de app of van de template (ADR 0089 punt 1): beide krijgen dezelfde behandeling. @param {string} rel */
function inSpecMap(rel) {
  return rel.startsWith('docs/specs/') || rel.startsWith('docs/template/specs/');
}

/**
 * ADR 0068 punt 4: de developer maakt, wijzigt, verwijdert of hernoemt geen spec; alleen terugzetten naar de tekst van de
 * basis mag. Een status terug naar `voorstel` blijft bij architect en hoofdsessie (R-WORK-08).
 * @param {string} rel @param {Change} change @param {string | null} basis @returns {boolean} true als het geweigerd wordt
 */
function developerSpec(rel, change, basis) {
  if (!inSpecMap(rel)) return false;
  return change.after === null || change.after !== basis;
}

/**
 * Een ADR dat met een eigenaarstatus (niet `voorgesteld`) in de basis staat, wordt verwijderd.
 * @param {string} rel @param {string | null} basis @param {Change} change
 */
function adrMetEigenaarstatusWeg(rel, basis, change) {
  if (change.kind !== 'delete' || documentKind(rel) !== 'adr' || basis === null) return false;
  const status = documentInfo(rel, basis)?.status;
  return status !== undefined && status !== 'voorgesteld';
}

/**
 * Voor een rol die geen eigenaarstatus schrijft: alleen wat main al heeft, en `goedgekeurd` nooit zelf (ADR 0046 punt 6, ADR 0063).
 * Een spec-overgang die `beslisOvergang` weigert, mag voor geen enkele rol; de melding noemt de overgang (spec rolhek-lezen/AC-19).
 * @param {{ rel: string, change: Change, role: string, overgang: { uitslag: string } | null, basis: string | null }} target
 * @param {Ctx} ctx @param {Decision} decision
 * @returns {boolean} true als de beslissing vaststaat
 */
function statusZonderBesluit({ rel, change, role, overgang, basis }, ctx, decision) {
  if (recordedStatus({ rel, change, role }, ctx, decision)) return true;
  const nextDocument = documentInfo(rel, change.after ?? '');
  const geweigerd = overgang?.uitslag === 'geweigerd' ? geweigerdeSpecOvergang(rel, basis, nextDocument) : null;
  if (geweigerd !== null) {
    decision.deny.push(geweigerd);
    return true;
  }
  if (ctx.authority != null && nextDocument !== null && !['voorstel', 'voorgesteld'].includes(nextDocument.status) &&
    !canRecordStatus({ file: rel, text: change.after ?? '' }, ctx.authority)) {
    decision.deny.push(`${rel}: een eigenaarstatus of de inhoud van een goedgekeurde spec schrijven alleen architect en hoofdsessie (ADR 0046 punt 6)`);
    return true;
  }
  if (!['hoofdsessie', 'architect'].includes(role) && approvesSpec(rel, change, ctx)) {
    decision.deny.push(`${rel}: status goedgekeurd schrijven alleen architect en hoofdsessie (ADR 0046 punt 6)`);
    return true;
  }
  return false;
}

/**
 * De melding bij een geweigerde spec-overgang (AC-19), of null voor een ADR of een onleesbare kop.
 * @param {string} rel @param {string | null} basis @param {{ status: string } | null} nieuw
 */
function geweigerdeSpecOvergang(rel, basis, nieuw) {
  const oud = basis === null ? null : documentInfo(rel, basis);
  if (!inSpecMap(rel) || oud === null || nieuw === null) return null;
  return `${rel}: de overgang van ${oud.status} naar ${nieuw.status} met deze inhoud mag voor geen enkele rol (ADR 0046 punt 6, R-WORK-08)`;
}

/**
 * Een statuswijziging mag alleen de statusregel terugzetten naar wat main al heeft.
 * @param {{ rel: string, change: Change, role: string }} target
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function recordedStatus({ rel, change, role }, ctx, decision) {
  if (ctx.authority == null || change.kind !== 'write' || change.after === null || documentKind(rel) === null) return false;
  const before = ctx.read(rel);
  const old = documentInfo(rel, before ?? '');
  const next = documentInfo(rel, change.after);
  if (old === null || next === null || before === change.after || old.digest !== next.digest) return false;
  if (!['hoofdsessie', 'developer', 'architect'].includes(role) || !canRecordStatus({ file: rel, text: change.after }, ctx.authority)) {
    decision.deny.push(`${rel}: deze statusovergang heeft geen geldig besluit uit de vertrouwde basis`);
  } else decision.context.push(`Status uit main: ${rel}: dezelfde status en inhoud als op main`);
  return true;
}

/**
 * @param {string} rel
 * @param {Change} change
 * @param {Ctx} ctx
 */
function approvesSpec(rel, change, ctx) {
  if (!inSpecMap(rel) || change.after === null) return false;
  return approvedIn(rel, change.after) && !approvedIn(rel, ctx.read(rel) ?? '');
}

/**
 * The status `documentInfo` reads, so `approved` is `goedgekeurd` and a swap of the two is no approval (spec
 * english-conversion-expand/AC-4). A text it cannot read still counts as approved when a status line carries either word,
 * so a malformed spec fails closed as the old regex did.
 * @param {string} rel @param {string} text
 */
function approvedIn(rel, text) {
  const info = documentInfo(rel, text);
  if (info !== null) return info.status === 'goedgekeurd';
  return [...text.matchAll(/^status:\s*(\p{L}+)/gmu)].some((match) => canonical('specStatus', match[1] ?? '') === 'goedgekeurd');
}


// Testbestanden in testpaden; de rest daar is een hulpbestand (harness, fixture, setup, e2e/support).
const TEST_FILES = ['**/*.test.*', '**/*.spec.*', 'db/tests/**'];
// Fixtures bewijzen dat een check faalt en de setup draait vóór elke test: wijzigen is een gate (WS-02), ook voor een
// bestand daaronder dat als testbestand heet.
const LOCKED_HELPERS = ['test/rails/fixtures/**', 'test/setup/**'];

// Spec rolhek-herstel/AC-3 (leerpunt #688): het rolhek leest het testakkoord in een gemergede spec niet; een subagent
// krijgt de route via de hoofdsessie, die de vraag aan de eigenaar krijgt.
const TESTAKKOORD =
  '; noemt een gemergede spec het akkoord (Raakt ook), dan doet de hoofdsessie deze wijziging: zij krijgt de vraag aan de eigenaar (spec rolhek-herstel/AC-3)';

const ZONDER_ORIGIN_TEST =
  '; (origin/main en het anker onleesbaar, daarom telt elk testbestand als bestaand: draai git fetch origin) (spec rolhek-leerpunten/AC-10)';

/** @param {string} reden @param {string} role */
function testakkoord(reden, role) {
  return role === 'hoofdsessie' ? reden : `${reden}${TESTAKKOORD}`;
}

/**
 * Bestaande test of hulpbestand: verwijderen, skippen of gevallen weghalen vraagt akkoord van de eigenaar, net als een
 * fixture of setup wijzigen; een andere wijziging meldt het rolhek.
 * @param {{ rel: string, change: Change, role: string }} target
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function existingTest({ rel, change, role }, ctx, decision) {
  // Spec rolhek-leerpunten/AC-10 (#960): bij 'zonder-origin' telt elk testbestand als bestaand; de tekst zegt waarom.
  const fetch = ctx.bestaand?.(rel) === 'zonder-origin' ? ZONDER_ORIGIN_TEST : '';
  const before = ctx.read(rel) ?? '';
  const risk = change.after === null ? null : testChangeRisk(before, change.after, rel);
  const helper = !TEST_FILES.some((glob) => globMatch(glob, rel));
  // Vóór de indeling als testbestand: ook een fixture die `*.test.*` heet, blijft vergrendeld (WS-02 follow-up).
  if (LOCKED_HELPERS.some((glob) => globMatch(glob, rel))) {
    gate(decision, role, `${rel} is een fixture of setup: wijzigen of verwijderen alleen met akkoord van de eigenaar (WS-02)`);
  } else if (change.kind === 'delete') {
    gate(decision, role, testakkoord(`${rel} is een bestaande test: verwijderen alleen met akkoord van de eigenaar (AGENTS.md)${fetch}`, role));
  } else if (risk === 'skip') {
    gate(decision, role, testakkoord(`${rel}: een test skippen alleen met akkoord van de eigenaar (AGENTS.md)`, role));
  } else if (risk === 'removed') {
    gate(decision, role, testakkoord(`${rel}: testgevallen weghalen alleen met akkoord van de eigenaar (AGENTS.md)`, role));
  } else if (helper) {
    decision.context.push(`${rel}: hulpbestand gewijzigd: noem het met reden in de PR (AGENTS.md, framework §8).`);
  } else if (role === 'developer') {
    decision.deny.push(`${rel} is een bestaande test: de developer wijzigt hem niet; de hoofdsessie doet dat als spec of opdracht het gedrag verandert, de tester na akkoord van de eigenaar als hij fout lijkt (R-TEST-02, ADR 0068 punt 4)${fetch}`);
  } else {
    decision.context.push(`${rel} is een bestaande test: noem de wijziging met reden in de PR (AGENTS.md, framework §8)${fetch}.`);
  }
}

/**
 * @param {{ rel: string, change: Change, role: string }} target
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function decideByRole({ rel, change, role }, ctx, decision) {
  const { config } = ctx;
  const allowed = config.schrijfrecht[role];
  if (role !== 'hoofdsessie' && role !== 'developer') {
    if (!(allowed ?? []).some((glob) => globMatch(glob, rel)))
      decision.deny.push(`rol ${role} mag ${rel} niet schrijven (schrijfrecht in .claude/gates.json)`);
    return;
  }
  const keys = config.jsonGates[rel];
  if (keys !== undefined) {
    if (jsonKeysChanged(keys, ctx.read(rel), change.after))
      gate(decision, role, `${rel}: ${keys.join(', ')} is een gate; wijzigen vraagt akkoord van de eigenaar`);
    return;
  }
  // Tests (toevoegen is vrij) en specs (de agent schrijft ze; goedgekeurd bewaakt de check) zijn geen gate voor schrijven.
  const free = config.testpaden.some((glob) => globMatch(glob, rel)) || inSpecMap(rel);
  if (free || !config.gates.some((glob) => globMatch(glob, rel))) return;
  // ADR 0046 punt 28: buiten voorReview geen prompt, wel een melding; de eigenaar reviewt het in de PR.
  const voorReview = config.voorReview ?? config.gates;
  const melding = ctx.onbekendeRol !== true && (!voorReview.some((glob) => globMatch(glob, rel)) || inOnderhoud(rel, ctx));
  // Spec template-repo AC-4: exact gelijk aan `template.repository`; ontbrekend telt als ongelijk.
  const template = config.template?.repository;
  if (melding && isCoreUiSource(rel) && template !== undefined && ctx.authority?.repository === template)
    decision.context.push(`${rel}: functionele UI (ADR 0056): geen voorafgaand besluit; toepasselijke mini-spec en scope worden in CI en door de eigenaar beoordeeld; beperkte fixes vragen geen nieuwe mini-spec (ADR 0058)`);
  else if (melding && ctx.onderhoud === true && voorReview.some((glob) => globMatch(glob, rel)))
    decision.context.push(`${rel} is een beschermd pad (framework §10, onderhoudsmodus ADR 0045): noem het in de PR (eigenaarreview)`);
  else if (melding)
    decision.context.push(`${rel} is een beschermd pad (framework §10): noem het in de PR (eigenaarreview, ADR 0046 punt 28)`);
  else gate(decision, role, `${rel} is een beschermd pad (framework §10): wijzigen vraagt akkoord van de eigenaar`);
}

/**
 * In onderhoud (ADR 0045 punt 9) is een voorReview-pad een melding, behalve `altijdVragen`; ontbreekt die lijst, dan geen melding.
 * @param {string} rel @param {Ctx} ctx
 */
function inOnderhoud(rel, ctx) {
  const altijd = ctx.config.altijdVragen;
  return ctx.onderhoud === true && altijd !== undefined && !altijd.some((glob) => globMatch(glob, rel));
}

/**
 * Of een van de bewaakte sleutels verandert; onleesbaar of onbekend telt als verandering.
 * @param {readonly string[]} keys
 * @param {string | null} before
 * @param {string | null} after
 */
export function jsonKeysChanged(keys, before, after) {
  if (after === null) return true;
  const pick = (/** @type {string | null} */ text) => {
    try {
      /** @type {unknown} */
      const parsed = JSON.parse(text ?? '{}');
      if (typeof parsed !== 'object' || parsed === null) return null;
      return JSON.stringify(keys.map((key) => Object.entries(parsed).find(([name]) => name === key)?.[1] ?? null));
    } catch {
      return null;
    }
  };
  const old = pick(before);
  const next = pick(after);
  return old === null || next === null || old !== next;
}

export { globMatch } from './padtabel.mjs';

// ---------- Bash ----------

/**
 * Remote-URL, refs en objecten zijn de vertrouwensbasis van anker en onderhoudsmodus (ADR 0045): nooit schrijven in een `.git`-map,
 * met Edit/Write of met Bash. @param {string} file
 */
function inGitMap(file) {
  return /(?:^|[\\/])\.git(?:[\\/]|$)/i.test(file);
}

/** @param {string} file */
function gitMapMelding(file) {
  return `${file}: schrijven in .git is verboden voor elke rol (ADR 0045)`;
}


/**
 * @param {{ command: string, role: string, feiten: LeesFeiten, tmpdirVrij?: boolean, onzeker?: boolean }} call `tmpdirVrij`: van het buitenste
 *   commando (`tmpdirLetterlijk`), zodat een substitutie een toewijzing erbuiten niet mist. `onzeker`: een substitutie; haar
 *   grenzen zijn niet zeker gelezen, dus geen neutralisatie van aangehaalde tekens (`parseCommands`, R2-B1). `feiten`: van het
 *   buitenste commando (`leesFeiten`), zodat `ctx.gevolgd` en `ctx.werkmappen` hooguit één keer draaien.
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function decideBash({ command, role, feiten, tmpdirVrij = tmpdirLetterlijk(command), onzeker = false }, ctx, decision) {
  decision.deny.push(...rawForbidden(command, { role, onzeker, plek: { cwd: ctx.cwd, root: ctx.root, feiten } }));
  decision.deny.push(...staleBranchStart(command));
  decision.deny.push(...reviewerOperatoren(command, role));
  // De inhoud van `$(…)` en backticks is zelf een commando; zo vallen ook geneste substituties onder dezelfde regels.
  for (const inner of substitutions(command)) decideBash({ command: inner, role, feiten, tmpdirVrij, onzeker: true }, ctx, decision);
  const setsGhEnv = zetGhOmgeving(parseCommands(command));
  // `cd .git && …` in hetzelfde commando: de zelfladende toets (spec rolhek-vooraf AC-3) leest de woorden daarna vanuit die map.
  const mappen = mapStand(command, ctx.cwd);
  for (const { parsed, variabel } of vangnetSegmenten(command, { tmpdirVrij, onzeker })) {
    const { assignments, argv, pathWrappers } = splitCommand(parsed.words);
    vangnetten({ parsed, argv, variabel }, role, decision);
    forbidden({ assignments, argv, expanded: parsed.expanded ?? [] }, { role, ctx }, decision);
    perMap(mappen.nu, (cwd, besluit) => zelfladend({ argv, redirects: parsed.redirects, role, ruim: parsed.ruim === true }, { ...ctx, cwd: cwd ?? ctx.root, cwdOnbekend: cwd === null }, besluit), decision);
    naCd({ parsed, argv }, mappen, ctx.root);
    ghIssue(argv, { role, ctx, setsGhEnv }, decision);
    if (role === 'reviewer')
      perMap(mappen.nu, (cwd, besluit) => reviewerBash({ assignments, argv, pathWrappers, parsed }, { cwd, root: ctx.root, feiten }, besluit), decision);
    naScheiding(parsed.scheiding ?? '', mappen);
    const targets = writeTargets(parsed);
    for (const target of targets.writes) bashTarget({ file: target, kind: 'write', role }, ctx, decision);
    for (const target of targets.deletes) bashTarget({ file: target, kind: 'delete', role }, ctx, decision);
    const eigenDoelen = targets.indexOnly === true ? parsed.redirects : targets.writes;
    decision.deny.push(...archiefViaBash(argv, { writes: eigenDoelen, redirects: parsed.redirects.length }, ctx));
    for (const target of targets.trees ?? []) treeTarget({ file: target, kind: 'write', role }, ctx, decision);
    for (const target of targets.deletes) treeTarget({ file: target, kind: 'delete', role }, ctx, decision);
  }
}

// Spec rolhek-weigerroute (Ontwerp punt 1): de route bij de weigering van een kale glob; de regel blijft (rolhek-vooraf AC-2).
const GLOB_ROUTE = "Route: zet een patroon dat tekst is tussen enkele aanhalingstekens ('dir/*'), beperk het met een extensie " +
  "(dir/*.ts), of gebruik de Glob- of Grep-tool; zonder die tools: git ls-files '<glob>'";

/**
 * De vangnetten vooraf, per segment (spec rolhek-vooraf AC-2): een commandowoord dat niet letterlijk is, een woord dat
 * naar gh kan wijzen, een variabel woord naast een gh-subcommando of bij een programma buiten `EXPANSION_SAFE`, en `env -S`.
 * `variabel`: de geëxpandeerde woorden die voor deze vangnetten tellen (`vangnetSegmenten`).
 * @param {{ parsed: Command, argv: readonly string[], variabel: readonly string[] }} segment
 * @param {string} role
 * @param {Decision} decision
 */
function vangnetten({ parsed, argv, variabel }, role, decision) {
  const patterns = parsed.patterns ?? parsed.words;
  // `$G pr merge`, `${x}h …`, `$(echo gh) …`: welk programma draait, is pas bij het uitvoeren bekend.
  const hidden = hiddenCommandWord(parsed.words, patterns);
  // Ook per stuk tussen spaties: een woord waarvan de lezer de quotes niet zeker kent (`$'\''`, review B1), kan in bash
  // meerdere woorden zijn (`$'\'' g*` is `'` en `g*`).
  const ghGlob = parsed.words.find((word, index) => {
    const pattern = patterns[index] ?? word;
    return [pattern, ...pattern.split(/\s+/)].some((stuk) => globForGh(stuk, parsed.ruim) || SHELL_EXPANSION.test(stuk));
  });
  // `${G}h pr merge` achter een onbekend omhulsel: een variabel woord na het commandowoord bij een gh-subcommando, in
  // hetzelfde segment.
  const expandedArg = argv.slice(1).some((word) => variabel.includes(word));
  if (expandedArg && GH_SUBCOMMAND.test(parsed.words.join(' ')))
    decision.deny.push('een variabel woord naast een gh-subcommando (pr, api, run …) is verboden, voor elke rol');
  // Allowlist: met een geëxpandeerd argument mag alleen een programma dat zelf geen commando of netwerkopdracht start.
  if (expandedArg && !EXPANSION_SAFE.has(programName(argv[0] ?? ''))) {
    const melding = `\`${argv[0] ?? ''}\` met een geëxpandeerd argument ($, backtick): het rolhek ziet niet wat er draait`;
    if (role === 'hoofdsessie') decision.ask.push(melding);
    else decision.deny.push(`subagent: ${melding}`);
  }
  if (ghGlob !== undefined) decision.deny.push(`\`${ghGlob}\` kan naar gh wijzen (glob, brace-expansie of POSIX-klasse); verboden, voor elke rol. ${GLOB_ROUTE}`);
  if (hidden !== null)
    decision.deny.push(`een commandowoord dat niet letterlijk is (\`${hidden}\`) is verboden, voor elke rol`);
  if (envSplitsString(parsed.words))
    decision.deny.push('env -S/--split-string maakt van tekst een nieuw commando dat het rolhek niet ziet; verboden, voor elke rol');
}

/**
 * De segmenten van een commando, met per segment de geëxpandeerde woorden die voor de vangnetten tellen (spec rolhek-vooraf AC-2). Niet mee
 * tellen: een woord dat met `$TMPDIR/` begint als `tmpdirVrij` (d), en in de romp van een veilige `for`-lus (e) een woord dat
 * alleen de lusvariabele noemt; daar valt ook `do` vooraan weg, zodat elke toets het echte programma ziet. `parsed.expanded`
 * blijft volledig voor de andere regels.
 * @param {string} command @param {{ tmpdirVrij: boolean, onzeker: boolean }} opties `onzeker`: zie `decideBash`
 * @returns {{ parsed: Command, variabel: string[] }[]}
 */
function vangnetSegmenten(command, { tmpdirVrij, onzeker }) {
  const segmenten = parseCommands(command, onzeker);
  const { romp } = veiligeLussen(segmenten);
  return segmenten.map((segment, index) => {
    const lus = romp.get(index);
    const zonderDo = lus !== undefined && segment.words[0] === 'do';
    const parsed = zonderDo
      ? { ...segment, words: segment.words.slice(1), patterns: (segment.patterns ?? segment.words).slice(1) }
      : segment;
    const variabel = (segment.expanded ?? []).filter(
      (word) => !(tmpdirVrij && tmpdirWoord(word)) && !(lus !== undefined && alleenLusvariabele(word, lus)),
    );
    return { parsed, variabel };
  });
}

/**
 * `for NAAM in …; do …; done` waarvan elk segment in de romp een programma uit `EXPANSION_SAFE` start of git met een
 * subcommando uit `GIT_LUS_LEZEN` (spec rolhek-vooraf AC-2 (e)). Strikte allowlist (review ronde 6), anders geldt het normale vangnet:
 * - de lusnaam is `[a-z_][a-z0-9_]*` (geen `PATH`, `D` …);
 * - elke kopwaarde is, op de ruwe tekst, een eenvoudig pad `LUS_WAARDE`: geen witruimte, quote, `$`, `?`, `[` of `{`, en `*`
 *   niet vooraan, dus geen woordsplitsing en geen waarde die met `-` begint (`--output=…` voor git, `-rf` voor rm);
 * - elk romp-woord met de lusvariabele heeft die alleen tussen dubbele aanhalingstekens, en geen woord met de lusvariabele
 *   begint (na het weghalen van de quotes) met `-` (`lusWoordVeilig`), zodat `--$d`, `"-$d"`, `""-"$d"` en een onaangehaald
 *   `$d` dicht blijven;
 * - geen romp-segment zet een variabele (toewijzing, `zetVariabele`: `printf -v`, `read`, `declare` …).
 * `koppen`: de index van het `for`-segment; `romp`: index → lusvariabele.
 * @param {readonly Command[]} segmenten
 */
function veiligeLussen(segmenten) {
  /** @type {Set<number>} */
  const koppen = new Set();
  /** @type {Map<number, string>} */
  const romp = new Map();
  segmenten.forEach(({ words, raws = words }, start) => {
    const [woord, naam = '', inWoord] = words;
    if (woord !== 'for' || inWoord !== 'in' || !/^[a-z_][a-z0-9_]*$/.test(naam)) return;
    if (!raws.slice(3).every((waarde) => LUS_WAARDE.test(waarde))) return;
    const einde = segmenten.findIndex((segment, index) => index > start && segment.words[0] === 'done');
    const lijf = segmenten.slice(start + 1, einde);
    if (einde === -1 || lijf[0]?.words[0] !== 'do') return;
    if (!lijf.every((segment, index) => veiligLusSegment(index === 0 ? zonderEerste(segment) : segment, naam))) return;
    koppen.add(start);
    for (let index = start + 1; index < einde; index += 1) romp.set(index, naam);
  });
  return { koppen, romp };
}

const LUS_WAARDE = /^[A-Za-z0-9_./][A-Za-z0-9_./*-]*$/;

/** Het segment zonder zijn eerste woord (`do`). @param {Command} segment @returns {Command} */
function zonderEerste(segment) {
  const { words, raws = words } = segment;
  return { ...segment, words: words.slice(1), raws: raws.slice(1) };
}

/**
 * Een romp-woord met de lusvariabele: de waarde zonder quotes (`word`) begint niet met `-` (review ronde 7: `""-"$d"` heeft
 * ruw geen `-` vooraan), en in de ruwe tekst (`raw`) staat elke `$naam`/`${naam}` binnen dubbele aanhalingstekens. Een `\`
 * of enkele quote telt dicht. De waardetoets maakt een aparte toets op "direct na een `-`" overbodig: een `-` midden in een
 * woord maakt er geen optie van.
 * @param {{ word: string, raw: string }} woord @param {string} naam
 */
function lusWoordVeilig({ word, raw }, naam) {
  const verwijzing = new RegExp(`^\\$(?:\\{${naam}\\}|${naam}(?![A-Za-z0-9_]))`);
  if (word.startsWith('-') || /[\\']/.test(raw)) return false;
  let binnen = false;
  for (let index = 0; index < raw.length; index += 1) {
    if (raw[index] === '"') binnen = !binnen;
    else if (!binnen && verwijzing.test(raw.slice(index))) return false;
  }
  return true;
}

/**
 * Een segment in een lusromp: leeg, een programma uit `EXPANSION_SAFE` zonder pad, toewijzing of omhulsel, of git met een
 * subcommando uit `GIT_LUS_LEZEN`, zonder `-c` en met als globale optie alleen `-C <map>` of een optie zonder waarde uit `GIT_LUS`;
 * elk woord met de lusvariabele volgens `lusWoordVeilig`, geen redirect met `$`, en het zet geen variabele.
 * @param {Command} segment @param {string} naam
 */
function veiligLusSegment({ words, raws = words, redirects }, naam) {
  if (words.length === 0) return true;
  const { assignments, argv } = splitCommand(words);
  const [woord = '', ...args] = argv;
  if (assignments.length > 0 || zetVariabele(argv) || argv.length !== words.length) return false;
  if (redirects.some((doel) => /[$`]/.test(doel))) return false;
  if (!raws.every((raw, index) => !raw.includes('$') || lusWoordVeilig({ word: words[index] ?? '', raw }, naam))) return false;
  if (EXPANSION_SAFE.has(woord)) return true;
  if (woord !== 'git') return false;
  const { subcommand, rest, config } = gitSubcommand(args);
  const globaal = args.slice(0, args.length - rest.length - 1);
  const opties = globaal.filter((_, index) => globaal[index - 1] !== '-C');
  return GIT_LUS_LEZEN.has(subcommand) && config.length === 0 && opties.every((arg) => arg === '-C' || GIT_LUS.has(arg));
}

const GIT_LUS = new Set(['--no-pager', '-P', '--no-optional-locks']);
// Het echt lezende deel van `GIT_LEZEN` (zelfladend.mjs) voor een lusromp (eigenaarbesluit 6 november 2026): niet `commit`,
// `add`, `fetch`, `push`, `branch`, `remote`, `config`, `reflog` (expire/delete), `format-patch` (schrijft bestanden) of
// `ls-remote` (netwerk); die geven in een lus de normale ask of deny.
const GIT_LUS_LEZEN = new Set(['status', 'log', 'show', 'diff', 'diff-tree', 'diff-index', 'diff-files', 'grep', 'blame',
  'ls-files', 'ls-tree', 'rev-parse', 'rev-list', 'cat-file', 'describe', 'shortlog', 'for-each-ref', 'merge-base',
  'name-rev', 'show-ref', 'check-ignore', 'check-attr', 'count-objects', 'whatchanged', 'range-diff']);

/**
 * Een woord dat na het wegdenken van `$NAAM` en `${NAAM}` niets meer expandeert (`"== $d"`, `"$d"`).
 * @param {string} word @param {string} naam
 */
function alleenLusvariabele(word, naam) {
  const zonder = word.replace(new RegExp(`\\$(?:\\{${naam}\\}|${naam}(?![A-Za-z0-9_]))`, 'g'), '');
  return !/[$`]/.test(zonder);
}

/**
 * De map na `cd`/`pushd`. Een doel dat pas bij het uitvoeren bekend is (geen doel, `~`, `-`, `$`, backtick, substitutie):
 * null, en de zelfladende toets valt dicht (spec rolhek-vooraf AC-3). `$(git rev-parse --show-toplevel)` is de root. Ook na `cd $TMPDIR` blijft
 * de werkmap onbekend (eigenaarbesluit na de externe review, P1-2): de checkout kan zelf onder TMPDIR liggen, en de hook kent de TMPDIR van
 * de shell niet.
 * @param {{ argv: readonly string[], expanded: readonly string[] }} commando @param {string | null} cwd @param {string} root
 * @returns {string | null}
 */
function volgendeMap({ argv, expanded }, cwd, root) {
  if (!['cd', 'pushd'].includes(programName(argv[0] ?? ''))) return cwd;
  const doel = argv.slice(1).find((arg) => arg === '-' || !arg.startsWith('-'));
  if (doel === '$(git rev-parse --show-toplevel)') return root;
  // Zonder doel, `~` of `-`: de home-map of de vorige map, pas bij het uitvoeren bekend; net als `$`, backtick of substitutie.
  if (doel === undefined || doel === '-' || doel.startsWith('~') || expanded.includes(doel) || /[$`]/.test(doel)) return null;
  return cwd === null ? null : path.resolve(cwd, doel);
}

/**
 * De mogelijke werkmappen per segment (spec rolhek-aanvalscorpus, schijnbare cd). `nu`: de mappen voor het volgende
 * segment; `alle`: elke map die het commando tot nu toe kan hebben (null: onbekend). `voor`: de scheiding vóór het segment;
 * `haakjes`: het commando heeft een subshell, functie of case-patroon (`(`, `)`).
 * @typedef {{ nu: (string | null)[], alle: (string | null)[], voor: string, haakjes: boolean }} MapStand
 */

/** @param {string} command @param {string} cwd @returns {MapStand} */
function mapStand(command, cwd) {
  const haakjes = tokensBeide(command).some(({ kind, value }) => kind === 'op' && (value === '(' || value === ')'));
  return { nu: [cwd], alle: [cwd], voor: '', haakjes };
}

// Boven deze grens is de map onbekend (null, de toets weigert): elke cd met een ander relatief doel kan de lijst verdubbelen.
const MAX_MAPPEN = 32;

/** @param {readonly (string | null)[]} mappen @returns {(string | null)[]} */
function uniekeMappen(mappen) {
  const uniek = [...new Set(mappen)];
  return uniek.length > MAX_MAPPEN ? [null] : uniek;
}

/**
 * Na een `cd`/`pushd`. Alleen een zekere cd vervangt de mappen: het volgende segment draait alleen als de cd in dezelfde shell
 * draaide en slaagde. Zeker is: geen haakjes in het commando (subshell), de cd zelf zonder sleutelwoord, toewijzing of omhulsel
 * (`! cd x && b` draait b juist als de cd faalt), niet rechts van `||` of in een pipe, en `&&` erna. Anders telt de nieuwe map
 * erbij en toetst de aanroeper elk segment daarna in elke mogelijke map (`( cd /tmp ); b`, `false && cd /tmp; b`, `cd /tmp & b`).
 * @param {{ parsed: Command, argv: readonly string[] }} segment @param {MapStand} stand @param {string} root
 */
function naCd({ parsed, argv }, stand, root) {
  if (!['cd', 'pushd'].includes(programName(argv[0] ?? ''))) return;
  const commando = { argv, expanded: parsed.expanded ?? [] };
  const nieuw = stand.nu.map((cwd) => volgendeMap(commando, cwd, root));
  const zeker = !stand.haakjes && argv.length === parsed.words.length && parsed.scheiding === '&&' &&
    !['||', '|', '|&'].includes(stand.voor);
  stand.alle = uniekeMappen([...stand.alle, ...nieuw]);
  stand.nu = uniekeMappen(zeker ? nieuw : [...stand.nu, ...nieuw]);
}

/**
 * Na de scheiding van een segment: alleen na `&&` blijven de mappen van een zekere cd staan; na elke andere scheiding kan het
 * volgende segment in elke map draaien die het commando tot nu toe kon hebben (een cd die faalde, of `cd x && b || c`).
 * @param {string} scheiding @param {MapStand} stand
 */
function naScheiding(scheiding, stand) {
  if (scheiding !== '&&') stand.nu = uniekeMappen(stand.alle);
  stand.voor = scheiding;
}

/**
 * Een toets per mogelijke werkmap; een melding die in meer mappen valt, komt één keer in het besluit.
 * @param {readonly (string | null)[]} mappen
 * @param {(cwd: string | null, besluit: Decision) => void} toets
 * @param {Decision} decision
 */
function perMap(mappen, toets, decision) {
  /** @type {Decision} */
  const besluit = { deny: [], ask: [], context: [] };
  for (const cwd of mappen) toets(cwd, besluit);
  decision.deny.push(...new Set(besluit.deny));
  decision.ask.push(...new Set(besluit.ask));
  decision.context.push(...new Set(besluit.context));
}

// Opties van env die het volgende woord als waarde nemen (`-u NAAM`, `-C MAP`, `--unset NAAM`, `--chdir MAP`, `--argv0 X`).
const ENV_VALUE_SHORT = /^-[a-zA-Z]*[uCa]$/;
const ENV_VALUE_LONG = ['--unset', '--chdir', '--argv0'];

/**
 * `env -S …`, `env -vSgh …`, `env -u X -S…` of `env --split-string=…` (ook een unieke afkorting vanaf `--s`) vóór het
 * commandowoord. Dicht falen: elk optiewoord dat op `-…S` of `--s` lijkt telt, ook `-uS` (unset S); waarden van
 * `-u`/`-C`/`-a` en hun lange vormen worden overgeslagen, zodat ze de scan niet afbreken.
 * @param {readonly string[]} words
 */
function envSplitsString(words) {
  for (const [index, word] of words.entries()) {
    if (programName(word) !== 'env') continue;
    const rest = words.slice(index + 1);
    for (let at = 0; at < rest.length; at += 1) {
      const option = rest[at] ?? '';
      if (!option.startsWith('-') || option === '--') break;
      const name = option.split('=')[0] ?? '';
      if (/^-[a-zA-Z]*S/.test(option) || /^--s/.test(option)) return true;
      const longValue = !option.includes('=') && name.length >= 3 && ENV_VALUE_LONG.some((long) => long.startsWith(name));
      if (ENV_VALUE_SHORT.test(option) || longValue) at += 1;
    }
  }
  return false;
}

/**
 * De inhoud van elke `$(…)` en elk backtick-paar op het buitenste niveau (geneste vangt de recursie in decideBash).
 * De body van een heredoc met aangehaalde delimiter blijft buiten beeld: bash voert er niets in uit (ADR 0086, spec rolhek-vooraf AC-4); de
 * grens komt van `tokenize`.
 * @param {string} command
 * @returns {string[]}
 */
function substitutions(command) {
  // Spec rolhek-herstel/AC-4 (review B3): een body valt alleen buiten beeld als hij in beide lezingen letterlijk is.
  const [nieuw, oud] = heredocsBeide(command).map((bodies) => bodies.filter((body) => body.letterlijk));
  /** @param {import('./shell.mjs').HeredocBody[]} lijst @param {number} index */
  const binnen = (lijst = [], index) => lijst.find(({ start, end }) => index >= start && index < end);
  /** @type {string[]} */
  const found = [];
  for (let index = 0; index < command.length; index += 1) {
    const body = binnen(nieuw, index);
    const bodyOud = binnen(oud, index);
    if (body !== undefined && bodyOud !== undefined) {
      index = Math.min(body.end, bodyOud.end) - 1;
      continue;
    }
    const close = command.startsWith('$(', index) ? matchingParen(command, index + 2)
      : command[index] === '`' ? command.indexOf('`', index + 1) : -1;
    if (close === -1) continue;
    found.push(command.slice(index + (command[index] === '`' ? 1 : 2), close));
    index = close;
  }
  return found;
}

/**
 * @param {string} text
 * @param {number} from positie na de openende `(`
 */
function matchingParen(text, from) {
  let depth = 1;
  for (let index = from; index < text.length; index += 1) {
    if (text[index] === '(') depth += 1;
    if (text[index] === ')') depth -= 1;
    if (depth === 0) return index;
  }
  return text.length;
}

// Grove, dichte regel op de ruwe commandotekst, heredocs inbegrepen (eigenaarsbesluit 2026-10-26): geen shell-parsing,
// dus ook `{ …; }`, `if`, brace-expansie, `$(…)` en `eval` vallen eronder. Een vangnet bovenop de regels per segment.
// `gh` als woord: niet in `rolhek-gh-allowlist`, `gh-notes` of `high-gh`, wel in `/usr/bin/gh`, `x;gh`, `(gh`, een git-alias
// `!gh`, `env -Sgh`, `env -vSgh` en `env -S\_gh` (`-S`/`--split-string` splitst de rest tot een nieuw commando; `\_`, `\t` …
// zijn daar witruimte en na het strippen van `\` een losse letter). Elk teken buiten `[\w.-]` is een grens.
const GH_WORD = /(?:^|[^\w.-]|(?<=(?:^|\s)(?:-[a-zA-Z]*S|--s[a-z-]*=)[_fnrtv]*))gh(?=$|[^\w.-])/;
const RAW_GITHUB = new RegExp(`${GH_WORD.source}|\\/pulls\\/|api\\.github\\.com|graphql`, 'm');
const RAW_MERGE = /(?<![,a-zA-Z])merge(?=[\s/,}]|$)/m;
// Los van gh-herkenning: `pr merge`, `pr review … --approve` en een GraphQL-merge zijn in elke vorm verboden. Met herkenbaar gh is
// `pr review` als losse woorden voor elke rol verboden, ook zonder approve: zo valt `env -i gh pr review …` (omhulsel met opties,
// dat `splitCommand` niet afpelt) net als directe `gh pr review` (`ghForbidden`). `-a` telt ook vooraan een cluster (`-ab`, `-aF`).
const RAW_PR_MERGE = /(?:^|[^\w.-])pr\s+merge(?=$|[^\w.-])/m;
const RAW_PR_REVIEW = /(?:^|[^\w.-])pr\s+review(?=$|[^\w.-])/m;
const RAW_APPROVE = /--approve|(?:^|\s)-a/;
const RAW_SUBAGENT = new RegExp(`${GH_WORD.source}|api\\.github\\.com|git\\s+credential`, 'm');
const SHELL_TRICKS = /\$\(|`|\beval\b|\bsource\b|(?:^|[\s;&|(])\.\s|\|\s*(?:ba|z|da|k)?sh\b|<</;
// Brace-expansie als shell-truc, alleen in een onaangehaald deel van een woord (`Command.patterns`): een `--jq`-filter of
// JS-object met komma tussen aanhalingstekens expandeert bash niet (spec rolhek-vooraf AC-2 (b)).
const BRACE_TRICK = /\{[^}]*(?:,|\.\.)[^}]*\}/;

// Leerpunt #736: het woord merge in de branchnaam van `gh pr create --head` raakt het vangnet op de ruwe tekst. De weigering
// blijft (R-ROLE-11); de aanwijzing wijst de route (spec rolhek-leerpunten/AC-5).
const MERGE_IN_HEAD = '; het woord merge in een branchnaam telt hier mee (R-ROLE-11): kies een branchnaam zonder dat woord (spec rolhek-leerpunten/AC-5)';

// De waarde van `--head`/`-H` (ook `--head=x` en `-Hx`); hoofdlettergevoelig, net als cobra en `RAW_MERGE`.
const HEAD_WAARDE = /((?:^|\s)(?:--head=|--head\s+|-H\s*))\S+/g;

/**
 * Het vangnet op de ruwe tekst (WS-04): mergen of goedkeuren in tekst die naar gh, …/pulls/, de GitHub-API of GraphQL wijst.
 * @param {string} text tekst zonder aanhalingstekens
 */
function rawMergeOfApprove(text) {
  return RAW_GITHUB.test(text) &&
    (RAW_MERGE.test(text) || MERGE_MUTATION.test(text) || (/\breview\b/.test(text) && RAW_APPROVE.test(text)) ||
      (/\/reviews\b/.test(text) && /APPROVE/.test(text)));
}

/**
 * Raakt de WS-04-weigering alleen door `merge` in de waarde van `--head`/`-H` van `gh pr create` (ook `pr new`)? Dan
 * verdwijnt de weigering zodra die waarde weg is; anders zou de aanwijzing de verkeerde kant op sturen.
 * @param {string} text tekst zonder aanhalingstekens
 */
function alleenHeadMetMerge(text) {
  return /\bpr\s+(?:\S+\s+)*?(?:create|new)\b/.test(text) && !rawMergeOfApprove(text.replace(HEAD_WAARDE, '$1x'));
}

/**
 * Voor elke rol: mergen of goedkeuren in tekst die naar gh, …/pulls/, de GitHub-API of GraphQL wijst, en `pr review` naast gh.
 * Voor een subagent: tekst die gh, de GitHub-API of git credential noemt mag alleen één direct gh-commando zonder shell-trucs zijn,
 * of een commando dat die tekst zeker alleen leest (`zekerGelezen`, spec rolhek-lezen/AC-18).
 * @param {string} command
 * @param {{ role: string, onzeker: boolean, plek: Plek }} opties `onzeker`: zie `decideBash`
 * @returns {string[]}
 */
function rawForbidden(command, { role, onzeker, plek }) {
  /** @type {string[]} */
  const found = [];
  // Zonder `\`, `'` en `"`: `g\h`, `g""h` en `mer''ge` zijn voor de shell gewoon gh en merge.
  const text = command.replace(/[\\'"]/g, '');
  if (rawMergeOfApprove(text))
    found.push(`mergen of goedkeuren via gh of …/pulls/ is voor elke rol verboden (vangnet op de ruwe tekst, WS-04)${alleenHeadMetMerge(text) ? MERGE_IN_HEAD : ''}`);
  else if (GH_WORD.test(text) && RAW_PR_REVIEW.test(text))
    found.push('gh pr review is voor elke rol verboden, ook achter een omhulsel en zonder --approve (vangnet op de ruwe tekst, AGENTS.md)');
  else if (RAW_PR_MERGE.test(text) || MERGE_MUTATION.test(text) || (RAW_PR_REVIEW.test(text) && RAW_APPROVE.test(text)))
    found.push('`pr merge`, `pr review --approve` of een GraphQL-merge is voor elke rol verboden, ook zonder herkenbaar gh (vangnet op de ruwe tekst, WS-04)');
  if (role === 'hoofdsessie' || !RAW_SUBAGENT.test(text) || (!onzeker && zekerGelezen(command, plek))) return found;
  const segments = parseCommands(command, onzeker);
  const brace = segments.some(({ words, patterns = words }) => patterns.some((pattern) => BRACE_TRICK.test(pattern)));
  if (segments.length !== 1 || segments[0]?.words[0] !== 'gh' || SHELL_TRICKS.test(command) || brace)
    found.push('subagent: gh, de GitHub-API of git credential alleen als één direct gh-leescommando zonder shell-trucs, of als tekst in een lezer met argumenten binnen de repo (spec rolhek-lezen/AC-18)');
  return found;
}

/**
 * @typedef {{ werkmappen: () => string[], gevolgd: () => Set<string> }} LeesFeiten de memo van `ctx.werkmappen` en `ctx.gevolgd`
 * @typedef {{ cwd: string, root: string, feiten: LeesFeiten }} Plek
 */

/**
 * Lui en hooguit één keer per beslissing: de roots van de werkmappen (AC-15, met `ctx.root` erbij) en de gevolgde paden van alle
 * bestandslezers in het commando, in één aanroep van `ctx.gevolgd` (AC-11). Faalt dicht: geen lijst is alleen `ctx.root`,
 * geen `ctx.gevolgd` of een fout is geen gevolgd pad.
 * @param {string} command @param {Ctx} ctx @returns {LeesFeiten}
 */
function leesFeiten(command, ctx) {
  /** @type {string[] | undefined} */
  let roots;
  /** @type {Set<string> | undefined} */
  let gevolgd;
  return {
    werkmappen: () => (roots ??= werkmappenVan(ctx)),
    gevolgd: () => (gevolgd ??= gevolgdVan(command, ctx)),
  };
}

/** @param {Ctx} ctx */
function werkmappenVan(ctx) {
  try {
    const lijst = ctx.werkmappen?.() ?? [];
    return [ctx.root, ...(Array.isArray(lijst) ? lijst : [])].map((root) => path.resolve(root));
  } catch {
    return [path.resolve(ctx.root)];
  }
}

// De bestandslezers waarvan de reviewer alleen gevolgde bestanden leest (AC-11); `ls` toetst alleen `insideRepo`.
const PAD_LEZERS = new Set(['wc', 'head', 'tail', 'sed']);

/** @param {string} command @param {Ctx} ctx @returns {Set<string>} */
function gevolgdVan(command, ctx) {
  const paden = parseCommands(command).flatMap((segment) => {
    const [woord = '', ...args] = splitCommand(segment.words).argv;
    return PAD_LEZERS.has(woord) ? (lezerPaden(woord, alsWoorden(args, segment)) ?? []) : [];
  });
  if (paden.length === 0 || ctx.gevolgd === undefined) return new Set();
  try {
    const uit = ctx.gevolgd([...new Set(paden)]);
    return uit instanceof Set ? uit : new Set();
  } catch {
    return new Set();
  }
}

/**
 * `-C <pad>` waarbij `<pad>` letterlijk is en, opgelost tegen `cwd`, precies een root uit `ctx.werkmappen()` (AC-15).
 * @param {Woord | undefined} pad @param {{ cwd: string | null, feiten: LeesFeiten }} plek
 */
function werkmapRoot(pad, { cwd, feiten }) {
  if (pad === undefined || cwd === null || pad.expands || /[$`]/.test(pad.word) || pad.word.startsWith('~') || pad.word === '') return false;
  return feiten.werkmappen().includes(path.resolve(cwd, pad.word));
}

/**
 * Leest het commando de tekst met gh, de GitHub-API of git credential zeker alleen (AC-18)? Geen `ONZEKERE_TEKST`, en elk segment
 * een lezer uit `leestAlleen` zonder redirect, met na de programmanaam (bij git: na het subcommando) alleen `--`, een optie
 * zonder `=` of ingeplakte waarde, of een woord volgens `insideRepo`; de waarde van `-e` bij `git grep` is vrij. Bij git geen
 * globale optie behalve één `-C <root>`; `--no-index` telt niet als lezer.
 * @param {string} command @param {Plek} plek
 */
function zekerGelezen(command, plek) {
  // Een werkmap buiten de repo maakt elk "binnen de repo"-pad tot een pad daarbuiten (AC-18, zoals AC-9).
  if (ONZEKERE_TEKST.test(command) || !werkmapInRepo(plek.cwd, plek.root)) return false;
  return parseCommands(command).every((segment) => {
    if (segment.redirects.length + (segment.inputs ?? []).length > 0 || !leestAlleen(segment)) return false;
    const [woord = '', ...args] = splitCommand(segment.words).argv;
    if (programName(woord) !== 'git') return args.every(zekerArgument);
    return gitZeker(alsWoorden(args, segment), plek);
  });
}

/** `--`, een optie zonder `=` of ingeplakte waarde, of een los woord (zonder `-` vooraan) volgens `insideRepo`. @param {string} woord */
function zekerArgument(woord) {
  if (woord.startsWith('-')) return woord === '--' || /^-[A-Za-z0-9]+$/.test(woord) || /^--[a-z-]+$/.test(woord);
  return insideRepo(woord);
}

/** @param {readonly Woord[]} args de woorden na `git` @param {Plek} plek */
function gitZeker(args, plek) {
  const { subcommand, rest } = gitSubcommand(args.map(({ word }) => word));
  const globaal = args.slice(0, args.length - rest.length - 1);
  const metC = globaal.length === 2 && globaal[0]?.word === '-C' && werkmapRoot(globaal[1], plek);
  if ((globaal.length > 0 && !metC) || rest.some((woord) => woord.startsWith('--no-i'))) return false;
  for (let index = 0; index < rest.length; index += 1) {
    if (subcommand === 'grep' && rest[index] === '-e') index += 1;
    else if (!zekerArgument(rest[index] ?? '')) return false;
  }
  return true;
}

/**
 * @param {{ file: string, kind: 'write' | 'delete', role: string }} target
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function bashTarget({ file, kind, role }, ctx, decision) {
  if (inGitMap(file)) {
    decision.deny.push(gitMapMelding(file));
    return;
  }
  ctx = scopedContext(ctx, file);
  const rel = relative(ctx, file);
  if (rel === null) return;
  // Naar een bestaande map (cp x src/core/): beslis voor een nieuw bestand daarin.
  const target = kind === 'write' && ctx.isDir(rel) ? `${rel}/nieuw-bestand` : rel;
  decideFile({ rel: target, change: { kind, after: null }, role }, ctx, decision);
}

const ARCHIEF_MELDING = 'het archief is onwijzigbaar; via Bash alleen `git mv docs/adr/<naam> docs/adr/archief/` of `git mv docs/specs/<naam> docs/specs/archief/` met dezelfde naam (framework §10, R-CI-06)';
const VERPLAATSERS = new Set(['cp', 'mv', 'install', 'ln']);

/**
 * Een Bash-schrijfactie op een gearchiveerd ADR of gearchiveerde spec (ook een nieuw bestand of een map als doel) is voor elke rol
 * verboden; de enige uitzondering is `git mv` van één document naar een nog niet bestaand `archief/`-pad met dezelfde naam
 * (PR 5, ADR 0053, ADR 0080), en
 * alleen voor het doel van `git mv` zelf, nooit voor een redirect. Inhoud en status toetst CI.
 * @param {readonly string[]} argv
 * @param {{ writes: readonly string[], redirects: number }} targets `redirects`: zoveel eerste `writes` zijn redirect-doelen.
 * @param {Ctx} ctx
 */
function archiefViaBash(argv, { writes, redirects }, ctx) {
  const [word = '', ...args] = argv;
  const program = programName(word);
  const gitMv = program === 'git' && gitSubcommand(args).subcommand === 'mv';
  const operands = (gitMv ? gitSubcommand(args).rest : VERPLAATSERS.has(program) ? args : []).filter((arg) => !arg.startsWith('-'));
  return writes.flatMap((file, index) => {
    const rel = relative(ctx, file);
    if (rel === null) return [];
    const eigen = index >= redirects;
    const sources = operands.filter((operand) => operand !== file);
    // Ook `cp -t map`/`--target-directory=map`: het doel staat dan niet tussen de operanden.
    const isMap = eigen && sources.length > 0 && (file.endsWith('/') || ctx.isDir(rel));
    const doelen = isMap ? sources.map((source) => `${rel}/${path.basename(source)}`) : [rel];
    return doelen.filter((doel) => /^docs\/(?:adr|specs)\/archief\//.test(doel)).flatMap((doel) => {
      const verplaatsing = eigen && gitMv && sources.length === 1 && ctx.read(doel) === null &&
        relative(ctx, sources[0] ?? '') === archiefBron(doel);
      return verplaatsing ? [] : [`${doel}: ${ARCHIEF_MELDING}`];
    });
  });
}

/**
 * Een map als verwijder- of recursief schrijfdoel (`rm -r test`, `find . -delete`, `mv test x`, `cp -r x test`) telt voor elk
 * beschermd pad en document eronder (framework §8, R-ROLE-08). Stopt bij de eerste weigering; meldingen alleen uniek.
 * @param {{ file: string, kind: 'write' | 'delete', role: string }} target
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function treeTarget({ file, kind, role }, ctx, decision) {
  if (ctx.files === undefined || inGitMap(file)) return;
  const scoped = scopedContext(ctx, file);
  const resolved = treeRoot(scoped, file);
  if (resolved === null) return;
  const { config } = scoped;
  const globs = [...config.gates, ...config.testpaden, ...config.migraties, ...config.gegenereerd, ...Object.keys(config.jsonGates)];
  const weigerGlobs = [...config.gegenereerd, ...config.migraties];
  /** @type {Decision} */
  const found = { deny: [], ask: [], context: [] };
  for (const rel of ctx.files(resolved)) {
    if (isArchief(rel)) found.deny.push(`${rel}: ${ARCHIEF_MELDING}`);
    if (found.deny.length > 0) break;
    if (!globs.some((glob) => globMatch(glob, rel)) && documentKind(rel) === null) continue;
    // Na een vraag telt alleen nog wat altijd weigert (gegenereerd, gecommitte migratie): elk bestand lezen kost te veel tijd.
    if (found.ask.length > 0 && !weigerGlobs.some((glob) => globMatch(glob, rel))) continue;
    decideFile({ rel, change: { kind, after: null }, role }, scoped, found);
  }
  const meer = found.context.length - MAX_TREE_MELDINGEN;
  if (meer > 0) found.context = [...found.context.slice(0, MAX_TREE_MELDINGEN), `… en ${String(meer)} meldingen meer onder ${file}`];
  for (const key of /** @type {const} */ (['deny', 'ask', 'context'])) {
    for (const message of found[key]) if (!decision[key].includes(message)) decision[key].push(message);
  }
}

const MAX_TREE_MELDINGEN = 5;

/**
 * De map onder de repo die een doel dekt: `''` als het doel de repo zelf of een map erboven is (`rm -rf ..`, `find / -delete`),
 * null als het geen map is of naast de repo ligt.
 * @param {Ctx} ctx
 * @param {string} file
 */
function treeRoot(ctx, file) {
  const absolute = path.resolve(ctx.cwd, file);
  const boven = path.relative(absolute, ctx.root);
  if (!boven.startsWith('..') && !path.isAbsolute(boven)) return '';
  const resolved = path.relative(ctx.root, absolute).split(path.sep).join('/');
  return resolved.startsWith('..') || path.isAbsolute(resolved) || !ctx.isDir(resolved) ? null : resolved;
}

const ALL = Number.POSITIVE_INFINITY;
const GIT_DIFF_FLAGS = ['--stat', '--shortstat', '--numstat', '--name-only', '--name-status', '--no-color', '-w', '--ignore-all-space'];
/**
 * Commando's van de reviewer met een vaste optielijst, op patroon van de kop (git, gh pr, pnpm-scripts, feiten); zelfde
 * vorm als REVIEWER_READS. Positionele woorden zijn refs, paden, PR-nummers of feitensecties; elke onbekende optie
 * (`--outputFile`, `-u`, `--config`, `--web`, `-R`) wordt geweigerd.
 * @type {{ pattern: RegExp, read: { flags: string[], values: string[], positional: number, paths?: boolean, count?: boolean } }[]}
 */
const REVIEWER_COMMANDS = [
  { pattern: /^pnpm (?:check:[a-z-]+|test(?::(?:unit|db|e2e))?|gate:(?:fast|slow))$/, read: { flags: [], values: [], positional: ALL, paths: true } },
  { pattern: /^git diff$/, read: { flags: [...GIT_DIFF_FLAGS, '--cached', '--staged', '--merge-base'], values: [], positional: ALL, paths: true } },
  { pattern: /^git log$/, read: { flags: [...GIT_DIFF_FLAGS, '--oneline', '-p', '--patch', '--no-merges', '--merges', '--first-parent', '--reverse', '--graph', '--decorate', '--follow'], values: ['-n', '--max-count', '--since', '--until', '--author', '--grep'], positional: ALL, paths: true, count: true } },
  { pattern: /^git show$/, read: { flags: [...GIT_DIFF_FLAGS, '--oneline', '--no-patch', '-s'], values: [], positional: ALL, paths: true } },
  { pattern: /^git status$/, read: { flags: ['--short', '-s', '--porcelain', '-b', '--branch'], values: [], positional: ALL, paths: true } },
  { pattern: /^gh pr view$/, read: { flags: ['--comments'], values: ['--json', '--jq'], positional: 1 } },
  { pattern: /^gh pr diff$/, read: { flags: ['--name-only', '--patch'], values: [], positional: 1 } },
  { pattern: /^gh pr checks$/, read: { flags: ['--required'], values: ['--json', '--jq'], positional: 1 } },
  // De feiten voor stap 1 van .claude/agents/reviewer.md (gates, specs, fase, hoofdstuk <n>); feiten.mjs schrijft niets.
  { pattern: /^node scripts\/kit\/feiten\.mjs$/, read: { flags: ['--alle', '--json'], values: [], positional: ALL } },
];

/**
 * Leescommando's van de reviewer met een vaste optielijst (spec rolhek-lezen/AC-1). `values`: opties die altijd het volgende
 * woord als waarde nemen (pflag), ook als dat met `-` begint; `positional`: hoeveel losse woorden; `paths`: paden na `--`.
 * `--search` (AC-16) heeft een eigen waarderegel (`zoekwaarde`).
 * @type {Record<string, { flags: string[], values: string[], positional: number, paths?: boolean, count?: boolean }>}
 */
const REVIEWER_READS = {
  'gh issue view': { flags: ['--comments'], values: ['--json', '--jq'], positional: 1 },
  'gh issue list': { flags: [], values: ['--label', '--state', '--limit', '--json', '--jq', '--search', '--author'], positional: 0 },
  'gh pr list': { flags: [], values: ['--state', '--limit', '--json', '--jq', '--search', '--label', '--base', '--head', '--author'], positional: 0 },
  'gh run view': { flags: ['--log', '--log-failed'], values: ['--json', '--jq', '--job'], positional: 1 },
  'gh run list': { flags: [], values: ['--branch', '--workflow', '--limit', '--json', '--jq'], positional: 0 },
  'pnpm leespad': { flags: ['--json'], values: ['--ref', '--basis'], positional: 0 },
  'pnpm meting': { flags: ['--json', '--pr-tabel', '--trend', '--schaduw', '--help'], values: ['--branch', '--sessie'], positional: 0 },
  // Spec english-conversion-tools, deel C: the range CLI reads git only; its range is one positional word.
  'pnpm check:invariance': { flags: ['--require-trailer', '--one-kind'], values: [], positional: 1 },
};

/**
 * De zoekvormen van de reviewer (spec rolhek-herstel/AC-2): de kop van elke lezer met `--search` en `search/issues` voor
 * `gh api`. De test haalt elke vorm langs dezelfde aanvallentabel.
 * @type {readonly string[]}
 */
export const ZOEKVORMEN = [
  ...Object.entries(REVIEWER_READS).flatMap(([kop, { values }]) => (values.includes('--search') ? [kop] : [])),
  'search/issues',
];
// Geen `$`, backtick, `;`, spatie of aanhalingsteken: de shell van pnpm voert niets uit een waarde uit.
const SAFE_VALUE = /^[A-Za-z0-9_./,:-]+$/;

/**
 * De waarde van `--search` bij `gh pr list` en `gh issue list` (AC-16): één woord dat spaties, aanhalingstekens en `:` mag
 * bevatten, zonder stuurteken (U+0000 tot U+001F, U+007F) en zonder expansie; gh krijgt het woord direct, zonder tweede shell.
 * Geen kwalificatie `repo:`, `org:` of `user:` (een andere repository) en geen losse `OR`, `AND` of `NOT`, hoofdletterongevoelig;
 * de woorden komen uit een splitsing op witruimte en haakjes (`zoekScopeFout`, spec rolhek-herstel/AC-1).
 * @param {string} waarde @param {readonly string[]} expanded `Command.expanded`
 */
function zoekwaarde(waarde, expanded) {
  const stuurteken = [...waarde].some((teken) => teken.charCodeAt(0) < 0x20 || teken.charCodeAt(0) === 0x7f);
  return waarde !== '' && !expanded.includes(waarde) && !stuurteken && !zoekScopeFout(waarde.split(/[\s()]+/));
}

// Spec rolhek-herstel/AC-1: de aanvulling op elke weigering van een zoekvorm van de reviewer.
const ZOEKREGEL = 'zonder losse OR, AND of NOT en zonder repo:, org: of user: (spec rolhek-herstel/AC-1)';

/**
 * De gedeelde scopetoets van elke zoekvorm van de reviewer (spec rolhek-herstel/AC-1): waar als een woord,
 * hoofdletterongevoelig, precies `OR`, `AND` of `NOT` is (verruimt de zoekopdracht buiten `repo:`), of `repo:`, `org:` of
 * `user:` bevat (een andere repository). De aanroeper splitst: `--search` op witruimte en haakjes, `gh api` op `+` en haakjes.
 * @param {readonly string[]} woorden
 */
export function zoekScopeFout(woorden) {
  return woorden.some((woord) => /^(?:or|and|not)$/i.test(woord) || /(?:repo|org|user):/i.test(woord));
}

/**
 * De waarde van een optie uit `values`: `--search` volgens `zoekwaarde`, elke andere volgens `SAFE_VALUE`, `--jq` ook `JQ_PATHS`.
 * @param {string} optie @param {string | undefined} waarde @param {readonly string[]} expanded
 */
function waardeToegestaan(optie, waarde = '', expanded) {
  if (optie === '--search') return zoekwaarde(waarde, expanded);
  return SAFE_VALUE.test(waarde) && (optie !== '--jq' || JQ_PATHS.test(waarde));
}
// `--jq` alleen met paden (`.title`, `.a.b,.c`): geen jq-functies zoals `env`, die tokens uit de omgeving tonen.
const JQ_PATHS = /^\.[A-Za-z0-9_.]*(?:,\.[A-Za-z0-9_.]*)*$/;

// De generieke weigering van de reviewer (spec rolhek-lezen/AC-10): één sjabloon met de plaatshouders `<commando>`, `<tekst>`
// en `<glob>`. Elke term met `<tekst>` of `<glob>` is ingevuld zelf toegestaan; de test rolhek-lezen/AC-10 bewaakt dat.
const REVIEWER_ROUTE = "reviewer: alleen lezen (`<commando>` mag niet; framework §8); zoeken en tellen: gebruik de Grep-tool; zonder die tool: zoeken met `git grep -n -F -e '<tekst>' -- '<glob>'`, bestanden vinden met `git ls-files '<glob>'`, tellen met `git grep -c -F -e '<tekst>'`; noem in je rapport wat je niet kon nazoeken";

// rolhek-lezen/AC-6: `git grep` van de reviewer, elke optie als los woord.
const GREP_FLAGS = ['-n', '-i', '-w', '-v', '-l', '-L', '-c', '--count', '-h', '-F', '-E', '-I'];
const GREP_AANTAL = ['-C', '-A', '-B'];
const GREP_MELDING = `reviewer: \`git grep\` alleen met: ${GREP_FLAGS.join(', ')}, -e <patroon> (mag vaker), ${GREP_AANTAL.map((optie) => `${optie} <n>`).join(', ')} (<n> uit [0-9]{1,3}), elk als los woord (geen cluster, vastgeplakte waarde of =-vorm); patroon zonder stuurteken (newline, tab) en zonder $ of backtick buiten enkele aanhalingstekens; daarna refs of paden binnen de repo, een glob aangehaald na -- (spec rolhek-lezen; framework §8)`;
const GREP_WERKMAP = 'reviewer: `git grep` alleen met de werkmap in de repo; deze werkmap ligt erbuiten of is onbekend (na een `cd`), en dan kan git buiten de repo lezen (spec rolhek-lezen/AC-9)';
const GREP_GLOB_PATROON = "reviewer: een patroon met `*`, `?`, `[` of `{` alleen tussen enkele aanhalingstekens (`'a.*b'`), anders breidt bash het uit tot bestandsnamen; het rolhek leest de aanhaling niet zeker bij #, ${, $', $(, ((, backtick, \\ of een newline in het commando (spec rolhek-lezen/AC-7, R-ROLE-11)";
const LS_FILES_MELDING = "reviewer: `git ls-files` alleen zonder opties; paden of een aangehaalde glob (`'*.md'`), los of na -- (spec rolhek-lezen; framework §8)";
const PAD_MELDING = 'reviewer: een pad of glob blijft binnen de repo: geen `:` (pathspec-magie), `/` of `~` vooraan, geen segment `..` en alleen [A-Za-z0-9_./,:~^-] met de globtekens *, ?, [ en ] (spec rolhek-lezen/AC-8)';
const LEZER_MELDING = "reviewer: `wc` alleen met -l -w -c -m (ook als cluster), `head` met -n <N> of -<N>, `tail` met -n <N>, -n +<N> of -<N>, `sed` alleen als `sed -n '<a>p'` of `sed -n '<a>,<b>p'`, `ls` met een cluster uit 1aAlhdrtSRF; <N> uit [0-9]{1,7}; opties vooraan, daarna alleen paden (één -- mag), geen glob of $ (spec rolhek-lezen/AC-11)";
const GEVOLGD_MELDING = 'reviewer: `wc`, `head`, `tail` en `sed` lezen alleen bestanden die git volgt, binnen de werkmap (geen .env, link of nieuw bestand); lees een nieuw bestand met de Read-tool (spec rolhek-lezen/AC-11)';
const GIT_VORM_MELDING = 'reviewer: `git worktree list [--porcelain]`, `git branch` en `git tag` alleen lijsten (een patroon na --list, aangehaald met *), `git ls-tree` met lees-vlaggen, één tree-ish en paden, `git cat-file -s|-t|-e|-p <object>`, `git rev-parse` met lees-vlaggen en refs binnen de repo (spec rolhek-lezen/AC-13 en AC-14)';
const WERKMAP_MELDING = 'reviewer: `git -C <pad>` alleen precies één keer, letterlijk, naar de root van een werkmap uit `git worktree list`, en daarna geen andere globale optie (spec rolhek-lezen/AC-15)';
const VORM_MELDING = 'reviewer: geen redirect (ook geen invoer of 2>/dev/null), achtergrond (&), |& of groepering met ( ) (spec rolhek-lezen/AC-12)';

/** @typedef {import('./rolhek-lezers.mjs').Woord} Woord */
/** @type {Woord} */
const GEEN_WOORD = { word: '', pattern: '', raw: '', expands: false };

/**
 * Waarom de reviewer dit commando niet mag, of null als het mag (framework §8, spec rolhek-lezen). Eén `git -C <root>` vooraan
 * (AC-15) valt weg na de toets; de rest toetst dan de leeslijst, en voor `git grep` telt die root als werkmap in de repo (AC-9).
 * @param {readonly string[]} argv
 * @param {{ parsed: Command, cwd: string | null, root: string, feiten: LeesFeiten }} segment
 */
function reviewerRefusal(argv, { parsed, cwd, root, feiten }) {
  if (parsed.redirects.length > 0) return REVIEWER_ROUTE.replace('<commando>', () => argv.slice(0, 3).join(' '));
  if (segmentVormFout(parsed)) return VORM_MELDING;
  const metC = argv[0] === 'git' && argv[1] === '-C';
  if (metC && (!werkmapRoot(alsWoorden(argv, parsed)[2], { cwd, feiten }) || (argv[3] ?? '-').startsWith('-'))) return WERKMAP_MELDING;
  // Spec rolhek-weigerroute/AC-2: het absolute pad naar feiten.mjs in een werkmap telt als de relatieve vorm.
  const kern = feitenKern(metC ? ['git', ...argv.slice(3)] : argv, { parsed, feiten });
  if (kern === null) return FEITEN_MELDING;
  return leeslijstRefusal(kern, { parsed, werkmapInRepo: metC || werkmapInRepo(cwd, root), feiten });
}

/**
 * De leeslijst van de reviewer voor een commando zonder `git -C` (AC-1 tot AC-16).
 * @param {readonly string[]} kern
 * @param {{ parsed: Command, werkmapInRepo: boolean, feiten: LeesFeiten }} segment `werkmapInRepo`: voor `git grep` (AC-9)
 */
function leeslijstRefusal(kern, { parsed, werkmapInRepo, feiten }) {
  if (kern[0] === 'gh' && kern[1] === 'api') return apiLeesRefusal(alsWoorden(kern.slice(2), parsed));
  const head = kern[0] === 'gh' ? kern.slice(0, 3).join(' ') : kern.slice(0, 2).join(' ');
  if (head === 'git grep') return werkmapInRepo ? grepRefusal(alsWoorden(kern, parsed).slice(2)) : GREP_WERKMAP;
  if (head === 'git ls-files') return lsFilesRefusal(alsWoorden(kern, parsed).slice(2));
  const lezer = lezerRefusal(kern, { parsed, feiten });
  if (lezer !== undefined) return lezer;
  const generic = REVIEWER_ROUTE.replace('<commando>', () => kern.slice(0, 3).join(' '));
  const read = REVIEWER_READS[head] ?? REVIEWER_COMMANDS.find(({ pattern }) => pattern.test(head))?.read;
  if (read === undefined) return generic;
  const args = kern.slice(head.split(' ').length).map((arg) => leesVlag(head, arg));
  if (readArgsAllowed(args, read, parsed.expanded ?? [])) return null;
  const opties = [...read.flags, ...read.values.map((value) => `${value} <waarde>`)];
  const lijst = opties.length > 0 ? opties.join(', ') : 'geen opties; paden na --';
  const zoek = read.values.includes('--search') ? `; --search ${ZOEKREGEL}` : '';
  return `reviewer: \`${head}\` alleen met: ${lijst}; waarden alleen [A-Za-z0-9_./,:-] (spec rolhek-lezen; framework §8)${zoek}`;
}

/**
 * Spec english-conversion-expand, deel G (AC-20, D14): the flag concepts of the scripts whose read list the gate holds.
 * Only these heads canonicalise, so another program's own flag (`gh pr list --base`, `git log --since`) stays its own.
 * Subcommands of feiten.mjs are free positional words, so they need no mapping here.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const LEES_CONCEPTEN = {
  'node scripts/kit/feiten.mjs': ['factsFlags'],
  'pnpm leespad': ['readingPathFlags'],
  'pnpm meting': ['metricsFlags'],
};

/**
 * The Dutch form of an English flag of the script `head` (D2): the read list, its message and so the allowed set stay
 * Dutch, so the English form allows exactly what the Dutch form allows (A6). Any other word is returned unchanged.
 * @param {string} head @param {string} arg
 */
function leesVlag(head, arg) {
  for (const name of LEES_CONCEPTEN[head] ?? []) {
    const dutch = canonical(name, arg);
    if (dutch !== undefined) return dutch;
  }
  return arg;
}

// D14: the runner's host check is refused in both forms, anywhere in the command, as the Dutch flag always was.
const RUNNER_VLAGGEN = conceptOf('runnerFlags').pairs.flat();

const FEITEN = 'scripts/kit/feiten.mjs';
const FEITEN_MELDING =
  'reviewer: feiten.mjs alleen als node scripts/kit/feiten.mjs … vanuit de werkmaproot, of met het absolute pad naar een ' +
  'werkmap uit git worktree list (<root>/scripts/kit/feiten.mjs) (spec rolhek-weigerroute/AC-2)';

/**
 * `node <root>/scripts/kit/feiten.mjs …` telt als de relatieve vorm als het pad letterlijk is (geen expansie, `$`, backtick,
 * `~` of glob) en precies gelijk aan `<root>/scripts/kit/feiten.mjs` voor een root uit `ctx.werkmappen()`, zonder normalisatie
 * (spec rolhek-weigerroute/AC-2). Een ander pad dat op `scripts/kit/feiten.mjs` eindigt: null (de eigen weigering).
 * @param {readonly string[]} kern @param {{ parsed: Command, feiten: LeesFeiten }} bron
 * @returns {readonly string[] | null}
 */
function feitenKern(kern, { parsed, feiten }) {
  const pad = kern[1] ?? '';
  if (kern[0] !== 'node' || pad === FEITEN || !pad.endsWith(FEITEN)) return kern;
  const woord = alsWoorden(kern, parsed)[1];
  if (woord === undefined || woord.expands || /[$`~*?[{]/.test(woord.word)) return null;
  const bekend = feiten.werkmappen().some((root) => woord.word === `${root}/${FEITEN}`);
  return bekend ? ['node', FEITEN, ...kern.slice(2)] : null;
}

// rolhek-lezen/AC-21: de endpoints van `gh api` voor de reviewer, met `{owner}` en `{repo}` letterlijk (gh vult de
// basisrepository in). `<n>` uit [0-9]{1,12}, `<sha>` uit [0-9a-f]{7,40}, een query `?<q>` met <q> uit API_QUERY.
const API_N = '[0-9]{1,12}';
const API_SHA = '[0-9a-f]{7,40}';
const API_QUERY = '[A-Za-z0-9_.,:=&+-]+';
// De rest van een zoekopdracht: zonder `&` en `=` (geen tweede `q` of `advanced_search`); `zoekScopeFout` toetst de woorden.
// Haakjes mogen (rolhek-herstel/AC-1): `zoekScopeFout` splitst er ook op, zodat `x+OR(is:private)` een losse OR blijft.
const API_ZOEK_REST = '[A-Za-z0-9_.,:+()-]+';
const API_PADEN = [
  `pulls(?:/${API_N}(?:/(?:comments|files|commits))?)?`,
  `issues/${API_N}(?:/(?:comments|events))?`,
  `actions/runs(?:/${API_N}(?:/jobs)?)?`,
  `actions/jobs/${API_N}(?:/logs)?`,
  `commits/${API_SHA}(?:/status)?`,
];
const API_ENDPOINT = new RegExp(`^repos/\\{owner\\}/\\{repo\\}/(?:${API_PADEN.join('|')})(?:\\?${API_QUERY})?$`);
// Zoeken alleen in de eigen repository: `repo:` hoofdletterongevoelig, en de rest zonder `repo:`, `org:`, `user:` of operator (AC-16).
const API_ZOEKEN = new RegExp(`^search/issues\\?q=[Rr][Ee][Pp][Oo]:\\{owner\\}/\\{repo\\}\\+(${API_ZOEK_REST})$`);
// jq-namen die de omgeving, andere invoer of een module tonen, als los woord (ook `.env`, een geaccepteerd vals-positief).
const JQ_VERBODEN = /(?<![A-Za-z0-9_$])(?:env|\$env|inputs?|input_filename|\$__loc__|import|include)(?![A-Za-z0-9_])/i;
const API_MELDING =
  'reviewer: `gh api` alleen met precies één endpoint, in zijn geheel tussen aanhalingstekens: "repos/{owner}/{repo}/<pad>" ' +
  '(<pad>: pulls, pulls/<n>, pulls/<n>/comments|files|commits, issues/<n>, issues/<n>/comments|events, actions/runs, ' +
  'actions/runs/<n>, actions/runs/<n>/jobs, actions/jobs/<n>, actions/jobs/<n>/logs, commits/<sha>, commits/<sha>/status; ' +
  'met een query ?<q> uit [A-Za-z0-9_.,:=&+-]) of "search/issues?q=repo:{owner}/{repo}+<rest>" (<rest> uit [A-Za-z0-9_.,:+()-], ' +
  `${ZOEKREGEL}); opties alleen --paginate ` +
  'en --jq <filter>, elk als los woord; het filter zonder stuurteken, expansie, onaangehaald *, ?, [ of { en zonder env, ' +
  '$ENV, input, inputs, input_filename, $__loc__, import of include (spec rolhek-lezen/AC-21)';

/**
 * `gh api` van de reviewer (rolhek-lezen/AC-21): GET op één endpoint uit de vaste lijst, met alleen `--paginate` en
 * `--jq <filter>`, elk als los woord en in willekeurige volgorde.
 * @param {readonly Woord[]} woorden de woorden na `gh api`
 */
function apiLeesRefusal(woorden) {
  /** @type {Woord[]} */
  const endpoints = [];
  for (let index = 0; index < woorden.length; index += 1) {
    const woord = woorden[index] ?? GEEN_WOORD;
    if (woord.word === '--jq') {
      const filter = woorden[index + 1];
      if (filter === undefined || !jqFilterToegestaan(filter)) return API_MELDING;
      index += 1;
    } else if (woord.word !== '--paginate') {
      if (woord.word.startsWith('-')) return API_MELDING;
      endpoints.push(woord);
    }
  }
  const [endpoint] = endpoints;
  return endpoints.length === 1 && endpoint !== undefined && apiEndpointToegestaan(endpoint) ? null : API_MELDING;
}

/**
 * Het endpoint (AC-21): in zijn geheel tussen enkele of dubbele aanhalingstekens zonder `\`, niet geëxpandeerd en uit de lijst.
 * @param {Woord} woord
 */
function apiEndpointToegestaan({ word, raw, expands }) {
  const aangehaald = [`'${word}'`, `"${word}"`].includes(raw) && !raw.includes('\\');
  if (!aangehaald || expands) return false;
  if (API_ENDPOINT.test(word)) return true;
  const rest = API_ZOEKEN.exec(word)?.[1];
  return rest !== undefined && !zoekScopeFout(rest.split(/[+()]+/));
}

/**
 * Het filter van `--jq` (AC-21): geen stuurteken, geen expansie, geen onaangehaald glob- of brace-teken en geen naam uit
 * `JQ_VERBODEN`; verder volledige jq.
 * @param {Woord} woord
 */
function jqFilterToegestaan({ word, pattern, expands }) {
  const stuurteken = [...word].some((teken) => teken.charCodeAt(0) < 0x20 || teken.charCodeAt(0) === 0x7f);
  return !stuurteken && !expands && !/[*?[{]/.test(pattern) && !JQ_VERBODEN.test(word);
}

const REVIEWER_OPS = new Set(['(', ')', '&', '|&']);

/**
 * AC-12: voor de reviewer geen groepering, achtergrond of `|&`, getoetst op het hele commando, zodat ook een operator direct
 * na `)` (die aan geen segment hangt) telt.
 * @param {string} command @param {string} role @returns {string[]}
 */
function reviewerOperatoren(command, role) {
  if (role !== 'reviewer') return [];
  return tokensBeide(command).some(({ kind, value }) => kind === 'op' && REVIEWER_OPS.has(value)) ? [VORM_MELDING] : [];
}

/**
 * AC-12: een invoerredirect, een kopie van een descriptor, achtergrond (`&`), `|&` of groepering met `( … )` (de scheiding
 * `(` of `)` rond het segment); `{ …; }` weigert de leeslijst al op het woord `{`.
 * @param {Command} parsed
 */
function segmentVormFout({ inputs = [], kopieen = [], scheiding = '' }) {
  return inputs.length + kopieen.length > 0 || ['&', '|&', '(', ')'].includes(scheiding);
}

/**
 * De leesvormen uit AC-11, AC-13 en AC-14; `undefined` als het commando er geen van is.
 * @param {readonly string[]} kern @param {{ parsed: Command, feiten: LeesFeiten }} bron
 * @returns {string | null | undefined}
 */
function lezerRefusal(kern, bron) {
  const [woord = '', subcommando = ''] = kern;
  if (PAD_LEZERS.has(woord) || woord === 'ls') return bestandRefusal(kern, bron);
  if (woord !== 'git' || !GIT_VORMEN.has(subcommando)) return undefined;
  return gitLeesvorm(subcommando, alsWoorden(kern.slice(2), bron.parsed)) ? null : GIT_VORM_MELDING;
}

/**
 * `wc`, `head`, `tail`, `sed` en `ls` van de reviewer (AC-11): de vorm uit `lezerPaden`, elk pad volgens `insideRepo`, en bij
 * `wc`, `head`, `tail` en `sed` een bestand dat git volgt (`ctx.gevolgd`, in één aanroep voor het hele commando).
 * @param {readonly string[]} kern @param {{ parsed: Command, feiten: LeesFeiten }} bron
 */
function bestandRefusal(kern, { parsed, feiten }) {
  const [woord = '', ...args] = kern;
  const paden = lezerPaden(woord, alsWoorden(args, parsed));
  if (paden === null) return LEZER_MELDING;
  if (!paden.every(insideRepo)) return PAD_MELDING;
  return woord === 'ls' || paden.every((pad) => feiten.gevolgd().has(pad)) ? null : GEVOLGD_MELDING;
}

/**
 * De woorden van `argv` met hun vorm uit `Command.patterns` en `Command.raws` en of bash ze expandeert. `argv` is het
 * staartstuk van `words`; `patterns` en `raws` lopen achteraan gelijk op (`vangnetSegmenten` kan vooraan `do` weglaten).
 * @param {readonly string[]} argv @param {Command} parsed
 * @returns {Woord[]}
 */
function alsWoorden(argv, parsed) {
  const patterns = parsed.patterns ?? parsed.words;
  const raws = parsed.raws ?? parsed.words;
  const expanded = parsed.expanded ?? [];
  return argv.map((word, index) => ({
    word,
    pattern: patterns[patterns.length - argv.length + index] ?? word,
    raw: raws[raws.length - argv.length + index] ?? word,
    expands: expanded.includes(word),
  }));
}

/**
 * `git grep` van de reviewer (rolhek-lezen/AC-6 en AC-7): vaste opties als los woord; zonder `-e` is het eerste losse woord
 * het patroon, daarna refs of paden volgens `insideRepo` zonder `:` vooraan; na `--` alleen paden volgens AC-8.
 * @param {readonly Woord[]} woorden de woorden na `git grep`
 */
function grepRefusal(woorden) {
  // Zonder `-e` is het eerste losse woord het patroon; met `-e` zijn alle losse woorden refs of paden (zoals git ze leest).
  const stand = { patroonVolgt: !woorden.some(({ word }) => word === '-e') };
  for (let index = 0; index < woorden.length; index += 1) {
    const woord = woorden[index] ?? GEEN_WOORD;
    if (woord.word === '--') return pathspecsRefusal(woorden.slice(index + 1), 'git grep');
    const metWaarde = woord.word === '-e' || GREP_AANTAL.includes(woord.word);
    const fout = metWaarde ? grepWaardeRefusal(woord.word, woorden[index + 1]) : grepWoordRefusal(woord, stand);
    if (fout !== null) return fout;
    if (metWaarde) index += 1;
  }
  return null;
}

/**
 * De waarde na `-e` (altijd het patroon, ook met `-` vooraan) of na `-C`, `-A`, `-B` (`[0-9]{1,3}`).
 * @param {string} optie @param {Woord | undefined} waarde
 */
function grepWaardeRefusal(optie, waarde) {
  if (waarde === undefined) return GREP_MELDING;
  if (optie === '-e') return patroonRefusal(waarde);
  return /^[0-9]{1,3}$/.test(waarde.word) ? null : GREP_MELDING;
}

/**
 * Een vlag uit `GREP_FLAGS`, het patroon (als `stand.patroonVolgt`) of een ref of pad volgens `insideRepo` zonder `:` vooraan.
 * @param {Woord} woord @param {{ patroonVolgt: boolean }} stand
 */
function grepWoordRefusal(woord, stand) {
  if (woord.word.startsWith('-')) return GREP_FLAGS.includes(woord.word) ? null : GREP_MELDING;
  if (stand.patroonVolgt) {
    stand.patroonVolgt = false;
    return patroonRefusal(woord);
  }
  return insideRepo(woord.word) && !woord.word.startsWith(':') ? null : GREP_MELDING;
}

/**
 * Een patroon van `git grep` (rolhek-lezen/AC-7), getoetst op het woord zoals bash het aan git geeft: geen stuurteken
 * (U+0000 tot U+001F, U+007F), geen expansie (`$`, backtick buiten enkele aanhalingstekens) en geen onaangehaald glob- of
 * brace-teken (`Command.patterns`), dat bash tot bestandsnamen of extra woorden (`{x,-O}`) zou uitbreiden.
 * @param {Woord} woord
 */
function patroonRefusal({ word, pattern, expands }) {
  const stuurteken = [...word].some((teken) => teken.charCodeAt(0) < 0x20 || teken.charCodeAt(0) === 0x7f);
  if (stuurteken) return `${GREP_MELDING}; zoek een newline of tab met -E en [[:space:]]`;
  if (expands) return GREP_MELDING;
  return /[*?[{]/.test(pattern) ? GREP_GLOB_PATROON : null;
}

/**
 * `git ls-files` van de reviewer (rolhek-lezen/AC-1 en AC-8): geen opties; elk woord, los of na `--`, is een pad volgens
 * `pathspecRefusal`.
 * @param {readonly Woord[]} woorden de woorden na `git ls-files`
 */
function lsFilesRefusal(woorden) {
  const streep = woorden.findIndex(({ word }) => word === '--');
  const voor = streep === -1 ? woorden : woorden.slice(0, streep);
  if (voor.some(({ word }) => word.startsWith('-'))) return LS_FILES_MELDING;
  return pathspecsRefusal(streep === -1 ? woorden : [...voor, ...woorden.slice(streep + 1)], 'git ls-files');
}

/**
 * @param {readonly Woord[]} paden @param {'git grep' | 'git ls-files'} head
 */
function pathspecsRefusal(paden, head) {
  for (const pad of paden) {
    const fout = pathspecRefusal(pad, head);
    if (fout !== null) return fout;
  }
  return null;
}

/**
 * Eén padregel voor `git ls-files` en `git grep` (rolhek-lezen/AC-8): `insideRepo` met de globtekens `*`, `?`, `[` en `]`,
 * geen `:` vooraan (pathspec-magie). Een globteken moet aangehaald zijn (`Command.patterns`), zodat git de glob in de repo
 * toepast en niet bash. Leest het rolhek de aanhaling niet zeker (R-ROLE-11), dan is de weigering een geaccepteerd
 * vals-positief met een eigen melding; een woord zonder aanhalingsteken of `\` in `Command.raws` is echt onaangehaald.
 * @param {Woord} pad @param {'git grep' | 'git ls-files'} head
 */
function pathspecRefusal({ word, pattern, raw }, head) {
  if (!pathspecBinnen(word)) return PAD_MELDING;
  if (!/[*?[]/.test(pattern)) return null;
  if (/['"\\]/.test(raw))
    return `reviewer: het rolhek leest niet zeker dat de glob \`${word}\` aangehaald is (#, \${, $', $(, ((, backtick, \\ of een newline in het commando, R-ROLE-11); laat de glob weg of zoek in een map (bijv. \`-- docs\`) (spec rolhek-lezen/AC-8)`;
  const vorm = head === 'git grep' ? `git grep -n -F -e '<tekst>' -- '${word}'` : `git ls-files -- '${word}'`;
  return `reviewer: haal de glob aan, dan past git hem binnen de repo toe en niet bash: \`${vorm}\` (spec rolhek-lezen/AC-8)`;
}

/**
 * De werkmap ligt in de repo: de root of een map eronder (rolhek-lezen/AC-9); onbekend (null) telt als erbuiten.
 * @param {string | null} cwd @param {string} root
 */
function werkmapInRepo(cwd, root) {
  if (cwd === null) return false;
  const rel = path.relative(root, cwd);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * Pad-wrapper, variabele vóór het commando (`X=… cmd`, `env X=… cmd`) of een commando buiten de leeslijst (rolhek-lezen/AC-4).
 * @param {{ assignments: readonly string[], argv: readonly string[], pathWrappers: readonly string[], parsed: Command }} command
 * @param {{ cwd: string | null, root: string, feiten: LeesFeiten }} plek de werkmap van het segment (null: onbekend), de root
 *   van de repo en de lazy feiten uit `ctx.gevolgd` en `ctx.werkmappen`
 * @param {Decision} decision
 */
function reviewerBash({ assignments, argv, pathWrappers, parsed }, { cwd, root, feiten }, decision) {
  if (pathWrappers.length > 0) decision.deny.push(`reviewer: een pad-wrapper (\`${pathWrappers[0] ?? ''}\`) is verboden; framework §8`);
  if (assignments.length > 0)
    decision.deny.push(`reviewer: geen variabele vóór het commando (\`${(assignments[0] ?? '').split('=')[0] ?? ''}\`); framework §8`);
  const refusal = reviewerRefusal(argv, { parsed, cwd, root, feiten });
  if (refusal !== null) decision.deny.push(refusal);
}

/**
 * @param {readonly string[]} args
 * @param {{ flags: string[], values: string[], positional: number, paths?: boolean, count?: boolean }} read
 * @param {readonly string[]} expanded `Command.expanded`, voor de waarde van `--search` (AC-16)
 */
function readArgsAllowed(args, read, expanded) {
  let positional = 0;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    // Na `--` alleen paden: een woord met `-` vooraan geeft pnpm aan het script door, en dat kan het als optie lezen.
    if (arg === '--' && read.paths === true) return args.slice(index + 1).every((path) => insideRepo(path) && !path.startsWith('-'));
    if (read.values.includes(arg)) {
      index += 1;
      if (!waardeToegestaan(arg, args[index], expanded)) return false;
    } else if (arg.startsWith('-')) {
      // `-<n>` (git log -5) is een aantal, geen optie.
      if (!read.flags.includes(arg) && !(read.count === true && /^-\d+$/.test(arg))) return false;
    } else if (positional >= read.positional || !insideRepo(arg)) return false;
    else positional += 1;
  }
  return true;
}

/**
 * De generator via het script of rechtstreeks met node.
 * @param {string} program
 * @param {readonly string[]} args
 */
function isNewResource(program, args) {
  if (program === 'pnpm') return args[0] === 'new:resource' || (args[0] === 'run' && args[1] === 'new:resource');
  return program === 'node' && args.some((arg) => /(?:^|\/)scripts\/kit\/new-resource\.mjs$/.test(arg));
}

/**
 * Wat voor elke rol verboden is (zelfreview, hooks overslaan, push naar main), plus wat alleen een subagent niet mag.
 * @param {{ assignments: string[], argv: string[], expanded: readonly string[] }} command
 * @param {{ role: string, ctx: Ctx }} who
 * @param {Decision} decision
 */
function forbidden({ assignments, argv, expanded }, { role, ctx }, decision) {
  const [word = '', ...args] = argv;
  const program = programName(word);
  const lefthook = [...assignments, ...(program === 'export' ? args : [])].find((word) => /^LEFTHOOK(?:_\w+)?=/.test(word));
  if (lefthook !== undefined) decision.deny.push(`${lefthook}: git-hooks overslaan is verboden (AGENTS.md)`);
  if ([...assignments, ...(program === 'export' ? args : [])].some((word) => /^CI=/.test(word)))
    decision.deny.push('De agent zet CI niet lokaal; dit kan de hostcontrole van de runner omzeilen');
  if (program === 'git') decision.deny.push(...gitForbidden(args, { role, branch: ctx.branch }));
  if (program === 'git' && role === 'hoofdsessie') decision.ask.push(...gitPersistsProgram(args));
  // Voor elk programma (ook pnpm test:db of bash scripts/runner.sh), en ook `export NAAM` of `declare -x NAAM=…`.
  const gitEnv = [...assignments, ...(ENV_EXPORTERS.has(program) ? args : [])].find((word) => GIT_ENV.test(word));
  if (gitEnv !== undefined)
    decision.deny.push(`${gitEnv.split('=')[0] ?? ''}: git-configuratie of -map via de omgeving kan de vertrouwde basis verleggen (ADR 0046)`);
  if (program === 'gh') decision.deny.push(...ghForbidden(args, expanded));
  if (program === 'pnpm' && pnpmCommand(args)[0] === 'format') {
    const melding = 'pnpm format schrijft de hele repository, inclusief beschermde paden; gebruik gerichte formattering';
    if (role === 'hoofdsessie') decision.ask.push(melding);
    else decision.deny.push(melding);
  }
  decision.deny.push(...indirectForbidden(program, args, role));
  if (role !== 'hoofdsessie' && (['eval', 'source', '.'].includes(program) ||
    (SHELLS.has(program) && !args.some((arg) => !arg.startsWith('-')))))
    decision.deny.push(`subagent: ${program} voert tekst uit die het rolhek niet ziet (eval, source, shell zonder scriptbestand)`);
  if (role !== 'hoofdsessie') {
    const command = { program, args, expanded };
    decision.deny.push(...subagentGitHub(command), ...subagentTokens(command), ...subagentFormatting(command, ctx));
  }
  if (role !== 'hoofdsessie' && isNewResource(program, args))
    decision.deny.push('pnpm new:resource: alleen de hoofdsessie (ADR 0047 punt 6); wat hij schrijft, ziet het rolhek niet');
}

// Shell-sleutelwoorden die geen programma zijn; `{` en `[` staan daarom niet onder de glob-regel.
const SHELL_WORDS = new Set(['{', '}', '[', '[[', ']]', '!']);

/**
 * Letterlijk: geen expansie (`$`, backtick), geen glob (`*`, `?`, `[`, `{`) en geen `~` vooraan; dan weet het rolhek
 * vóór het uitvoeren welk programma draait. `pattern` (`Command.patterns`): aangehaalde glob-tekens tellen niet (spec rolhek-vooraf AC-2 (b)).
 * @param {string} word
 * @param {string} [pattern]
 */
function literalWord(word, pattern = word) {
  return SHELL_WORDS.has(word) || (!/[$`]/.test(word) && !/[*?[{]/.test(pattern) && !pattern.startsWith('~'));
}

// Sleutelwoorden en omhulsels vóór het commandowoord. Hun opties zijn niet te overzien (`sudo --weird v`), dus na zo'n
// begin moet elk woord van het segment letterlijk zijn: dicht falen, ook bij `time ls *.md`.
const KEYWORDS = new Set(['{', '}', '!', 'if', 'then', 'elif', 'else', 'fi', 'do', 'done', 'while', 'until']);
const COMMAND_WRAPPERS = new Set(['time', 'env', 'nice', 'command', 'nohup', 'exec', 'stdbuf', 'timeout', 'sudo', 'coproc',
  'setsid', 'flock', 'watch', 'chroot', 'doas', 'unbuffer', 'parallel', 'script']);

// Brace-expansie (`{` met verderop `,` of `..`: `g{h..h}`, `{g,x}h`) en POSIX-klassen (`[[:alpha:]]`, `[[=h=]]`, `[[.h.]]`, ook `[![:digit:]]`)
// kunnen elke naam opleveren; een vangnet heeft geen expander nodig, dus dicht, ook onaangehaald `echo {a,b}`. Getoetst op
// `Command.patterns`: tussen aanhalingstekens (`echo '{a,b}'`, een `--jq`-filter, `python3 -c "…{…}…"`) expandeert bash
// niets en telt het teken niet (spec rolhek-vooraf AC-2 (b)). `[[` als los woord mag.
// Programma's die met een geëxpandeerd argument (`$X`, `$(…)`) geen ander commando of GitHub-aanroep kunnen starten.
// `sed` (`e`) en `awk` (`system()`) kunnen dat wel en staan er daarom niet in.
const EXPANSION_SAFE = new Set(['echo', 'printf', 'cat', 'ls', 'cp', 'mv', 'rm', 'mkdir', 'rmdir', 'touch', 'grep',
  'head', 'tail', 'wc', 'sort', 'uniq', 'diff', 'cmp', 'test', '[', 'cd', 'basename', 'dirname', 'realpath', 'readlink', 'stat',
  'file', 'du', 'df']);
// Losse woorden die op een gh-opdracht wijzen, in hetzelfde segment als het variabele woord; bewust vals positief:
// `echo $HOME run`, maar niet `cd $TMPDIR && gh issue list` (spec rolhek-vooraf AC-2 (a)).
const GH_SUBCOMMAND = /(?:^|[\s;&|(){}<>])(?:pr|api|repo|release|workflow|run|issue|label|secret|merge|review|create)(?=$|[\s;&|(){}<>])/;
const SHELL_EXPANSION = /\{.*(?:,|\.\.)|\[[^\]]*\[[:=.]/s;

/**
 * Een woord met een glob (`*`, `?`, `[…]`) waarvan de naam `gh` of `gh.exe` kan zijn, op elke positie: zo hangt de regel
 * niet af van een lijst omhulsels (`setsid /usr/bin/g[h] …`). `cat g*.txt` en `ls src/*.ts` matchen niet. `word` is de
 * vorm uit `Command.patterns`: een aangehaald glob-teken telt niet (spec rolhek-vooraf AC-2 (b)). Een klasse volgens bash: `g[]h]` en
 * `g[[:alpha:]]` passen op gh; zonder sluitende `]` is de `[` letterlijk (`g[!]`, `[^]h`; spec rolhek-vooraf AC-2 (c), #622). `ruim`
 * (`Command.ruim`): het commando had een `\`, `'` of `"`; een klasse kan dan op elk teken passen (`/usr/bin/[\!g]h`; review
 * B3, eigenaarbesluit 7 november 2026). Een aangehaalde `[` is in `patterns` al `QUOTED` en opent dus nooit een klasse.
 * @param {string} word @param {boolean} [ruim]
 */
function globForGh(word, ruim = false) {
  const name = word.slice(word.lastIndexOf('/') + 1);
  const { regex: pattern, glob } = globTekstRegex(name, { teken: globPart, elk: '.', alles: '.*', ruim });
  if (!glob) return false;
  try {
    const matcher = new RegExp(`^${pattern}$`, 'i');
    return matcher.test('gh') || matcher.test('gh.exe');
  } catch {
    // Na `globTekstRegex` hoort elk patroon geldig te zijn; lukt het toch niet, dan dicht.
    return true;
  }
}

/**
 * Eén teken van een shell-glob buiten een klasse als reguliere expressie: `*`, `?` of een letterlijk teken.
 * @param {string} part
 */
function globPart(part) {
  if (part === '*') return '.*';
  if (part === '?') return '.';
  return part.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

/**
 * Het eerste woord dat als commandowoord kan dienen en niet letterlijk is, of null. Na toewijzingen telt het eerste woord;
 * begint het segment met een sleutelwoord of omhulsel, dan telt elk woord. `patterns`: `Command.patterns` (zelfde index).
 * @param {readonly string[]} words
 * @param {readonly string[]} patterns
 * @returns {string | null}
 */
function hiddenCommandWord(words, patterns) {
  const start = words.findIndex((word) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
  if (start === -1) return null;
  const [first = ''] = words.slice(start);
  const all = KEYWORDS.has(first) || COMMAND_WRAPPERS.has(programName(first));
  const einde = all ? words.length : start + 1;
  for (let index = start; index < einde; index += 1) {
    const word = words[index] ?? '';
    if (!literalWord(word, patterns[index] ?? word)) return word;
  }
  return null;
}

const FIND_EXEC = new Set(['-exec', '-execdir', '-ok', '-okdir']);
// Na xargs of find -exec: een omhulsel, shell of git kan met argumenten uit een bestand of stdin alsnog gh of een
// git-alias (`!gh …`) starten. Dicht falen: zo'n commandowoord is altijd verboden, ook zonder zichtbare gh erna.
const INDIRECT_LAUNCHERS = new Set([...COMMAND_WRAPPERS, 'git', 'eval', 'xargs', 'find', 'bash', 'sh', 'zsh', 'dash', 'ksh']);

/**
 * Programma's die een ander commando starten: xargs met vervangtekst of find -exec met een commandowoord dat niet
 * letterlijk is, en eval of `bash -c` met expansie (voor elke rol); voor een subagent elke xargs of find -exec met een
 * commandowoord.
 * @param {string} program
 * @param {readonly string[]} args
 * @param {string} role
 * @returns {string[]}
 */
function indirectForbidden(program, args, role) {
  const xargs = program === 'xargs' ? xargsCall(args) : null;
  const execs = program === 'find' ? args.flatMap((arg, index) => (FIND_EXEC.has(arg) ? [args[index + 1] ?? ''] : [])) : [];
  /** @type {string[]} */
  const found = [];
  const replaced = xargs !== null && xargs.command !== null &&
    (!literalWord(xargs.command) || (xargs.replace !== null && xargs.command.includes(xargs.replace)));
  if (replaced || execs.some((word) => !literalWord(word)))
    found.push(`${program}: een commandowoord dat niet letterlijk is, is verboden, voor elke rol`);
  const launched = [xargs?.command ?? '', ...execs].map((word) => programName(word));
  if (launched.includes('gh'))
    found.push(`${program}: gh via xargs of find -exec ontloopt de gh-controles; verboden, voor elke rol (roep gh rechtstreeks aan)`);
  const launcher = launched.find((name) => INDIRECT_LAUNCHERS.has(name));
  if (launcher !== undefined)
    found.push(`${program}: \`${launcher}\` via xargs of find -exec kan gh of een alias starten die het rolhek niet ziet; verboden, voor elke rol`);
  if ((program === 'eval' || (SHELLS.has(program) && args.some((arg) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(arg)))) &&
    args.some((arg) => /[$`]/.test(arg)))
    found.push(`${program}: tekst met expansie uitvoeren is verboden, voor elke rol`);
  if (role !== 'hoofdsessie' && ((xargs !== null && xargs.command !== null) || execs.length > 0))
    found.push(`subagent: ${program} start een ander commando; roep het commando rechtstreeks aan`);
  return found;
}

const XARGS_OPTIONS_WITH_VALUE = /^-[IJnLPsdEaRS]$/;

/**
 * Het commandowoord van xargs en de vervangtekst (`-I %`, `-I%`, `-J %`, `-i`, `--replace[=R]`), of null.
 * @param {readonly string[]} args
 * @returns {{ command: string | null, replace: string | null }}
 */
function xargsCall(args) {
  /** @type {string | null} */
  let replace = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--') return { command: args[index + 1] ?? null, replace };
    if (!arg.startsWith('-')) return { command: arg, replace };
    if (/^-[IJ]./.test(arg)) replace = arg.slice(2);
    if (/^-[IJ]$/.test(arg)) replace = args[index + 1] ?? '';
    if (/^-i/.test(arg)) replace = arg.slice(2) || '{}';
    if (arg.startsWith('--replace')) replace = arg.split('=')[1] ?? '{}';
    if (XARGS_OPTIONS_WITH_VALUE.test(arg)) index += 1;
  }
  return { command: null, replace };
}

/** @typedef {{ program: string, args: readonly string[], expanded: readonly string[] }} Invocation */

// Subagents lezen alleen bij GitHub (eigenaarkeuze): al het andere, ook aliassen (`gh pr new`), `gh auth` en
// `gh extension`, weigert het rolhek. `gh api` loopt via apiReads. Issues en aliassen lezen mag (spec leerlus, AC-7).
const SUBAGENT_GH = [
  /^pr (?:view|diff|checks|list|status)$/,
  /^run (?:view|list|watch)$/,
  /^issue (?:view|list|ls|status)$/,
  /^repo view$/,
  /^alias list$/,
  /^version$/,
];
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);

/**
 * `gh` buiten de allowlist. gh achter een omhulsel, xargs of `bash -c` vangt rawForbidden op de ruwe tekst.
 * @param {Invocation} command
 * @returns {string[]}
 */
function subagentGitHub({ program, args }) {
  const gh = withoutRepo(args);
  if (program === 'gh' && !(gh[0] === 'api' ? apiReads(apiCall(gh.slice(1))) : SUBAGENT_GH.some((p) => p.test(gh.slice(0, 2).join(' ')))))
    return [`subagent: alleen lezende gh-opdrachten (\`gh ${gh.slice(0, 2).join(' ')}\` mag niet); de rest doet de hoofdsessie`];
  return [];
}

const CURL_CONFIG = /^(?:-[a-zA-Z]*K|--config(?:=|$)|--netrc|-e$|--execute(?:=|$))/;
// Tokenvormen voor curl/wget: een tokenwoord of credentialoptie (curl `--user`, wget `--http-user`, `--http-password`,
// `--password`), of `-u`/`-U` alleen of in een cluster van korte opties (`-u`, `-su`, `-uuser:x`; één `-`, niet `--…`).
const TOKEN_WOORD = /authorization|bearer|token|--user\b|--http-user\b|--http-password\b|--password\b/i;
const KORT_U = /(?:^|\s)-[a-zA-Z]*u/i;

/**
 * curl/wget met een token en ergens "github" in de argumenten (hoofdletterongevoelig, elke vorm: github.com, GHES,
 * raw.githubusercontent.com), een config- of headerbestand (`-K`, een headerbestand via -H) of een niet-letterlijk argument
 * (`"$U"`): wat er dan naar buiten gaat, ziet het rolhek niet.
 * @param {Invocation} command
 * @returns {string[]}
 */
function subagentTokens({ program, args, expanded }) {
  if (program !== 'curl' && program !== 'wget') return [];
  /** @type {string[]} */
  const found = [];
  const text = args.join(' ');
  // Bewust overal in de tekst (deny-kant): "github" in elke vorm, geen hostparsing (spec codeql-bewaking, OV-1).
  if (/github/i.test(text) && (TOKEN_WOORD.test(text) || KORT_U.test(text)))
    found.push('subagent: GitHub-API met een token via curl/wget omzeilt de gh-allowlist; gebruik een lezende gh-opdracht');
  const headerFile = (/** @type {string} */ arg, /** @type {number} */ index) =>
    /^(?:-[a-zA-Z]*H|--header=?)@/.test(arg) || (/^(?:-[a-zA-Z]*H|--header)$/.test(arg) && (args[index + 1] ?? '').startsWith('@'));
  if (args.some((arg, index) => CURL_CONFIG.test(arg) || headerFile(arg, index)))
    found.push('subagent: curl/wget met een config-, netrc- of headerbestand is verboden; zet opties letterlijk');
  if (args.some((arg) => expanded.includes(arg) || arg.includes('$')))
    found.push('subagent: curl/wget alleen met letterlijke argumenten, geen $-expansie');
  return found;
}

/**
 * Brede formattering: `pnpm lint --fix` (ook via `run`), xargs met prettier/eslint die schrijft, of prettier/eslint met
 * `--write`/`-w`/`--fix` zonder expliciete bestanden.
 * @param {Invocation} command
 * @param {Ctx} ctx
 * @returns {string[]}
 */
function subagentFormatting({ program, args }, ctx) {
  const [script = '', ...scriptArgs] = program === 'pnpm' ? pnpmCommand(args) : [];
  const writes = (/** @type {readonly string[]} */ words) => words.some((arg) => FORMATTER_WRITES.test(arg));
  if ((/^(?:lint|format)(?::|$)/.test(script) && writes(scriptArgs)) ||
    (program === 'xargs' && args.some((arg) => ['prettier', 'eslint'].includes(programName(arg))) && writes(args)) ||
    broadFormat(formatterCall(program, args), ctx))
    return ['subagent: prettier/eslint met --write/-w/--fix alleen met expliciete bestanden, geen map, glob, script of xargs'];
  return [];
}

const PNPM_OPTIONS_WITH_VALUE = new Set(['-C', '--dir', '-F', '--filter', '--filter-prod', '--reporter', '--loglevel', '--workspace-concurrency', '--test-pattern', '--changed-files-ignore-pattern']);

/**
 * Het pnpm-commando met zijn argumenten, na de pnpm-opties en `run` (`pnpm -s --dir . run format` → `['format']`).
 * @param {readonly string[]} args
 * @returns {readonly string[]}
 */
function pnpmCommand(args) {
  let index = 0;
  while ((args[index] ?? '').startsWith('-')) index += PNPM_OPTIONS_WITH_VALUE.has(args[index] ?? '') ? 2 : 1;
  const rest = args.slice(index);
  return rest[0] === 'run' || rest[0] === 'run-script' ? pnpmCommand(rest.slice(1)) : rest;
}

/**
 * Het aangeroepen programma achter een starter (`pnpm exec`, `pnpm dlx`, `pnpm <bin>`, `npx`).
 * @param {string} program
 * @param {readonly string[]} args
 * @returns {{ tool: string, rest: readonly string[] }}
 */
function formatterCall(program, args) {
  /** @param {readonly string[]} words */
  const launched = (words) => {
    const index = words.findIndex((word) => !word.startsWith('-'));
    return index === -1 ? { tool: '', rest: [] } : { tool: programName(words[index] ?? ''), rest: words.slice(index + 1) };
  };
  if (program === 'pnpm') {
    const [command = '', ...rest] = pnpmCommand(args);
    return command === 'exec' || command === 'dlx' ? launched(rest) : { tool: programName(command), rest };
  }
  return ['npx', 'pnpx', 'bunx', 'yarn'].includes(program) ? launched(args) : { tool: program, rest: args };
}

const FORMATTER_WRITES = /^(?:--write|--fix|-[a-zA-Z]*w[a-zA-Z]*)(?:=|$)/;
const FORMATTER_OPTIONS_WITH_VALUE = new Set(['-c', '--config', '--ignore-path', '--plugin', '--parser', '--log-level', '--cache-location', '--cache-strategy', '--stdin-filepath', '--stdin-filename', '--ext', '--rule', '-f', '--format', '-o', '--output-file', '--max-warnings', '--ignore-pattern', '--fix-type', '--env', '--global', '--parser-options', '--rulesdir', '--resolve-plugins-relative-to', '--suppressions-location', '--concurrency', '--flag']);

/**
 * prettier/eslint die schrijft zonder expliciete bestanden: geen operand, `.`, een map, een glob of iets buiten de repo.
 * @param {{ tool: string, rest: readonly string[] }} call
 * @param {Ctx} ctx
 */
function broadFormat({ tool, rest }, ctx) {
  if ((tool !== 'prettier' && tool !== 'eslint') || !rest.some((arg) => FORMATTER_WRITES.test(arg))) return false;
  /** @type {string[]} */
  const operands = [];
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? '';
    if (arg === '--') operands.push(...rest.slice(index + 1));
    if (arg === '--') break;
    if (FORMATTER_OPTIONS_WITH_VALUE.has(arg)) index += 1;
    else if (!arg.startsWith('-')) operands.push(arg);
  }
  return operands.length === 0 || operands.some((operand) => {
    const rel = relative(ctx, operand);
    return rel === null || /[*?[{]/.test(operand) || ctx.isDir(rel);
  });
}

/**
 * @param {readonly string[]} args
 * @param {{ role: string, branch: string }} who
 * @returns {string[]}
 */
export function gitForbidden(args, { role, branch }) {
  const { subcommand, rest, config } = gitSubcommand(args);
  /** @type {string[]} */
  const found = [];
  if (config.some((setting) => /^core\.hookspath/i.test(setting))) found.push('git -c core.hooksPath: hooks omleiden is verboden');
  if (args.includes('--no-verify')) found.push('--no-verify is verboden (AGENTS.md)');
  if (subcommand === 'commit' && commitSkipsHooks(rest)) found.push('git commit -n slaat de hooks over: verboden');
  if (subcommand === 'config' && setsHooksPath(rest)) found.push('core.hooksPath zetten is verboden');
  if (config.some((setting) => TRUSTED_CONFIG.test(setting)) || movesTrustedBase(subcommand, rest))
    found.push('de vertrouwde basis (origin/main en remote origin) verander je alleen met git fetch (ADR 0046)');
  if (subcommand === 'push' && pushesMain(rest, branch)) found.push(PUSH_MAIN_REDEN);
  if (subcommand === 'push' && forcePushes(rest)) found.push('force-push is verboden, ook voor de hoofdsessie (WS-04)');
  if (subcommand === 'branch' && deletesMain(rest)) found.push('git branch -d/-D/--delete van main is verboden (ADR 0046 punt 26)');
  if (shellAlias(args, { subcommand, rest, config }))
    found.push('een git-alias met `!` (shellcommando) of via --config-env is verboden, voor elke rol: het rolhek ziet niet wat er draait');
  found.push(...gitWriteOptions(subcommand, rest));
  if (role === 'hoofdsessie') return found;
  if (subcommand === 'push' || subcommand === 'merge' || subcommand === 'rebase')
    found.push(`subagent: git ${subcommand} doet de hoofdsessie`);
  if (subcommand === 'reset' && rest.includes('--hard')) found.push('subagent: git reset --hard is verboden');
  if (subcommand.startsWith('credential')) found.push('subagent: git credential geeft tokens vrij; verboden');
  found.push(...gitPersistsProgram(args));
  return found;
}

// `--output` en elke afkorting ervan (git accepteert een unieke prefix); `--op…` tot `--open-files-in-pager` bij git grep.
/**
 * `arg` is `full` of een afkorting ervan vanaf `min` tekens (git accepteert een unieke prefix), met of zonder `=waarde`.
 * @param {string} arg
 * @param {string} full
 * @param {number} min
 */
function abbreviates(arg, full, min) {
  const name = arg.split('=')[0] ?? '';
  return name.length >= min && full.startsWith(name);
}

// Git-subcommando's met de diff-optie `--output=<bestand>`.
const DIFF_OUTPUT = new Set(['diff', 'log', 'show', 'diff-tree', 'diff-index', 'diff-files', 'range-diff', 'whatchanged', 'reflog', 'stash']);

/**
 * Opties waarmee een leescommando een bestand schrijft of een programma start, voor elke rol (spec rolhek-lezen/AC-2):
 * `--output` bij de diff-familie (git staat daar geen afkorting toe; de afkortingen weigeren we defensief),
 * `git format-patch -o` (ook in een cluster, `-ko`)/`--output-directory`/`--output` en `git grep -O`/`--open-files-in-pager`, ook in een cluster (`-nOvim`).
 * Bekend vals-positief: `--output` als waarde van een andere optie (`git log -S --output`).
 * @param {string} subcommand
 * @param {readonly string[]} rest
 */
function gitWriteOptions(subcommand, rest) {
  if (DIFF_OUTPUT.has(subcommand) && rest.some((arg) => abbreviates(arg, '--output', 3)))
    return [`git ${subcommand} --output schrijft een bestand buiten het rolhek om; verboden, voor elke rol`];
  if (subcommand === 'format-patch' && rest.some((arg) => /^-[^-]*o/.test(arg) || abbreviates(arg, '--output-directory', 3)))
    return ['git format-patch -o/--output schrijft bestanden buiten het rolhek om; verboden, voor elke rol'];
  if (subcommand === 'grep' && grepOpensFiles(rest))
    return ['git grep -O/--open-files-in-pager start een programma; verboden, voor elke rol'];
  return [];
}

// Korte opties van git grep die een waarde nemen: de rest van het cluster of het volgende woord is die waarde.
const GREP_VALUE_FLAGS = 'efABCm';

/**
 * `-O` in een cluster (`-O`, `-nOvim`, `-iO`) of `--op…` tot `--open-files-in-pager`; `-eFOO` en `-e -O` zijn een patroon.
 * @param {readonly string[]} rest
 */
function grepOpensFiles(rest) {
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? '';
    if (arg === '--') return false;
    if (abbreviates(arg, '--open-files-in-pager', 4)) return true;
    const cluster = /^-[^-]/.test(arg) ? grepCluster(arg.slice(1)) : 'geen';
    if (cluster === 'open') return true;
    if (cluster === 'waarde-volgt') index += 1;
  }
  return false;
}

/**
 * Leest een cluster korte opties van git grep tot de eerste optie die een waarde neemt.
 * @param {string} cluster
 * @returns {'open' | 'waarde-volgt' | 'geen'}
 */
function grepCluster(cluster) {
  for (let at = 0; at < cluster.length; at += 1) {
    const flag = cluster[at] ?? '';
    if (flag === 'O') return 'open';
    if (GREP_VALUE_FLAGS.includes(flag)) return at === cluster.length - 1 ? 'waarde-volgt' : 'geen';
  }
  return 'geen';
}

/**
 * Een git-alias die een shellcommando start (`-c alias.x=!…`, `git config alias.x '!…'`) of zijn waarde uit de omgeving haalt
 * (`--config-env alias.x=VAR`); `git -c core.quotepath=false log` mag.
 * @param {readonly string[]} args
 * @param {{ subcommand: string, rest: readonly string[], config: readonly string[] }} git
 */
function shellAlias(args, { subcommand, rest, config }) {
  const fromEnv = args.some((arg, index) =>
    (/^--config-env=alias\./i.test(arg)) || (arg === '--config-env' && /^alias\./i.test(args[index + 1] ?? '')));
  if (fromEnv || config.some((setting) => /^alias\.[^=]*=\s*!/i.test(setting))) return true;
  return subcommand === 'config' && rest.some((arg) => /^alias\./i.test(arg)) && rest.some((arg) => /^\s*!/.test(arg));
}

// git accepteert elke unieke prefix van een long option: `--d` t/m `--delete`.
const BRANCH_DELETE_FLAGS = /^(?:--d(?:e(?:l(?:e(?:t(?:e)?)?)?)?)?|-[a-zA-Z]*[dD][a-zA-Z]*)$/;

/**
 * `git branch -d/-D/--delete` met `main` of `refs/heads/main` als operand.
 * @param {readonly string[]} rest
 */
function deletesMain(rest) {
  const deletes = rest.some((arg) => BRANCH_DELETE_FLAGS.test(arg));
  return deletes && rest.some((arg) => arg === 'main' || arg === 'refs/heads/main');
}

const COMMIT_VALUE_FLAGS = new Set(['m', 'F', 'C', 'c', 't', 'S']);

/**
 * `-n` in een cluster (`-an`, `-nm x`), niet in de waarde van `-m`.
 * @param {readonly string[]} rest
 */
function commitSkipsHooks(rest) {
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? '';
    if (arg === '--') return false;
    if (/^-[^-]/.test(arg)) {
      const flags = clusterFlags(arg.slice(1));
      if (flags.hooks) return true;
      if (flags.takesNext) index += 1;
    } else if (['--message', '--file', '--author', '--date', '--template', '--reuse-message'].includes(arg)) index += 1;
  }
  return false;
}

/**
 * @param {string} cluster
 * @returns {{ hooks: boolean, takesNext: boolean }}
 */
function clusterFlags(cluster) {
  for (let index = 0; index < cluster.length; index += 1) {
    const flag = cluster[index] ?? '';
    if (flag === 'n') return { hooks: true, takesNext: false };
    if (COMMIT_VALUE_FLAGS.has(flag)) return { hooks: false, takesNext: index === cluster.length - 1 };
  }
  return { hooks: false, takesNext: false };
}

// De hooks lezen besluiten en autoRunner uit de lokale ref origin/main (ADR 0046). Een eigen commit of een andere
// remote onder die naam zou bevoegdheid geven die nooit is toegekend; de CI-guard leest main bij GitHub en blijft de grens.
const TRUSTED_CONFIG = /^(?:remote\.origin\.|url\.|include\.|includeif\.)/i;
const TRUSTED_NAME = /^(?:refs\/(?:heads|tags)\/)?origin\/(?:main|HEAD)$/;
const TRUSTED_DESTINATION = /:\+?(?:refs\/remotes\/)?origin\/(?:main|HEAD|\*)$/;
// Omgevingsvariabelen die git een andere config, repository of werkmap geven (`GIT_CONFIG_COUNT`, `GIT_DIR`, ...).
const GIT_ENV = /^GIT_(?:CONFIG\w*|DIR|WORK_TREE|TEMPLATE_DIR)(?:=|$)/;
const ENV_EXPORTERS = new Set(['export', 'declare', 'typeset', 'readonly', 'local']);
const READ_ONLY_CONFIG = ['--get', '--get-all', '--get-regexp', '--list', '-l', '--show-origin'];
const BRANCH_READ_FLAGS = /^(?:--set-upstream-to|-u|--contains|--no-contains|--merged|--no-merged|--points-at|--list|-l)(?:=|$)/;

/**
 * @param {string} subcommand
 * @param {readonly string[]} rest
 */
function movesTrustedBase(subcommand, rest) {
  const operands = rest.filter((arg) => !arg.startsWith('-'));
  switch (subcommand) {
    case 'update-ref':
      if (rest.some((arg) => arg.length > 2 && '--stdin'.startsWith(arg))) return true;
      return rest.some((arg) => /^refs\/remotes\/origin\//.test(arg));
    case 'replace':
      // Een vervangend object laat main naar andere inhoud wijzen; alleen de lijst lezen mag.
      return !(rest.length === 0 || rest.includes('--list') || rest.includes('-l'));
    case 'symbolic-ref':
      return rest.some((arg) => /^refs\/remotes\/origin\//.test(arg));
    case 'branch':
    case 'tag':
      return !rest.some((arg) => BRANCH_READ_FLAGS.test(arg)) && TRUSTED_NAME.test(operands[0] ?? '');
    case 'checkout':
    case 'switch':
      return rest.some((arg, index) => ['-b', '-B', '-c', '-C'].includes(arg) && TRUSTED_NAME.test(rest[index + 1] ?? ''));
    case 'fetch':
      // Ook vanaf origin: `origin feat/x:refs/remotes/origin/main` buigt de basis om. `git fetch origin main` mag.
      return operands.slice(1).some((spec) => TRUSTED_DESTINATION.test(spec));
    case 'remote':
      return ['add', 'set-url', 'rename', 'remove', 'rm', 'set-head', 'set-branches'].includes(operands[0] ?? '');
    case 'config':
      return !rest.some((arg) => READ_ONLY_CONFIG.includes(arg)) && rest.some((arg) => TRUSTED_CONFIG.test(arg));
    default:
      return false;
  }
}

// `git config` dat alleen leest (allowlist): een leesactie, of de oude vorm met precies één sleutel. Elke andere optie of
// vorm telt als schrijven; een sleutel als core.fsmonitor of diff.external laat git later een programma starten, ook in
// de git-aanroepen van de hooks, die buiten de sandbox draaien.
const CONFIG_READ_ACTIONS = new Set(['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--get-color', '--get-colorbool', '--list', '-l']);
const CONFIG_READ_SUBCOMMANDS = new Set(['get', 'list']);
const CONFIG_READ_FLAGS = new Set(['--show-origin', '--show-scope', '--null', '-z', '--name-only', '--bool', '--int', '--bool-or-int', '--bool-or-str', '--path', '--expiry-date', '--no-type', '--global', '--system', '--local', '--worktree', '--includes', '--no-includes', '--fixed-value', '--all', '--regexp']);
const CONFIG_READ_VALUE_FLAGS = new Set(['--type', '-t', '--default', '--file', '-f', '--blob', '--url']);

const CONFIG_WRITE =
  'git config schrijft de git-configuratie; een sleutel als core.fsmonitor start later een programma buiten de sandbox. Subagent: alleen lezen (--get, --list, get, list); hoofdsessie: de eigenaar beslist (ADR 0045)';

/**
 * Git-aanroepen die blijvend een programma in de repository kunnen zetten dat de hooks later buiten de sandbox starten:
 * `git config` dat schrijft, een alias via `-c` (het rolhek ziet dan niet welk subcommando draait) en `git init` met een
 * template (zet hooks in .git/hooks). Subagent: weigeren; hoofdsessie: vragen.
 * @param {readonly string[]} args
 * @returns {string[]}
 */
export function gitPersistsProgram(args) {
  const { subcommand, rest, config } = gitSubcommand(args);
  /** @type {string[]} */
  const found = [];
  if (subcommand === 'config' && !configReadsOnly(rest)) found.push(CONFIG_WRITE);
  if (config.some((setting) => /^alias\./i.test(setting)))
    found.push('git -c alias.…: het rolhek ziet niet welk subcommando de alias start; roep het subcommando zelf aan');
  const template = rest.some((arg) => abbreviates(arg, '--template', 3)) || config.some((setting) => /^init\.templatedir/i.test(setting));
  if (subcommand === 'init' && template) found.push('git init met een template zet hooks in .git/hooks; verboden zonder de eigenaar');
  return found;
}

/**
 * Of `git config <rest>` alleen leest; onbekende opties en vormen tellen als schrijven (fail closed).
 * @param {readonly string[]} rest
 */
export function configReadsOnly(rest) {
  let action = false;
  let index = 0;
  // Git leest opties alleen vóór de eerste operand; alles erna is operand (`git config k v -l` zet k).
  for (; index < rest.length; index += 1) {
    const arg = rest[index] ?? '';
    const name = arg.split('=')[0] ?? '';
    if (arg === '--') {
      index += 1;
      break;
    }
    if (!arg.startsWith('-')) break;
    if (CONFIG_READ_ACTIONS.has(arg)) action = true;
    else if (CONFIG_READ_VALUE_FLAGS.has(name)) index += arg.includes('=') ? 0 : 1;
    else if (!CONFIG_READ_FLAGS.has(arg)) return false;
  }
  const operands = rest.slice(index);
  if (action) return true;
  const [first = ''] = operands;
  if (CONFIG_READ_SUBCOMMANDS.has(first)) return true;
  // De oude vorm leest met precies één sleutel; een sleutel heeft altijd een punt, de subcommando's (set, edit, …) niet.
  return operands.length === 1 && first.includes('.');
}

/** @param {readonly string[]} rest */
function setsHooksPath(rest) {
  const reading = rest.some((arg) => ['--get', '--get-all', '--list', '-l', '--get-regexp'].includes(arg));
  return !reading && rest.some((arg) => /^core\.hookspath$/i.test(arg));
}

/**
 * @param {readonly string[]} rest
 * @param {string} branch
 */
function pushesMain(rest, branch) {
  if (rest.includes('--mirror') || rest.includes('--all')) return true;
  const operands = rest.filter((arg) => !arg.startsWith('-'));
  const refspecs = operands.slice(1);
  if (refspecs.length === 0) return branch === 'main';
  return refspecs.some((spec) => /(?:^|:)\+?(?:refs\/heads\/)?main$/.test(spec) || (spec === 'HEAD' && branch === 'main'));
}

// Git accepteert elke unieke prefix van een long option: alles vanaf `--forc` is --force, --force-with-lease[=…] of
// --force-if-includes. `--fo`/`--for` zijn ambigu met --follow-tags en weigert git zelf; --follow-tags moet door.
const FORCE_OPTIONS = /^--forc/;
const PUSH_OPTIONS_WITH_VALUE = new Set(['--push-option', '--repo', '--receive-pack', '--exec']);

/**
 * `--force`, `--force-with-lease[=…]`, `--force-if-includes`, `-f` (ook in een cluster als `-uf`) of een refspec met `+`.
 * @param {readonly string[]} rest
 */
function forcePushes(rest) {
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? '';
    if (FORCE_OPTIONS.test(arg) || arg.startsWith('+')) return true;
    if (PUSH_OPTIONS_WITH_VALUE.has(arg)) index += 1;
    else if (/^-[^-]/.test(arg)) {
      // `-o <optie>`: wat na `o` in het cluster staat, is de waarde, geen vlag; `-uo` neemt het volgende argument.
      const [flags = ''] = arg.slice(1).split('o');
      if (flags.includes('f')) return true;
      if (arg.endsWith('o')) index += 1;
    }
  }
  return false;
}

const GH_ISSUE_WRITES = new Set(['create', 'new', 'edit', 'close', 'reopen', 'delete', 'transfer', 'lock', 'unlock', 'pin', 'unpin', 'comment', 'develop']);
const GH_ISSUE_READS = new Set(['list', 'ls', 'view', 'status']);
// gh-vlaggen zonder waarde; cobra neemt bij elke andere vlag zonder `=` het volgende woord als waarde.
const GH_BOOL_FLAGS = new Set(['--help', '-h', '--version']);
const LEERPUNT = 'leerpunt';
const GH_ISSUE_WRITE_TEXT = new RegExp(`\\bgh\\b.*\\bissue\\b.*\\b(?:${[...GH_ISSUE_WRITES].join('|')})\\b`);
// Programma's die een ander commando uitvoeren; het rolhek ziet dat commando niet als eigen segment.
const COMMAND_RUNNERS = new Set(['xargs', 'eval', 'exec', 'command', 'time', 'timeout', 'nohup', 'nice', 'parallel', 'watch', 'find']);
// De ingebouwde gh-groepen; een ander eerste woord is een alias (`gh alias set ic 'issue create'`) of extensie.
const GH_GROUPS = new Set(['agent-task', 'alias', 'api', 'attestation', 'auth', 'browse', 'cache', 'codespace', 'completion', 'config', 'copilot', 'extension', 'gist', 'gpg-key', 'help', 'issue', 'label', 'licenses', 'org', 'pr', 'preview', 'project', 'release', 'repo', 'ruleset', 'run', 'search', 'secret', 'ssh-key', 'status', 'variable', 'version', 'workflow', '--help', '-h', '--version']);

/**
 * Zet een segment van het commando `GH_REPO` of `GH_HOST` (`GH_REPO=… gh`, `env GH_HOST=…`, `export GH_REPO=… &&`)?
 * @param {Iterable<{ words: string[] }>} commands
 */
function zetGhOmgeving(commands) {
  return [...commands].some(({ words }) => {
    const { assignments, argv } = splitCommand(words);
    const exported = ENV_EXPORTERS.has(programName(argv[0] ?? '')) ? argv.slice(1) : [];
    return [...assignments, ...exported].some((word) => /^GH_(?:REPO|HOST)=/.test(word));
  });
}

/**
 * De woorden die gh als commando leest, zoals cobra ze vindt: een vlag zonder `=` neemt het volgende woord als waarde
 * (`gh --duplicate-of 3 issue close 1`), behalve `--help`/`-h`/`--version`. Waarden van opties zijn dus geen subcommando.
 * @param {readonly string[]} args
 */
function ghCommandWords(args) {
  /** @type {string[]} */
  const words = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--') break;
    if (arg === '' || arg === '-') continue; // cobra slaat lege woorden over; `-` is stdin, geen commando
    if (!arg.startsWith('-')) words.push(arg);
    else if (!arg.includes('=') && !GH_BOOL_FLAGS.has(arg) && !/^-[^-]./.test(arg)) index += 1;
  }
  return words;
}

/**
 * De schrijfactie van `gh issue <subcommando>` (`new` is de ingebouwde alias van `create`), of leeg. Een onbekend
 * subcommando telt als schrijvend; liever een vraag te veel dan een omzeiling.
 * @param {readonly string[]} args
 */
function ghIssueAction(args) {
  const [group, action = ''] = ghCommandWords(args);
  if (group !== 'issue' || action === '' || GH_ISSUE_READS.has(action)) return '';
  return action === 'new' ? 'create' : action;
}

/**
 * Een gh-issue-schrijfactie die het rolhek niet als eigen commando ziet: in `$( )` of backticks, in `sh -c`/`-lc`, of
 * achter een programma dat een commando uitvoert (`xargs`, `eval`).
 * @param {string} program
 * @param {readonly string[]} args
 */
function verborgenGhIssue(program, args) {
  const shell = SHELLS.has(program) && args.some((arg) => /^-[a-z]*c[a-z]*$/.test(arg));
  if (shell || COMMAND_RUNNERS.has(program)) return GH_ISSUE_WRITE_TEXT.test(args.join(' '));
  // Backticks zonder aanhalingstekens splitst de parser over meerdere woorden; toets dan het hele commando.
  if (args.some((arg) => arg.includes('`'))) return GH_ISSUE_WRITE_TEXT.test(args.join(' '));
  return args.some((arg) => /\$\(/.test(arg) && GH_ISSUE_WRITE_TEXT.test(arg));
}

/**
 * Subagent: een gh-alias kan elke opdracht verbergen, dus geen `gh alias set|import` en geen onbekend eerste woord.
 * @param {readonly string[]} args
 */
function ghAliasReden(args) {
  const [first = ''] = ghCommandWords(args);
  if (first === 'alias' && args.some((arg) => arg === 'set' || arg === 'import'))
    return 'subagent: gh alias set/import kan een schrijvende opdracht verbergen (ADR 0059)';
  if (first !== '' && !GH_GROUPS.has(first)) return `subagent: gh ${first} is geen ingebouwde gh-groep (alias of extensie; ADR 0059)`;
  return '';
}

/**
 * Leerlus (ADR 0059, spec leerlus): een subagent schrijft geen issues; de hoofdsessie dient zonder vraag alleen een leerpunt
 * in, met `--repo`/`-R` gelijk aan `template.repository` en precies één `--label leerpunt`. Bijwerken en sluiten (ADR 0101,
 * spec leerlus-bewijs AC-11) alleen in de vormen van `bijwerkAfwijking`. Elke andere schrijfactie is ask; het rolhek geeft
 * zelf geen allow.
 * @param {readonly string[]} argv
 * @param {{ role: string, ctx: Ctx, setsGhEnv: boolean }} who
 * @param {Decision} decision
 */
function ghIssue(argv, { role, ctx, setsGhEnv }, decision) {
  const [word = '', ...args] = argv;
  const program = programName(word);
  if (verborgenGhIssue(program, args)) {
    gate(decision, role, `gh issue binnen ${program} (string, substitutie of omhulsel): het rolhek kijkt daar niet in; gebruik een los gh-commando (ADR 0059)`);
    return;
  }
  const alias = program === 'gh' && role !== 'hoofdsessie' ? ghAliasReden(args) : '';
  if (alias !== '') decision.deny.push(alias);
  const action = program === 'gh' ? ghIssueAction(args) : '';
  if (action === '') return;
  if (role !== 'hoofdsessie') {
    decision.deny.push(`subagent: gh issue ${action} doet alleen de hoofdsessie (ADR 0059)`);
    return;
  }
  // Spec template-repo AC-3: het doel is `template.repository`, in de template en in een app (ADR 0059); geen terugval.
  const repository = ctx.config.template?.repository;
  const reden = repository === undefined
    ? 'template.repository ontbreekt in .claude/gates.json'
    : action === 'create'
      ? leerpuntAfwijking(args, repository, setsGhEnv)
      : bijwerkAfwijking(action, args, { repository, setsGhEnv });
  const adr = action === 'create' ? 'ADR 0059' : 'ADR 0101';
  if (reden !== '') decision.ask.push(`gh issue ${action} buiten de leerpuntvorm: ${reden} (${adr})`);
}

// Spec leerlus-bewijs AC-11 (ADR 0101 punt 5): per actie de opties naast `--repo`, als lange naam; korte vormen via GH_KORT.
const BIJWERK_OPTIES = new Map([
  ['comment', new Set(['--body-file'])],
  ['edit', new Set(['--title', '--body-file'])],
  ['close', new Set(['--duplicate-of', '--reason'])],
]);
const GH_KORT = new Map([['-R', '--repo'], ['-F', '--body-file'], ['-t', '--title'], ['-r', '--reason']]);
const GETAL = /^\d+$/;

/**
 * Lege string als het commando precies een bijwerkvorm uit ADR 0101 punt 5 heeft, anders de reden. De toets loopt over alle
 * ruwe woorden na `gh`, ook vóór `issue`; `ghCommandWords` volstaat niet, want die kent de vlaggen zonder waarde niet.
 * @param {string} action
 * @param {readonly string[]} args
 * @param {{ repository: string, setsGhEnv: boolean }} doel
 */
function bijwerkAfwijking(action, args, { repository, setsGhEnv }) {
  const toegestaan = BIJWERK_OPTIES.get(action);
  if (toegestaan === undefined) return `alleen comment, edit en close hebben een leerpuntvorm; ${action} vraagt toestemming`;
  if (setsGhEnv) return 'GH_REPO of GH_HOST verlegt het doel';
  if (args.some((arg) => /\$\(|`/.test(arg))) return 'commandosubstitutie in het commando; zet de tekst in --body-file';
  const { opties, woorden, fout } = leesGhArgs(args);
  if (fout !== '') return fout;
  const vreemd = opties.find(({ naam }) => naam !== '--repo' && !toegestaan.has(naam));
  if (vreemd !== undefined) return `optie ${vreemd.naam} hoort niet bij de vorm (alleen ${[...toegestaan].join(', ')} en --repo)`;
  const repos = optieWaarden(opties, '--repo');
  if (repos.length !== 1 || (repos[0] ?? '').toLowerCase() !== repository.toLowerCase())
    return `--repo moet precies één keer ${repository} zijn`;
  const [groep, actie, nummer = '', ...meer] = woorden;
  if (groep !== 'issue' || actie !== action || !GETAL.test(nummer) || meer.length > 0)
    return 'precies één issuenummer als getal (geen URL, geen tweede nummer)';
  return bijwerkOptieAfwijking(action, opties);
}

/**
 * Opties en positionele woorden zoals gh ze leest: `--naam waarde`, `--naam=waarde`, `-X waarde`, `-Xwaarde` en `-X=waarde`.
 * Elke optie krijgt een waarde; een onbekende optie maakt de vorm toch al ongeldig. `--` is zelf een afwijking.
 * @param {readonly string[]} args
 */
function leesGhArgs(args) {
  /** @type {{ naam: string, waarde: string | undefined }[]} */
  const opties = [];
  /** @type {string[]} */
  const woorden = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--') return { opties, woorden, fout: '`--` (einde van de opties) hoort niet bij de vorm' };
    if (!arg.startsWith('-') || arg === '-') {
      woorden.push(arg);
      continue;
    }
    const { naam, waarde } = splitsGhOptie(arg);
    if (waarde === undefined) index += 1;
    opties.push({ naam, waarde: waarde ?? args[index] });
  }
  return { opties, woorden, fout: '' };
}

/** @param {string} arg */
function splitsGhOptie(arg) {
  if (arg.startsWith('--')) {
    const teken = arg.indexOf('=');
    return teken < 0 ? { naam: arg, waarde: undefined } : { naam: arg.slice(0, teken), waarde: arg.slice(teken + 1) };
  }
  const kort = arg.slice(0, 2);
  return { naam: GH_KORT.get(kort) ?? kort, waarde: arg.length > 2 ? arg.slice(2).replace(/^=/, '') : undefined };
}

/**
 * @param {readonly { naam: string, waarde: string | undefined }[]} opties
 * @param {string} naam
 */
function optieWaarden(opties, naam) {
  return opties.filter((optie) => optie.naam === naam).map(({ waarde }) => waarde);
}

/**
 * Aantallen en waarden per actie: comment precies één `--body-file`; edit hooguit één `--title` en één `--body-file`, samen
 * minstens één; close precies één `--duplicate-of <getal>` of precies één `--reason completed` (ADR 0109), nooit beide.
 * `--body-file -` leest stdin en telt niet.
 * @param {string} action
 * @param {readonly { naam: string, waarde: string | undefined }[]} opties
 */
function bijwerkOptieAfwijking(action, opties) {
  const bestanden = optieWaarden(opties, '--body-file');
  const titels = optieWaarden(opties, '--title');
  if (bestanden.some((pad) => pad === undefined || pad === '' || pad === '-')) return '--body-file met een pad, geen stdin (-)';
  if (titels.some((titel) => titel === undefined || titel === '')) return '--title zonder waarde';
  if (action === 'comment' && bestanden.length !== 1) return 'comment met precies één --body-file';
  if (action === 'edit' && (bestanden.length > 1 || titels.length > 1 || bestanden.length + titels.length === 0))
    return 'edit met --title en/of --body-file, elk hooguit één keer';
  return action === 'close' ? sluitAfwijking(opties) : '';
}

/**
 * Sluiten als duplicaat (ADR 0101) of als opgelost (ADR 0109, spec leerlus-bewijs AC-16): precies één van beide vormen.
 * @param {readonly { naam: string, waarde: string | undefined }[]} opties
 */
function sluitAfwijking(opties) {
  const duplicaat = optieWaarden(opties, '--duplicate-of');
  const redenen = optieWaarden(opties, '--reason');
  const alsDuplicaat = duplicaat.length === 1 && GETAL.test(duplicaat[0] ?? '') && redenen.length === 0;
  const alsOpgelost = redenen.length === 1 && redenen[0] === 'completed' && duplicaat.length === 0;
  if (alsDuplicaat || alsOpgelost) return '';
  return 'close alleen met precies één --duplicate-of <getal> (geen URL) of precies één --reason completed, niet beide';
}

/**
 * Lege string als het commando precies de leerpuntvorm heeft, anders de reden.
 * @param {readonly string[]} args
 * @param {string} repository
 * @param {boolean} setsGhEnv
 */
function leerpuntAfwijking(args, repository, setsGhEnv) {
  if (setsGhEnv) return 'GH_REPO of GH_HOST verlegt het doel';
  if (args.some((arg) => /\$\(|`/.test(arg))) return 'commandosubstitutie in het commando; zet de tekst in --body-file';
  const repos = optionValues(args, ['--repo', '-R']);
  const labels = optionValues(args, ['--label', '-l']);
  if (repos.length !== 1 || (repos[0] ?? '').toLowerCase() !== repository.toLowerCase())
    return `--repo moet precies één keer ${repository} zijn`;
  if (labels.length !== 1 || (labels[0] ?? '').toLowerCase() !== LEERPUNT) return `precies één --label ${LEERPUNT}, geen ander label`;
  return '';
}

/**
 * Waarden van een optie in de vormen `--naam waarde`, `--naam=waarde`, `-X waarde` en `-Xwaarde`.
 * @param {readonly string[]} args
 * @param {readonly string[]} names
 */
function optionValues(args, names) {
  /** @type {string[]} */
  const values = [];
  args.forEach((arg, index) => {
    if (names.includes(arg)) values.push(args[index + 1] ?? '');
    const long = names.find((name) => name.startsWith('--') && arg.startsWith(`${name}=`));
    const short = names.find((name) => /^-\w$/.test(name) && arg.length > 2 && arg.startsWith(name));
    if (long !== undefined) values.push(arg.slice(long.length + 1));
    else if (short !== undefined) values.push(arg.slice(2).replace(/^=/, ''));
  });
  return values;
}

const SELF_REVIEW_API = /\/(?:labels|reviews|statuses|check-runs|check-suites)\b|\/requested_reviewers\b/;

/**
 * Zonder `-R x`, `--repo x` en `--repo=x`, die gh vóór of na groep en actie accepteert (`gh -R o/r pr merge`), en zonder
 * lege woorden, die cobra bij het zoeken van het commando overslaat (`gh "" api …`). Een leeg woord na een vlag zonder `=`
 * blijft staan: dat kan de waarde van die vlag zijn (`gh api -f "" -X POST …`).
 * @param {readonly string[]} args
 */
function withoutRepo(args) {
  /** @type {string[]} */
  const rest = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    const previous = rest.at(-1) ?? '';
    if (arg === '-R' || arg === '--repo') index += 1;
    else if (arg === '' && !(previous.startsWith('-') && !previous.includes('='))) continue;
    else if (!/^(?:--repo=|-R.)/.test(arg)) rest.push(arg);
  }
  return rest;
}

/**
 * Voor elke rol, ook de hoofdsessie: zelfreview, PR-labels, mergen (WS-04), aliassen en onleesbare API-invoer.
 * @param {readonly string[]} rawArgs
 * @param {readonly string[]} [expanded] woorden met shell-expansie (`Command.expanded` uit shell.mjs)
 * @returns {string[]}
 */
export function ghForbidden(rawArgs, expanded = []) {
  const args = withoutRepo(rawArgs);
  const [group = '', action = ''] = args;
  // De PR-actie komt uit `ghCommandWords`, zoals cobra hem vindt, ook na opties (`gh pr --body x review 1`, leerpunt #399).
  // Op `rawArgs`: `withoutRepo` haalt ook een `-R` weg dat de waarde van een eerdere optie is (`gh pr --body -R review 1`).
  const [, prAction = ''] = ghCommandWords(rawArgs);
  const api = group === 'api' ? apiCall(args.slice(1)) : null;
  /** @type {string[]} */
  const found = [];
  if (group !== '' && !GH_GROUPS.has(group)) found.push(`gh ${group}: onbekende opdracht (mogelijk een alias), voor elke rol geweigerd`);
  if (group === 'alias' && (action === 'set' || action === 'import')) found.push('gh alias set/import: een alias omzeilt het rolhek');
  if (group === 'pr' && prAction === 'review') found.push('gh pr review: de agent keurt nooit zelf goed (AGENTS.md)');
  if (zetLabel(rawArgs)) found.push('een PR-label zet alleen de eigenaar, voor elke rol (R-ROLE-08)');
  if (api !== null) found.push(...apiUnreadable(api, expanded));
  if (api !== null && apiVerzetMain(api)) found.push('gh api: main verwijderen of verzetten is verboden, voor elke rol');
  if (api !== null && apiWritesSelfReview(api)) found.push('gh api: labels, reviews en statussen zet alleen de eigenaar');
  if (api !== null && apiWritesReviewComment(api))
    found.push('gh api: een reviewopmerking wijzigen of wissen doet alleen de eigenaar, voor elke rol (ADR 0098)');
  if ((group === 'pr' && prAction === 'merge') || (api !== null && apiMerges(api)))
    found.push('mergen (ook auto-merge) doet alleen de eigenaar, voor elke rol (WS-04)');
  return found;
}

// `-l`, ook in een cluster (`-dl`, `-lbug`), en `--label`, `--add-label`, `--remove-label` (pflag kent geen afkortingen).
const PR_LABEL = /^(?:-[a-zA-Z]*l|--(?:label|add-label|remove-label)(?:=|$))/;
// `gh issue edit` labelt ook een PR (zelfde nummers); `gh issue create --label leerpunt` valt eronder niet (ADR 0059).
const ISSUE_LABEL = /^--(?:add-label|remove-label)(?:=|$)/;

/**
 * Zet of haalt het commando een label op een PR: `gh pr create|new|edit` of `gh issue edit` met een label-optie, waar die
 * ook staat (ook vóór de actie, `gh pr -l x create`). De actie komt uit `ghCommandWords`, zoals cobra hem vindt; een
 * optiewaarde die als woord meetelt (`-dl x`), maakt de toets alleen strenger.
 * @param {readonly string[]} args
 */
function zetLabel(args) {
  const [group = '', ...rest] = ghCommandWords(args);
  if (group === 'pr' && rest.some((word) => ['create', 'new', 'edit'].includes(word))) return args.some((arg) => PR_LABEL.test(arg));
  return group === 'issue' && rest.includes('edit') && args.some((arg) => ISSUE_LABEL.test(arg));
}

const MERGE_API = /\/(?:auto-)?merges?\/?(?:[?#]|$)/;
const MERGE_MUTATION = /\b(?:mergePullRequest|enablePullRequestAutoMerge|mergeBranch)\b/;

/**
 * `gh api` naar …/merge of …/auto-merge (elke methode) of een GraphQL-mutatie die mergt.
 * @param {ApiCall} api
 */
function apiMerges({ endpoint, args }) {
  if (isGraphql(endpoint)) return args.some((arg) => MERGE_MUTATION.test(arg));
  return MERGE_API.test(endpoint);
}

/** @param {ApiCall} api */
function apiWritesSelfReview(api) {
  // `minimizeComment` (en daarmee `unminimizeComment`): een botbevinding verdwijnt niet ongezien uit beeld (ADR 0098).
  if (isGraphql(api.endpoint))
    return api.args.some((arg) => /mutation[\s\S]*(?:Review|Label|Status|CheckRun|minimizeComment)/i.test(arg));
  return apiMutates(api) && SELF_REVIEW_API.test(api.endpoint);
}

// Eén reviewopmerking (`pulls/comments/<id>`); de antwoordroute `pulls/<nr>/comments/<id>/replies` valt erbuiten (ADR 0098).
const REVIEW_COMMENT_API = /(?:^|\/)pulls\/+comments\/+[^/?#]+\/*(?:[?#]|$)/i;

/** Een schrijvende `gh api`-aanroep op een reviewopmerking: wijzigen of wissen (ADR 0098, AC-10). @param {ApiCall} api */
function apiWritesReviewComment(api) {
  return apiMutates(api) && REVIEW_COMMENT_API.test(api.endpoint);
}

// In een endpoint is elke `$`, `\` of backtick onleesbaar; in een GraphQL-query alleen expansie (`$(`, `${`, backtick, `\`,
// of `$` buiten enkele aanhalingstekens): `query($n:Int!)` binnen enkele aanhalingstekens is een gewone variabele.
const UNREADABLE = /[$\\`]/;
const UNREADABLE_QUERY = /[`\\]|\$[({]/;

/**
 * Voor elke rol dicht falen: een GraphQL-query die niet letterlijk is (expansie, een bestand via -F, `--input`) kan elke mutatie zijn,
 * en een onleesbaar endpoint met een schrijvende aanroep kan …/merge, …/reviews of …/labels zijn.
 * @param {ApiCall} api
 * @param {readonly string[]} expanded
 * @returns {string[]}
 */
function apiUnreadable({ endpoint, options }, expanded) {
  // Het veld `query`, of een veld waarvan de naam zelf niet letterlijk is (`-f "$K=…"`).
  const query = options.filter(({ name, value }) => FIELDS.has(name) && !/^(?!query=)[\w[\]]+=/.test(value));
  const hidden = (/** @type {ApiOption} */ { value, word }) =>
    expanded.includes(word) || UNREADABLE_QUERY.test(value) || /^[^=]*=@/.test(value);
  if (isGraphql(endpoint) && (options.some(({ name }) => name === 'input') || query.some(hidden)))
    return ['gh api graphql met een niet-letterlijke query ($(…), shell-variabele, \\, @file of --input) is verboden, voor elke rol'];
  if (UNREADABLE.test(endpoint) && apiMutates({ endpoint, options, args: [] }))
    return ['gh api: een schrijvende aanroep naar een onleesbaar endpoint is verboden, voor elke rol'];
  return [];
}

// Wat een subagent bij `gh api` mag: alleen opties die niets schrijven of meesturen (`-H` alleen als Accept-header).
const API_READ_OPTIONS = new Set(['jq', 'paginate', 'include', 'silent']);

/**
 * Lezen via `gh api` voor een subagent: leesbaar REST-endpoint, geen GraphQL en alleen bekende lezende opties.
 * @param {ApiCall} api
 */
function apiReads({ endpoint, options }) {
  return endpoint !== '' && !UNREADABLE.test(endpoint) && !isGraphql(endpoint) &&
    options.every(({ name, value }) => API_READ_OPTIONS.has(name) || (name === 'header' && /^accept:/i.test(value)));
}

/** @param {string} endpoint */
function isGraphql(endpoint) {
  return /^graphql\/?(?:[?#]|$)/i.test(endpoint);
}

const FIELDS = new Set(['field', 'raw-field', 'input']);

// `…/git/refs/heads/main` of `…/branches/main/rename` aan het einde van een genormaliseerd endpoint (spec cloud-netwerkvorm,
// Ontwerp punt 5, AC-14).
const MAIN_REF = /(?:^|\/)(?:git\/refs\/heads\/main|branches\/main\/rename)$/i;

/**
 * Een schrijvende `gh api`-aanroep (niet-GET of met velden) op de ref `main`, na normalisatie: elke procent-escape wordt
 * gedecodeerd (na het weghalen van query en fragment), herhaald tot er niets meer verandert (`%6Dain`, `%252F`), meerdere `/` worden
 * één en een afsluitende `/` valt weg (spec cloud-netwerkvorm/AC-13, AC-14).
 * @param {ApiCall} api
 */
function apiVerzetMain(api) {
  // Eerst de query en het fragment van het ruwe endpoint weg, dan decoderen: een `%3F` of `%23` is voor GitHub een teken in
  // het pad, geen einde ervan (review N-1).
  const endpoint = decodeerEscapes(api.endpoint.replace(/[?#].*$/s, '')).replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return MAIN_REF.test(endpoint) && apiMutates(api);
}

/** Elke `%XX` naar zijn teken, herhaald tot het endpoint niet meer verandert (AC-14). @param {string} tekst @returns {string} */
function decodeerEscapes(tekst) {
  const gedecodeerd = tekst.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(String(hex), 16)));
  return gedecodeerd === tekst ? tekst : decodeerEscapes(gedecodeerd);
}

/** REST met een andere methode dan GET of met velden/invoer (gh stuurt dan POST). @param {ApiCall} api */
function apiMutates({ options }) {
  const method = options.filter(({ name }) => name === 'method').at(-1)?.value ?? 'GET';
  return method.toUpperCase() !== 'GET' || options.some(({ name }) => FIELDS.has(name));
}

/**
 * @typedef {{ name: string, value: string, word: string }} ApiOption `word`: het argument waar de waarde in stond.
 * @typedef {{ endpoint: string, options: ApiOption[], args: readonly string[] }} ApiCall
 */

// Korte opties van gh api met hun lange naam; de lange namen in API_VALUES nemen een waarde.
const API_SHORT = new Map([['X', 'method'], ['H', 'header'], ['f', 'raw-field'], ['F', 'field'], ['q', 'jq'], ['t', 'template'], ['p', 'preview'], ['i', 'include']]);
const API_VALUES = new Set(['method', 'header', 'raw-field', 'field', 'input', 'jq', 'template', 'preview', 'hostname', 'cache']);

/**
 * Leest `gh api`-argumenten: opties (ook clusters als `-iX PUT`, `-XPUT`, `-ftitle=x`, `--method=PUT`) en het endpoint,
 * genormaliseerd zonder host (`https://api.github.com`, GHES `…/api/v3`) en voorloop-`/`.
 * @param {readonly string[]} args
 * @returns {ApiCall}
 */
function apiCall(args) {
  /** @type {ApiOption[]} */
  const options = [];
  let endpoint = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    const next = args[index + 1] ?? '';
    const [long = '', ...inline] = arg.slice(2).split('=');
    const taken = arg.startsWith('--')
      ? pushOption(options, { name: long, value: inline.join('='), word: arg }, inline.length === 0 ? next : null)
      : arg.startsWith('-') && arg.length > 1 ? shortCluster(options, arg, next) : null;
    if (taken === true) index += 1;
    else if (taken === null && endpoint === null) endpoint = arg;
  }
  const normalized = (endpoint ?? '').replace(/^https?:\/\/[^/]*/i, '').replace(/^\/+/, '').replace(/^api\/(?:v3\/)?/i, '');
  return { endpoint: normalized, options, args };
}

/**
 * Voegt een optie toe; neemt `next` als waarde als de optie er een vraagt en er nog geen heeft. Geeft terug of `next` op is.
 * @param {ApiOption[]} options
 * @param {ApiOption} option
 * @param {string | null} next
 */
function pushOption(options, option, next) {
  const takes = next !== null && API_VALUES.has(option.name);
  options.push(takes ? { name: option.name, value: next, word: next } : option);
  return takes;
}

/**
 * Een cluster korte opties; een optie met waarde neemt de rest van het cluster of anders het volgende argument.
 * @param {ApiOption[]} options
 * @param {string} arg
 * @param {string} next
 */
function shortCluster(options, arg, next) {
  for (let index = 1; index < arg.length; index += 1) {
    const flag = arg[index] ?? '';
    const name = API_SHORT.get(flag) ?? flag;
    const rest = arg.slice(index + 1);
    if (API_VALUES.has(name)) return pushOption(options, { name, value: rest, word: arg }, rest === '' ? next : null);
    options.push({ name, value: '', word: arg });
  }
  return false;
}

// ---------- netwerkvorm (spec cloud-netwerkvorm) ----------

// Ontwerp punt 3: de MCP-tools die bestanden naar GitHub schrijven, onder elke servernaam (AC-15: `mcp__github__…`,
// `mcp__plugin_engineering_github__…`); `create_pull_request` valt erbuiten (ADR 0078 punt 4).
const MCP_SCHRIJVEN = /^mcp__.+__(?:push_files|create_or_update_file|delete_file)$/;
// AC-16: de reden van de main-regel voor `git push`; met deze reden geeft de netwerkvorm geen tweede melding.
const PUSH_MAIN_REDEN = 'push naar main is verboden; open een PR';
const MCP_SCHRIJVEN_REDEN = 'Push met `git push origin HEAD` als los commando; deze route slaat lefthook over';
const NETWERK_SANDBOX =
  'buiten deze vorm draait het in de sandbox, zonder token-proxy en signeerdienst (docs/ENVIRONMENT.md, "Cloud: commit, push, PR en bewijs")';
// Deze voorvoegsels hebben hun eigen regel (`decideKitScript`).
const NETWERK_EIGEN_REGEL = new Set(['pnpm pr:merge', 'pnpm pr:resolve', 'pnpm pr:log']);
const GH_DELETE_VORM = 'gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"';
// Substitutie, procesvervanging of heredoc/herestring: dan past het commando op geen patroon.
const NETWERK_ONZEKER = /\$\(|`|<\(|>\(|<</;
// `git push --delete|-d` (ook in een cluster) of een refspec met lege bron (`:x`, `+:x`).
const PUSH_VERWIJDERT = /^(?:--delete|-[a-zA-Z]*d[a-zA-Z]*|\+?:.+)$/;

/**
 * @typedef {{ tekst: string, woorden: string[], open: boolean, voorvoegsel: string[] }} Netwerkpatroon `tekst`: het patroon
 *   zoals in de settings; `woorden`: het patroon zonder een afsluitende ` *`; `open`: die ` *` stond er (nul of meer verdere
 *   woorden); `voorvoegsel`: de woorden vóór ` *`, anders de eerste twee woorden.
 * @typedef {{ programma: string, sub: string, rest: readonly string[] }} Netwerkkern
 */

/** @param {string} patroon @returns {Netwerkpatroon} */
function leesPatroon(patroon) {
  const alle = patroon.trim().split(/\s+/);
  const open = alle.length > 1 && alle.at(-1) === '*';
  const woorden = open ? alle.slice(0, -1) : alle;
  return { tekst: patroon, woorden, open, voorvoegsel: open ? woorden : woorden.slice(0, 2) };
}

/**
 * Spec cloud-netwerkvorm (Ontwerp punt 2): een commando dat het voorvoegsel van een patroon uit `ctx.netwerkvormen` raakt
 * (programma en subcommando in een segment, ook in een groep, compound of substitutie), moet in zijn geheel op een patroon met
 * dat voorvoegsel passen; anders een deny voor elke rol, met de vorm in de reden.
 * @param {string} command @param {Ctx} ctx @param {Decision} decision
 */
function decideNetwerkvorm(command, ctx, decision) {
  const patronen = (ctx.netwerkvormen ?? []).map(leesPatroon).filter(({ voorvoegsel }) => !NETWERK_EIGEN_REGEL.has(voorvoegsel.join(' ')));
  if (patronen.length === 0) return;
  const kernen = netwerkSegmenten(command).map(netwerkKern);
  /** @type {Map<string, Netwerkpatroon[]>} */
  const geraakt = new Map();
  for (const patroon of patronen) {
    const sleutel = patroon.voorvoegsel.join(' ');
    if (kernen.some((kern) => raaktVoorvoegsel(kern, patroon.voorvoegsel))) geraakt.set(sleutel, [...(geraakt.get(sleutel) ?? []), patroon]);
  }
  for (const [sleutel, groep] of geraakt) {
    if (groep.some((patroon) => pastOpPatroon(command, patroon))) continue;
    if (sleutel === 'git push' && decision.deny.includes(PUSH_MAIN_REDEN)) continue;
    const verwijdert = sleutel === 'git push' && kernen.some(({ programma, sub, rest }) =>
      programma === 'git' && sub === 'push' && rest.some((arg) => PUSH_VERWIJDERT.test(arg)));
    const lokaal = ctx.lokaleNetwerkvormen;
    const ontbreekt = lokaal === undefined ? [] : groep.map(({ tekst }) => tekst).filter((tekst) => !lokaal.includes(tekst));
    const drift = ontbreekt.length === 0 ? '' : `; ${netwerkDrift(ontbreekt)}`;
    const deels = kernen.length > 1 ? `; ${NETWERK_DEELS}` : '';
    decision.deny.push(`${netwerkReden(sleutel, groep, verwijdert)}${drift}${deels}`);
  }
}

// Spec rolhek-leerpunten/AC-8: een weigering stopt het hele commando, ook de delen die geen netwerkvorm zijn.
const NETWERK_DEELS =
  'niets van dit commando is uitgevoerd, ook de andere delen niet: draai elk deel als eigen aanroep (spec rolhek-leerpunten/AC-8)';

/**
 * Spec rolhek-leerpunten/AC-6 (#962): de lokale settings missen patronen van de geraakte groep, dus ook de geëiste vorm draait
 * in de sandbox. @param {readonly string[]} ontbreekt
 */
function netwerkDrift(ontbreekt) {
  return `je lokale .claude/settings.json en settings.local.json missen in sandbox.excludedCommands: ${ontbreekt.join(', ')}, dus ook deze vorm draait in de sandbox; de eigenaar werkt de hoofdcheckout bij naar main (docs/ENVIRONMENT.md, "Grens van de sandbox") (spec rolhek-leerpunten/AC-6)`;
}

/** De segmenten van het commando en, recursief, van elke `$(…)` en backtick-substitutie. @param {string} command @returns {Command[]} */
function netwerkSegmenten(command) {
  return [...parseCommands(command), ...substitutions(command).flatMap(netwerkSegmenten)];
}

/**
 * Programma (zonder pad, toewijzingen en omhulsels) en subcommando van een segment: bij git uit `gitSubcommand`, bij pnpm het
 * script (`pnpmScript`), bij gh het eerste commandowoord, anders het eerste woord dat geen optie is.
 * @param {Command} segment @returns {Netwerkkern}
 */
function netwerkKern(segment) {
  const [woord = '', ...args] = splitCommand(segment.words).argv;
  const programma = programName(woord);
  if (programma === 'git') {
    const { subcommand, rest } = gitSubcommand(args);
    return { programma, sub: subcommand, rest };
  }
  if (programma === 'pnpm') return { programma, sub: pnpmScript(args), rest: [] };
  if (programma === 'gh') return { programma, sub: ghCommandWords(withoutRepo(args))[0] ?? '', rest: [] };
  return { programma, sub: args.find((arg) => !arg.startsWith('-')) ?? '', rest: [] };
}

/** @param {Netwerkkern} kern @param {readonly string[]} voorvoegsel */
function raaktVoorvoegsel({ programma, sub }, voorvoegsel) {
  const [naam = '', subcommando] = voorvoegsel;
  return programma === naam.toLowerCase() && (subcommando === undefined || sub === subcommando);
}

/**
 * Het pnpm-script: het eerste woord na de opties (een optie met waarde neemt het volgende woord: `-C`/`--dir`, `-F`/`--filter`,
 * `--workspace` en de andere van `pnpmCommand`; `--x=y` en een onbekende optie niet) en na een eventuele `run`.
 * @param {readonly string[]} args @returns {string}
 */
function pnpmScript(args) {
  let index = 0;
  while ((args[index] ?? '').startsWith('-')) {
    const optie = args[index] ?? '';
    index += PNPM_OPTIONS_WITH_VALUE.has(optie) || optie === '--workspace' ? 2 : 1;
  }
  const woord = args[index] ?? '';
  return woord === 'run' || woord === 'run-script' ? pnpmScript(args.slice(index + 1)) : woord;
}

/**
 * Past het hele commando op het patroon: alleen woorden (geen operator, redirect, groep, heredoc of commentaar), geen
 * substitutie, en de woorden na de shellontleding letterlijk gelijk aan het patroon; met ` *` mogen er woorden volgen.
 * @param {string} command @param {Netwerkpatroon} patroon
 */
function pastOpPatroon(command, { woorden, open }) {
  if (NETWERK_ONZEKER.test(command)) return false;
  // Beide lezingen van spec rolhek-herstel/AC-4 moeten passen (review N1).
  return [tokenize(command), tokenize(command, [], true)].every((tokens) => {
    if (tokens.some(({ kind }) => kind !== 'word') || !alleTekstGelezen(command, tokens)) return false;
    if (open ? tokens.length < woorden.length : tokens.length !== woorden.length) return false;
    return woorden.every((woord, index) => tokens[index]?.value === woord);
  });
}

/**
 * Elk teken van het commando hoort bij een token of is witruimte; zo telt weggelaten tekst (een `#`-commentaar) niet als passend.
 * @param {string} command @param {readonly import('./shell.mjs').Token[]} tokens
 */
function alleTekstGelezen(command, tokens) {
  let positie = 0;
  for (const { raw, value } of tokens) {
    const tekst = raw ?? value;
    const index = command.indexOf(tekst, positie);
    if (index === -1 || command.slice(positie, index).trim() !== '') return false;
    positie = index + tekst.length;
  }
  return command.slice(positie).trim() === '';
}

/**
 * De weigertekst (Ontwerp punt 2): de patronen met dit voorvoegsel, ` *` als ` …`; bij `git commit` de vorm uit
 * docs/ENVIRONMENT.md, en bij een verwijderpush ook de gh api-vorm (Ontwerp punt 5).
 * @param {string} sleutel @param {readonly Netwerkpatroon[]} groep @param {boolean} verwijdert
 */
function netwerkReden(sleutel, groep, verwijdert) {
  const vorm = sleutel === 'git commit'
    ? 'git commit -F <bestand>'
    : groep.map(({ woorden, open }) => `${woorden.join(' ')}${open ? ' …' : ''}`).join(' of ');
  const reden = `Netwerkvorm: draai dit als los commando in de vorm ${vorm}; ${NETWERK_SANDBOX}`;
  return verwijdert ? `${reden}; een remote branch verwijder je met ${GH_DELETE_VORM}` : reden;
}
