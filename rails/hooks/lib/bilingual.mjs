// Shared Dutch/English word table of the English conversion, phase 2 (spec english-conversion-expand, deel A; ADR 0116).
// Import-free and builtins only, so the role gate can load it. A reader maps an English word to its Dutch counterpart
// before any comparison (decision D2): the Dutch word is the canonical form until phase 9 flips it here. Every pair has
// a row in docs/glossary.md, and a concept with a `kind` has a `both` entry per pair in .kit/rename-map.json; the strict
// channel `bilingual-table` (scripts/kit/bilingual-table.mjs) checks both.

/** @typedef {readonly [dutch: string, english: string]} Pair */
/** @typedef {readonly [variant: string, english: string]} Variant */
/**
 * `form` fixes where a word is parsed and so where `g2Copy` substitutes it (decision D15); without it the form is `word`.
 * `document` names the document kind of a `status` concept, so its words are read only in that kind's status line.
 * `variants` are extra English spellings a reader accepts, each tied to the English word of a pair; `g2Copy` never
 * writes one and it needs no glossary row (deel E, AC-41).
 * `booleans` names the Dutch flags of a `cli-flag` concept that take no value: under both names they count as given
 * twice (decision D23), so `dutchFlags` leaves them to the script.
 * @typedef {{ readonly pairs: readonly Pair[], readonly kind?: string, readonly form?: string, readonly document?: string, readonly variants?: readonly Variant[], readonly booleans?: readonly string[] }} Concept
 */

/**
 * The forms a concept may have (spec english-conversion-expand, Datawijzigingen): `word` (the default) a whole word
 * anywhere outside fenced code; `status` the value of a document status line; `heading` the whole text of a heading
 * line; `field` the start of a line or list item, or a front-matter key; `beforePath` before a backticked path;
 * `afterPath` after one; `roadmapRef` only inside `fase <n>`, `fase <n>, stuk <n>`, `uit fase <n>` and
 * `roadmap stuk <n>` (deel E); `claim` only in a sentence that holds the concept's first Dutch word (the claim phrase),
 * outside code spans (deel J).
 */
export const FORMS = Object.freeze([
  'word',
  'status',
  'heading',
  'field',
  'beforePath',
  'afterPath',
  'roadmapRef',
  'claim',
]);

/** The document kinds of a `status` concept: `spec` (front matter) and `adr` (`# NNNN — ` title). */
export const DOCUMENTS = Object.freeze(['spec', 'adr']);

/** @param {readonly Pair[]} pairs @param {{ kind?: string, form?: string, document?: string, variants?: readonly Variant[], booleans?: readonly string[] }} [extra] @returns {Concept} */
const concept = (pairs, extra = {}) => Object.freeze({ pairs: Object.freeze(pairs), ...extra });

/**
 * The concepts. `gebouwd`/`built` is not a pair: `built` is never an owner status (decision D7).
 * @type {Readonly<Record<string, Concept>>}
 */
