// The word table of the English conversion as it stood before phase 9, frozen by hand from
// `rails/hooks/lib/bilingual.mjs` at 9f6399844 (english-conversion-contract/AC-4 and AC-7). Data only: never derive
// it from a module that the build changes. Each row is `concept, Dutch word, English word`.
export type Pair = readonly [concept: string, dutch: string, english: string];

const rows = (concept: string, pairs: readonly (readonly [string, string])[]): Pair[] =>
  pairs.map(([dutch, english]) => [concept, dutch, english]);

/** Words that a reader reads in a document, a configuration file, GitHub text or the environment. */
export const WORD_PAIRS: readonly Pair[] = [
  ...rows('specStatus', [
    ['voorstel', 'proposed'],
    ['goedgekeurd', 'approved'],
    ['vervallen', 'withdrawn'],
  ]),
  ...rows('adrStatus', [
    ['voorgesteld', 'proposed'],
    ['geaccepteerd', 'accepted'],
    ['vervangen door', 'superseded by'],
    ['vervallen', 'withdrawn'],
  ]),
  ...rows('specHeading', [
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
  ]),
  ...rows('specFrontKey', [['sjabloon', 'template']]),
  ...rows('testField', [['Toets:', 'Test:']]),
  ...rows('pathMarker', [
    ['(nieuw)', '(new)'],
    ['(voorbeeld)', '(example)'],
    ['(vervallen)', '(withdrawn)'],
    ['(nog niet gebouwd)', '(not yet built)'],
  ]),
  ...rows('notApplicable', [['n.v.t.', 'n/a']]),
  ...rows('revisionLabel', [['Herzien:', 'Revised:']]),
  ...rows('acWithdrawal', [['Vervallen door ADR', 'Withdrawn by ADR']]),
  ...rows('normHeading', [['Hoe (geen norm)', 'How (not a norm)']]),
  ...rows('testChangeMarker', [['GEWIJZIGD', 'CHANGED']]),
  ...rows('acTextHolds', [['AC-tekst klopt', 'AC text holds']]),
  ...rows('roadmapHeading', [
    ['Nu', 'Now'],
    ['Volgende', 'Next'],
    ['Geparkeerd', 'Parked'],
    ['Besluiten', 'Decisions'],
  ]),
  ...rows('roadmapField', [
    ['terug als:', 'back when:'],
    ['aanleiding:', 'trigger:'],
  ]),
  ...rows('triggerMetric', [['meting', 'metrics']]),
  ...rows('roadmapRef', [
    ['uit fase', 'from phase'],
    ['fase', 'phase'],
    ['stuk', 'part'],
  ]),
  ...rows('noPhase', [['doorlopend', 'ongoing']]),
  ...rows('datedState', [['stand', 'as of']]),
  ...rows('fragmentKind', [
    ['toegevoegd', 'added'],
    ['gewijzigd', 'changed'],
    ['opgelost', 'fixed'],
    ['verwijderd', 'removed'],
    ['documentatie', 'documentation'],
  ]),
  ...rows('fragmentKey', [['soort:', 'kind:']]),
  ...rows('updateHeading', [['Bij een update', 'When updating']]),
  ...rows('firstOwnPr', [['eerst in een eigen PR', 'first in its own PR']]),
  ...rows('dropped', [['geschrapt:', 'dropped:']]),
  ...rows('recipeTable', [
    ['Taak', 'Task'],
    ['Lokaal', 'Local'],
    ['idem', 'same'],
  ]),
  ...rows('refusalWord', [
    ['nooit', 'never'],
    ['weigert', 'refuses'],
    ['weigeren', 'refuse'],
    ['verboden', 'forbidden'],
    ['dicht', 'closed'],
  ]),
  ...rows('noPrompt', [
    ['zonder prompt', 'without a prompt'],
    ['rolhek', 'role gate'],
    ['en', 'and'],
    ['of', 'or'],
  ]),
  ...rows('shellHeading', [['Een tweede schil', 'A second shell']]),
  ...rows('readmeHeading', [
    ['Wat de app is', 'What the app is'],
    ['Rollen', 'Roles'],
    ['Provider en host', 'Provider and host'],
    ['Nieuwe app starten', 'Starting a new app'],
    ['Fundering', 'Foundation'],
    ["Eigen commando's en valkuilen", 'Own commands and pitfalls'],
  ]),
  ...rows('gatesKey', [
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
  ]),
  ...rows('pathRowKey', [
    ['schrijven', 'write'],
    ['besluit', 'decision'],
  ]),
  ...rows('writeValue', [
    ['vrij', 'free'],
    ['voorReview', 'beforeReview'],
    ['altijdVragen', 'alwaysAsk'],
  ]),
  ...rows('decisionValue', [
    ['eigenaar', 'owner'],
    ['besluit-pr', 'decision-pr'],
  ]),
  ...rows('mergeValue', [
    ['eigenaar', 'owner'],
    ['niet-kritiek', 'non-critical'],
  ]),
  ...rows('actorValue', [['hoofdsessie', 'main-session']]),
  ...rows('shadowKey', [
    ['naam', 'name'],
    ['soort', 'kind'],
    ['eind', 'end'],
    ['drempel', 'threshold'],
    ['aangepast', 'adjusted'],
  ]),
  ...rows('shadowThresholdKey', [
    ['aanpassen', 'adjust'],
    ['verwijderen', 'remove'],
  ]),
  ...rows('shadowKind', [['lintregel', 'lint-rule']]),
  ...rows('notifyEnv', [['KIT_MELDING', 'KIT_NOTIFY']]),
  ...rows('notifyOff', [['uit', 'off']]),
  ...rows('memoryEnv', [['GATE_WEINIG_GEHEUGEN', 'GATE_LOW_MEMORY']]),
  ...rows('metricsEnv', [
    ['METING_DIR', 'METRICS_DIR'],
    ['METING_GH', 'METRICS_GH'],
    ['METING_GH_TIMEOUT_MS', 'METRICS_GH_TIMEOUT_MS'],
  ]),
  ...rows('factsStart', [
    ['Begin met de feiten', 'Start with the facts'],
    ['Begin met taakrelevante feiten', 'Start with task-relevant facts'],
  ]),
  ...rows('lessonSection', [
    ['Leerpunt', 'Lesson'],
    ['trede', 'step'],
    ['bewijs', 'evidence'],
  ]),
  ...rows('ownerComment', [
    ['achterhaald:', 'outdated:'],
    ['duplicaat van', 'duplicate of'],
    ['opgelost:', 'resolved:'],
  ]),
  ...rows('issueFormHeading', [
    ['Soort', 'Kind'],
    ['Bron', 'Source'],
    ['Kosten', 'Cost'],
    ['Generieke reproductie', 'Generic reproduction'],
    ['Voorstel voor de plek', 'Proposed place'],
    ['Onderbouwing', 'Rationale'],
    ['Template-SHA van de app', 'Template SHA of the app'],
    ['Eerder', 'Earlier'],
  ]),
  ...rows('lessonKind', [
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
  ...rows('lessonPlace', [
    ['Schrappen of vereenvoudigen', 'Remove or simplify'],
    ['Gouden pad of generator', 'Golden path or generator'],
    ['Padregel', 'Path rule'],
  ]),
  ...rows('rationalePart', [
    ['Meting:', 'Metrics:'],
    ['Overname:', 'Takeover:'],
    ['Terugval:', 'Fallback:'],
  ]),
  ...rows('reviewReport', [
    ['Bevindingen', 'Findings'],
    ['Runnerbewijs:', 'Runner evidence:'],
    ['groen op', 'green on'],
    ['goedgekeurd onder voorbehoud van runnerchecks', 'approved subject to runner checks'],
    ['Omzeiling: geen', 'Circumvention: none'],
  ]),
  ...rows('toolchainIssueTitle', [['Toolchain: achterstand of volgende major', 'Toolchain: backlog or next major']]),
];

/** Extra English spellings a reader accepts beside the word of a pair. */
export const VARIANTS: readonly (readonly [concept: string, word: string])[] = [['triggerMetric', 'metric']];

export interface FlagRow {
  /** The script, from the repo root. */
  readonly script: string;
  readonly old: string;
  readonly english: string;
  readonly kind: 'flag' | 'boolean' | 'subcommand' | 'value';
}

const flags = (script: string, kind: FlagRow['kind'], pairs: readonly (readonly [string, string])[]): FlagRow[] =>
  pairs.map(([old, english]) => ({ script: `scripts/${script}`, old, english, kind }));

/** Every old flag, subcommand and value of a CLI, with the script that reads it. */
export const CLI_WORDS: readonly FlagRow[] = [
  ...flags('runner.sh', 'boolean', [['--sta-wijzigingen-toe', '--allow-changes']]),
  ...flags('kit/facts.mjs', 'boolean', [['--alle', '--all']]),
  ...flags('kit/facts.mjs', 'subcommand', [
    ['pad', 'path'],
    ['hoofdstuk', 'chapter'],
    ['migraties', 'migrations'],
    ['permissies', 'permissions'],
    ['foutcodes', 'error-codes'],
    ['koppelingen', 'integrations'],
    ['componenten', 'components'],
    ['fase', 'phase'],
    ['recepten', 'recipes'],
  ]),
  ...flags('kit/metrics.mjs', 'flag', [['--sessie', '--session']]),
  ...flags('kit/metrics.mjs', 'boolean', [['--pr-tabel', '--pr-table']]),
  ...flags('kit/reading-path.mjs', 'flag', [['--basis', '--base']]),
  ...flags('kit/review-package.mjs', 'flag', [
    ['--basis', '--base'],
    ['--sinds', '--since'],
  ]),
  ...flags('kit/codeowners.mjs', 'boolean', [['--schrijf', '--write']]),
  ...flags('kit/gate-fast.mjs', 'flag', [['--deel', '--shard']]),
  ...flags('kit/check-new-resource.mjs', 'flag', [['--deel', '--shard']]),
  ...flags('kit/check-new-resource.mjs', 'boolean', [['--bewaar', '--keep']]),
  ...flags('kit/new-resource.mjs', 'flag', [['--rollen', '--roles']]),
  ...flags('kit/pr-verify.mjs', 'boolean', [['--zonder-werkmap', '--without-worktree']]),
  ...flags('kit/new-app.mjs', 'subcommand', [
    ['koppel', 'connect'],
    ['poorten', 'ports'],
    ['db-bewijs', 'db-proof'],
    ['repo-instellingen', 'repo-settings'],
  ]),
  ...flags('kit/new-app.mjs', 'flag', [
    ['--zichtbaarheid', '--visibility'],
    ['--beschrijving', '--description'],
  ]),
  ...flags('kit/new-app.mjs', 'boolean', [['--controleer', '--check']]),
  ...flags('kit/measure-design.mjs', 'flag', [
    ['--naam', '--name'],
    ['--uit', '--out'],
  ]),
  ...flags('kit/sync.mjs', 'subcommand', [
    ['volg', 'follow'],
    ['terug', 'back'],
  ]),
  ...flags('kit/pnpm-install.mjs', 'flag', [['--modus', '--mode']]),
  ...flags('kit/pnpm-install.mjs', 'value', [['werkmap', 'worktree']]),
  ...flags('runner.sh', 'subcommand', [['gen-volgorde', 'gen-order']]),
  ...flags('db-generate.sh', 'boolean', [['--van-pr', '--from-pr']]),
  ...flags('github-ruleset.sh', 'boolean', [['--zonder-codeql', '--without-codeql']]),
  ...flags('kit/template-release.mjs', 'flag', [['--datum', '--date']]),
  ...flags('kit/cage.mjs', 'flag', [['--werkmap', '--worktree']]),
  ...flags('kit/cage.mjs', 'boolean', [
    ['--streng', '--strict'],
    ['--proef', '--trial'],
  ]),
];