export const WORDS = Object.freeze({
  specStatus: concept([
    ['voorstel', 'proposed'],
    ['goedgekeurd', 'approved'],
    ['vervallen', 'withdrawn'],
  ], { form: 'status', document: 'spec' }),
  adrStatus: concept([
    ['voorgesteld', 'proposed'],
    ['geaccepteerd', 'accepted'],
    ['vervangen door', 'superseded by'],
    ['vervallen', 'withdrawn'],
  ], { form: 'status', document: 'adr' }),
  // Deel D: the words of spec and ADR documents (spec english-conversion-expand, D16).
  specHeading: concept([
    ['Doel', 'Goal'],
    ['Rollen en wie wat ziet', 'Roles and who sees what'],
    ['Datawijzigingen (met grants)', 'Data changes (with grants)'],
    ['Routes en foutcodes', 'Routes and error codes'],
    ['Koppeling', 'Integration'],
    ['Kopieer de vorm van', 'Copy the shape of'],
    ['Hergebruik en UX', 'Reuse and UX'],
    ['Acceptatiecriteria', 'Acceptance criteria'],
    ['Randgevallen', 'Edge cases'],
    ['Raakt ook', 'Also affects'],
    ['Buiten scope', 'Out of scope'],
    ['Testplan', 'Test plan'],
    ['Open vragen', 'Open questions'],
  ], { form: 'heading' }),
  specFrontKey: concept([['sjabloon', 'template']], { form: 'field' }),
  testField: concept([['Toets:', 'Test:']], { form: 'beforePath' }),
  pathMarker: concept([
    ['(nieuw)', '(new)'],
    ['(voorbeeld)', '(example)'],
    ['(vervallen)', '(withdrawn)'],
    ['(nog niet gebouwd)', '(not yet built)'],
  ], { form: 'afterPath' }),
  notApplicable: concept([['n.v.t.', 'n/a']], { form: 'word' }),
  revisionLabel: concept([['Herzien:', 'Revised:']], { form: 'field' }),
  acWithdrawal: concept([['Vervallen door ADR', 'Withdrawn by ADR']], { form: 'word' }),
  normHeading: concept([['Hoe (geen norm)', 'How (not a norm)']], { form: 'heading' }),
  testChangeMarker: concept([['GEWIJZIGD', 'CHANGED']], { form: 'word' }),
  acTextHolds: concept([['AC-tekst klopt', 'AC text holds']], { form: 'word' }),
  // Deel E: the words of the roadmap (spec english-conversion-expand, D16).
  roadmapHeading: concept([
    ['Nu', 'Now'],
    ['Volgende', 'Next'],
    ['Geparkeerd', 'Parked'],
    ['Besluiten', 'Decisions'],
  ], { form: 'heading' }),
  roadmapField: concept([
    ['terug als:', 'back when:'],
    ['aanleiding:', 'trigger:'],
  ], { form: 'field' }),
  triggerMetric: concept([['meting', 'metrics']], { form: 'word', variants: [['metric', 'metrics']] }),
  roadmapRef: concept([
    ['uit fase', 'from phase'],
    ['fase', 'phase'],
    ['stuk', 'part'],
  ], { form: 'roadmapRef' }),
  noPhase: concept([['doorlopend', 'ongoing']], { form: 'word' }),
  datedState: concept([['stand', 'as of']], { form: 'word' }),
  // Deel J: the words the rest of the kit reads (spec english-conversion-expand, Datawijzigingen). The generators keep
  // writing the Dutch word until phase 6 (AC-27). The fragment kinds name the release subheadings, which stay Dutch.
  fragmentKind: concept([
    ['toegevoegd', 'added'],
    ['gewijzigd', 'changed'],
    ['opgelost', 'fixed'],
    ['verwijderd', 'removed'],
    ['documentatie', 'documentation'],
  ]),
  fragmentKey: concept([['soort:', 'kind:']], { form: 'field' }),
  updateHeading: concept([['Bij een update', 'When updating']], { form: 'heading' }),
  firstOwnPr: concept([['eerst in een eigen PR', 'first in its own PR']]),
  dropped: concept([['geschrapt:', 'dropped:']], { form: 'field' }),
  // The column words of the recipe card; `Cloud` is equal in both. `idem` is a whole Cloud cell.
  recipeTable: concept([
    ['Taak', 'Task'],
    ['Lokaal', 'Local'],
    ['idem', 'same'],
  ]),
  // A refusal word around a command in an agent instruction exempts it from docs:recept-rolhek.
  refusalWord: concept([
    ['nooit', 'never'],
    ['weigert', 'refuses'],
    ['weigeren', 'refuse'],
    ['verboden', 'forbidden'],
    ['dicht', 'closed'],
  ]),
  // The words of a "zonder prompt" claim (zonder-prompt.mjs); the first pair is the claim phrase, so `g2Copy` substitutes
  // them only in a claim sentence, outside code spans (form `claim`).
  noPrompt: concept(
    [
      ['zonder prompt', 'without a prompt'],
      ['rolhek', 'role gate'],
      ['en', 'and'],
      ['of', 'or'],
    ],
    { form: 'claim' },
  ),
  shellHeading: concept([['Een tweede schil', 'A second shell']], { form: 'heading' }),
  // The README headings app-init reads; `Fundering` is the start of the first paragraph. `App-template` is a name.
  readmeHeading: concept([
    ['Wat de app is', 'What the app is'],
    ['Rollen', 'Roles'],
    ['Provider en host', 'Provider and host'],
    ['Nieuwe app starten', 'Starting a new app'],
    ['Fundering', 'Foundation'],
    ["Eigen commando's en valkuilen", 'Own commands and pitfalls'],
  ], { form: 'heading' }),
  // Deel F: the keys and values of .claude/gates.json, .claude/gates.app.json and .kit/schaduw.json. Read as JSON, never
  // substituted in prose, so they have a rename-map kind and no form.
  gatesKey: concept([
    ['paden', 'paths'],
    ['onderhoud', 'maintenance'],
    ['goedkeurders', 'approvers'],
    ['werkmapNegeer', 'worktreeIgnore'],
    ['leerpunt', 'lesson'],
    ['testpaden', 'testPaths'],
    ['gegenereerd', 'generated'],
    ['migraties', 'migrations'],
    ['mcpLezen', 'mcpReadOnly'],
    ['schrijfrecht', 'writeAccess'],
    ['zelfladend', 'selfLoading'],
  ], { kind: 'config-key' }),
  pathRowKey: concept([
    ['schrijven', 'write'],
    ['besluit', 'decision'],
  ], { kind: 'config-key' }),
  writeValue: concept([
    ['vrij', 'free'],
    ['voorReview', 'beforeReview'],
    ['altijdVragen', 'alwaysAsk'],
  ], { kind: 'config-value' }),
  decisionValue: concept([
    ['eigenaar', 'owner'],
    ['besluit-pr', 'decision-pr'],
  ], { kind: 'config-value' }),
  mergeValue: concept([
    ['eigenaar', 'owner'],
    ['niet-kritiek', 'non-critical'],
  ], { kind: 'config-value' }),
  actorValue: concept([['hoofdsessie', 'main-session']], { kind: 'config-value' }),
  shadowKey: concept([
    ['naam', 'name'],
    ['soort', 'kind'],
    ['eind', 'end'],
    ['drempel', 'threshold'],
    ['aangepast', 'adjusted'],
  ], { kind: 'config-key' }),
  shadowThresholdKey: concept([
    ['aanpassen', 'adjust'],
    ['verwijderen', 'remove'],
  ], { kind: 'config-key' }),
  shadowKind: concept([['lintregel', 'lint-rule']], { kind: 'config-value' }),
  // Deel I: the event value of a shadow record in the metrics store (`e`), the environment name that switches the
  // desktop notification off and its off value. `RAILS_ANKER` is not here: it moves with the loader in phase 8 (D25).
  shadowEvent: concept([['Schaduw', 'Shadow']], { kind: 'config-value' }),
  notifyEnv: concept([['KIT_MELDING', 'KIT_NOTIFY']], { kind: 'config-key' }),
  notifyOff: concept([['uit', 'off']], { kind: 'config-value' }),
  // Deel L: the environment names a person sets for the local planning and the metrics store (D27, AC-44), and the facts
  // line of the agent files and AGENTS.md that leespad-feiten reads (AC-45).
  memoryEnv: concept([['GATE_WEINIG_GEHEUGEN', 'GATE_LOW_MEMORY']], { kind: 'config-key' }),
  metricsEnv: concept([
    ['METING_DIR', 'METRICS_DIR'],
    ['METING_GH', 'METRICS_GH'],
    ['METING_GH_TIMEOUT_MS', 'METRICS_GH_TIMEOUT_MS'],
  ], { kind: 'config-key' }),
  factsStart: concept([
    ['Begin met de feiten', 'Start with the facts'],
    ['Begin met taakrelevante feiten', 'Start with task-relevant facts'],
  ], { form: 'field' }),
  // Deel G: the flags and subcommands of the CLIs, one concept per kind per CLI, named after its phase-8 English name.
  // The role gate reads them in PR 1 (AC-20); the scripts themselves follow in PR 2 (AC-19).
  runnerFlags: concept([['--sta-wijzigingen-toe', '--allow-changes']], { kind: 'cli-flag', booleans: ['--sta-wijzigingen-toe'] }),
  factsFlags: concept([['--alle', '--all']], { kind: 'cli-flag', booleans: ['--alle'] }),
  factsSubcommands: concept([
    ['pad', 'path'],
    ['hoofdstuk', 'chapter'],
    ['migraties', 'migrations'],
    ['permissies', 'permissions'],
    ['foutcodes', 'error-codes'],
    ['koppelingen', 'integrations'],
    ['componenten', 'components'],
    ['fase', 'phase'],
    ['recepten', 'recipes'],
  ], { kind: 'subcommand' }),
  metricsFlags: concept([
    ['--sessie', '--session'],
    ['--schaduw', '--shadow'],
    ['--pr-tabel', '--pr-table'],
  ], { kind: 'cli-flag', booleans: ['--schaduw', '--pr-tabel'] }),
  readingPathFlags: concept([['--basis', '--base']], { kind: 'cli-flag' }),
  reviewPacketFlags: concept([
    ['--basis', '--base'],
    ['--sinds', '--since'],
  ], { kind: 'cli-flag' }),
  codeownersFlags: concept([['--schrijf', '--write']], { kind: 'cli-flag', booleans: ['--schrijf'] }),
  gateFastFlags: concept([['--deel', '--shard']], { kind: 'cli-flag' }),
  checkNewResourceFlags: concept([
    ['--deel', '--shard'],
    ['--bewaar', '--keep'],
  ], { kind: 'cli-flag', booleans: ['--bewaar'] }),
  newResourceFlags: concept([['--rollen', '--roles']], { kind: 'cli-flag' }),
  prVerifyFlags: concept([['--zonder-werkmap', '--without-worktree']], { kind: 'cli-flag', booleans: ['--zonder-werkmap'] }),
  newAppSubcommands: concept([
    ['koppel', 'connect'],
    ['poorten', 'ports'],
    ['db-bewijs', 'db-proof'],
    ['repo-instellingen', 'repo-settings'],
  ], { kind: 'subcommand' }),
  newAppFlags: concept([
    ['--zichtbaarheid', '--visibility'],
    ['--beschrijving', '--description'],
    ['--controleer', '--check'],
  ], { kind: 'cli-flag', booleans: ['--controleer'] }),
  designMeasureFlags: concept([
    ['--naam', '--name'],
    ['--uit', '--out'],
  ], { kind: 'cli-flag' }),
  syncSubcommands: concept([
    ['volg', 'follow'],
    ['terug', 'back'],
  ], { kind: 'subcommand' }),
  lessonEvidenceSubcommands: concept([
    ['voorbereiden', 'prepare'],
    ['basis', 'base'],
    ['draai', 'run'],
  ], { kind: 'subcommand' }),
  pnpmInstallFlags: concept([['--modus', '--mode']], { kind: 'cli-flag' }),
  pnpmInstallValues: concept([['werkmap', 'worktree']], { kind: 'cli-value' }),
  runnerValues: concept([['gen-volgorde', 'gen-order']], { kind: 'cli-value' }),
  dbGenerateFlags: concept([['--van-pr', '--from-pr']], { kind: 'cli-flag', booleans: ['--van-pr'] }),
  githubRulesetFlags: concept([['--zonder-codeql', '--without-codeql']], { kind: 'cli-flag', booleans: ['--zonder-codeql'] }),
  templateReleaseFlags: concept([['--datum', '--date']], { kind: 'cli-flag' }),
  sandboxCageFlags: concept([
    ['--werkmap', '--worktree'],
    ['--streng', '--strict'],
    ['--proef', '--trial'],
  ], { kind: 'cli-flag', booleans: ['--streng', '--proef'] }),
  // Deel H: the GitHub text that the lesson scripts read (PR bodies, issue forms, owner comments). Labels are not here:
  // they stay Dutch-only until phase 8 (D20). No `kind`: these words are read in text, not renamed.
  lessonSection: concept([
    ['Leerpunt', 'Lesson'],
    ['trede', 'step'],
    ['bewijs', 'evidence'],
  ]),
  lessonEvidence: concept([
    ['geen test:', 'no test:'],
    ['meting:', 'metrics:'],
    ['geen baseline:', 'no baseline:'],
    ['zonder', 'without'],
    ['met', 'with'],
    ['ja', 'yes'],
    ['nee', 'no'],
  ]),
  lessonScenario: concept([
    ['Beginstand:', 'Start state:'],
    ['Criterium:', 'Criterion:'],
  ]),
  ownerComment: concept([
    ['achterhaald:', 'outdated:'],
    ['duplicaat van', 'duplicate of'],
    ['opgelost:', 'resolved:'],
  ], { form: 'field' }),
  issueFormHeading: concept([
    ['Soort', 'Kind'],
    ['Bron', 'Source'],
    ['Kosten', 'Cost'],
    ['Generieke reproductie', 'Generic reproduction'],
    ['Voorstel voor de plek', 'Proposed place'],
    ['Onderbouwing', 'Rationale'],
    ['Template-SHA van de app', 'Template SHA of the app'],
    ['Eerder', 'Earlier'],
  ], { form: 'heading' }),
  lessonKind: concept([
    ['Doorgeglipte fout', 'Missed error'],
    ['Herhaald handwerk', 'Repeated manual work'],
    ['Onduidelijke instructie', 'Unclear instruction'],
    ['Ontbrekend component', 'Missing component'],
    ['Wrijving in de werkstraat', 'Friction in the workflow'],
    ['Valkuil zonder check', 'Pitfall without a check'],
    ['Efficiëntie van de code', 'Code efficiency'],
    ['Kracht van de coding agent', 'Coding agent strength'],
    ['Tokenefficiëntie', 'Token efficiency'],
  ]),
  lessonPlace: concept([
    ['Schrappen of vereenvoudigen', 'Remove or simplify'],
    ['Gouden pad of generator', 'Golden path or generator'],
    ['Padregel', 'Path rule'],
  ]),
  rationalePart: concept([
    ['Meting:', 'Metrics:'],
    ['Overname:', 'Takeover:'],
    ['Terugval:', 'Fallback:'],
  ], { form: 'field' }),
  // Deel I: the reviewer report that the stop hook of rails/hooks/lib/werkstraat.mjs reads (AC-24): the heading text,
  // the two parts of a runner-evidence line and the reservation sentence. Each line is read in one language as a whole;
  // no `kind`, as they are read in text, and no `form`: `g2Copy` never gets this concept.
  reviewReport: concept([
    ['Bevindingen', 'Findings'],
    ['Runnerbewijs:', 'Runner evidence:'],
    ['groen op', 'green on'],
    ['goedgekeurd onder voorbehoud van runnerchecks', 'approved subject to runner checks'],
    // Last, as werkstraat.mjs takes the first four by position; the answer word of the Signals block (signal-answers/AC-3).
    ['Omzeiling: geen', 'Circumvention: none'],
  ]),
  // An issue title, compared as a whole by check-toolchain; the default `word` form, as it is no heading line.
  toolchainIssueTitle: concept([['Toolchain: achterstand of volgende major', 'Toolchain: backlog or next major']]),
});

/**
 * The concept of that name; an unknown name throws.
 * @param {string} name @returns {Concept}
 */
export function conceptOf(name) {
  const found = Object.entries(WORDS).find(([key]) => key === name);
  if (found === undefined) throw new Error(`bilingual: unknown concept "${name}"`);
  return found[1];
}

/**
 * The Dutch word for a Dutch or English word of the concept, compared exactly (case included); `undefined` for any other
 * word. An unknown concept throws: it is a programming error, not input.
 * @param {string} name @param {string} word @returns {string | undefined}
 */
export function canonical(name, word) {
  const { pairs, variants = [] } = conceptOf(name);
  const english = variants.find(([variant]) => variant === word)?.[1] ?? word;
  return pairs.find(([dutch, other]) => word === dutch || english === other)?.[0];
}

/** `word` with every regex metacharacter escaped. @param {string} word */
export const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The words longest first, ties in code-point order, so a longer word wins over a shorter one it starts with.
 * @param {Iterable<string>} words @returns {string[]}
 */
export function longestFirst(words) {
  return [...new Set(words)].sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Every Dutch and English word a reader of the concept accepts, longest first. A reader that builds its own pattern
 * takes its words here, so a word added to the concept reaches every reader. An unknown concept throws.
 * @param {string} name @returns {string[]}
 */
export function readWords(name) {
  const { pairs, variants = [] } = conceptOf(name);
  return longestFirst([...pairs.flat(), ...variants.map(([variant]) => variant)]);
}

/**
 * A non-capturing regex group source that matches every Dutch and English word of the concept, each escaped, longest
 * first, without anchors (the caller anchors it). An unknown concept throws.
 * @param {string} name @returns {string}
 */
export function alternation(name) {
  return `(?:${readWords(name).map(escape).join('|')})`;
}

/**
 * A non-capturing regex group source for the Dutch word `dutch` of the concept and its English word (and English
 * variants), each escaped, longest first, without anchors. A word that is not the Dutch side of a pair throws.
 * @param {string} name @param {string} dutch @returns {string}
 */
export function pairAlternation(name, dutch) {
  const words = readWords(name).filter((word) => canonical(name, word) === dutch);
  if (!words.includes(dutch)) throw new Error(`bilingual: no pair "${dutch}" in concept "${name}"`);
  return `(?:${words.map(escape).join('|')})`;
}

/**
 * The value of the environment variable `dutch` of the `config-key` concept `name`, read under its Dutch or its English
 * name; an empty value counts as unset (spec english-conversion-expand, D27). Both names set and non-empty, with equal
 * values too, is `{ error }` with the message `environment: "<Dutch>" and "<English>" both set` (D23). A word that is not
 * the Dutch side of a pair throws.
 * @param {string} name @param {string} dutch @param {Readonly<Record<string, string | undefined>>} env
 * @returns {{ value: string | undefined } | { error: string }}
 */
export function envValue(name, dutch, env) {
  const pair = conceptOf(name).pairs.find(([word]) => word === dutch);
  if (pair === undefined) throw new Error(`bilingual: no pair "${dutch}" in concept "${name}"`);
  const set = pair.filter((word) => (env[word] ?? '') !== '');
  if (set.length > 1) return { error: `environment: "${pair[0]}" and "${pair[1]}" both set` };
  const [word] = set;
  return { value: word === undefined ? undefined : env[word] };
}

/** The flag of an argument, without a `=value`. @param {string} arg */
const flagOf = (arg) => arg.split('=')[0] ?? arg;

/**
 * Throws `<script>: flag "<dutch>" and "<english>" both given` (D23) when a pair has both names before a bare `--`.
 * @param {string} script @param {readonly string[]} argv @param {readonly Pair[]} pairs
 */
function refuseBoth(script, argv, pairs) {
  const end = argv.indexOf('--');
  const given = (end === -1 ? argv : argv.slice(0, end)).map(flagOf);
  for (const [dutch, english] of pairs)
    if (given.includes(dutch) && given.includes(english))
      throw new Error(`${script}: flag "${dutch}" and "${english}" both given`);
}

/**
 * For a script that refuses a repeated flag (D23): throws the both-given message for every pair of the concepts `names`,
 * boolean flags included, before `dutchFlags` would turn them into the Dutch name twice. An unknown concept throws.
 * @param {string} script @param {readonly string[]} argv @param {readonly string[]} names
 */
export function refuseBothNames(script, argv, names) {
  refuseBoth(
    script,
    argv,
    names.flatMap((name) => conceptOf(name).pairs),
  );
}

/**
 * The arguments of the CLI `script` with each English flag of the `cli-flag` concepts `names` in its Dutch form (D2),
 * also in the `--flag=value` form, so the script's own Dutch parser reads both (spec english-conversion-expand, AC-19
 * and AC-35). Words after a bare `--` are left as they are. A value flag given under both its names throws
 * `<script>: flag "<dutch>" and "<english>" both given` (D23), so neither value can hide the other; a boolean flag (the
 * concept's `booleans`) under both names becomes the Dutch name twice, which the script accepts or refuses as it does a
 * repeated flag (D23). An unknown concept throws.
 * @param {string} script the file name in the message, e.g. `meting.mjs` @param {readonly string[]} argv
 * @param {readonly string[]} names
 * @returns {string[]}
 */
export function dutchFlags(script, argv, names) {
  const valueFlags = names.flatMap((name) => {
    const { pairs, booleans = [] } = conceptOf(name);
    return pairs.filter(([dutch]) => !booleans.includes(dutch));
  });
  refuseBoth(script, argv, valueFlags);
  const pairs = names.flatMap((name) => conceptOf(name).pairs);
  const end = argv.indexOf('--');
  const head = end === -1 ? argv : argv.slice(0, end);
  /** @param {string} arg */
  const mapped = (arg) => {
    const flag = flagOf(arg);
    const dutch = pairs.find(([, english]) => english === flag)?.[0];
    return dutch === undefined ? arg : `${dutch}${arg.slice(flag.length)}`;
  };
  return [...head.map(mapped), ...(end === -1 ? [] : argv.slice(end))];
}
