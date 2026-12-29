// Role gate (framework §8, ADR 0045): decides per tool use whether it is allowed (allow), the owner must choose (ask)
// or it is forbidden (deny). Pure: everything that comes from disk or git is in `ctx`, so that test/hooks/role-gate.test.ts
// can prove every rule with real payloads. The stdin/stdout side is in rails/hooks/role-gate.mjs.
// A new refusal rule gets a member in the union and a base row in test/hooks/role-gate-attack-corpus.ts, so that every
// shell form from the corpus also runs against that rule (spec rolhek-aanvalscorpus).
import path from 'node:path';
import { ASSIGNMENT, DEEP, GIT_OPTIONS_WITH_VALUE, gitSubcommand, globTextRegex, handedTexts, hereRead, heredocsBoth, hiddenLines, LAUNCHER_NAMES, launchedCommands, MAX_LAUNCHED, MAX_TEXTS, UNCERTAIN_TEXT, SHELLS, parseCommands, PNPM_OPTIONS_WITH_VALUE, programName, readExactly, splitCommand, tmpdirLiteral, tmpdirWord, tokenize, tokensBoth, writeTargets, setVariable } from './shell.mjs';
import { GIT_FORMS, gitReadForm, insideRepo, readerPaths, pathspecInside } from './role-gate-readers.mjs';
import { builtLine } from './ac-coverage.mjs';
import { canonical, conceptOf } from './bilingual.mjs';
import { A4_MESSAGE, archiveSource, decideTransition, documentInfo, documentKind, isArchive, isRewrite } from './document-state.mjs';
import { canRecordStatus } from './task-authority.mjs';
import { automaticRunner, isPinned } from './runner-authority.mjs';
import { isCoreUiSource, testChangeRisk } from './functional-ui.mjs';
import { abbreviates, branchActions, branchWords, canName, givenNames, MAIN_NAMES, ORIGIN_MAIN_NAMES, staleBranchStart } from './fresh-main.mjs';
import { selfLoading } from './self-loading.mjs';
import { amendLast, mergeRefusals, refuse } from './refusal-rules.mjs';
import { githubMcpRefusal, CARD, replacedFormReasons, RESOLVE_REPLACED } from './replaced-forms.mjs';
import { derived, globMatch, dutchGates, maintenanceOf, combined, templateOf } from './path-table.mjs';

/**
 * @typedef {{ gates: string[], testpaden: string[], jsonGates: Record<string, string[]>, gegenereerd: string[],
 *   migraties: string[], schrijfrecht: Record<string, string[]>, mcpLezen: string[], voorReview?: string[] | undefined,
 *   altijdVragen?: string[] | undefined, kritiek?: string[] | undefined, selfLoading?: string[] | undefined, onderhoud?: { repository: string } | undefined,
 *   template?: { repository: string } | undefined }} Config
 * The lists come from `derived` (rails/hooks/lib/path-table.mjs, ADR 0079); only in the old form can they be missing:
 * `voorReview` missing → every gate counts as voorReview (fails closed). `altijdVragen` missing → in maintenance every
 * voorReview path stays a gate (fails closed). `onderhoud`: the repository in which maintenance mode applies (ADR 0045
 * point 8). `template`: the repository of the template, also in an app (spec template-repo); when it is missing, no
 * lesson target.
 * @typedef {{ root: string, cwd: string, config: Config, read: (rel: string) => string | null,
 *   committed: (rel: string) => boolean | 'zonder-origin', existing?: (rel: string) => boolean | 'zonder-origin',
 *   isDir: (rel: string) => boolean, branch: string,
 *   authority?: import('./task-authority.mjs').Authority | null, runnerTrusted?: boolean | (() => boolean),
 *   mergeTrusted?: boolean | (() => boolean), kitTrusted?: boolean | (() => boolean),
 *   anchorStale?: boolean | ((mode: 'merge' | 'kit') => boolean),
 *   kitFallback?: () => string | undefined, cloud?: boolean, ghTarget?: boolean,
 *   unknownRole?: boolean, onderhoud?: boolean, files?: (rel: string) => string[],
 *   followed?: (paths: readonly string[]) => Set<string>, worktrees?: () => string[], networkForms?: readonly string[],
 *   localNetworkForms?: readonly string[] | undefined }} Ctx
 * `networkForms`: the patterns from `sandbox.excludedCommands` (`git push origin HEAD`, `git commit *`) from the trusted
 * base (spec cloud-netwerkvorm); when it is missing, the network form rule hits nothing.
 * `localNetworkForms`: the same list from the settings in `CLAUDE_PROJECT_DIR` (spec rolhek-leerpunten/AC-6); only for
 * the message text on a refusal, never for the verdict. When it is missing, no text.
 * `files`: files (tracked and not ignored) under a directory, repo-relative; `''` is the whole repo.
 * `followed`: the passed paths (as typed, against `cwd`) that git tracks as a regular file, also after `realpath` (spec
 * rolhek-lezen/AC-11); when it is missing or throws, no path counts. `worktrees`: the roots from `git worktree list
 * --porcelain` (AC-15); when it is missing or throws, only `root` counts. The role gate calls each at most once per
 * decision.
 * `onderhoud`: maintenance mode is active (trusted configuration and origin is that repository, ADR 0045 point 8–9).
 * `unknownRole`: a subagent without a known role; counts as reviewer (read only).
 * `committed`: is in the tip of the anchor or of origin/main, apart from HEAD (lesson #927); 'zonder-origin' = both
 * unreadable and the file is on disk or in HEAD (fails closed).
 * `existing`: is in the tip of the anchor or of origin/main, apart from HEAD (lesson #887): only then is a test file an
 * existing test; 'zonder-origin' = both unreadable. When it is missing, every test file on disk counts as existing.
 * @typedef {{ deny: string[], ask: string[], context: string[], allow?: boolean, updatedInput?: Record<string, unknown> }} Decision
 * @typedef {{ kind: 'write' | 'delete', after: string | null }} Change
 * @typedef {import('./shell.mjs').Command} Command
 * @typedef {import('./shell.mjs').HereText} HereText
 */

export const SUBAGENT_ROLES = new Set(['architect', 'developer', 'tester', 'reviewer']);

/**
 * Reads .claude/gates.json; a missing or wrong key is an error (the hook then fails closed). `appText` is the text of
 * the app file `.claude/gates.app.json` or null (spec app-padtabel); the path table is then merged first. Invalid JSON
 * or an app file without an object `paden` throws. English keys and values count as the Dutch ones; both names of one
 * key throws (spec english-conversion-expand, deel F).
 * @param {string} text
 * @param {string | null} [appText]
 * @returns {Config}
 */
export function loadConfig(text, appText = null) {
  /** @type {unknown} */
  const raw = combined(dutchGates(JSON.parse(text)), appText === null ? null : JSON.parse(appText));
  const value = (/** @type {string} */ key) =>
    typeof raw === 'object' && raw !== null ? Object.entries(raw).find(([name]) => name === key)?.[1] : undefined;
  const list = (/** @type {string} */ key) => {
    const found = value(key);
    if (!Array.isArray(found) || !found.every((item) => typeof item === 'string'))
      throw new Error(`.claude/gates.json: ${key} is not a list`);
    return found.map(String);
  };
  const optionalList = (/** @type {string} */ key) => (value(key) === undefined ? undefined : list(key));
  const record = (/** @type {string} */ key) => {
    const found = value(key);
    if (typeof found !== 'object' || found === null || Array.isArray(found))
      throw new Error(`.claude/gates.json: ${key} is not an object`);
    return Object.fromEntries(Object.entries(found).map(([name, items]) => [name, Array.isArray(items) ? items.map(String) : []]));
  };
  // Spec padtabel (ADR 0079): gates, voorReview, altijdVragen and kritiek come from the path table (or the old form); both forms throws.
  const lists = derived(raw);
  return {
    gates: lists.gates,
    testpaden: list('testpaden'),
    gegenereerd: list('gegenereerd'),
    migraties: list('migraties'),
    mcpLezen: list('mcpLezen'),
    jsonGates: record('jsonGates'),
    schrijfrecht: record('schrijfrecht'),
    voorReview: lists.voorReview,
    altijdVragen: lists.altijdVragen,
    kritiek: lists.kritiek,
    selfLoading: optionalList('zelfladend'),
    onderhoud: maintenanceOf(value('onderhoud')),
    template: templateOf(value('template')),
  };
}

// The parsers of `onderhoud` and `template` live in path-table.mjs (without imports), so that app:init and check-core load
// them in a copy without the rest of the role gate; they stay exported here (spec template-repo: one parser).
export { maintenanceOf, templateFromGates, templateOf } from './path-table.mjs';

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
  // An unknown subagent reads no status decision from main.
  const namedRole = field(payload, 'agent_type');
  const context = ['', 'developer', 'architect'].includes(namedRole)
    ? ctx
    : { ...ctx, authority: null, unknownRole: !SUBAGENT_ROLES.has(namedRole) };
  if (tool.startsWith('mcp__')) {
    // Spec cloud-netwerkvorm (Ontwerp punt 3): an MCP file write tool skips lefthook, also when it is in mcpLezen.
    if (MCP_WRITE.test(tool)) gate(decision, { role, id: 'mcp-not-read-only' }, MCP_WRITE_REASON);
    decideMcp({ tool, input, role }, context, decision);
  } else if (tool === 'Bash') {
    const command = field(input, 'command');
    const texts = decideCommand({ command, role, facts: readFacts(command, context) }, context, decision);
    // Before the automatic runner allow and decidePrMerge: a deny of the network form wins (spec cloud-netwerkvorm, punt 2).
    decideNetworkForm({ command, texts }, ctx, decision);
    if (RUNNER_FLAGS.some((flag) => command.includes(flag))) refuse(decision, 'runner-bypass', 'The agent never bypasses the host check of the runner; for changed rail work use the CI runner');
    if (ctx.cwd === ctx.root && automaticRunner(command) && decision.ask.length + decision.deny.length === 0 && runnerIsTrusted(ctx))
      decision.allow = true;
    decidePrMerge({ command, role }, ctx, decision);
    takeoverRoute({ texts, role }, decision);
    // Last, so that this allow never overrides a deny or ask.
    allowFreeRead({ command, role }, context, decision);
  }
  else if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    decideEdit({ tool, input, role }, context, decision);
    if (decision.context.some((reason) => reason.startsWith('Status from main:')) && decision.ask.length + decision.deny.length === 0)
      decision.allow = true;
  }
  return decision;
}

// Spec rolhek-leerpunten/AC-9 (#960): the route for the developer after a refusal of these git subcommands.
const TAKEOVER_SUBS = new Set(['cherry-pick', 'apply', 'format-patch', 'merge']);
const TAKEOVER_ROUTE =
  'taking over from a commit works with git checkout <sha> -- <paths> (explicit paths), otherwise the main session does it (spec rolhek-leerpunten/AC-9)';

/**
 * Only extra text, never another verdict: on a refusal for the developer of a command with a git segment
 * `cherry-pick`, `apply`, `format-patch` or `merge` (also in a substitution or a text for a shell) the route comes once
 * after the last refusal.
 * @param {{ texts: readonly string[], role: string }} target @param {Decision} decision
 */
function takeoverRoute({ texts, role }, decision) {
  const last = decision.deny.length - 1;
  if (role !== 'developer' || last < 0) return;
  const touches = texts.flatMap((text) => parseCommands(text)).map(networkCore)
    .some(({ program, sub }) => program === 'git' && TAKEOVER_SUBS.has(sub));
  if (touches) amendLast(decision, TAKEOVER_ROUTE);
}

/**
 * Only `true` counts as trusted (fail-closed); a function is only run here (the caller memoizes).
 * @param {{ runnerTrusted?: boolean | (() => boolean) }} ctx
 */
function runnerIsTrusted(ctx) {
  const value = typeof ctx.runnerTrusted === 'function' ? ctx.runnerTrusted() : ctx.runnerTrusted;
  return value === true;
}

// Spec github-route: a path or branch without spaces or shell characters.
const PLAIN_WORD = '(?!-)[\\w./@+-]+';

// Spec issue-leerpunt: the arguments of each subcommand of `pnpm issue:lesson`, and its step of the branch fallback.
const ISSUE_NR = '[1-9]\\d{0,19}';
// A bare `#12` starts a shell comment, so the PR reference is typed in quotes.
const LESSON_REFERENCE = `(?:'#${ISSUE_NR}'|"#${ISSUE_NR}"|[0-9a-f]{40}|docs/template/adr/\\d{4}-[a-z0-9]+(?:-[a-z0-9]+)*\\.md)`;
const LESSON_ARGS = `(?:create ${PLAIN_WORD} ${PLAIN_WORD}|comment ${ISSUE_NR} ${PLAIN_WORD}|` +
  `update ${ISSUE_NR} ${PLAIN_WORD} ${PLAIN_WORD}|close-duplicate ${ISSUE_NR} ${ISSUE_NR}|` +
  `close-resolved ${ISSUE_NR} ${LESSON_REFERENCE})`;
// Spec starter-release: the two forms of `pnpm starter:release`, and the branch fallback of both.
const STARTER_ARGS = String.raw`(?:template-v(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}|--trial [0-9a-f]{40})`;
const STARTER_FALLBACK = 'Run it in a worktree on main: git fetch origin main, then git worktree add --detach <dir> origin/main; ' +
  'set it up as in docs/operations/kit-release.md.';
/**
 * Spec issue-leerpunt: the one writer of lesson issues, one entry per name of the command and its script file (spec
 * english-conversion-names, rule 5 point 4).
 * @param {string} word @param {string} baseName
 */
function lessonScript(word, baseName) {
  const fallback = 'Put the lesson text in the PR body under "## Lesson (to file)" and file it with the same ' +
    `pnpm ${word} create <title-file> <body-file> once the PR has landed.`;
  return kitScript({ name: 'issue', word, baseName, document: true, source: 'ADR 0120', trusted: 'kit',
    subagent: `Only the main session writes a lesson via pnpm ${word} (ADR 0120)`,
    form: `The lesson script runs only as exactly \`pnpm ${word} create <title-file> <body-file>\`, ` +
      '`… comment <nr> <body-file>`, `… update <nr> <title-file> <body-file>`, `… close-duplicate <nr> <nr>` or ' +
      "`… close-resolved <nr> <reference>` (`'#<nr>'` in quotes, a 40-character SHA or " +
      '`docs/template/adr/<NNNN>-<slug>.md`) (ADR 0120)',
    args: LESSON_ARGS, card: `. ${CARD}`, wayOut: () => fallback });
}

/**
 * The scripts the main session runs only as exactly `pnpm <script> <args>`, with the anchor as trusted base:
 * `pnpm pr:merge` (ADR 0069 point 4) and, among others, `pnpm pr:create` and `pnpm pr:reply` (ADR 0120). Per
 * script the exact form and, as a safety net on the text without `\`, `'` and `"` (as with gh), every other way to start
 * it: the script word anywhere, and the file name next to every program that is no known read program (`/usr/bin/node …`,
 * `sh -c "…"`, `env node …`). False positive (`grep pr:merge package.json`) is accepted on purpose; reading is possible
 * with the read tools.
 * @typedef {{ ctx: Ctx, args: string[] }} Question the words after the script word of an exact form
 * @typedef {{ name: string, word: string, exact: RegExp, script: RegExp, file: RegExp, targets: string[], subagent: string,
 *   form: string, base: string, card: string, trusted: 'merge' | 'kit',
 *   wayOut: (question: Question) => string | null }} KitScript `card`: the end of every refusal; `wayOut`: the step of the
 *   branch fallback (spec github-route), null when it cannot be given.
 * @type {KitScript[]}
 */
const KIT_SCRIPTS = [
  kitScript({ name: 'merge', source: 'ADR 0069', subagent: 'Only the main session merges via pnpm pr:merge (ADR 0069)', form: 'The merge script runs only as exactly `pnpm pr:merge <nummer>` (ADR 0069)' }),
  kitScript({ name: 'reply', source: 'ADR 0120', subagent: 'Only the main session answers a bot thread via pnpm pr:reply (ADR 0120)', form: 'The reply script runs only as exactly `pnpm pr:reply <nr> <id> <body-file>` (ADR 0120)',
    args: `[1-9]\\d{0,19} [1-9]\\d{0,19} ${PLAIN_WORD}`, card: `. ${CARD}` }),
  // ADR 0102: read only, so the anchor check without the mode; the file name only as a whole name (`pr-login` does not hit).
  kitScript({ name: 'log', source: 'ADR 0102', subagent: 'Only the main session reads the CI log via pnpm pr:log (ADR 0102)', form: 'The log script runs only as exactly `pnpm pr:log <nummer>` (ADR 0102)', trusted: 'kit',
    wayOut: () => 'Read the failed job as on the card: job ids from check-runs, then its log (a long log is in the file the Bash tool names; no redirect), read around ##[error].' }),
  // ADR 0119: not read only (writes the three generated files, symlink-safe), but the same anchor check as `log`. Reads the CI job log and writes only the three generated files after a sha256
  // check; same anchor check as `log`. `pnpm db:generate` itself starts docker and keeps asking.
  kitScript({ name: 'snapshot', source: 'ADR 0119', subagent: 'Only the main session fetches the generated schema files via pnpm pr:snapshot (ADR 0119)', form: 'The snapshot script runs only as exactly `pnpm pr:snapshot <nummer>` (ADR 0119)', trusted: 'kit',
    wayOut: () => 'Put the schema change in a PR of its own, without this change (one topic per PR).' }),
  lessonScript('issue:leerpunt', 'issue-leerpunt'),
  lessonScript('issue:lesson', 'issue-lesson'),
  kitScript({ name: 'create', source: 'ADR 0120', subagent: 'Only the main session opens a PR via pnpm pr:create (ADR 0120)', form: 'The PR script runs only as exactly `pnpm pr:create <title-file> <body-file> [<branch>] [--draft]` (ADR 0120)', trusted: 'kit',
    args: `${PLAIN_WORD} ${PLAIN_WORD}(?: (?!main(?: |$))(?!.*\\.\\.)${PLAIN_WORD})?(?: --draft)?`, card: `. ${CARD}`, wayOut: createWayOut }),
  // ADR 0130: the one writer in the starter repository.
  kitScript({ name: 'starter', word: 'starter:release', baseName: 'starter-release', document: true, source: 'ADR 0130', trusted: 'kit',
    subagent: 'Only the main session releases to the starter via pnpm starter:release (ADR 0130)',
    form: 'The starter release runs only as exactly `pnpm starter:release template-v<x.y.z>` or ' +
      '`pnpm starter:release --trial <40-character SHA>` (ADR 0130)',
    args: STARTER_ARGS, card: `. ${CARD}`, wayOut: () => STARTER_FALLBACK }),
];

/**
 * @param {{ name: string, source: string, subagent: string, form: string, trusted?: 'merge' | 'kit', args?: string,
 *   card?: string, wayOut?: KitScript['wayOut'], word?: string, baseName?: string, document?: boolean }} script `word`
 *   and `baseName`: the script word and the file name without `.mjs`, `pr:<naam>` and `pr-<naam>` when left out;
 *   `document`: `<basisnaam>.md` names a document, not the script.
 * @returns {KitScript}
 */
function kitScript(script) {
  const { name, source, subagent, form, trusted = 'merge', args = '[1-9]\\d*', card = '', wayOut } = script;
  const { word = `pr:${name}`, baseName = `pr-${name}` } = script;
  const file = `${baseName}.mjs`;
  // The lesson script shares its name with its spec and changelog fragment: exactly `<name>.md` is a document.
  const notFurther = script.document === true ? '(?!\\.md(?=$|[\\s;&|<>()]))' : '';
  const mode = trusted === 'merge' ? 'with mode "niet-kritiek" in the anchor and ' : 'with ';
  return {
    name,
    word,
    exact: new RegExp(`^pnpm ${word} ${args}$`),
    script: new RegExp(`(?:^|[^\\w.-])${word}(?=$|[^\\w.-])`),
    file: new RegExp(trusted === 'merge' ? baseName : `${baseName}(?![\\w-])${notFurther}`),
    targets: [file, word, `scripts/kit/${file}`, `./scripts/kit/${file}`],
    subagent,
    form,
    base: `pnpm ${word} only from the repo root, ${mode}scripts, rails and host files (package.json, .npmrc, …) equal to the anchor (${source})`,
    card,
    trusted,
    wayOut: wayOut ?? (() => 'The owner lands this PR on GitHub.'),
  };
}

/**
 * The fallback of `pr:create` (spec github-route): in the cloud the MCP tool, or a `gh api` command for a session without
 * that tool; else one terminal command for the owner. A head that is not a plain word never goes into either command
 * (git allows `$(…)` in a branch name): then no fallback.
 * @param {Question} question
 */
function createWayOut({ ctx, args }) {
  const [title = '', body = '', head = ctx.branch ?? ''] = args.filter((word) => word !== '--draft');
  const draft = args.includes('--draft');
  const [draftMcp, draftApi, draftGh] = draft ? [', draft true', ' -F draft=true', ' --draft'] : ['', '', ''];
  const repository = ctx.authority && isPinned(ctx.authority) ? ctx.authority.repository : undefined;
  if (repository === undefined || head === 'HEAD' || !new RegExp(`^${PLAIN_WORD}$`).test(head)) return null;
  const [owner = '', repo = ''] = repository.split('/');
  if (ctx.cloud === true)
    return `Open the PR with mcp__github__create_pull_request (owner ${owner}, repo ${repo}, head ${head}, base main${draftMcp}), ` +
      `title and body the content of ${title} and ${body}; the owner confirms the permission prompt. ` +
      'Only when that tool is not in this session, also not after a tool search, run as a command of its own: ' +
      `gh api -X POST "repos/${repository}/pulls" -f head=${head} -f base=main -F title=@${title} -F body=@${body}${draftApi} ` +
      '--jq .html_url; it prints the PR URL. Whether the owner gets a prompt depends on the permission mode of the session. ' +
      'This command skips the file rules and the push check: push first. ' +
      'Write the title file without a closing newline, because GitHub keeps it. A declined prompt is a stop.';
  return `The owner runs in ${ctx.root}, in a terminal: gh pr create --repo ${repository} --head ${head} --base main ` +
    `--title "$(cat '${title}')" --body-file '${body}'${draftGh}; it prints the PR URL. The owner command skips the file rules.`;
}

// The replaced forms marked a (spec github-route, ADR 0120 point 8): refused for every role with the rows that replace them.
const REPLACED_RESOLVE = {
  script: /(?:^|[^\w.-])pr:resolve(?=$|[^\w.-])/,
  file: /pr-resolve/,
  targets: ['pr-resolve.mjs', 'pr:resolve', 'scripts/kit/pr-resolve.mjs', './scripts/kit/pr-resolve.mjs'],
};

// The stop hook of a subagent is started only by Claude Code (spec reviewer-verdict/AC-11): a command that names both the
// file and the event, unless every part starts nothing.
const STOP_HOOK_FILE = {
  script: /(?:werkstraat|workflow)\.mjs/,
  file: /(?:werkstraat|workflow)\.mjs/,
  targets: ['werkstraat.mjs', 'workflow.mjs'].flatMap((file) =>
    [file, `rails/hooks/${file}`, `./rails/hooks/${file}`, `.claude/hooks/${file}`]),
};
const STOP_HOOK_EVENT = { script: /subagent/, file: /subagent/, targets: [] };
const STOP_HOOK_BY_HAND =
  'The stop hook of a subagent is started only by Claude Code: started by hand it could record a reviewer verdict (spec reviewer-verdict)';

// Only programs that start nothing; `rg --pre`, `less` (LESSOPEN) and a git alias can.
const PR_MERGE_READERS = new Set(['cat', 'head', 'tail', 'grep', 'wc', 'ls', 'diff', 'stat']);
// `ls-files` and `grep` also only read (spec rolhek-lezen/AC-8: `git ls-files -- 'docs/**'`); `git grep -O` is closed for every role (AC-2).
const PR_MERGE_GIT = new Set(['log', 'show', 'diff', 'blame', 'ls-files', 'grep']);

/**
 * A segment that only reads, for every role (spec rolhek-lezen/AC-17): a read program, `sed` in the form from AC-11, or
 * `git log|show|diff|blame|ls-files|grep` and `git worktree|branch|tag|ls-tree|cat-file|rev-parse` in the form from AC-13
 * and AC-14 (the same check as for the reviewer), without `-c`, path wrapper, variable or closed launcher before the command. The
 * path does not count here.
 * @param {Command} segment
 */
function readsOnly(segment) {
  const { assignments, argv, pathWrappers, closed } = splitCommand(segment.words);
  const [word = '', ...args] = argv;
  if (assignments.length + pathWrappers.length + closed.length > 0) return false;
  const program = programName(word);
  // A reader counts only as a bare word or under /usr/bin/ or /bin/; `./sed` or `./git` is another program (AC-17).
  if (![program, `/usr/bin/${program}`, `/bin/${program}`].includes(word)) return false;
  if (program === 'sed') return readerPaths('sed', asWords(args, segment)) !== null;
  if (program !== 'git') return PR_MERGE_READERS.has(program);
  const { subcommand, rest, config } = gitSubcommand(args);
  if (config.length > 0) return false;
  return PR_MERGE_GIT.has(subcommand) || (GIT_FORMS.has(subcommand) && gitReadForm(subcommand, asWords(rest, segment)));
}

// AC-17: git subcommands that get the name of a kit script only as a path, pattern or message text.
const GIT_TEXT = new Set(['add', 'commit', 'rm', 'mv', 'restore', 'switch', 'branch', 'tag']);

/**
 * An output redirect (every target in `Command.redirects` except exactly `/dev/null`) or an option that writes a file
 * (`--output`, also as abbreviation, like `gitWriteOptions`); a copy of a descriptor (`2>&1`) does not count (AC-17).
 * @param {Command} segment
 */
function outputRedirect({ words, redirects }) {
  return redirects.some((target) => target !== '/dev/null') || words.some((word) => abbreviates(word, '--output', 3));
}

/**
 * The segment starts nothing (AC-17): no output redirect, and a reader from `readsOnly` or `git add|commit|rm|mv|restore|
 * switch|branch|tag` without `-c`, path wrapper or variable before the command.
 * @param {Command} segment
 */
function startNothing(segment) {
  if (outputRedirect(segment)) return false;
  if (readsOnly(segment)) return true;
  const { assignments, argv, pathWrappers, closed } = splitCommand(segment.words);
  const [word = '', ...args] = argv;
  if (assignments.length + pathWrappers.length + closed.length > 0 || word !== 'git') return false;
  const { subcommand, config } = gitSubcommand(args);
  return config.length === 0 && GIT_TEXT.has(subcommand);
}

// AC-17: with a substitution or a heredoc (`<<`) every mention of the name counts (the rule from before AC-17). `eval`,
// `source` and every other program outside `startNothing` fall under the rule for the whole command.
const KIT_UNCERTAIN = /\$\(|`|<\(|>\(|<</;

// A group or compound: the operator after `)`, `}` or `done` (`|`, `&`, a redirect) does not hang on a segment, so then
// every mention of the name counts, as before AC-17.
const COMPOUND_BEGIN = new Set(['{', '}', 'do', 'done', 'fi', 'esac', 'then', 'else']);

/** Does the command have a group (`(`, `)`) or a compound (`{ …; }`, `for`/`if`/`case`)? @param {string} command @param {readonly Command[]} segments */
function hasGroup(command, segments) {
  if (tokensBoth(command).some(({ kind, value }) => kind === 'op' && (value === '(' || value === ')'))) return true;
  return segments.some(({ words }) => COMPOUND_BEGIN.has(words[0] ?? ''));
}

/**
 * A glob word (`pr-mer*.mjs`, `scripts/kit/pr-*`) that can hit one of the `targets` (the script or its script word).
 * @param {string} word @param {readonly string[]} targets
 */
function globTouches(word, targets) {
  // A glob with `/` at the end (`.claude/worktrees/*/`) expands only to directories: never the script or its script word.
  if (!/[*?[]/.test(word) || word.endsWith('/')) return false;
  try {
    return targets.some((target) => path.matchesGlob(target, word) || path.matchesGlob(path.basename(target), path.basename(word)));
  } catch {
    // `path.matchesGlob` throws on some patterns (`\ [[:alpha:]]h`); no internal error, but closed.
    return true;
  }
}

/**
 * Does the command start the script in another way than the exact form (spec rolhek-lezen/AC-17)? AC-17 checks the
 * whole command: a mention of the name (script word, file name or a glob that hits one, also in a redirect target)
 * does not count only when every segment is `startNothing`, there is no group or compound, there is no substitution or
 * heredoc in it and no segment with the name has an expanded word. So no other segment can set shell state (`exec >f`,
 * `hash -p`, `PATH=…`, `alias`) that changes a reader. A segment without a program, with only assignments, is no
 * `startNothing`.
 * @param {string} command @param {{ script: RegExp, file: RegExp, targets: string[] }} script
 */
function startKitScript(command, script) {
  const text = command.replace(/[\\'"]/g, '');
  const segments = parseCommands(command);
  const touches = (/** @type {string} */ word) => script.script.test(word) || script.file.test(word) || globTouches(word, script.targets);
  const names = (/** @type {Command} */ { words, redirects, inputs = [] }) => [...words, ...redirects, ...inputs].some(touches);
  if (!script.script.test(text) && !script.file.test(text) && !segments.some(names)) return false;
  if (KIT_UNCERTAIN.test(command) || hasGroup(command, segments)) return true;
  return !segments.every(startNothing) || segments.some((segment) => names(segment) && (segment.expanded ?? []).length > 0);
}

/**
 * `pnpm pr:merge <nr>` (ADR 0069 point 4, spec agent-samenvoegen AC-9), `pnpm pr:reply` (spec github-route) and the other
 * kit scripts: only the main session, only exactly that form, and without a prompt only when `MERGE_FILES` from the anchor
 * match (for some also the mode); otherwise a refusal with the reason. A replaced script is refused for every role.
 * @param {{ command: string, role: string }} bash @param {Ctx} ctx @param {Decision} decision
 */
function decidePrMerge({ command, role }, ctx, decision) {
  if (startKitScript(command, REPLACED_RESOLVE)) refuse(decision, 'kit-script', RESOLVE_REPLACED);
  if (startKitScript(command, STOP_HOOK_FILE) && startKitScript(command, STOP_HOOK_EVENT))
    refuse(decision, 'kit-script', STOP_HOOK_BY_HAND);
  for (const script of KIT_SCRIPTS) decideKitScript({ command, role }, { ctx, script }, decision);
}

// The scripts that check themselves that `origin` is the repository the anchor names (spec github-route). `pr:merge`
// does so too, but is decided by its own rule.
const OWN_REPO = new Set(['create', 'reply', 'starter']);

/**
 * @param {{ command: string, role: string }} bash @param {{ ctx: Ctx, script: KitScript }} target @param {Decision} decision
 */
function decideKitScript({ command, role }, { ctx, script }, decision) {
  const text = command.trim().replace(/ +/g, ' ');
  const exact = script.exact.test(text);
  if (!exact && !startKitScript(command, script)) return;
  const route = asFileName(command, script) ? `. ${KIT_ROUTE}` : '';
  if (role !== 'hoofdsessie') refuse(decision, 'kit-script', `${script.subagent}${route}${script.card}`);
  else if (!exact) refuse(decision, 'kit-script', `${script.form}${route}${script.card}`);
  else if (decision.deny.length + decision.ask.length > 0) return;
  else if (ctx.cwd === ctx.root && (script.trusted === 'kit' ? kitIsTrusted(ctx) : mergeIsTrusted(ctx))) {
    // Without an authority the script itself stops: it reads the repository the same way.
    if (!OWN_REPO.has(script.name) || !ctx.authority || isPinned(ctx.authority)) decision.allow = true;
    else refuse(decision, 'kit-script', `${script.word}: origin is not the repository that .claude/gates.json on main names${script.card}`);
  } else refuse(decision, 'kit-script', anchorReason(ctx, script, text.split(' ').slice(2)));
}

/**
 * Why the exact form is not released: the anchor lags behind (that hint goes first), the committed branch changes a
 * checked file (branch fallback, spec github-route), or else the rule itself.
 * @param {Ctx} ctx @param {KitScript} script @param {string[]} args
 */
function anchorReason(ctx, script, args) {
  const atRoot = ctx.cwd === ctx.root;
  if (atRoot && anchorRunsBehind(ctx, script.trusted)) return `${script.base}. ${ANCHOR_BEHIND}${script.card}`;
  const file = atRoot ? ctx.kitFallback?.() : undefined;
  const wayOut = file === undefined ? null : script.wayOut({ ctx, args });
  if (wayOut === null) return `${script.base}${script.card}`;
  return `${script.word} is refused here: ${String(file)} differs from the anchor and no unchanged copy can run. ${wayOut} ${CARD}`;
}

// Spec rolhek-weigerroute (Ontwerp punt 3): only the text grows, the rule of rolhek-lezen/AC-17 stays.
const KIT_ROUTE = 'If the command names the file name as a path (a test, lint or formatting), that counts as starting it (spec ' +
  'rolhek-lezen/AC-17). Route: test or lint the directory (pnpm exec vitest run test/scripts, pnpm exec eslint scripts/kit), or ' +
  'read with the Read, Grep or Glob tool (spec rolhek-weigerroute/AC-3)';
const TEST_LINT_PROGRAMS = new Set(['vitest', 'eslint', 'prettier', 'tsc']);

/**
 * Does the command name the script only as a file name (also through a glob) and not as script word, with a test, lint
 * or format tool as program (bare or after `pnpm exec`)? Then the refusal gets the directory route (spec
 * rolhek-weigerroute/AC-3).
 * @param {string} command @param {KitScript} script
 */
function asFileName(command, script) {
  if (script.script.test(command.replace(/[\\'"]/g, ''))) return false;
  const files = script.targets.filter((target) => !script.script.test(target));
  const touches = (/** @type {string} */ word) => script.file.test(word) || globTouches(word, files);
  const segments = parseCommands(command);
  const names = segments.some(({ words, redirects, inputs = [] }) => [...words, ...redirects, ...inputs].some(touches));
  return names && segments.some(({ words }) => {
    const [first = '', second = '', third = ''] = words;
    return TEST_LINT_PROGRAMS.has(first === 'pnpm' && second === 'exec' ? third : first);
  });
}

// Lesson #888: only an explanation with the refusal, no exception.
const ANCHOR_BEHIND = 'Only the anchor differs here: the anchor is behind origin/main, because after the ' +
  'session start main got a merge that changes scripts or rails. A new session, /clear or /compact resets the anchor; ' +
  'otherwise the owner does it themselves';

/**
 * Only `true` counts.
 * @param {{ anchorStale?: boolean | ((mode: 'merge' | 'kit') => boolean) }} ctx @param {'merge' | 'kit'} mode
 */
function anchorRunsBehind(ctx, mode) {
  const value = typeof ctx.anchorStale === 'function' ? ctx.anchorStale(mode) : ctx.anchorStale;
  return value === true;
}

/** @param {{ mergeTrusted?: boolean | (() => boolean) }} ctx */
function mergeIsTrusted(ctx) {
  const value = typeof ctx.mergeTrusted === 'function' ? ctx.mergeTrusted() : ctx.mergeTrusted;
  return value === true;
}

/** Only `true` counts (fail-closed), like `mergeIsTrusted` (ADR 0102). @param {{ kitTrusted?: boolean | (() => boolean) }} ctx */
function kitIsTrusted(ctx) {
  const value = typeof ctx.kitTrusted === 'function' ? ctx.kitTrusted() : ctx.kitTrusted;
  return value === true;
}

/**
 * Main session without agent_type; an unknown subagent gets the strictest role, the reviewer (R-ROLE-02): read only.
 * Write work goes through a named role from .claude/agents.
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
 * A gate the owner may let through: `ask` for the main session, `deny` for a subagent.
 * @param {Decision} decision
 * @param {{ role: string, id: import('./refusal-rules.mjs').RuleId }} who `id`: the rule id of the deny branch
 * @param {string} reason
 */
function gate(decision, { role, id }, reason) {
  if (role === 'hoofdsessie') decision.ask.push(reason);
  else refuse(decision, id, reason);
}

/** For the main session only (ADR 0125), so not in mcpLezen, which applies to every role. */
const PR_FOLLOW_TOOLS = ['mcp__claude-code-remote__subscribe_pr_activity', 'mcp__claude-code-remote__unsubscribe_pr_activity'];
const CHECK_IN_SET = 'mcp__claude-code-remote__send_later';
const CHECK_IN_CANCEL = 'mcp__claude-code-remote__delete_trigger';
const CHECK_IN_CANCEL_REASON =
  'Cancelling a scheduled task: pass own_check_in: true for a check-in this session set itself, or ' +
  'own_check_in: false for any other task; the owner then gets the question';

/**
 * Settled before the role rules: a GitHub tool without a place on the route is refused (spec github-route AC-16, AC-17),
 * also when it is in mcpLezen, and a tool in mcpLezen passes. The file writing tools keep their own refusal.
 * @param {{ tool: string, input: unknown, role: string }} call @param {Ctx} ctx @param {Decision} decision
 */
function settledByList(call, ctx, decision) {
  const reason = MCP_WRITE.test(call.tool) ? null : githubMcpRefusal(call, ctx);
  if (reason === null) return ctx.config.mcpLezen.includes(call.tool);
  refuse(decision, 'mcp-not-read-only', reason);
  return true;
}

/**
 * MCP tools (WS-06): only exact names from mcpLezen may pass; otherwise the main session asks the owner and a subagent
 * (also an unknown one) is refused, because a connector can write outside the repo (framework §10). Exceptions for the
 * main session (ADR 0125): an allow for PR_FOLLOW_TOOLS, for setting a check-in and for cancelling with `own_check_in: true`
 * (the server checks that it is its own); without that field a refusal that names it. The string "true", which a session
 * with an older tool schema sends, is replaced by the boolean.
 * @param {{ tool: string, input: unknown, role: string }} call
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function decideMcp({ tool, input, role }, ctx, decision) {
  if (settledByList({ tool, input, role }, ctx, decision)) return;
  if (role === 'hoofdsessie') {
    const cancels = tool === CHECK_IN_CANCEL;
    const own = typeof input === 'object' && input !== null && 'own_check_in' in input ? input.own_check_in : undefined;
    if (PR_FOLLOW_TOOLS.includes(tool) || tool === CHECK_IN_SET || (cancels && (own === true || own === 'true'))) {
      decision.allow = true;
      if (cancels && own === 'true') decision.updatedInput = { ...Object(input), own_check_in: true };
      return;
    }
    if (cancels && own === undefined) {
      refuse(decision, 'mcp-not-read-only', CHECK_IN_CANCEL_REASON);
      return;
    }
  }
  gate(decision, { role, id: 'mcp-not-read-only' }, `${tool} is not in mcpLezen (.claude/gates.json): MCP only read-only (AGENTS.md)`);
}

// ---------- files ----------

/**
 * @param {{ tool: string, input: unknown, role: string }} call
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function decideEdit({ tool, input, role }, ctx, decision) {
  const file = field(input, 'file_path') || field(input, 'notebook_path');
  if (inGitMap(file)) {
    refuse(decision, 'git-dir-write', gitMapMessage(file));
    return;
  }
  ctx = scopedContext(ctx, file);
  const rel = relative(ctx, file);
  if (rel === null) return;
  const before = ctx.read(rel);
  const after = tool === 'NotebookEdit' ? null : simulate(tool, input, before);
  decideFile({ rel, change: { kind: 'write', after }, role }, ctx, decision);
}

/** A removed parent component can point to another physical file through a symlink.
 * @param {Ctx} ctx @param {string} file */
function scopedContext(ctx, file) {
  const parent = /(?:^|[\\/])\.\.(?:[\\/]|$)/;
  return parent.test(file) || parent.test(ctx.cwd) ? { ...ctx, authority: null } : ctx;
}

/**
 * The content after Edit/MultiEdit/Write; null when it cannot be determined.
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
 * Path relative to the repo (posix), or null when it is outside it.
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
    refuse(decision, 'generated-file', `${rel} is generated: run the script that makes it (pnpm db:generate, the router plugin)`);
    return;
  }
  const committed = matches(config.migraties) ? ctx.committed(rel) : false;
  if (committed !== false) {
    const hint = committed === 'zonder-origin' ? ' (origin/main and the anchor unreadable, so every existing migration counts as committed: run git fetch origin)' : '';
    refuse(decision, 'committed-migration', `${rel} is a committed migration: never change it, make a new one (AGENTS.md)${hint}`);
    return;
  }
  // A4 and the transition compare with main (the trusted base); only without authority is the worktree the fallback.
  // Only an ADR or spec needs a base: another path (also a secret) is not read.
  const docPath = documentKind(rel) !== null || inSpecMap(rel);
  const base = !docPath ? null : ctx.authority == null ? ctx.read(rel) : ctx.authority.trusted(rel);
  const transition = change.after === null || documentKind(rel) === null ? null : decideTransition(rel, base, change.after);
  const decidingRole = ['hoofdsessie', 'architect'].includes(role);
  // A4 (ADR 0046 point 2): only the architect and the main session rewrite an accepted ADR or delete an ADR with an
  // owner status. No check tests the revision rule and (in an app) the decision PR: the owner's approval on the PR is the
  // decision (ADR 0046 point 2, R-CI-05).
  // An archived ADR changes and disappears for no role, also not in a decision PR (framework §10).
  const a4Permitted = decidingRole && !isArchive(rel) &&
    (isRewrite(rel, base, change.after) || adrWithOwnerStatusGone(rel, base, change));
  const archiveGone = isArchive(rel) && change.kind === 'delete';
  if (!a4Permitted && (['a4', 'herzien'].includes(transition?.result ?? '') || archiveGone || adrWithOwnerStatusGone(rel, base, change))) {
    refuse(decision, 'adr-revision', `${rel}: ${A4_MESSAGE}`);
    return;
  }
  // ADR 0104: built follows from the AC coverage on main; a "gebouwd" line that is not literally in the base is refused
  // by the role gate for every role, before every decision and before "status uit main" (gebouwd-zonder-nummer/AC-20).
  if (newBuiltLine(rel, change, base)) {
    refuse(decision, 'built-status', `${rel}: no one writes status built any more; built follows from the AC coverage on main (ADR 0104)`);
    return;
  }
  // ADR 0046 point 6: the architect and the main session write the owner status in the proposal; the owner's merge decides.
  const ownerStatus = decidingRole && (a4Permitted || ['besluit', 'vrij'].includes(transition?.result ?? ''));
  if (!ownerStatus && statusWithoutDecision({ rel, change, role, transition, base }, ctx, decision)) return;
  if (role === 'developer' && developerSpec(rel, change, base)) {
    refuse(decision, 'developer-spec', `${rel}: the developer writes no spec; the architect does that (R-WORK-07, ADR 0068 point 4)`);
    return;
  }
  // Lesson #887: existing is what is on the tip of origin/main or the anchor; a new test file on the branch is not.
  // 'zonder-origin' (both unreadable) and a ctx without `existing` count as existing: fails closed.
  if (matches(config.testpaden) && ctx.read(rel) !== null && (ctx.existing?.(rel) ?? true) !== false) {
    existingTest({ rel, change, role }, ctx, decision);
  }
  decideByRole({ rel, change, role }, ctx, decision);
}

/**
 * A status line that starts with `status: gebouwd` and is not literally so in the base, also in a new file (ADR 0104).
 * @param {string} rel @param {Change} change @param {string | null} base
 */
function newBuiltLine(rel, change, base) {
  if (!inSpecMap(rel) || change.after === null) return false;
  const line = builtLine(change.after);
  return line !== null && line !== builtLine(base ?? '');
}

/** The spec directory of the app or of the template (ADR 0089 point 1): both get the same treatment. @param {string} rel */
function inSpecMap(rel) {
  return rel.startsWith('docs/specs/') || rel.startsWith('docs/template/specs/');
}

/**
 * ADR 0068 point 4: the developer creates, changes, deletes or renames no spec; only restoring the text of the base is
 * allowed. A status back to `voorstel` stays with the architect and the main session (R-WORK-08).
 * @param {string} rel @param {Change} change @param {string | null} base @returns {boolean} true when it is refused
 */
function developerSpec(rel, change, base) {
  if (!inSpecMap(rel)) return false;
  return change.after === null || change.after !== base;
}

/**
 * An ADR that is in the base with an owner status (not `voorgesteld`) is deleted.
 * @param {string} rel @param {string | null} base @param {Change} change
 */
function adrWithOwnerStatusGone(rel, base, change) {
  if (change.kind !== 'delete' || documentKind(rel) !== 'adr' || base === null) return false;
  const status = documentInfo(rel, base)?.status;
  return status !== undefined && status !== 'voorgesteld';
}

/**
 * For a role that writes no owner status: only what main already has, and `goedgekeurd` never itself (ADR 0046 point 6,
 * ADR 0063). A spec transition that `decideTransition` refuses is allowed for no role; the message names the transition
 * (spec rolhek-lezen/AC-19).
 * @param {{ rel: string, change: Change, role: string, transition: { result: string } | null, base: string | null }} target
 * @param {Ctx} ctx @param {Decision} decision
 * @returns {boolean} true when the decision is settled
 */
function statusWithoutDecision({ rel, change, role, transition, base }, ctx, decision) {
  if (recordedStatus({ rel, change, role }, ctx, decision)) return true;
  const nextDocument = documentInfo(rel, change.after ?? '');
  const refused = transition?.result === 'geweigerd' ? refusedSpecTransition(rel, base, nextDocument) : null;
  if (refused !== null) {
    refuse(decision, 'spec-status', refused);
    return true;
  }
  if (ctx.authority != null && nextDocument !== null && !['voorstel', 'voorgesteld'].includes(nextDocument.status) &&
    !canRecordStatus({ file: rel, text: change.after ?? '' }, ctx.authority)) {
    refuse(decision, 'spec-status', `${rel}: only the architect and the main session write an owner status or the content of an approved spec (ADR 0046 point 6)`);
    return true;
  }
  if (!['hoofdsessie', 'architect'].includes(role) && approvesSpec(rel, change, ctx)) {
    refuse(decision, 'spec-status', `${rel}: only the architect and the main session write status approved (ADR 0046 point 6)`);
    return true;
  }
  return false;
}

/**
 * The message on a refused spec transition (AC-19), or null for an ADR or an unreadable header.
 * @param {string} rel @param {string | null} base @param {{ status: string } | null} fresh
 */
function refusedSpecTransition(rel, base, fresh) {
  const old = base === null ? null : documentInfo(rel, base);
  if (!inSpecMap(rel) || old === null || fresh === null) return null;
  return `${rel}: the transition from ${old.status} to ${fresh.status} with this content is allowed for no role (ADR 0046 point 6, R-WORK-08)`;
}

/**
 * A status change may only restore the status line to what main already has.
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
    refuse(decision, 'spec-status', `${rel}: this status transition has no valid decision from the trusted base`);
  } else decision.context.push(`Status from main: ${rel}: the same status and content as on main`);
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


// Test files in testpaden; the rest there is a helper file (harness, fixture, setup, e2e/support).
const TEST_FILES = ['**/*.test.*', '**/*.spec.*', 'db/tests/**'];
// Fixtures prove that a check fails and the setup runs before every test: changing them is a gate (WS-02), also for a
// file under them that is named like a test file.
const LOCKED_HELPERS = ['test/rails/fixtures/**', 'test/setup/**'];

// Spec rolhek-herstel/AC-3 (lesson #688): the role gate does not read the test approval in a merged spec; a subagent
// gets the route through the main session, which gets the question to the owner.
const TEST_APPROVAL =
  '; if a merged spec names the approval (Also affects), the main session makes this change: it gets the question to the owner (spec rolhek-herstel/AC-3)';

const WITHOUT_ORIGIN_TEST =
  '; (origin/main and the anchor unreadable, so every test file counts as existing: run git fetch origin) (spec rolhek-leerpunten/AC-10)';

/** @param {string} reason @param {string} role */
function testApproval(reason, role) {
  return role === 'hoofdsessie' ? reason : `${reason}${TEST_APPROVAL}`;
}

/**
 * Existing test or helper file: deleting, skipping or removing cases asks the owner's approval, just like changing a
 * fixture or setup; the role gate reports any other change.
 * @param {{ rel: string, change: Change, role: string }} target
 * @param {Ctx} ctx
 * @param {Decision} decision
 */
function existingTest({ rel, change, role }, ctx, decision) {
  // Spec rolhek-leerpunten/AC-10 (#960): with 'zonder-origin' every test file counts as existing; the text says why.
  const fetch = ctx.existing?.(rel) === 'zonder-origin' ? WITHOUT_ORIGIN_TEST : '';
  const before = ctx.read(rel) ?? '';
  const risk = change.after === null ? null : testChangeRisk(before, change.after, rel);
  const helper = !TEST_FILES.some((glob) => globMatch(glob, rel));
  // Before the classification as test file: a fixture named `*.test.*` also stays locked (WS-02 follow-up).
  if (LOCKED_HELPERS.some((glob) => globMatch(glob, rel))) {
    gate(decision, { role, id: 'existing-test' }, `${rel} is a fixture or setup: change or delete it only with approval of the owner (WS-02)`);
  } else if (change.kind === 'delete') {
    gate(decision, { role, id: 'existing-test' }, testApproval(`${rel} is an existing test: delete it only with approval of the owner (AGENTS.md)${fetch}`, role));
  } else if (risk === 'skip') {
    gate(decision, { role, id: 'existing-test' }, testApproval(`${rel}: skip a test only with approval of the owner (AGENTS.md)`, role));
  } else if (risk === 'removed') {
    gate(decision, { role, id: 'existing-test' }, testApproval(`${rel}: remove test cases only with approval of the owner (AGENTS.md)`, role));
  } else if (helper) {
    decision.context.push(`${rel}: helper file changed: name it with the reason in the PR (AGENTS.md, framework §8).`);
  } else if (role === 'developer') {
    refuse(decision, 'existing-test', `${rel} is an existing test: the developer does not change it; the main session does that when a spec or task changes the behaviour, the tester after approval of the owner when it seems wrong (R-TEST-02, ADR 0068 point 4)${fetch}`);
  } else {
    decision.context.push(`${rel} is an existing test: name the change with the reason in the PR (AGENTS.md, framework §8)${fetch}.`);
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
      refuse(decision, 'role-write-right', `role ${role} may not write ${rel} (schrijfrecht in .claude/gates.json)`);
    return;
  }
  const keys = config.jsonGates[rel];
  if (keys !== undefined) {
    if (jsonKeysChanged(keys, ctx.read(rel), change.after))
      gate(decision, { role, id: 'gate-path' }, `${rel}: ${keys.join(', ')} is a gate; changing it needs approval of the owner`);
    return;
  }
  // Tests (adding is free) and specs (the agent writes them; the check guards goedgekeurd) are no gate for writing.
  const free = config.testpaden.some((glob) => globMatch(glob, rel)) || inSpecMap(rel);
  if (free || !config.gates.some((glob) => globMatch(glob, rel))) return;
  // ADR 0046 point 28: outside voorReview no prompt, but a message; the owner reviews it in the PR.
  const voorReview = config.voorReview ?? config.gates;
  const message = ctx.unknownRole !== true && (!voorReview.some((glob) => globMatch(glob, rel)) || inMaintenance(rel, ctx));
  // Spec template-repo AC-4: exactly equal to `template.repository`; missing counts as unequal.
  const template = config.template?.repository;
  if (message && isCoreUiSource(rel) && template !== undefined && ctx.authority?.repository === template)
    decision.context.push(`${rel}: functional UI (ADR 0056): no prior decision; new behavior starts from a brief in the PR, a new component in the kit from a spec, a limited fix from neither (ADR 0128); the owner reviews it in the PR`);
  else if (message && ctx.onderhoud === true && voorReview.some((glob) => globMatch(glob, rel)))
    decision.context.push(`${rel} is a gate path (framework §10, maintenance mode ADR 0045): name it in the PR (owner review)`);
  else if (message)
    decision.context.push(`${rel} is a gate path (framework §10): name it in the PR (owner review, ADR 0046 point 28)`);
  else gate(decision, { role, id: 'gate-path' }, `${rel} is a gate path (framework §10): changing it needs approval of the owner`);
}

/**
 * In maintenance (ADR 0045 point 9) a voorReview path is a message, except `altijdVragen`; when that list is missing, no message.
 * @param {string} rel @param {Ctx} ctx
 */
function inMaintenance(rel, ctx) {
  const always = ctx.config.altijdVragen;
  return ctx.onderhoud === true && always !== undefined && !always.some((glob) => globMatch(glob, rel));
}

/**
 * Whether one of the guarded keys changes; unreadable or unknown counts as a change.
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

export { globMatch } from './path-table.mjs';

// ---------- Bash ----------

/**
 * Remote URL, refs and objects are the trust base of the anchor and maintenance mode (ADR 0045): never write in a
 * `.git` directory, with Edit/Write or with Bash. @param {string} file
 */
function inGitMap(file) {
  return /(?:^|[\\/])\.git(?:[\\/]|$)/i.test(file);
}

/** @param {string} file */
function gitMapMessage(file) {
  return `${file}: writing in .git is forbidden for every role (ADR 0045)`;
}


/**
 * The texts in `command` that are commands themselves, at every level and each once: of `substitutions` and of the exact
 * reader. Below a text that is nested too deep there are none: that text is refused.
 * @param {string} command
 * @returns {Map<string, boolean>} with whether the exact reader ends the text there too, up to `command`
 */
function innerCommands(command) {
  /** @type {Map<string, boolean>} */
  const found = new Map();
  /** @type {[string, boolean][]} */
  const queue = [[command, true]];
  for (const [text, exact] of queue) {
    const { inner, unsure } = readExactly(text);
    if (unsure === DEEP) continue;
    for (const next of new Set([...substitutions(text), ...inner])) {
      const both = exact && inner.includes(next);
      if (found.has(next) && (!both || found.get(next) === true)) continue;
      found.set(next, both);
      queue.push([next, both]);
    }
  }
  return found;
}

/**
 * The refusal of a text whose end the role gate does not see for sure (spec gate-launchers/AC-28 and AC-30): one reason at most.
 * @param {string} command
 * @param {boolean} exact see `decideBash`
 * @returns {string[]}
 */
function hiddenText(command, exact) {
  const hiddenBy = hiddenLines(command);
  if (hiddenBy !== null)
    return [`${hiddenBy}: the role gate does not see where the text ends, so not what runs; ` +
      "forbidden, for every role. Route: put quotes around the delimiter (<<'EOF'), or write the operator on one line"];
  const { unsure } = readExactly(command);
  // A text nested too deep is refused also when only the older reader cuts it out: nothing below it is judged.
  if (unsure === null || (!exact && unsure !== DEEP)) return [];
  return [`${unsure}: the role gate cannot follow this text as bash does, so it does not see what runs; ` +
    'forbidden, for every role. Route: write the text to a file and pass that, or split the command'];
}

const FILLED_TEXT = 'text for a shell: running text with expansion is forbidden, for every role. ' +
  'Route: write the text to a file and run that file';

/**
 * A command in the queue of `decideCommand`: the command, a substitution in it or a text it hands to a shell. `dirs`:
 * the directories it starts in; `stdin`: the here-texts around it; `handed`: it is, or stands in, a text for a shell.
 * @typedef {{ command: string, uncertain: boolean, exact: boolean, cwd: string, dirs: readonly (string | null)[],
 *   stdin: readonly HereText[], tmpdirFree: boolean, handed: boolean }} Queued
 * @typedef {{ items: Queued[], seen: Set<string>, texts: number }} Queue
 */
/**
 * Where a segment stands, and a text that it hands over with where that one starts.
 * @typedef {{ cwd: string, dirs: readonly (string | null)[], stdin: readonly HereText[] }} Place
 * @typedef {Place & { text: string, sure: boolean, sameShell: boolean }} Handed
 */

/**
 * The content of `$(…)` and backticks is itself a command, and so is a text for a shell; nested ones too. All of them
 * fall under the same rules.
 * @param {{ command: string, role: string, facts: ReadFacts }} call see `decideBash`
 * @param {Ctx} ctx
 * @param {Decision} decision
 * @returns {string[]} every command that is judged
 */
function decideCommand({ command, role, facts }, ctx, decision) {
  const tmpdirFree = tmpdirLiteral(command);
  const first = { command, uncertain: false, exact: true, cwd: ctx.cwd, dirs: [ctx.cwd], stdin: [], tmpdirFree, handed: false };
  /** @type {Queue} */
  const queue = { items: [first], seen: new Set(), texts: 0 };
  // The array grows while it is walked: what an item hands over is judged after it.
  for (const item of queue.items) {
    // Past the bound the command is refused, so no text is read any more; `MAX_TEXTS` also bounds the depth, because every
    // level takes at least one.
    if (item.handed && queue.texts > MAX_TEXTS) continue;
    const texts = judgeQueued(item, { role, facts, ctx }, decision);
    // A substitution has its nested substitutions in `innerCommands` of the text around it already.
    if (!item.uncertain) queueSubstitutions(queue, item);
    for (const text of texts) queueText(queue, { item, text }, decision);
  }
  return queue.items.map((item) => item.command);
}

/**
 * A text for a shell gets reasons of its own; one that stands there already is not added again.
 * @param {Queued} item @param {{ role: string, facts: ReadFacts, ctx: Ctx }} where @param {Decision} decision
 */
function judgeQueued(item, { role, facts, ctx }, decision) {
  /** @type {Decision} */
  const own = item.handed ? { deny: [], ask: [], context: [] } : decision;
  const texts = decideBash({ ...item, role, facts }, { ...ctx, cwd: item.cwd }, own);
  if (item.handed) mergeRefusals(own, decision, { againstTarget: true });
  return texts;
}

/** Whether this is new to the queue; the same command elsewhere or with other input is another one. @param {Queue} queue @param {Queued} item */
function firstTime({ seen }, { command, uncertain, exact, cwd, dirs, stdin, tmpdirFree }) {
  const key = JSON.stringify([command, uncertain, exact, cwd, dirs, stdin, tmpdirFree]);
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

/** @param {Queue} queue @param {Queued} item */
function queueSubstitutions(queue, item) {
  for (const [command, exact] of innerCommands(item.command)) {
    const next = { ...item, command, exact, uncertain: true };
    if (firstTime(queue, next)) queue.items.push(next);
  }
}

/**
 * A text counts as typed, so its quotes are read as such. One that the shell around it still fills in is not judged but
 * refused.
 * @param {Queue} queue @param {{ item: Queued, text: Handed }} handed @param {Decision} decision
 */
function queueText(queue, { item, text: { text, sure, cwd, dirs, stdin } }, decision) {
  if (!sure) {
    if (!decision.deny.includes(FILLED_TEXT)) refuse(decision, 'indirect-command', FILLED_TEXT);
    return;
  }
  if (queue.texts > MAX_TEXTS) return;
  // `$TMPDIR` is literal in a text only when it is in the whole command and nothing in the text sets it.
  const tmpdirFree = item.tmpdirFree && (!text.includes('TMPDIR') || tmpdirLiteral(text));
  const next = { command: text, uncertain: false, exact: true, cwd, dirs, stdin, tmpdirFree, handed: true };
  if (!firstTime(queue, next)) return;
  queue.texts += 1;
  if (queue.texts <= MAX_TEXTS) queue.items.push(next);
  else
    refuse(decision, 'hidden-command', `more than ${MAX_TEXTS} texts for a shell in one command: the role gate does not judge them all; ` +
      'forbidden, for every role. Route: split the command');
}

/**
 * The texts of a segment with the directories they can start in, joined with the one a launcher gives.
 * @param {Command} parsed @param {Place} from
 * @returns {Handed[]}
 */
function handOver(parsed, { cwd, dirs, stdin }) {
  const read = hereRead(parsed, stdin);
  return handedTexts(parsed, stdin).map(({ text, chdir, sure, sameShell }) => ({
    text,
    sure,
    sameShell,
    stdin: read,
    cwd: chdir === null ? cwd : path.resolve(cwd, chdir),
    dirs: dirs.map((dir) => (dir === null || chdir === null ? dir : path.resolve(dir, chdir))),
  }));
}

/**
 * A `cd` in a text that runs in this shell stays: what follows can then also be in a directory that is not known.
 * @param {readonly Handed[]} texts @param {MapStand} stand
 */
function afterText(texts, stand) {
  const cd = texts.some(({ text, sameShell }) => sameShell && /\b(?:cd|pushd)\b/.test(text.replace(/\\\n|[\\'"]/g, '')));
  if (!cd) return;
  stand.now = uniqueDirs([...stand.now, null]);
  stand.all = uniqueDirs([...stand.all, null]);
}

/**
 * @param {Omit<Queued, 'cwd' | 'handed'> & { role: string, facts: ReadFacts }} call `tmpdirFree`: of the outer
 *   command (`tmpdirLiteral`), so that a substitution does not miss an assignment outside it. `uncertain`: a
 *   substitution; its boundaries are not read for sure, so no neutralization of quoted characters (`parseCommands`,
 *   R2-B1). `exact` false: a substitution whose end the exact reader puts elsewhere; that reader has judged the text around
 *   it, so it does not refuse this piece, except for its nesting. `feiten`: of the outer command (`readFacts`), so that `ctx.followed` and `ctx.worktrees` run at most once.
 * @param {Ctx} ctx
 * @param {Decision} decision
 * @returns {Handed[]} the texts that the command hands to a shell
 */
function decideBash({ command, role, facts, tmpdirFree, uncertain, exact, dirs: from, stdin }, ctx, decision) {
  refuse(decision, 'raw-command', ...rawForbidden(command, { role, uncertain, spot: { cwd: ctx.cwd, root: ctx.root, facts } }));
  refuse(decision, 'hidden-command', ...hiddenText(command, exact));
  refuse(decision, 'stale-branch-start', ...staleBranchStart(command));
  refuse(decision, 'reviewer-operators', ...reviewerOperators(command, role));
  // `cd .git && …` in the same command: the self-loading check (spec rolhek-vooraf AC-3) reads the words after it from that directory.
  const dirs = mapStand(command, from);
  /** @type {Handed[]} */
  const texts = [];
  for (const { parsed, variable } of safetyNetSegments(command, { tmpdirFree, uncertain })) {
    const segment = { parsed, variable, chdir: null, split: splitCommand(parsed.words) };
    const { assignments, argv, pathWrappers, closed } = segment.split;
    judgeCommand(segment, { role, ctx, dirs: dirs.now }, decision);
    const handed = handOver(parsed, { cwd: ctx.cwd, dirs: dirs.now, stdin });
    texts.push(...handed);
    // Before `afterCd`: a launched command starts where its segment starts and moves no directory.
    judgeLaunched({ parsed, variable }, { role, ctx, dirs: dirs.now }, decision);
    afterCd({ parsed, argv }, dirs, ctx.root);
    afterText(handed, dirs);
    ghIssue(argv, role, decision);
    if (role === 'reviewer')
      perMap(dirs.now, (cwd, besluit) => reviewerBash({ assignments, argv, pathWrappers, closed, parsed }, { cwd, root: ctx.root, facts, template: ctx.config.template?.repository }, besluit), decision);
    afterSeparator(parsed.separator ?? '', dirs);
    judgeTargets(segment, { role, ctx }, decision);
  }
  return texts;
}

/**
 * A command to judge: a segment, or the command behind a package launcher in it. `chdir`: where its words start.
 * @typedef {{ parsed: Command, variable: string[], chdir: string | null, split: import('./shell.mjs').Split }} Judged
 */

/**
 * The rules on the command word and what it gets.
 * @param {Judged} judged
 * @param {{ role: string, ctx: Ctx, dirs: readonly (string | null)[] }} where
 * @param {Decision} decision
 */
function judgeCommand({ parsed, variable, split }, { role, ctx, dirs }, decision) {
  const { assignments, argv, chdir, locks, unknown } = split;
  safetyNets({ parsed, argv, variable, unknown }, role, decision);
  forbidden({ assignments, argv, chdir, expanded: parsed.expanded ?? [] }, { role, ctx }, decision);
  perMap(dirs, (cwd, besluit) => selfLoading({ argv, redirects: parsed.redirects, locks, chdir, role, clean: parsed.clean === true }, { ...ctx, cwd: cwd ?? ctx.root, cwdUnknown: cwd === null }, besluit), decision);
}

/**
 * The rules on what the command writes or deletes.
 * @param {Judged} judged @param {{ role: string, ctx: Ctx }} where @param {Decision} decision
 */
function judgeTargets({ parsed, chdir, split }, { role, ctx }, decision) {
  const { argv, locks } = split;
  const targets = writeTargets(parsed, chdir);
  for (const target of targets.writes) bashTarget({ file: target, kind: 'write', role }, ctx, decision);
  for (const target of targets.deletes) bashTarget({ file: target, kind: 'delete', role }, ctx, decision);
  const opened = [...parsed.redirects, ...locks];
  const ownTargets = targets.indexOnly === true ? opened : targets.writes;
  refuse(decision, 'archive-immutable', ...archiveViaBash(argv, { writes: ownTargets, redirects: opened.length }, ctx));
  for (const target of targets.trees ?? []) treeTarget({ file: target, kind: 'write', role }, ctx, decision);
  for (const target of targets.deletes) treeTarget({ file: target, kind: 'delete', role }, ctx, decision);
}

/**
 * The commands behind the package launchers of a segment get the same rules, without its redirects (spec
 * guard-package-launchers). A reason that stands there already is not added again. Above the bound it refuses: every
 * launched command is judged over all its words, and the bound keeps the hook within its time limit.
 * @param {{ parsed: Command, variable: string[] }} segment
 * @param {{ role: string, ctx: Ctx, dirs: readonly (string | null)[] }} where
 * @param {Decision} decision
 */
function judgeLaunched({ parsed, variable }, where, decision) {
  const starts = launchedCommands(parsed.words);
  if (starts.length > MAX_LAUNCHED)
    refuse(decision, 'hidden-command', `more than ${MAX_LAUNCHED} commands behind package launchers in one segment: the role gate ` +
      'does not judge them all; forbidden, for every role. Route: split the command');
  for (const { words, chdir } of starts.slice(0, MAX_LAUNCHED)) {
    const at = parsed.words.length - words.length;
    const tail = { ...parsed, words, patterns: (parsed.patterns ?? parsed.words).slice(at), redirects: [], inputs: [], copies: [] };
    const judged = { parsed: tail, variable, chdir, split: splitCommand(words, chdir) };
    /** @type {Decision} */
    const found = { deny: [], ask: [], context: [] };
    judgeCommand(judged, where, found);
    ghIssue(judged.split.argv, where.role, found);
    judgeTargets(judged, where, found);
    mergeRefusals(found, decision, { againstTarget: true });
  }
}

// Spec rolhek-weigerroute (Ontwerp punt 1): the route on the refusal of a bare glob; the rule stays (rolhek-vooraf AC-2).
const GLOB_ROUTE = "Route: put a pattern that is text between single quotes ('dir/*'), narrow it with an extension " +
  "(dir/*.ts), or use the Glob or Grep tool; without those tools: git ls-files '<glob>'";

/**
 * The up-front safety nets, per segment (spec rolhek-vooraf AC-2): a command word that is not literal, a word that can
 * point to gh, a variable word next to a gh subcommand or with a program outside `EXPANSION_SAFE`, `env -S` and an
 * unknown launcher option.
 * `variable`: the expanded words that count for these safety nets (`safetyNetSegments`).
 * @param {{ parsed: Command, argv: readonly string[], variable: readonly string[],
 *   unknown: import('./shell.mjs').Split['unknown'] }} segment
 * @param {string} role
 * @param {Decision} decision
 */
function safetyNets({ parsed, argv, variable, unknown }, role, decision) {
  const patterns = parsed.patterns ?? parsed.words;
  // `$G pr merge`, `${x}h …`, `$(echo gh) …`: which program runs is only known at run time.
  const hidden = hiddenCommandWord(parsed.words, patterns);
  // Also per piece between spaces: a word whose quotes the reader does not know for sure (`$'\''`, review B1) can be
  // several words in bash (`$'\'' g*` is `'` and `g*`).
  const ghGlob = parsed.words.find((word, index) => {
    const pattern = patterns[index] ?? word;
    return [pattern, ...pattern.split(/\s+/)].some((piece) => globForGh(piece, parsed.clean) || SHELL_EXPANSION.test(piece));
  });
  // `${G}h pr merge` behind an unknown wrapper: a variable word after the command word with a gh subcommand, in the
  // same segment.
  const expandedArg = argv.slice(1).some((word) => variable.includes(word));
  if (expandedArg && GH_SUBCOMMAND.test(parsed.words.join(' ')))
    refuse(decision, 'gh-variable-word', 'a variable word next to a gh subcommand (pr, api, run …) is forbidden, for every role');
  // Allowlist: with an expanded argument only a program that itself starts no command or network call is allowed.
  if (expandedArg && !EXPANSION_SAFE.has(programName(argv[0] ?? ''))) {
    const message = `\`${argv[0] ?? ''}\` with an expanded argument ($, backtick): the role gate does not see what runs`;
    if (role === 'hoofdsessie') decision.ask.push(message);
    else refuse(decision, 'expanded-argument', `subagent: ${message}`);
  }
  if (ghGlob !== undefined) refuse(decision, 'gh-glob', `\`${ghGlob}\` can point to gh (glob, brace expansion or POSIX class); forbidden, for every role. ${GLOB_ROUTE}`);
  if (hidden !== null)
    refuse(decision, 'hidden-command', `a command word that is not literal (\`${hidden}\`) is forbidden, for every role`);
  const splits = envSplitsString(parsed.words);
  if (splits)
    refuse(decision, 'hidden-command', 'env -S/--split-string turns text into a new command that the role gate does not see; forbidden, for every role');
  // `env -S` is outside the table too; its own refusal says enough.
  if (unknown !== null && !(splits && unknown.launcher === 'env'))
    refuse(decision, 'hidden-command', `\`${unknown.option}\` of \`${unknown.launcher}\` is not known to the role gate, so it does not see what runs; ` +
      'forbidden, for every role. Route: run the command without the launcher, or write the option in full');
}

/**
 * The segments of a command, with per segment the expanded words that count for the safety nets (spec rolhek-vooraf
 * AC-2). Not counted: a word that starts with `$TMPDIR/` when `tmpdirFree` (d), and in the body of a safe `for` loop (e)
 * a word that only names the loop variable; there `do` at the front drops out too, so that every check sees the real
 * program. `parsed.expanded` stays complete for the other rules.
 * @param {string} command @param {{ tmpdirFree: boolean, uncertain: boolean }} options `uncertain`: see `decideBash`
 * @returns {{ parsed: Command, variable: string[] }[]}
 */
function safetyNetSegments(command, { tmpdirFree, uncertain }) {
  const segments = parseCommands(command, uncertain);
  const { romp } = safeLoops(segments);
  return segments.map((segment, index) => {
    const loop = romp.get(index);
    const withoutDo = loop !== undefined && segment.words[0] === 'do';
    const parsed = withoutDo
      ? { ...segment, words: segment.words.slice(1), patterns: (segment.patterns ?? segment.words).slice(1) }
      : segment;
    const variable = (segment.expanded ?? []).filter(
      (word) => !(tmpdirFree && tmpdirWord(word)) && !(loop !== undefined && onlyLoopVariable(word, loop)),
    );
    return { parsed, variable };
  });
}

/**
 * `for NAAM in …; do …; done` of which every segment in the body starts a program from `EXPANSION_SAFE` or git with a
 * subcommand from `GIT_LOOP_READ` (spec rolhek-vooraf AC-2 (e)). Strict allowlist (review round 6), otherwise the normal
 * safety net applies:
 * - the loop name is `[a-z_][a-z0-9_]*` (no `PATH`, `D` …);
 * - every head value is, on the raw text, a simple path `LOOP_VALUE`: no whitespace, quote, `$`, `?`, `[` or `{`, and
 *   `*` not at the front, so no word splitting and no value that starts with `-` (`--output=…` for git, `-rf` for rm);
 * - every body word with the loop variable has it only between double quotes, and no word with the loop variable
 *   starts (after removing the quotes) with `-` (`loopWordSafe`), so that `--$d`, `"-$d"`, `""-"$d"` and an unquoted
 *   `$d` stay closed;
 * - no body segment sets a variable (assignment, `setVariable`: `printf -v`, `read`, `declare` …).
 * `headings`: the index of the `for` segment; `romp`: index → loop variable.
 * @param {readonly Command[]} segments
 */
function safeLoops(segments) {
  /** @type {Set<number>} */
  const headings = new Set();
  /** @type {Map<number, string>} */
  const romp = new Map();
  segments.forEach(({ words, raws = words }, start) => {
    const [word, name = '', inWord] = words;
    if (word !== 'for' || inWord !== 'in' || !/^[a-z_][a-z0-9_]*$/.test(name)) return;
    if (!raws.slice(3).every((value) => LOOP_VALUE.test(value))) return;
    const end = segments.findIndex((segment, index) => index > start && segment.words[0] === 'done');
    const body = segments.slice(start + 1, end);
    if (end === -1 || body[0]?.words[0] !== 'do') return;
    if (!body.every((segment, index) => safeLoopSegment(index === 0 ? withoutFirst(segment) : segment, name))) return;
    headings.add(start);
    for (let index = start + 1; index < end; index += 1) romp.set(index, name);
  });
  return { headings, romp };
}

const LOOP_VALUE = /^[A-Za-z0-9_./][A-Za-z0-9_./*-]*$/;

/** The segment without its first word (`do`). @param {Command} segment @returns {Command} */
function withoutFirst(segment) {
  const { words, raws = words } = segment;
  return { ...segment, words: words.slice(1), raws: raws.slice(1) };
}

/**
 * A body word with the loop variable: the value without quotes (`word`) does not start with `-` (review round 7:
 * `""-"$d"` has no leading `-` raw), and in the raw text (`raw`) every `$naam`/`${name}` is between double quotes. A `\`
 * or single quote counts closed. The value check makes a separate check on "right after a `-`" unnecessary: a `-` in the
 * middle of a word does not make it an option.
 * @param {{ word: string, raw: string }} word @param {string} name
 */
function loopWordSafe({ word, raw }, name) {
  const reference = new RegExp(`^\\$(?:\\{${name}\\}|${name}(?![A-Za-z0-9_]))`);
  if (word.startsWith('-') || /[\\']/.test(raw)) return false;
  let inside = false;
  for (let index = 0; index < raw.length; index += 1) {
    if (raw[index] === '"') inside = !inside;
    else if (!inside && reference.test(raw.slice(index))) return false;
  }
  return true;
}

/**
 * A segment in a loop body: empty, a program from `EXPANSION_SAFE` without path, assignment or wrapper, or git with a
 * subcommand from `GIT_LOOP_READ`, without `-c` and with as global option only `-C <map>` or an option without value
 * from `GIT_LOOP`; every word with the loop variable per `loopWordSafe`, no redirect with `$`, and it sets no variable.
 * @param {Command} segment @param {string} name
 */
function safeLoopSegment({ words, raws = words, redirects }, name) {
  if (words.length === 0) return true;
  const { assignments, argv } = splitCommand(words);
  const [word = '', ...args] = argv;
  if (assignments.length > 0 || setVariable(argv) || argv.length !== words.length) return false;
  if (redirects.some((target) => /[$`]/.test(target))) return false;
  if (!raws.every((raw, index) => !raw.includes('$') || loopWordSafe({ word: words[index] ?? '', raw }, name))) return false;
  if (EXPANSION_SAFE.has(word)) return true;
  if (word !== 'git') return false;
  const { subcommand, rest, config } = gitSubcommand(args);
  const global = args.slice(0, args.length - rest.length - 1);
  const options = global.filter((_, index) => global[index - 1] !== '-C');
  return GIT_LOOP_READ.has(subcommand) && config.length === 0 && options.every((arg) => arg === '-C' || GIT_LOOP.has(arg));
}

const GIT_LOOP = new Set(['--no-pager', '-P', '--no-optional-locks']);
// The really reading part of `GIT_READ` (self-loading.mjs) for a loop body (owner decision 6 November 2026): not
// `commit`, `add`, `fetch`, `push`, `branch`, `remote`, `config`, `reflog` (expire/delete), `format-patch` (writes
// files) or `ls-remote` (network); in a loop they give the normal ask or deny.
const GIT_LOOP_READ = new Set(['status', 'log', 'show', 'diff', 'diff-tree', 'diff-index', 'diff-files', 'grep', 'blame',
  'ls-files', 'ls-tree', 'rev-parse', 'rev-list', 'cat-file', 'describe', 'shortlog', 'for-each-ref', 'merge-base',
  'name-rev', 'show-ref', 'check-ignore', 'check-attr', 'count-objects', 'whatchanged', 'range-diff']);

/**
 * A word that expands nothing more after leaving out `$NAAM` and `${NAME}` (`"== $d"`, `"$d"`).
 * @param {string} word @param {string} name
 */
function onlyLoopVariable(word, name) {
  const without = word.replace(new RegExp(`\\$(?:\\{${name}\\}|${name}(?![A-Za-z0-9_]))`, 'g'), '');
  return !/[$`]/.test(without);
}

/**
 * The directory after `cd`/`pushd`. A target that is only known at run time (no target, `~`, `-`, `$`, backtick,
 * substitution): null, and the self-loading check fails closed (spec rolhek-vooraf AC-3). `$(git rev-parse --show-toplevel)`
 * is the root. Also after `cd $TMPDIR` the working directory stays unknown (owner decision after the external review,
 * P1-2): the checkout can itself be under TMPDIR, and the hook does not know the TMPDIR of the shell.
 * @param {{ argv: readonly string[], expanded: readonly string[] }} command @param {string | null} cwd @param {string} root
 * @returns {string | null}
 */
function nextMap({ argv, expanded }, cwd, root) {
  if (!['cd', 'pushd'].includes(programName(argv[0] ?? ''))) return cwd;
  const target = argv.slice(1).find((arg) => arg === '-' || !arg.startsWith('-'));
  if (target === '$(git rev-parse --show-toplevel)') return root;
  // Without a target, `~` or `-`: the home directory or the previous directory, only known at run time; like `$`, backtick or substitution.
  if (target === undefined || target === '-' || target.startsWith('~') || expanded.includes(target) || /[$`]/.test(target)) return null;
  return cwd === null ? null : path.resolve(cwd, target);
}

/**
 * The possible working directories per segment (spec rolhek-aanvalscorpus, apparent cd). `now`: the directories for
 * the next segment; `all`: every directory the command can have had so far (null: unknown). `before`: the separator
 * before the segment; `parens`: the command has a subshell, function or case pattern (`(`, `)`).
 * @typedef {{ now: (string | null)[], all: (string | null)[], before: string, parens: boolean }} MapStand
 */

/** `from`: the directories the command can start in. @param {string} command @param {readonly (string | null)[]} from @returns {MapStand} */
function mapStand(command, from) {
  const parens = tokensBoth(command).some(({ kind, value }) => kind === 'op' && (value === '(' || value === ')'));
  return { now: [...from], all: [...from], before: '', parens };
}

// Above this bound the directory is unknown (null, the check refuses): every cd with another relative target can double the list.
const MAX_DIRS = 32;

/** @param {readonly (string | null)[]} dirs @returns {(string | null)[]} */
function uniqueDirs(dirs) {
  const unique = [...new Set(dirs)];
  return unique.length > MAX_DIRS ? [null] : unique;
}

/**
 * After a `cd`/`pushd`. Only a certain cd replaces the directories: the next segment only runs when the cd ran in the same
 * shell and succeeded. Certain is: no brackets in the command (subshell), the cd itself without keyword, assignment or
 * wrapper (`! cd x && b` runs b exactly when the cd fails), not right of `||` or in a pipe, and `&&` after it. Otherwise
 * the new directory is added and the caller checks every segment after it in every possible directory (`( cd /tmp ); b`,
 * `false && cd /tmp; b`, `cd /tmp & b`).
 * @param {{ parsed: Command, argv: readonly string[] }} segment @param {MapStand} stand @param {string} root
 */
function afterCd({ parsed, argv }, stand, root) {
  if (!['cd', 'pushd'].includes(programName(argv[0] ?? ''))) return;
  const command = { argv, expanded: parsed.expanded ?? [] };
  const fresh = stand.now.map((cwd) => nextMap(command, cwd, root));
  const certain = !stand.parens && argv.length === parsed.words.length && parsed.separator === '&&' &&
    !['||', '|', '|&'].includes(stand.before);
  stand.all = uniqueDirs([...stand.all, ...fresh]);
  stand.now = uniqueDirs(certain ? fresh : [...stand.now, ...fresh]);
}

/**
 * After the separator of a segment: only after `&&` do the directories of a certain cd stay; after any other separator
 * the next segment can run in every directory the command could have had so far (a cd that failed, or `cd x && b || c`).
 * @param {string} separator @param {MapStand} stand
 */
function afterSeparator(separator, stand) {
  if (separator !== '&&') stand.now = uniqueDirs(stand.all);
  stand.before = separator;
}

/**
 * One check per possible working directory; a message that falls in more directories comes into the decision once.
 * @param {readonly (string | null)[]} dirs
 * @param {(cwd: string | null, besluit: Decision) => void} check
 * @param {Decision} decision
 */
function perMap(dirs, check, decision) {
  /** @type {Decision} */
  const besluit = { deny: [], ask: [], context: [] };
  for (const cwd of dirs) check(cwd, besluit);
  mergeRefusals(besluit, decision, { againstTarget: false });
}

// Options of env that take the next word as value (`-u NAAM`, `-C MAP`, `--unset NAAM`, `--chdir MAP`, `--argv0 X`).
const ENV_VALUE_SHORT = /^-[a-zA-Z]*[uCa]$/;
const ENV_VALUE_LONG = ['--unset', '--chdir', '--argv0'];

/**
 * `env -S …`, `env -vSgh …`, `env -u X -S…` or `env --split-string=…` (also a unique abbreviation from `--s` on) before
 * the command word. Fail closed: every option word that looks like `-…S` or `--s` counts, also `-uS` (unset S); values
 * of `-u`/`-C`/`-a` and their long forms are skipped, so that they do not break off the scan.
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
 * The content of every `$(…)` and every backtick pair at the outer level (`innerCommands` catches nested
 * ones). The body of a heredoc with a quoted delimiter stays out of view: bash runs nothing in it (ADR 0086, spec
 * rolhek-vooraf AC-4); the boundary comes from `tokenize`.
 * @param {string} command
 * @returns {string[]}
 */
function substitutions(command) {
  // Spec rolhek-herstel/AC-4 (review B3): a body only stays out of view when it is literal in both readings.
  const [fresh, old] = heredocsBoth(command).map((bodies) => bodies.filter((body) => body.literal));
  /**
   * The literal body that holds this index, if any.
   * @param {import('./shell.mjs').HeredocBody[]} list @param {number} index
   */
  const inside = (list = [], index) => list.find(({ start, end }) => index >= start && index < end);
  /** @type {string[]} */
  const found = [];
  for (let index = 0; index < command.length; index += 1) {
    const body = inside(fresh, index);
    const bodyOld = inside(old, index);
    if (body !== undefined && bodyOld !== undefined) {
      index = Math.min(body.end, bodyOld.end) - 1;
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
 * @param {number} from position after the opening `(`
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

// Coarse, closed rule on the raw command text, heredocs included (owner decision 2026-10-26): no shell parsing, so
// `{ …; }`, `if`, brace expansion, `$(…)` and `eval` fall under it too. A safety net on top of the rules per segment.
// `gh` as a word: not in `rolhek-gh-allowlist`, `gh-notes` or `high-gh`, but in `/usr/bin/gh`, `x;gh`, `(gh`, a git
// alias `!gh`, `env -Sgh`, `env -vSgh` and `env -S\_gh` (`-S`/`--split-string` splits the rest into a new command; `\_`,
// `\t` … are whitespace there and after stripping `\` a single letter). Every character outside `[\w.-]` is a boundary.
const GH_WORD = /(?:^|[^\w.-]|(?<=(?:^|\s)(?:-[a-zA-Z]*S|--s[a-z-]*=)[_fnrtv]*))gh(?=$|[^\w.-])/;
const RAW_GITHUB = new RegExp(`${GH_WORD.source}|\\/pulls\\/|api\\.github\\.com|graphql`, 'm');
const RAW_MERGE = /(?<![,a-zA-Z])merge(?=[\s/,}]|$)/m;
// Apart from gh detection: `pr merge`, `pr review … --approve` and a GraphQL merge are forbidden in every form. With
// recognizable gh, `pr review` as single words is forbidden for every role, also without approve: so
// `unbuffer gh pr review …` (a program that `splitCommand` does not read past) falls like a direct
// `gh pr review` (`ghForbidden`). `-a` also counts at the front of a cluster (`-ab`, `-aF`).
const RAW_PR_MERGE = /(?:^|[^\w.-])pr\s+merge(?=$|[^\w.-])/m;
const RAW_PR_REVIEW = /(?:^|[^\w.-])pr\s+review(?=$|[^\w.-])/m;
const RAW_APPROVE = /--approve|(?:^|\s)-a/;
const RAW_SUBAGENT = new RegExp(`${GH_WORD.source}|api\\.github\\.com|git\\s+credential`, 'm');
const SHELL_TRICKS = /\$\(|`|\beval\b|\bsource\b|(?:^|[\s;&|(])\.\s|\|\s*(?:ba|z|da|k)?sh\b|<</;
// Brace expansion as a shell trick, only in an unquoted part of a word (`Command.patterns`): bash does not expand a
// `--jq` filter or JS object with a comma between quotes (spec rolhek-vooraf AC-2 (b)).
const BRACE_TRICK = /\{[^}]*(?:,|\.\.)[^}]*\}/;

// Lesson #736: the word merge in the branch name of `gh pr create --head` hits the safety net on the raw text. The
// refusal stays (R-ROLE-11); the hint points the route (spec rolhek-leerpunten/AC-5).
const MERGE_IN_HEAD = '; the word merge in a branch name counts here (R-ROLE-11): choose a branch name without that word (spec rolhek-leerpunten/AC-5)';

// The value of `--head`/`-H` (also `--head=x` and `-Hx`); case-sensitive, like cobra and `RAW_MERGE`.
const HEAD_VALUE = /((?:^|\s)(?:--head=|--head\s+|-H\s*))\S+/g;

/**
 * The safety net on the raw text (WS-04): merging or approving in text that points to gh, …/pulls/, the GitHub API or
 * GraphQL.
 * @param {string} text text without quotes
 */
function rawMergeOfApprove(text) {
  return RAW_GITHUB.test(text) &&
    (RAW_MERGE.test(text) || MERGE_MUTATION.test(text) || (/\breview\b/.test(text) && RAW_APPROVE.test(text)) ||
      (/\/reviews\b/.test(text) && /APPROVE/.test(text)));
}

/**
 * Does the WS-04 refusal hit only through `merge` in the value of `--head`/`-H` of `gh pr create` (also `pr new`)?
 * Then the refusal disappears as soon as that value is gone; otherwise the hint would point the wrong way.
 * @param {string} text text without quotes
 */
function onlyHeadWithMerge(text) {
  return /\bpr\s+(?:\S+\s+)*?(?:create|new)\b/.test(text) && !rawMergeOfApprove(text.replace(HEAD_VALUE, '$1x'));
}

/**
 * For every role: merging or approving in text that points to gh, …/pulls/, the GitHub API or GraphQL, and `pr review`
 * next to gh. For a subagent: text that names gh, the GitHub API or git credential may only be one direct gh command
 * without shell tricks, or a command that surely only reads that text (`certainRead`, spec rolhek-lezen/AC-18).
 * @param {string} command
 * @param {{ role: string, uncertain: boolean, spot: Spot }} options `uncertain`: see `decideBash`
 * @returns {string[]}
 */
function rawForbidden(command, { role, uncertain, spot }) {
  /** @type {string[]} */
  const found = [];
  // Without `\`, `'` and `"`: `g\h`, `g""h` and `mer''ge` are plain gh and merge for the shell.
  const text = command.replace(/[\\'"]/g, '');
  if (rawMergeOfApprove(text))
    found.push(`merging or approving via gh or …/pulls/ is forbidden for every role (safety net on the raw text, WS-04)${onlyHeadWithMerge(text) ? MERGE_IN_HEAD : ''}`);
  else if (GH_WORD.test(text) && RAW_PR_REVIEW.test(text))
    found.push('gh pr review is forbidden for every role, also behind a wrapper and without --approve (safety net on the raw text, AGENTS.md)');
  else if (RAW_PR_MERGE.test(text) || MERGE_MUTATION.test(text) || (RAW_PR_REVIEW.test(text) && RAW_APPROVE.test(text)))
    found.push('`pr merge`, `pr review --approve` or a GraphQL merge is forbidden for every role, also without a recognisable gh (safety net on the raw text, WS-04)');
  if (role === 'hoofdsessie' || !RAW_SUBAGENT.test(text) || (!uncertain && certainRead(command, spot))) return found;
  const segments = parseCommands(command, uncertain);
  const brace = segments.some(({ words, patterns = words }) => patterns.some((pattern) => BRACE_TRICK.test(pattern)));
  if (segments.length !== 1 || segments[0]?.words[0] !== 'gh' || SHELL_TRICKS.test(command) || brace)
    found.push('subagent: gh, the GitHub API or git credential only as one direct gh read command without shell tricks, or as text in a reader with arguments inside the repo (spec rolhek-lezen/AC-18)');
  return found;
}

/**
 * @typedef {{ worktrees: () => string[], followed: () => Set<string> }} ReadFacts the memo of `ctx.worktrees` and `ctx.followed`
 * @typedef {{ cwd: string, root: string, facts: ReadFacts }} Spot
 */

/**
 * Lazy and at most once per decision: the roots of the worktrees (AC-15, with `ctx.root` added) and the tracked paths of
 * all file readers in the command, in one call of `ctx.followed` (AC-11). Fails closed: no list is only `ctx.root`, no
 * `ctx.followed` or an error is no tracked path.
 * @param {string} command @param {Ctx} ctx @returns {ReadFacts}
 */
function readFacts(command, ctx) {
  /** @type {string[] | undefined} */
  let roots;
  /** @type {Set<string> | undefined} */
  let followed;
  return {
    worktrees: () => (roots ??= worktreesOf(ctx)),
    followed: () => (followed ??= followedOf(command, ctx)),
  };
}

/** @param {Ctx} ctx */
function worktreesOf(ctx) {
  try {
    const list = ctx.worktrees?.() ?? [];
    return [ctx.root, ...(Array.isArray(list) ? list : [])].map((root) => path.resolve(root));
  } catch {
    return [path.resolve(ctx.root)];
  }
}

// The file readers of which the reviewer only reads tracked files (AC-11); `ls` only checks `insideRepo`.
const PATH_READERS = new Set(['wc', 'head', 'tail', 'sed']);

/** @param {string} command @param {Ctx} ctx @returns {Set<string>} */
function followedOf(command, ctx) {
  const paths = parseCommands(command).flatMap((segment) => {
    const [word = '', ...args] = splitCommand(segment.words).argv;
    return PATH_READERS.has(word) ? (readerPaths(word, asWords(args, segment)) ?? []) : [];
  });
  if (paths.length === 0 || ctx.followed === undefined) return new Set();
  try {
    const out = ctx.followed([...new Set(paths)]);
    return out instanceof Set ? out : new Set();
  } catch {
    return new Set();
  }
}

/**
 * `-C <pad>` where `<pad>` is literal and, resolved against `cwd`, exactly a root from `ctx.worktrees()` (AC-15).
 * @param {Word | undefined} filePath @param {{ cwd: string | null, facts: ReadFacts }} spot
 */
function worktreeRoot(filePath, { cwd, facts }) {
  if (filePath === undefined || cwd === null || filePath.expands || /[$`]/.test(filePath.word) || filePath.word.startsWith('~') || filePath.word === '') return false;
  return facts.worktrees().includes(path.resolve(cwd, filePath.word));
}

/**
 * Does the command surely only read the text with gh, the GitHub API or git credential (AC-18)? No `UNCERTAIN_TEXT`,
 * and every segment a reader from `readsOnly` without redirect, with after the program name (for git: after the
 * subcommand) only `--`, an option without `=` or attached value, or a word per `insideRepo`; the value of `-e` with
 * `git grep` is free. For git no global option except one `-C <root>`; `--no-index` does not count as reader.
 * @param {string} command @param {Spot} spot
 */
function certainRead(command, spot) {
  // A working directory outside the repo makes every "inside the repo" path a path outside it (AC-18, like AC-9).
  if (UNCERTAIN_TEXT.test(command) || !worktreeInRepo(spot.cwd, spot.root)) return false;
  return parseCommands(command).every((segment) => {
    if (segment.redirects.length + (segment.inputs ?? []).length > 0 || !readsOnly(segment)) return false;
    const [word = '', ...args] = splitCommand(segment.words).argv;
    if (programName(word) !== 'git') return args.every(certainArgument);
    return gitCertain(asWords(args, segment), spot);
  });
}

/** `--`, an option without `=` or attached value, or a single word (without `-` at the front) per `insideRepo`. @param {string} word */
function certainArgument(word) {
  if (word.startsWith('-')) return word === '--' || /^-[A-Za-z0-9]+$/.test(word) || /^--[a-z-]+$/.test(word);
  return insideRepo(word);
}

/** @param {readonly Word[]} args the words after `git` @param {Spot} spot */
function gitCertain(args, spot) {
  const { subcommand, rest } = gitSubcommand(args.map(({ word }) => word));
  const global = args.slice(0, args.length - rest.length - 1);
  const withC = global.length === 2 && global[0]?.word === '-C' && worktreeRoot(global[1], spot);
  if ((global.length > 0 && !withC) || rest.some((word) => word.startsWith('--no-i'))) return false;
  for (let index = 0; index < rest.length; index += 1) {
    if (subcommand === 'grep' && rest[index] === '-e') index += 1;
    else if (!certainArgument(rest[index] ?? '')) return false;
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
    refuse(decision, 'git-dir-write', gitMapMessage(file));
    return;
  }
  ctx = scopedContext(ctx, file);
  const rel = relative(ctx, file);
  if (rel === null) return;
  // To an existing directory (cp x src/core/): decide for a new file in it.
  const target = kind === 'write' && ctx.isDir(rel) ? `${rel}/new-file` : rel;
  decideFile({ rel: target, change: { kind, after: null }, role }, ctx, decision);
}

const ARCHIVE_MESSAGE = 'the archive is immutable; via Bash only `git mv docs/adr/<naam> docs/adr/archief/` or `git mv docs/specs/<naam> docs/specs/archief/` with the same name (framework §10, R-CI-06)';
const MOVERS = new Set(['cp', 'mv', 'install', 'ln']);

/**
 * A Bash write on an archived ADR or archived spec (also a new file or a directory as target) is forbidden for every
 * role; the only exception is `git mv` of one document to a not yet existing `archief/` path with the same name (PR 5,
 * ADR 0053, ADR 0080), and only for the target of `git mv` itself, never for a redirect. CI checks content and status.
 * @param {readonly string[]} argv
 * @param {{ writes: readonly string[], redirects: number }} targets `redirects`: this many first `writes` are redirect targets.
 * @param {Ctx} ctx
 */
function archiveViaBash(argv, { writes, redirects }, ctx) {
  const [word = '', ...args] = argv;
  const program = programName(word);
  const gitMv = program === 'git' && gitSubcommand(args).subcommand === 'mv';
  const operands = (gitMv ? gitSubcommand(args).rest : MOVERS.has(program) ? args : []).filter((arg) => !arg.startsWith('-'));
  return writes.flatMap((file, index) => {
    const rel = relative(ctx, file);
    if (rel === null) return [];
    const own = index >= redirects;
    const sources = operands.filter((operand) => operand !== file);
    // Also `cp -t map`/`--target-directory=map`: the target is then not among the operands.
    const isMap = own && sources.length > 0 && (file.endsWith('/') || ctx.isDir(rel));
    const targets = isMap ? sources.map((source) => `${rel}/${path.basename(source)}`) : [rel];
    return targets.filter((target) => /^docs\/(?:adr|specs)\/archief\//.test(target)).flatMap((target) => {
      const move = own && gitMv && sources.length === 1 && ctx.read(target) === null &&
        relative(ctx, sources[0] ?? '') === archiveSource(target);
      return move ? [] : [`${target}: ${ARCHIVE_MESSAGE}`];
    });
  });
}

/**
 * A directory as delete or recursive write target (`rm -r test`, `find . -delete`, `mv test x`, `cp -r x test`) counts
 * for every protected path and document under it (framework §8, R-ROLE-08). Stops at the first refusal; messages only
 * unique.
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
  const refuseGlobs = [...config.gegenereerd, ...config.migraties];
  /** @type {Decision} */
  const found = { deny: [], ask: [], context: [] };
  for (const rel of ctx.files(resolved)) {
    if (isArchive(rel)) refuse(found, 'archive-immutable', `${rel}: ${ARCHIVE_MESSAGE}`);
    if (found.deny.length > 0) break;
    if (!globs.some((glob) => globMatch(glob, rel)) && documentKind(rel) === null) continue;
    // After a question only what always refuses still counts (generated, committed migration): reading every file costs too much time.
    if (found.ask.length > 0 && !refuseGlobs.some((glob) => globMatch(glob, rel))) continue;
    decideFile({ rel, change: { kind, after: null }, role }, scoped, found);
  }
  const more = found.context.length - MAX_TREE_MESSAGES;
  if (more > 0) found.context = [...found.context.slice(0, MAX_TREE_MESSAGES), `… and ${String(more)} more messages under ${file}`];
  mergeRefusals(found, decision, { againstTarget: true });
}

const MAX_TREE_MESSAGES = 5;

/**
 * The directory under the repo that a target covers: `''` when the target is the repo itself or a directory above it
 * (`rm -rf ..`, `find / -delete`), null when it is no directory or lies next to the repo.
 * @param {Ctx} ctx
 * @param {string} file
 */
function treeRoot(ctx, file) {
  const absolute = path.resolve(ctx.cwd, file);
  const above = path.relative(absolute, ctx.root);
  if (!above.startsWith('..') && !path.isAbsolute(above)) return '';
  const resolved = path.relative(ctx.root, absolute).split(path.sep).join('/');
  return resolved.startsWith('..') || path.isAbsolute(resolved) || !ctx.isDir(resolved) ? null : resolved;
}

const ALL = Number.POSITIVE_INFINITY;
const GIT_DIFF_FLAGS = ['--stat', '--shortstat', '--numstat', '--name-only', '--name-status', '--no-color', '-w', '--ignore-all-space'];
/**
 * Commands of the reviewer with a fixed option list, by pattern of the head (git, pnpm scripts, feiten); same
 * form as REVIEWER_READS. Positional words are refs, paths or facts sections; every unknown option
 * (`--outputFile`, `-u`, `--config`, `--web`, `-R`) is refused.
 * @type {{ pattern: RegExp, read: { flags: string[], values: string[], positional: number, paths?: boolean, count?: boolean, literal?: boolean } }[]}
 */
const REVIEWER_COMMANDS = [
  { pattern: /^pnpm (?:check:[a-z-]+|test(?::(?:unit|db|e2e))?|gate:(?:fast|slow))$/, read: { flags: [], values: [], positional: ALL, paths: true } },
  // The last three and `literal`: the fixed forms of the plugin claude-security, only here (spec reviewer-opties/AC-6 to AC-11).
  { pattern: /^git diff$/, read: { flags: [...GIT_DIFF_FLAGS, '--cached', '--staged', '--merge-base', '--no-ext-diff', '-M', '--relative'], values: [], positional: ALL, paths: true, literal: true } },
  { pattern: /^git log$/, read: { flags: [...GIT_DIFF_FLAGS, '--oneline', '-p', '--patch', '--no-merges', '--merges', '--first-parent', '--reverse', '--graph', '--decorate', '--follow'], values: ['-n', '--max-count', '--since', '--until', '--author', '--grep'], positional: ALL, paths: true, count: true } },
  { pattern: /^git show$/, read: { flags: [...GIT_DIFF_FLAGS, '--oneline', '--no-patch', '-s'], values: [], positional: ALL, paths: true } },
  { pattern: /^git status$/, read: { flags: ['--short', '-s', '--porcelain', '-b', '--branch'], values: [], positional: ALL, paths: true } },
  // The facts for step 1 of .claude/agents/reviewer.md (gates, specs, fase, hoofdstuk <n>); facts.mjs writes nothing.
  { pattern: /^node scripts\/kit\/(?:feiten|facts)\.mjs$/, read: { flags: ['--alle', '--json'], values: [], positional: ALL } },
];

// The reads that have two script names (spec english-conversion-names, rule 5 point 4): one option list for both.
const READING_PATH_READ = { flags: ['--json'], values: ['--ref', '--basis'], positional: 0 };
const METRICS_READ = { flags: ['--json', '--pr-tabel', '--trend', '--help'], values: ['--branch', '--sessie'], positional: 0 };

/**
 * Read commands of the reviewer with a fixed option list (spec rolhek-lezen/AC-1). `values`: options that always take
 * the next word as value (pflag), also when it starts with `-`; `positional`: how many single words; `paths`: paths
 * after `--`. `--search` (AC-16) has a value rule of its own (`searchValue`).
 * @type {Record<string, { flags: string[], values: string[], positional: number, paths?: boolean, count?: boolean, literal?: boolean }>}
 */
const REVIEWER_READS = {
  'gh issue view': { flags: ['--comments'], values: ['--json', '--jq'], positional: 1 },
  'gh issue list': { flags: [], values: ['--label', '--state', '--limit', '--json', '--jq', '--search', '--author'], positional: 0 },
  'pnpm leespad': READING_PATH_READ,
  'pnpm reading-path': READING_PATH_READ,
  'pnpm meting': METRICS_READ,
  'pnpm metrics': METRICS_READ,
  // Spec english-conversion-tools, deel C: the range CLI reads git only; its range is one positional word.
  'pnpm check:invariance': { flags: ['--require-trailer', '--one-kind', '--names'], values: [], positional: 1 },
};

/**
 * The search forms of the reviewer (spec rolhek-herstel/AC-2): the head of every reader with `--search` and
 * `search/issues` for `gh api`. The test runs every form past the same attack table.
 * @type {readonly string[]}
 */
export const SEARCH_FORMS = [
  ...Object.entries(REVIEWER_READS).flatMap(([heading, { values }]) => (values.includes('--search') ? [heading] : [])),
  'search/issues',
];
// No `$`, backtick, `;`, space or quote: the shell of pnpm runs nothing from a value.
const SAFE_VALUE = /^[A-Za-z0-9_./,:-]+$/;

/**
 * The value of `--search` with `gh issue list` (AC-16): one word that may contain spaces, quotes and
 * `:`, without a control character (U+0000 to U+001F, U+007F) and without expansion; gh gets the word directly, without
 * a second shell. No qualifier `repo:`, `org:` or `user:` (another repository) and no single `OR`, `AND` or `NOT`, case
 * insensitive; the words come from a split on whitespace and brackets (`searchScopeError`, spec rolhek-herstel/AC-1).
 * @param {string} value @param {readonly string[]} expanded `Command.expanded`
 */
function searchValue(value, expanded) {
  const controlChar = [...value].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f);
  return value !== '' && !expanded.includes(value) && !controlChar && !searchScopeError(value.split(/[\s()]+/));
}

// Spec rolhek-herstel/AC-1: the addition to every refusal of a search form of the reviewer.
const SEARCH_LINE = 'without a separate OR, AND or NOT and without repo:, org: or user: (spec rolhek-herstel/AC-1)';

/**
 * The shared scope check of every search form of the reviewer (spec rolhek-herstel/AC-1): true when a word, case
 * insensitive, is exactly `OR`, `AND` or `NOT` (widens the search beyond `repo:`), or contains `repo:`, `org:` or
 * `user:` (another repository). The caller splits: `--search` on whitespace and brackets, `gh api` on `+` and brackets.
 * @param {readonly string[]} words
 */
export function searchScopeError(words) {
  return words.some((word) => /^(?:or|and|not)$/i.test(word) || /(?:repo|org|user):/i.test(word));
}

/**
 * The value of an option from `values`: `--search` per `searchValue`, every other per `SAFE_VALUE`, `--jq` also `JQ_PATHS`.
 * @param {string} option @param {string | undefined} value @param {readonly string[]} expanded
 */
function valuePermitted(option, value = '', expanded) {
  if (option === '--search') return searchValue(value, expanded);
  return SAFE_VALUE.test(value) && (option !== '--jq' || JQ_PATHS.test(value));
}
// `--jq` only with paths (`.title`, `.a.b,.c`): no jq functions such as `env`, which show tokens from the environment.
const JQ_PATHS = /^\.[A-Za-z0-9_.]*(?:,\.[A-Za-z0-9_.]*)*$/;

// The generic refusal of the reviewer (spec rolhek-lezen/AC-10): one template with the placeholders `<commando>`,
// `<tekst>` and `<glob>`. Every term with `<tekst>` or `<glob>` is allowed itself once filled in; the test
// rolhek-lezen/AC-10 guards that.
const REVIEWER_ROUTE = "reviewer: read only (`<commando>` is not allowed; framework §8); search and count: use the Grep tool; without that tool: search with `git grep -n -F -e '<tekst>' -- '<glob>'`, find files with `git ls-files '<glob>'`, count with `git grep -c -F -e '<tekst>'`; name in your report what you could not check";

// rolhek-lezen/AC-6: `git grep` of the reviewer, every option as a single word.
const GREP_FLAGS = ['-n', '-i', '-w', '-v', '-l', '-L', '-c', '--count', '-h', '-F', '-E', '-I'];
const GREP_COUNT = ['-C', '-A', '-B'];
const GREP_MESSAGE = `reviewer: \`git grep\` only with: ${GREP_FLAGS.join(', ')}, -e <pattern> (may repeat), ${GREP_COUNT.map((option) => `${option} <n>`).join(', ')} (<n> from [0-9]{1,3}), each as a separate word (no cluster, attached value or =-form); pattern without a control character (newline, tab) and without $ or backtick outside single quotes; then refs or paths inside the repo, a glob quoted after -- (spec rolhek-lezen; framework §8)`;
const GREP_WORKTREE = 'reviewer: `git grep` only with the working directory in the repo; this working directory lies outside it or is unknown (after a `cd`), and then git can read outside the repo (spec rolhek-lezen/AC-9)';
const GREP_GLOB_PATTERN = "reviewer: a pattern with `*`, `?`, `[` or `{` only between single quotes (`'a.*b'`), otherwise bash expands it to file names; the role gate does not read the quoting reliably with #, ${, $', $(, ((, backtick, \\ or a newline in the command (spec rolhek-lezen/AC-7, R-ROLE-11)";
const LS_FILES_MESSAGE = "reviewer: `git ls-files` only without options; paths or a quoted glob (`'*.md'`), alone or after -- (spec rolhek-lezen; framework §8)";
const PATH_MESSAGE = 'reviewer: a path or glob stays inside the repo: no `:` (pathspec magic), `/` or `~` at the start, no segment `..` and only [A-Za-z0-9_./,:~^-] with the glob characters *, ?, [ and ] (spec rolhek-lezen/AC-8)';
const READER_MESSAGE = "reviewer: `wc` only with -l -w -c -m (also as a cluster), `head` with -n <N> or -<N>, `tail` with -n <N>, -n +<N> or -<N>, `sed` only as `sed -n '<a>p'` or `sed -n '<a>,<b>p'`, `ls` with a cluster from 1aAlhdrtSRF; <N> from [0-9]{1,7}; options first, then only paths (one -- allowed), no glob or $ (spec rolhek-lezen/AC-11)";
const FOLLOWED_MESSAGE = 'reviewer: `wc`, `head`, `tail` and `sed` read only files that git tracks, inside the worktree (no .env, link or new file); read a new file with the Read tool (spec rolhek-lezen/AC-11)';
const GIT_FORM_MESSAGE = 'reviewer: `git worktree list [--porcelain]`, `git branch` and `git tag` only listing (a pattern after --list, quoted with *), `git ls-tree` with read flags, one tree-ish and paths, `git cat-file -s|-t|-e|-p <object>`, `git rev-parse` with read flags and refs inside the repo (spec rolhek-lezen/AC-13 and AC-14)';
const WORKTREE_MESSAGE = 'reviewer: `git -C <pad>` only exactly once, literally, to the root of a worktree from `git worktree list`, and after it no other global option (spec rolhek-lezen/AC-15)';
const FORM_MESSAGE = 'reviewer: no redirect (also no input or 2>/dev/null), background (&), |& or grouping with ( ) (spec rolhek-lezen/AC-12)';

/** @typedef {import('./role-gate-readers.mjs').Word} Word */
/** @type {Word} */
const NO_WORD = { word: '', pattern: '', raw: '', expands: false };

/**
 * Why the reviewer may not run this command, or null when it may (framework §8, spec rolhek-lezen). One
 * `git -C <root>` at the front (AC-15) drops out after the check; the rest then checks the read list, and for
 * `git grep` that root counts as a working directory in the repo (AC-9).
 * @param {readonly string[]} argv
 * @param {{ parsed: Command, cwd: string | null, root: string, facts: ReadFacts, template: string | undefined }} segment
 *   `template`: `template.repository`, for the two lesson reads
 */
function reviewerRefusal(argv, { parsed, cwd, root, facts, template }) {
  if (parsed.redirects.length > 0) return REVIEWER_ROUTE.replace('<commando>', () => argv.slice(0, 3).join(' '));
  if (segmentFormError(parsed)) return FORM_MESSAGE;
  const withC = argv[0] === 'git' && argv[1] === '-C';
  if (withC && (!worktreeRoot(asWords(argv, parsed)[2], { cwd, facts }) || (argv[3] ?? '-').startsWith('-'))) return WORKTREE_MESSAGE;
  // Spec rolhek-weigerroute/AC-2: the absolute path to facts.mjs in a worktree counts as the relative form.
  const core = factsCore(withC ? ['git', ...argv.slice(3)] : argv, { parsed, facts });
  if (core === null) return FACTS_MESSAGE;
  return readListRefusal(core, { parsed, worktreeInRepo: withC || worktreeInRepo(cwd, root), facts, template });
}

/**
 * The read list of the reviewer for a command without `git -C` (AC-1 to AC-16).
 * @param {readonly string[]} core
 * @param {{ parsed: Command, worktreeInRepo: boolean, facts: ReadFacts, template: string | undefined }} segment
 *   `worktreeInRepo`: for `git grep` (AC-9)
 */
function readListRefusal(core, { parsed, worktreeInRepo, facts, template }) {
  if (core[0] === 'gh' && core[1] === 'api') return apiReadRefusal(asWords(core.slice(2), parsed), template);
  const head = core[0] === 'gh' ? core.slice(0, 3).join(' ') : core.slice(0, 2).join(' ');
  if (head === 'git grep') return worktreeInRepo ? grepRefusal(asWords(core, parsed).slice(2)) : GREP_WORKTREE;
  if (head === 'git ls-files') return lsFilesRefusal(asWords(core, parsed).slice(2));
  const reader = readerRefusal(core, { parsed, facts });
  if (reader !== undefined) return reader;
  const generic = REVIEWER_ROUTE.replace('<commando>', () => core.slice(0, 3).join(' '));
  const read = REVIEWER_READS[head] ?? REVIEWER_COMMANDS.find(({ pattern }) => pattern.test(head))?.read;
  if (read === undefined) return generic;
  const args = core.slice(head.split(' ').length).map((arg) => readFlag(head, arg));
  if (readArgsAllowed(args, read, parsed.expanded ?? [])) return null;
  return readListMessage(head, read);
}

/**
 * What the reviewer may give to `head`, for the refusal (spec reviewer-opties/AC-5).
 * @param {string} head
 * @param {{ flags: string[], values: string[], literal?: boolean }} read
 */
function readListMessage(head, read) {
  const options = [...read.flags, ...read.values.map((value) => `${value} <value>`)];
  const list = options.length > 0 ? options.join(', ') : 'no options; paths after --';
  const search = read.values.includes('--search') ? `; --search ${SEARCH_LINE}` : '';
  const literal = read.literal === true ? `; after -- also '${LITERAL}<path>'` : '';
  return `reviewer: \`${head}\` only with: ${list}${literal}; values only [A-Za-z0-9_./,:-] (spec rolhek-lezen; framework §8)${search}`;
}

/**
 * Spec english-conversion-expand, deel G (AC-20, D14): the flag concepts of the scripts whose read list the gate holds.
 * Only these heads canonicalise, so another program's own flag (`gh pr list --base`, `git log --since`) stays its own.
 * Subcommands of facts.mjs are free positional words, so they need no mapping here.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const READ_DRAFTS = {
  'node scripts/kit/feiten.mjs': ['factsFlags'],
  'node scripts/kit/facts.mjs': ['factsFlags'],
  'pnpm leespad': ['readingPathFlags'],
  'pnpm reading-path': ['readingPathFlags'],
  'pnpm meting': ['metricsFlags'],
  'pnpm metrics': ['metricsFlags'],
};

/**
 * The Dutch form of an English flag of the script `head` (D2): the read list, its message and so the allowed set stay
 * Dutch, so the English form allows exactly what the Dutch form allows (A6). Any other word is returned unchanged.
 * @param {string} head @param {string} arg
 */
function readFlag(head, arg) {
  for (const name of READ_DRAFTS[head] ?? []) {
    const dutch = canonical(name, arg);
    if (dutch !== undefined) return dutch;
  }
  return arg;
}

// D14: the runner's host check is refused in both forms, anywhere in the command, as the Dutch flag always was.
const RUNNER_FLAGS = conceptOf('runnerFlags').pairs.flat();

const FACTS_FILES = ['scripts/kit/feiten.mjs', 'scripts/kit/facts.mjs'];
const FACTS_MESSAGE =
  'reviewer: facts.mjs only as node scripts/kit/facts.mjs … from the worktree root, or with the absolute path to a ' +
  'worktree from git worktree list (<root>/scripts/kit/facts.mjs) (spec rolhek-weigerroute/AC-2)';

/**
 * `node <root>/scripts/kit/facts.mjs …` counts as the relative form when the path is literal (no expansion, `$`,
 * backtick, `~` or glob) and exactly equal to `<root>/scripts/kit/facts.mjs` for a root from `ctx.worktrees()`, without
 * normalization (spec rolhek-weigerroute/AC-2). Another path that ends in `scripts/kit/facts.mjs`: null (its own refusal).
 * The same for the old name `feiten.mjs` (`FACTS_FILES`).
 * @param {readonly string[]} core @param {{ parsed: Command, facts: ReadFacts }} source
 * @returns {readonly string[] | null}
 */
function factsCore(core, { parsed, facts }) {
  const filePath = core[1] ?? '';
  const script = FACTS_FILES.find((file) => filePath.endsWith(file));
  if (core[0] !== 'node' || script === undefined || filePath === script) return core;
  const word = asWords(core, parsed)[1];
  if (word === undefined || word.expands || /[$`~*?[{]/.test(word.word)) return null;
  const known = facts.worktrees().some((root) => word.word === `${root}/${script}`);
  return known ? ['node', script, ...core.slice(2)] : null;
}

// rolhek-lezen/AC-21: the endpoints of `gh api` for the reviewer, with `{owner}` and `{repo}` literal (gh fills in the
// base repository). `<n>` from [0-9]{1,12}, `<sha>` from [0-9a-f]{7,40}, a query `?<q>` with <q> from API_QUERY.
const API_N = '[0-9]{1,12}';
const API_SHA = '[0-9a-f]{7,40}';
const API_QUERY = '[A-Za-z0-9_.,:=&+-]+';
// The rest of a search query: without `&` and `=` (no second `q` or `advanced_search`); `searchScopeError` checks the words.
// Brackets are allowed (rolhek-herstel/AC-1): `searchScopeError` splits on them too, so that `x+OR(is:private)` stays a single OR.
const API_SEARCH_REST = '[A-Za-z0-9_.,:+()-]+';
const API_SEARCH_LINE = new RegExp(`^${API_SEARCH_REST}$`);
const API_PATHS = [
  `pulls(?:/${API_N}(?:/(?:comments|files|commits))?)?`,
  `issues/${API_N}(?:/(?:comments|events))?`,
  `actions/runs(?:/${API_N}(?:/jobs)?)?`,
  `actions/jobs/${API_N}(?:/logs)?`,
  `commits/${API_SHA}(?:/(?:status|check-runs))?`,
];
const API_ENDPOINT = new RegExp(`^repos/\\{owner\\}/\\{repo\\}/(?:${API_PATHS.join('|')})(?:\\?${API_QUERY})?$`);
// Search only in the own repository: `repo:` case insensitive, and the rest without `repo:`, `org:`, `user:` or operator (AC-16).
const API_SEARCH = new RegExp(`^search/issues\\?q=[Rr][Ee][Pp][Oo]:\\{owner\\}/\\{repo\\}\\+(${API_SEARCH_REST})$`);
// jq names that show the environment, other input or a module, as a single word (also `.env`, an accepted false positive).
// A `$` name counts whatever stands before it: `then$ENV` is two tokens for jq.
const JQ_FORBIDDEN = /(?:(?<![A-Za-z0-9_$])(?:env|inputs?|input_filename|import|include)|\$(?:env|__loc__|__prog_args))(?![A-Za-z0-9_])/i;
const API_MESSAGE =
  'reviewer: `gh api` only with exactly one endpoint, wholly between quotes: "repos/{owner}/{repo}/<path>" ' +
  '(<path>: pulls, pulls/<n>, pulls/<n>/comments|files|commits, issues/<n>, issues/<n>/comments|events, actions/runs, ' +
  'actions/runs/<n>, actions/runs/<n>/jobs, actions/jobs/<n>, actions/jobs/<n>/logs, commits/<sha>, commits/<sha>/status, commits/<sha>/check-runs; ' +
  'lessons: "repos/<template.repository>/issues/<n>" or "search/issues?q=repo:<template.repository>+<rest>"; ' +
  'with a query ?<q> from [A-Za-z0-9_.,:=&+-]) or "search/issues?q=repo:{owner}/{repo}+<rest>" (<rest> from [A-Za-z0-9_.,:+()-], ' +
  `${SEARCH_LINE}); options only --paginate ` +
  'and --jq <filter>, each as a separate word; the filter without a control character, expansion, unquoted *, ?, [ or { and without env, ' +
  '$ENV, input, inputs, input_filename, $__loc__, import or include (spec rolhek-lezen/AC-21)';

/**
 * `gh api` of the reviewer (rolhek-lezen/AC-21): GET on one endpoint from the fixed list, with only `--paginate` and
 * `--jq <filter>`, each as a single word and in any order.
 * @param {readonly Word[]} words the words after `gh api`
 * @param {string | undefined} template `template.repository`
 */
function apiReadRefusal(words, template) {
  /** @type {Word[]} */
  const endpoints = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? NO_WORD;
    if (word.word === '--jq') {
      const filter = words[index + 1];
      if (filter === undefined || !jqFilterPermitted(filter)) return API_MESSAGE;
      index += 1;
    } else if (word.word !== '--paginate') {
      if (word.word.startsWith('-')) return API_MESSAGE;
      endpoints.push(word);
    }
  }
  const [endpoint] = endpoints;
  return endpoints.length === 1 && endpoint !== undefined && apiEndpointPermitted(endpoint, template) ? null : API_MESSAGE;
}

// The old placeholder form of gh: it fills `:owner`, `:repo` and `:branch` in without braces.
const OLD_PLACEHOLDER = /:(?:owner|repo|branch)(?![A-Za-z0-9_])/;

// Spec github-route AC-22 (ADR 0120 point 2): the options of a free read without a value.
const FREE_FLAGS = new Set(['--paginate', '--allow-escape-sequences']);

/**
 * Spec github-route AC-22: a free read of the main session is one plain `gh api` command with only the listed options and
 * one endpoint in its own repository or the template. Closed form: in any doubt no allow, and the default holds.
 * @param {{ command: string, role: string }} bash @param {Ctx} ctx @param {Decision} decision
 */
function allowFreeRead({ command, role }, ctx, decision) {
  // With GH_REPO or GH_HOST set, `gh` may read elsewhere than the endpoint says.
  if (role !== 'hoofdsessie' || ctx.ghTarget === true || decision.ask.length + decision.deny.length > 0) return;
  const [gh, api, ...rest] = plainWords(command) ?? [];
  if (gh?.raw !== 'gh' || api?.raw !== 'api') return;
  const endpoint = soleEndpoint(rest);
  if (endpoint !== null && isOwnEndpoint(endpoint, ctx)) decision.allow = true;
}

/**
 * The one endpoint next to the options of a free read, or null when there is another option, a filter that is not
 * allowed (AC-21) or not exactly one endpoint.
 * @param {readonly Word[]} words the words after `gh api`
 */
function soleEndpoint(words) {
  /** @type {string[]} */
  const endpoints = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? NO_WORD;
    if (word.word === '--jq' || word.word === '-q') {
      const filter = words[index + 1];
      if (filter === undefined || !jqFilterPermitted(filter)) return null;
      index += 1;
    } else if (!FREE_FLAGS.has(word.word)) {
      if (word.word.startsWith('-')) return null;
      endpoints.push(word.word);
    }
  }
  return endpoints.length === 1 ? (endpoints[0] ?? null) : null;
}

/**
 * The words of a command that bash reads exactly as written: printable ASCII, no operator, redirect, substitution or
 * comment, and every word unambiguous (`plainWord`). Null otherwise.
 * @param {string} command @returns {Word[] | null}
 */
function plainWords(command) {
  if (!/^[ -~]*$/.test(command) || NETWORK_UNCERTAIN.test(command)) return null;
  const tokens = tokenize(command);
  if (tokens.some(({ kind }) => kind !== 'word') || !allTextRead(command, tokens)) return null;
  const words = tokens.map(({ value, raw }) => plainWord(value, raw ?? value));
  return words.every((word) => word !== null) ? words : null;
}

/**
 * Wholly between single quotes, between double quotes without `\`, `$` or backtick, or bare without any character the
 * shell could expand (`{owner}` and `{repo}` stay literal).
 * @param {string} word @param {string} raw @returns {Word | null}
 */
function plainWord(word, raw) {
  const single = raw === `'${word}'` && !word.includes("'");
  const double = raw === `"${word}"` && !/["\\$`]/.test(word);
  const bare = raw === word && /^[A-Za-z0-9_./:=-]*$/.test(word.replace(/\{(?:owner|repo)\}/g, ''));
  return single || double || bare ? { word, raw, pattern: bare ? word : '', expands: false } : null;
}

/**
 * `repos/<repo>`, alone or with a path or query, or a search within `<repo>`. `<repo>` is the own repository (only when
 * origin is the one the anchor names) or the template. No host, `%` or `.`/`..` segment.
 * @param {string} endpoint @param {Ctx} ctx
 */
function isOwnEndpoint(endpoint, ctx) {
  // The normal form would widen what passes: only a word that already is in that form.
  if (normalEndpoint(endpoint) !== endpoint) return false;
  // Braces only as `{owner}` and `{repo}`: gh also fills in `{branch}`.
  if (!/^[A-Za-z0-9_.,:=&+()?/@-]+$/.test(endpoint.replace(/\{(?:owner|repo)\}/g, ''))) return false;
  if (OLD_PLACEHOLDER.test(endpoint)) return false;
  const repos = freeRepositories(ctx);
  const [, searched, rest = ''] = /^search\/issues\?q=[Rr][Ee][Pp][Oo]:([^+]+)\+(.*)$/.exec(endpoint) ?? [];
  if (searched !== undefined)
    return repos.includes(searched.toLowerCase()) && API_SEARCH_LINE.test(rest) && !searchScopeError(rest.split(/[+()]+/));
  const [filePath = ''] = endpoint.split('?');
  const [root, ...segments] = filePath.split('/');
  // A secret scanning answer can hold the secret itself.
  if (segments[2]?.toLowerCase() === 'secret-scanning') return false;
  return root === 'repos' && repos.includes(segments.slice(0, 2).join('/').toLowerCase());
}

/** The repositories of the free reads, in lower case. @param {Ctx} ctx */
function freeRepositories(ctx) {
  const own = ctx.authority && isPinned(ctx.authority) ? ['{owner}/{repo}', ctx.authority.repository] : [];
  const template = ctx.config.template?.repository;
  return [...own, ...(template === undefined ? [] : [template])].map((repo) => repo.toLowerCase());
}

/**
 * The endpoint (AC-21): as a whole between single or double quotes without `\`, not expanded and from the list, without
 * an old placeholder; or one of the two lesson reads.
 * @param {Word} word @param {string | undefined} template
 */
function apiEndpointPermitted({ word, raw, expands }, template) {
  const quoted = [`'${word}'`, `"${word}"`].includes(raw) && !raw.includes('\\');
  if (!quoted || expands || OLD_PLACEHOLDER.test(word) || normalEndpoint(word) !== word) return false;
  if (API_ENDPOINT.test(word) || isLessonRead(word, template)) return true;
  const rest = API_SEARCH.exec(word)?.[1];
  return rest !== undefined && !searchScopeError(rest.split(/[+()]+/));
}

/**
 * The two lesson reads (spec issue-leerpunt), with the literal name of `template.repository` and no other path of it: the
 * view of one issue and a search within it, under the search rule of AC-21.
 * @param {string} endpoint @param {string | undefined} template
 */
function isLessonRead(endpoint, template) {
  if (template === undefined) return false;
  const view = `repos/${template}/issues/`;
  if (endpoint.startsWith(view)) return LESSON_NUMBER.test(endpoint.slice(view.length));
  const search = `search/issues?q=repo:${template}+`;
  if (!endpoint.startsWith(search)) return false;
  const rest = endpoint.slice(search.length);
  return API_SEARCH_LINE.test(rest) && !searchScopeError(rest.split(/[+()]+/));
}

const LESSON_NUMBER = new RegExp(`^${API_N}$`);

/**
 * The filter of `--jq` (AC-21): no control character, no expansion, no unquoted glob or brace character and no name
 * from `JQ_FORBIDDEN`; otherwise full jq.
 * @param {Word} word
 */
function jqFilterPermitted({ word, pattern, expands }) {
  const controlChar = [...word].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f);
  return !controlChar && !expands && !/[*?[{]/.test(pattern) && !JQ_FORBIDDEN.test(word);
}

const REVIEWER_OPS = new Set(['(', ')', '&', '|&']);

/**
 * AC-12: for the reviewer no grouping, background or `|&`, checked on the whole command, so that an operator right after
 * `)` (which hangs on no segment) counts too.
 * @param {string} command @param {string} role @returns {string[]}
 */
function reviewerOperators(command, role) {
  if (role !== 'reviewer') return [];
  return tokensBoth(command).some(({ kind, value }) => kind === 'op' && REVIEWER_OPS.has(value)) ? [FORM_MESSAGE] : [];
}

/**
 * AC-12: an input redirect, a copy of a descriptor, background (`&`), `|&` or grouping with `( … )` (the separator `(`
 * or `)` around the segment); `{ …; }` is already refused by the read list on the word `{`.
 * @param {Command} parsed
 */
function segmentFormError({ inputs = [], copies = [], separator = '' }) {
  return inputs.length + copies.length > 0 || ['&', '|&', '(', ')'].includes(separator);
}

/**
 * The read forms from AC-11, AC-13 and AC-14; `undefined` when the command is none of them.
 * @param {readonly string[]} core @param {{ parsed: Command, facts: ReadFacts }} source
 * @returns {string | null | undefined}
 */
function readerRefusal(core, source) {
  const [word = '', subcommand = ''] = core;
  if (PATH_READERS.has(word) || word === 'ls') return fileRefusal(core, source);
  if (word !== 'git' || !GIT_FORMS.has(subcommand)) return undefined;
  return gitReadForm(subcommand, asWords(core.slice(2), source.parsed)) ? null : GIT_FORM_MESSAGE;
}

/**
 * `wc`, `head`, `tail`, `sed` and `ls` of the reviewer (AC-11): the form from `readerPaths`, every path per `insideRepo`,
 * and for `wc`, `head`, `tail` and `sed` a file that git tracks (`ctx.followed`, in one call for the whole command).
 * @param {readonly string[]} core @param {{ parsed: Command, facts: ReadFacts }} source
 */
function fileRefusal(core, { parsed, facts }) {
  const [word = '', ...args] = core;
  const paths = readerPaths(word, asWords(args, parsed));
  if (paths === null) return READER_MESSAGE;
  if (!paths.every(insideRepo)) return PATH_MESSAGE;
  return word === 'ls' || paths.every((filePath) => facts.followed().has(filePath)) ? null : FOLLOWED_MESSAGE;
}

/**
 * The words of `argv` with their form from `Command.patterns` and `Command.raws` and whether bash expands them. `argv`
 * is the tail of `words`; `patterns` and `raws` run in step at the end (`safetyNetSegments` can leave out `do` at the front).
 * @param {readonly string[]} argv @param {Command} parsed
 * @returns {Word[]}
 */
function asWords(argv, parsed) {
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
 * `git grep` of the reviewer (rolhek-lezen/AC-6 and AC-7): fixed options as a single word; without `-e` the first single
 * word is the pattern, then refs or paths per `insideRepo` without `:` at the front; after `--` only paths per AC-8.
 * @param {readonly Word[]} words the words after `git grep`
 */
function grepRefusal(words) {
  // Without `-e` the first single word is the pattern; with `-e` all single words are refs or paths (as git reads them).
  const stand = { patternFollows: !words.some(({ word }) => word === '-e') };
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? NO_WORD;
    if (word.word === '--') return pathspecsRefusal(words.slice(index + 1), 'git grep');
    const withValue = word.word === '-e' || GREP_COUNT.includes(word.word);
    const error = withValue ? grepValueRefusal(word.word, words[index + 1]) : grepWordRefusal(word, stand);
    if (error !== null) return error;
    if (withValue) index += 1;
  }
  return null;
}

/**
 * The value after `-e` (always the pattern, also with `-` at the front) or after `-C`, `-A`, `-B` (`[0-9]{1,3}`).
 * @param {string} option @param {Word | undefined} value
 */
function grepValueRefusal(option, value) {
  if (value === undefined) return GREP_MESSAGE;
  if (option === '-e') return patternRefusal(value);
  return /^[0-9]{1,3}$/.test(value.word) ? null : GREP_MESSAGE;
}

/**
 * A flag from `GREP_FLAGS`, the pattern (when `stand.patternFollows`) or a ref or path per `insideRepo` without `:` at the front.
 * @param {Word} word @param {{ patternFollows: boolean }} stand
 */
function grepWordRefusal(word, stand) {
  if (word.word.startsWith('-')) return GREP_FLAGS.includes(word.word) ? null : GREP_MESSAGE;
  if (stand.patternFollows) {
    stand.patternFollows = false;
    return patternRefusal(word);
  }
  return insideRepo(word.word) && !word.word.startsWith(':') ? null : GREP_MESSAGE;
}

/**
 * A pattern of `git grep` (rolhek-lezen/AC-7), checked on the word as bash gives it to git: no control character
 * (U+0000 to U+001F, U+007F), no expansion (`$`, backtick outside single quotes) and no unquoted glob or brace character
 * (`Command.patterns`), which bash would expand to file names or extra words (`{x,-O}`).
 * @param {Word} word
 */
function patternRefusal({ word, pattern, expands }) {
  const controlChar = [...word].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f);
  if (controlChar) return `${GREP_MESSAGE}; search a newline or tab with -E and [[:space:]]`;
  if (expands) return GREP_MESSAGE;
  return /[*?[{]/.test(pattern) ? GREP_GLOB_PATTERN : null;
}

/**
 * `git ls-files` of the reviewer (rolhek-lezen/AC-1 and AC-8): no options; every word, single or after `--`, is a path
 * per `pathspecRefusal`.
 * @param {readonly Word[]} words the words after `git ls-files`
 */
function lsFilesRefusal(words) {
  const dash = words.findIndex(({ word }) => word === '--');
  const before = dash === -1 ? words : words.slice(0, dash);
  if (before.some(({ word }) => word.startsWith('-'))) return LS_FILES_MESSAGE;
  return pathspecsRefusal(dash === -1 ? words : [...before, ...words.slice(dash + 1)], 'git ls-files');
}

/**
 * @param {readonly Word[]} paths @param {'git grep' | 'git ls-files'} head
 */
function pathspecsRefusal(paths, head) {
  for (const filePath of paths) {
    const error = pathspecRefusal(filePath, head);
    if (error !== null) return error;
  }
  return null;
}

/**
 * One path rule for `git ls-files` and `git grep` (rolhek-lezen/AC-8): `insideRepo` with the glob characters `*`, `?`,
 * `[` and `]`, no `:` at the front (pathspec magic). A glob character must be quoted (`Command.patterns`), so that git
 * applies the glob in the repo and not bash. When the role gate does not read the quoting for sure (R-ROLE-11), the
 * refusal is an accepted false positive with a message of its own; a word without a quote or `\` in `Command.raws` is
 * really unquoted.
 * @param {Word} path @param {'git grep' | 'git ls-files'} head
 */
function pathspecRefusal({ word, pattern, raw }, head) {
  if (!pathspecInside(word)) return PATH_MESSAGE;
  if (!/[*?[]/.test(pattern)) return null;
  if (/['"\\]/.test(raw))
    return `reviewer: the role gate does not reliably read that the glob \`${word}\` is quoted (#, \${, $', $(, ((, backtick, \\ or a newline in the command, R-ROLE-11); leave the glob out or search in a directory (for example \`-- docs\`) (spec rolhek-lezen/AC-8)`;
  const form = head === 'git grep' ? `git grep -n -F -e '<tekst>' -- '${word}'` : `git ls-files -- '${word}'`;
  return `reviewer: quote the glob, then git applies it inside the repo and not bash: \`${form}\` (spec rolhek-lezen/AC-8)`;
}

/**
 * The working directory is in the repo: the root or a directory under it (rolhek-lezen/AC-9); unknown (null) counts
 * as outside.
 * @param {string | null} cwd @param {string} root
 */
function worktreeInRepo(cwd, root) {
  if (cwd === null) return false;
  const rel = path.relative(root, cwd);
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * Path wrapper, variable before the command (`X=… cmd`, `env X=… cmd`), closed launcher or a command outside the read
 * list (rolhek-lezen/AC-4).
 * @param {{ assignments: readonly string[], argv: readonly string[], pathWrappers: readonly string[],
 *   closed: readonly string[], parsed: Command }} command
 * @param {{ cwd: string | null, root: string, facts: ReadFacts, template: string | undefined }} spot the working
 *   directory of the segment (null: unknown), the root of the repo, the lazy facts from `ctx.followed` and
 *   `ctx.worktrees` and `template.repository`
 * @param {Decision} decision
 */
function reviewerBash({ assignments, argv, pathWrappers, closed, parsed }, { cwd, root, facts, template }, decision) {
  if (pathWrappers.length > 0) refuse(decision, 'reviewer-read-list', `reviewer: a path wrapper (\`${pathWrappers[0] ?? ''}\`) is forbidden; framework §8`);
  if (assignments.length > 0)
    refuse(decision, 'reviewer-read-list', `reviewer: no variable before the command (\`${(assignments[0] ?? '').split('=')[0] ?? ''}\`); framework §8`);
  if (closed.length > 0) refuse(decision, 'reviewer-read-list', `reviewer: the launcher \`${closed[0] ?? ''}\` is forbidden here; framework §8`);
  const refusal = reviewerRefusal(argv, { parsed, cwd, root, facts, template });
  if (refusal !== null) refuse(decision, 'reviewer-read-list', refusal);
}

const LITERAL = ':(literal)';

/**
 * A word after `--`: a path inside the repo. With `literal` it may start with exactly `:(literal)`, which makes git read
 * the rest as a plain path; the rest then has no `:` at the front, so no second magic (spec reviewer-opties/AC-9, AC-10).
 * @param {string} word
 * @param {boolean} literal
 */
function pathAfterDashes(word, literal) {
  const prefixed = literal && word.startsWith(LITERAL);
  const path = prefixed ? word.slice(LITERAL.length) : word;
  return insideRepo(path) && !path.startsWith('-') && !(prefixed && path.startsWith(':'));
}

/**
 * @param {readonly string[]} args
 * @param {{ flags: string[], values: string[], positional: number, paths?: boolean, count?: boolean, literal?: boolean }} read
 * @param {readonly string[]} expanded `Command.expanded`, for the value of `--search` (AC-16)
 */
function readArgsAllowed(args, read, expanded) {
  let positional = 0;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    // After `--` only paths: pnpm passes a word with `-` at the front to the script, and that can read it as an option.
    if (arg === '--' && read.paths === true) return args.slice(index + 1).every((path) => pathAfterDashes(path, read.literal === true));
    if (read.values.includes(arg)) {
      index += 1;
      if (!valuePermitted(arg, args[index], expanded)) return false;
    } else if (arg.startsWith('-')) {
      // `-<n>` (git log -5) is a count, no option.
      if (!read.flags.includes(arg) && !(read.count === true && /^-\d+$/.test(arg))) return false;
    } else if (positional >= read.positional || !insideRepo(arg)) return false;
    else positional += 1;
  }
  return true;
}

/**
 * The generator through the script or directly with node.
 * @param {string} program
 * @param {readonly string[]} args
 */
function isNewResource(program, args) {
  if (program === 'pnpm') return args[0] === 'new:resource' || (args[0] === 'run' && args[1] === 'new:resource');
  return program === 'node' && args.some((arg) => /(?:^|\/)scripts\/kit\/new-resource\.mjs$/.test(arg));
}

/**
 * What is forbidden for every role (self-review, skipping hooks, push to main), plus what only a subagent may not do.
 * @param {{ assignments: string[], argv: string[], chdir: string | null, expanded: readonly string[] }} command
 * @param {{ role: string, ctx: Ctx }} who
 * @param {Decision} decision
 */
function forbidden({ assignments, argv, chdir, expanded }, { role, ctx }, decision) {
  const [word = '', ...args] = argv;
  const program = programName(word);
  const lefthook = [...assignments, ...(ENV_EXPORTERS.has(program) ? args : [])].find((word) => /^LEFTHOOK(?:_\w+)?\+?=/.test(word));
  if (lefthook !== undefined) refuse(decision, 'lefthook-skip', `${lefthook}: skipping git hooks is forbidden (AGENTS.md)`);
  if ([...assignments, ...(program === 'export' ? args : [])].some((word) => /^CI\+?=/.test(word)))
    refuse(decision, 'runner-bypass', 'The agent does not set CI locally; this can bypass the host check of the runner');
  if (program === 'git') refuse(decision, 'git-command', ...gitForbidden(args, { role, branch: ctx.branch }));
  if (program === 'git' && role === 'hoofdsessie') decision.ask.push(...gitPersistsProgram(args));
  // For every program (also pnpm test:db or bash scripts/runner.sh), and also `export NAAM` or `declare -x NAAM=…`.
  const gitEnv = [...assignments, ...(ENV_EXPORTERS.has(program) ? args : [])].find((word) => GIT_ENV.test(word));
  if (gitEnv !== undefined)
    refuse(decision, 'git-env', `${gitEnv.split('=')[0] ?? ''}: git configuration or directory via the environment can move the trusted base (ADR 0046)`);
  if (program === 'gh')
    refuse(decision, 'gh-command', ...ghForbidden(args, expanded), ...replacedFormReasons(ghCommandWords(args), args));
  if (wholeRepoFormat(program, args)) {
    const message = 'pnpm format writes the whole repository, including gate paths; use targeted formatting' +
      ' (also `node scripts/kit/format-check.mjs --write` and `pnpm format:check --write`)';
    if (role === 'hoofdsessie') decision.ask.push(message);
    else refuse(decision, 'format-whole-repo', message);
  }
  refuse(decision, 'indirect-command', ...indirectForbidden(program, args, role));
  if (role !== 'hoofdsessie' && (['eval', 'source', '.'].includes(program) ||
    (SHELLS.has(program) && !args.some((arg) => !arg.startsWith('-')))))
    refuse(decision, 'subagent-eval', `subagent: ${program} runs text that the role gate does not see (eval, source, shell without a script file)`);
  if (role !== 'hoofdsessie') {
    const command = { program, args, expanded };
    refuse(decision, 'subagent-command', ...subagentGitHub(command), ...subagentTokens(command), ...subagentFormatting(command, chdir === null ? ctx : { ...ctx, cwd: path.resolve(ctx.cwd, chdir) }));
  }
  if (role !== 'hoofdsessie' && isNewResource(program, args))
    refuse(decision, 'new-resource', 'pnpm new:resource: only the main session (ADR 0047 point 6); what it writes, the role gate does not see');
}

// Shell keywords that are no program; that is why `{` and `[` are not under the glob rule.
const SHELL_WORDS = new Set(['{', '}', '[', '[[', ']]', '!']);

/**
 * Literal: no expansion (`$`, backtick), no glob (`*`, `?`, `[`, `{`) and no `~` at the front; then the role gate knows
 * before running which program runs. `pattern` (`Command.patterns`): quoted glob characters do not count (spec
 * rolhek-vooraf AC-2 (b)).
 * @param {string} word
 * @param {string} [pattern]
 */
function literalWord(word, pattern = word) {
  return SHELL_WORDS.has(word) || (!/[$`]/.test(word) && !/[*?[{]/.test(pattern) && !pattern.startsWith('~'));
}

// Keywords, launchers and other wrappers before the command word. After such a start every word of the segment must be
// literal: fail closed, also with `time ls *.md`.
const KEYWORDS = new Set(['{', '}', '!', 'if', 'then', 'elif', 'else', 'fi', 'do', 'done', 'while', 'until', 'function']);
const COMMAND_WRAPPERS = new Set([...LAUNCHER_NAMES, 'coproc', 'watch', 'chroot', 'unbuffer', 'parallel', 'script']);

// Brace expansion (`{` with a `,` or `..` further on: `g{h..h}`, `{g,x}h`) and POSIX classes (`[[:alpha:]]`, `[[=h=]]`,
// `[[.h.]]`, also `[![:digit:]]`) can yield any name; a safety net needs no expander, so closed, also an unquoted
// `echo {a,b}`. Checked on `Command.patterns`: between quotes (`echo '{a,b}'`, a `--jq` filter, `python3 -c "…{…}…"`)
// bash expands nothing and the character does not count (spec rolhek-vooraf AC-2 (b)). `[[` as a single word is allowed.
// Programs that cannot start another command or GitHub call with an expanded argument (`$X`, `$(…)`).
// `sed` (`e`) and `awk` (`system()`) can, and that is why they are not in it.
const EXPANSION_SAFE = new Set(['echo', 'printf', 'cat', 'ls', 'cp', 'mv', 'rm', 'mkdir', 'rmdir', 'touch', 'grep',
  'head', 'tail', 'wc', 'sort', 'uniq', 'diff', 'cmp', 'test', '[', 'cd', 'basename', 'dirname', 'realpath', 'readlink', 'stat',
  'file', 'du', 'df']);
// Single words that point to a gh call, in the same segment as the variable word; a false positive on purpose:
// `echo $HOME run`, but not `cd $TMPDIR && gh issue list` (spec rolhek-vooraf AC-2 (a)).
const GH_SUBCOMMAND = /(?:^|[\s;&|(){}<>])(?:pr|api|repo|release|workflow|run|issue|label|secret|merge|review|create)(?=$|[\s;&|(){}<>])/;
const SHELL_EXPANSION = /\{.*(?:,|\.\.)|\[[^\]]*\[[:=.]/s;

/**
 * A word with a glob (`*`, `?`, `[…]`) whose name can be `gh` or `gh.exe`, at any position: so the rule does not depend
 * on a list of wrappers (`setsid /usr/bin/g[h] …`). `cat g*.txt` and `ls src/*.ts` do not match. `word` is the form from
 * `Command.patterns`: a quoted glob character does not count (spec rolhek-vooraf AC-2 (b)). A class as bash reads it:
 * `g[]h]` and `g[[:alpha:]]` match gh; without a closing `]` the `[` is literal (`g[!]`, `[^]h`; spec rolhek-vooraf
 * AC-2 (c), #622). `clean` (`Command.clean`): the command had a `\`, `'` or `"`; a class can then match any character
 * (`/usr/bin/[\!g]h`; review B3, owner decision 7 November 2026). A quoted `[` is already `QUOTED` in `patterns` and so
 * never opens a class.
 * @param {string} word @param {boolean} [clean]
 */
function globForGh(word, clean = false) {
  const name = word.slice(word.lastIndexOf('/') + 1);
  const { regex: pattern, glob } = globTextRegex(name, { char: globPart, each: '.', wildcard: '.*', clean });
  if (!glob) return false;
  try {
    const matcher = new RegExp(`^${pattern}$`, 'i');
    return matcher.test('gh') || matcher.test('gh.exe');
  } catch {
    // After `globTextRegex` every pattern should be valid; if it still fails, closed.
    return true;
  }
}

/**
 * One character of a shell glob outside a class as a regular expression: `*`, `?` or a literal character.
 * @param {string} part
 */
function globPart(part) {
  if (part === '*') return '.*';
  if (part === '?') return '.';
  return part.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

/**
 * The first word that can serve as command word and is not literal, or null. After assignments the first word counts;
 * when the segment starts with a keyword or wrapper, every word counts. `patterns`: `Command.patterns` (same index).
 * @param {readonly string[]} words
 * @param {readonly string[]} patterns
 * @returns {string | null}
 */
function hiddenCommandWord(words, patterns) {
  const start = words.findIndex((word) => !ASSIGNMENT.test(word));
  if (start === -1) return null;
  const [first = ''] = words.slice(start);
  const all = KEYWORDS.has(first) || COMMAND_WRAPPERS.has(programName(first));
  const end = all ? words.length : start + 1;
  for (let index = start; index < end; index += 1) {
    const word = words[index] ?? '';
    if (!literalWord(word, patterns[index] ?? word)) return word;
  }
  return null;
}

const FIND_EXEC = new Set(['-exec', '-execdir', '-ok', '-okdir']);
// After xargs or find -exec: a wrapper, shell or git can still start gh or a git alias (`!gh …`) with arguments from a
// file or stdin. Fail closed: such a command word is always forbidden, also without a visible gh after it.
const INDIRECT_LAUNCHERS = new Set([...COMMAND_WRAPPERS, 'git', 'eval', 'xargs', 'find', ...SHELLS]);

/**
 * Programs that start another command: xargs with replacement text or find -exec with a command word that is not
 * literal, and eval or `bash -c` with expansion (for every role); for a subagent every xargs or find -exec with a
 * command word.
 * @param {string} program
 * @param {readonly string[]} args
 * @param {string} role
 * @returns {string[]}
 */
function indirectForbidden(program, args, role) {
  const xargs = program === 'xargs' ? xargsCall(args) : null;
  const execs = program === 'find' ? findCalls(args) : [];
  const called = xargs === null || xargs.command === null ? [] : commandWords(xargs.words);
  const executed = execs.flatMap(commandWords);
  /** @type {string[]} */
  const found = [];
  const replace = xargs?.replace ?? null;
  const replaced = called.some((word) => !literalWord(word) || (replace !== null && word.includes(replace)));
  if (replaced || executed.some((word) => !literalWord(word)))
    found.push(`${program}: a command word that is not literal is forbidden, for every role`);
  const launched = [...called, ...executed].map((word) => programName(word));
  if ([...(xargs === null ? [] : [xargs.words]), ...execs.map(upToExec)].some((words) => handedTexts({ words: [...words] }).length > 0))
    found.push(`${program}: text for a shell via xargs or find -exec; forbidden, for every role`);
  if (launched.includes('gh'))
    found.push(`${program}: gh via xargs or find -exec evades the gh checks; forbidden, for every role (call gh directly)`);
  const launcher = launched.find((name) => INDIRECT_LAUNCHERS.has(name));
  if (launcher !== undefined)
    found.push(`${program}: \`${launcher}\` via xargs or find -exec can start gh or an alias that the role gate does not see; forbidden, for every role`);
  if ((program === 'eval' || (SHELLS.has(program) && args.some((arg) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(arg)))) &&
    args.some((arg) => /[$`]/.test(arg)))
    found.push(`${program}: running text with expansion is forbidden, for every role`);
  if (role !== 'hoofdsessie' && ((xargs !== null && xargs.command !== null) || execs.length > 0))
    found.push(`subagent: ${program} starts another command; call the command directly`);
  return found;
}

/**
 * The words up to a next `-exec`: that word belongs to find, and as an option of a package launcher it would read as a
 * cluster with `c`.
 * @param {readonly string[]} words
 */
function upToExec(words) {
  const at = words.findIndex((word) => FIND_EXEC.has(word));
  return at === -1 ? words : words.slice(0, at);
}

const XARGS_OPTIONS_WITH_VALUE = /^-[IJnLPsdEaRS]$/;

/**
 * The command word of a command that another program starts, and that of every command a package launcher starts in it
 * (spec guard-package-launchers).
 * @param {readonly string[]} words
 */
function commandWords(words) {
  return [words[0] ?? '', ...launchedCommands(words).map((start) => start.words[0] ?? '')];
}

/**
 * The words of the command behind every `-exec` of find, up to its `;` or `{} +`. An `-exec` inside such a command is
 * an argument of it: of that one only the word behind it, so no word is read twice. An `-exec` in front of a primary or
 * operator is itself the value of another one (`-name -exec`), so it has no command that covers what follows.
 * @param {readonly string[]} args
 */
function findCalls(args) {
  const ends = (/** @type {string} */ word, /** @type {number} */ index) => word === ';' || (word === '+' && args[index - 1] === '{}');
  let read = 0;
  return args.flatMap((arg, index) => {
    if (!FIND_EXEC.has(arg)) return [];
    if (index < read || /^[-!(),]/.test(args[index + 1] ?? '')) return [[args[index + 1] ?? '']];
    const end = args.findIndex((word, at) => at > index + 1 && ends(word, at));
    read = end === -1 ? args.length : end;
    return [args.slice(index + 1, read)];
  });
}

/**
 * The command of xargs (its word and all its words) and the replacement text (`-I %`, `-I%`, `-J %`, `-i`,
 * `--replace[=R]`), or null.
 * @param {readonly string[]} args
 * @returns {{ command: string | null, words: readonly string[], replace: string | null }}
 */
function xargsCall(args) {
  /** @type {string | null} */
  let replace = null;
  const from = (/** @type {number} */ at) => ({ command: args[at] ?? null, words: args.slice(at), replace });
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--') return from(index + 1);
    if (!arg.startsWith('-')) return from(index);
    if (/^-[IJ]./.test(arg)) replace = arg.slice(2);
    if (/^-[IJ]$/.test(arg)) replace = args[index + 1] ?? '';
    if (/^-i/.test(arg)) replace = arg.slice(2) || '{}';
    if (arg.startsWith('--replace')) replace = arg.split('=')[1] ?? '{}';
    if (XARGS_OPTIONS_WITH_VALUE.test(arg)) index += 1;
  }
  return from(args.length);
}

/** @typedef {{ program: string, args: readonly string[], expanded: readonly string[] }} Invocation */

// Subagents only read at GitHub (owner choice): the role gate refuses everything else, also aliases (`gh pr new`),
// `gh auth` and `gh extension`. `gh api` goes through apiReads. Listing aliases is allowed; the `gh issue` reads are
// replaced forms (spec issue-leerpunt), refused by `replacedFormReasons`, so here they give no second reason.
const SUBAGENT_GH = [
  /^pr (?:view|diff|checks|list|status)$/,
  /^run (?:view|list|watch)$/,
  /^issue (?:view|list|ls|status)$/,
  /^repo view$/,
  /^alias list$/,
  /^version$/,
];
/**
 * `gh` outside the allowlist. rawForbidden catches gh behind a wrapper, xargs or `bash -c` on the raw text.
 * @param {Invocation} command
 * @returns {string[]}
 */
function subagentGitHub({ program, args }) {
  const gh = withoutRepo(args);
  if (program === 'gh' && !(gh[0] === 'api' ? apiCalls(args).every(apiReads) : SUBAGENT_GH.some((p) => p.test(gh.slice(0, 2).join(' ')))))
    return [`subagent: only reading gh commands (\`gh ${gh.slice(0, 2).join(' ')}\` is not allowed); the main session does the rest`];
  return [];
}

const CURL_CONFIG = /^(?:-[a-zA-Z]*K|--config(?:=|$)|--netrc|-e$|--execute(?:=|$))/;
// Token forms for curl/wget: a token word or credential option (curl `--user`, wget `--http-user`, `--http-password`,
// `--password`), or `-u`/`-U` alone or in a cluster of short options (`-u`, `-su`, `-uuser:x`; one `-`, not `--…`).
const TOKEN_WORD = /authorization|bearer|token|--user\b|--http-user\b|--http-password\b|--password\b/i;
const SHORT_U = /(?:^|\s)-[a-zA-Z]*u/i;

/**
 * curl/wget with a token and "github" somewhere in the arguments (case insensitive, every form: github.com, GHES,
 * raw.githubusercontent.com), a config or header file (`-K`, a header file through -H) or a non-literal argument
 * (`"$U"`): what then goes out, the role gate does not see.
 * @param {Invocation} command
 * @returns {string[]}
 */
function subagentTokens({ program, args, expanded }) {
  if (program !== 'curl' && program !== 'wget') return [];
  /** @type {string[]} */
  const found = [];
  const text = args.join(' ');
  // On purpose anywhere in the text (deny side): "github" in every form, no host parsing (spec codeql-bewaking, OV-1).
  if (/github/i.test(text) && (TOKEN_WORD.test(text) || SHORT_U.test(text)))
    found.push('subagent: the GitHub API with a token via curl/wget bypasses the gh allowlist; use a reading gh command');
  const headerFile = (/** @type {string} */ arg, /** @type {number} */ index) =>
    /^(?:-[a-zA-Z]*H|--header=?)@/.test(arg) || (/^(?:-[a-zA-Z]*H|--header)$/.test(arg) && (args[index + 1] ?? '').startsWith('@'));
  if (args.some((arg, index) => CURL_CONFIG.test(arg) || headerFile(arg, index)))
    found.push('subagent: curl/wget with a config, netrc or header file is forbidden; write options literally');
  if (args.some((arg) => expanded.includes(arg) || arg.includes('$')))
    found.push('subagent: curl/wget only with literal arguments, no $ expansion');
  return found;
}

/**
 * Broad formatting: `pnpm lint --fix` (also through `run`), xargs with prettier/eslint that writes, or prettier/eslint
 * with `--write`/`-w`/`--fix` without explicit files.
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
    return ['subagent: prettier/eslint with --write/-w/--fix only with explicit files, no directory, glob, script or xargs'];
  return [];
}

const FORMAT_CHECK_SCRIPT = 'scripts/kit/format-check.mjs';

/**
 * Formatting that writes the whole repository: `pnpm [run] format`, `pnpm [run] format:check … --write` (also after
 * `--`) and `node <path to scripts/kit/format-check.mjs> … --write` (`pnpm format` runs the latter, issue #1307).
 * @param {string} program
 * @param {readonly string[]} args
 */
function wholeRepoFormat(program, args) {
  const writes = (/** @type {readonly string[]} */ words) => words.some((arg) => /^--write(?:=|$)/.test(arg));
  if (program === 'pnpm') {
    const [script = '', ...rest] = pnpmCommand(args);
    return script === 'format' || (script === 'format:check' && writes(rest));
  }
  if (program !== 'node') return false;
  // Any argument, so node options with a value (`-r x`, `--import y`) before the script do not hide it.
  const index = args.findIndex((arg) => {
    const script = arg.replace(/^(?:\.\/)+/, '');
    return script === FORMAT_CHECK_SCRIPT || script.endsWith(`/${FORMAT_CHECK_SCRIPT}`);
  });
  return index !== -1 && writes(args.slice(index + 1));
}

/**
 * The pnpm command with its arguments, after the pnpm options and `run` (`pnpm -s --dir . run format` → `['format']`).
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
 * The called program behind a starter (`pnpm exec`, `pnpm dlx`, `pnpm <bin>`, `npx`).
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
 * prettier/eslint that writes without explicit files: no operand, `.`, a directory, a glob or something outside the repo.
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
  const git = gitSubcommand(args);
  const { subcommand, rest, config } = git;
  const found = [...gitSkipsHooks(args, git), ...gitChangesMain(git, branch)];
  if (leavesRepository(args, git))
    found.push('git with another repository or worktree (--git-dir, --work-tree, core.worktree, core.bare): the role gate does not see where it works; forbidden, for every role. Route: `git -C <worktree>`');
  const unknown = unknownGlobal(args, git);
  if (unknown !== undefined)
    found.push(`git option ${unknown} before the subcommand is not known to the role gate, so it does not see what runs; forbidden, for every role. Route: leave the option out`);
  if (shellAlias(args, { subcommand, rest, config }))
    found.push('a git alias with `!` (shell command) or via --config-env is forbidden, for every role: the role gate does not see what runs');
  found.push(...gitWriteOptions(subcommand, rest));
  if (role === 'hoofdsessie') return found;
  if (subcommand === 'push' || subcommand === 'merge' || subcommand === 'rebase')
    found.push(`subagent: git ${subcommand} is done by the main session`);
  if (subcommand === 'reset' && rest.includes('--hard')) found.push('subagent: git reset --hard is forbidden');
  if (subcommand.startsWith('credential')) found.push('subagent: git credential releases tokens; forbidden');
  found.push(...gitPersistsProgram(args));
  return found;
}

/** @typedef {ReturnType<typeof gitSubcommand>} GitCall */

/** Every way to skip or move the git hooks. @param {readonly string[]} args @param {GitCall} git */
function gitSkipsHooks(args, { subcommand, rest, config }) {
  /** @type {string[]} */
  const found = [];
  if (config.some((setting) => /^core\.hookspath/i.test(setting))) found.push('git -c core.hooksPath: redirecting hooks is forbidden');
  // From `--no-v` on; `--no-verbose` and `--no-verify-signatures` are no prefix of it.
  if (args.some((arg) => abbreviates(arg, '--no-verify', 6))) found.push('--no-verify is forbidden (AGENTS.md)');
  if (subcommand === 'commit' && commitSkipsHooks(rest)) found.push('git commit -n skips the hooks: forbidden');
  if (subcommand === 'config' && setsHooksPath(rest)) found.push('setting core.hooksPath is forbidden');
  return found;
}

/** Every way to change main, origin/main or what a push sends. @param {GitCall} git @param {string} branch */
function gitChangesMain({ subcommand, rest, config }, branch) {
  /** @type {string[]} */
  const found = [];
  const push = config.find((setting) => /^push\./i.test(setting));
  if (push !== undefined)
    found.push(`git -c ${push.split('=')[0] ?? ''} changes what a push sends; forbidden, for every role. Route: \`git push origin HEAD\``);
  if (config.some((setting) => TRUSTED_CONFIG.test(setting)) || movesTrustedBase(subcommand, rest))
    found.push('you change the trusted base (origin/main and remote origin) only with git fetch (ADR 0046)');
  if (writesLocalMain(subcommand, rest, branch))
    found.push(`git ${subcommand} into main: main changes only through a PR; forbidden, for every role. Route: \`git fetch origin main\`, then work from origin/main on a branch of your own`);
  if (subcommand === 'symbolic-ref' && refOperands(rest).length > 1)
    found.push('git symbolic-ref with a target moves a ref past the checks; forbidden, for every role. Route: `git switch <branch>`');
  if (subcommand === 'push' && pushesMain(rest, branch)) found.push(PUSH_MAIN_REASON);
  if (subcommand === 'push' && forcePushes(rest)) found.push('force-push is forbidden, also for the main session (WS-04)');
  if (subcommand === 'branch' && deletesMain(rest)) found.push('git branch -d/-D/--delete of main is forbidden (ADR 0046 point 26)');
  return found;
}

/** The words in front of the subcommand. @param {readonly string[]} args @param {{ subcommand: string, rest: readonly string[] }} git */
function globalWords(args, { subcommand, rest }) {
  return args.slice(0, args.length - rest.length - (subcommand === '' ? 0 : 1));
}

// The global options of git without a separate value; those with one are `GIT_OPTIONS_WITH_VALUE`.
const GIT_FLAGS = new Set(['--no-pager', '-p', '-P', '--paginate', '--no-optional-locks', '--literal-pathspecs', '--glob-pathspecs', '--noglob-pathspecs', '--icase-pathspecs', '--no-replace-objects', '--no-lazy-fetch', '--bare', '--no-advice', '--version', '-v', '--help', '-h', '--html-path', '--man-path', '--info-path', '--list-cmds']);

/**
 * The first global option the role gate does not know: it may take the next word, so the subcommand is not sure.
 * @param {readonly string[]} args @param {GitCall} git
 */
function unknownGlobal(args, git) {
  const globals = globalWords(args, git);
  for (let index = 0; index < globals.length; index += 1) {
    const arg = globals[index] ?? '';
    const name = arg.split('=')[0] ?? '';
    if (GIT_OPTIONS_WITH_VALUE.has(arg)) index += 1;
    else if (!arg.startsWith('-c') && !GIT_FLAGS.has(name) && !GIT_OPTIONS_WITH_VALUE.has(name)) return arg;
  }
  return undefined;
}

/**
 * A global option or setting that gives git another repository or worktree; `git rev-parse --git-dir` only reads.
 * @param {readonly string[]} args @param {GitCall} git
 */
function leavesRepository(args, { subcommand, rest, config }) {
  const globals = globalWords(args, { subcommand, rest });
  return globals.some((arg) => /^--(?:git-dir|work-tree|bare)(?:=|$)/.test(arg)) ||
    config.some((setting) => /^core\.(?:worktree|bare)(?:=|$)/i.test(setting));
}

// Git subcommands with the diff option `--output=<bestand>`.
const DIFF_OUTPUT = new Set(['diff', 'log', 'show', 'diff-tree', 'diff-index', 'diff-files', 'range-diff', 'whatchanged', 'reflog', 'stash']);

/**
 * Options with which a read command writes a file or starts a program, for every role (spec rolhek-lezen/AC-2):
 * `--output` with the diff family (git allows no abbreviation there; the abbreviations are refused defensively),
 * `git format-patch -o` (also in a cluster, `-ko`)/`--output-directory`/`--output` and `git grep -O`/`--open-files-in-pager`,
 * also in a cluster (`-nOvim`). Known false positive: `--output` as value of another option (`git log -S --output`).
 * @param {string} subcommand
 * @param {readonly string[]} rest
 */
function gitWriteOptions(subcommand, rest) {
  if (DIFF_OUTPUT.has(subcommand) && rest.some((arg) => abbreviates(arg, '--output', 3)))
    return [`git ${subcommand} --output writes a file past the role gate; forbidden, for every role`];
  if (subcommand === 'format-patch' && rest.some((arg) => /^-[^-]*o/.test(arg) || abbreviates(arg, '--output-directory', 3)))
    return ['git format-patch -o/--output writes files past the role gate; forbidden, for every role'];
  if (subcommand === 'grep' && grepOpensFiles(rest))
    return ['git grep -O/--open-files-in-pager starts a program; forbidden, for every role'];
  return [];
}

// Short options of git grep that take a value: the rest of the cluster or the next word is that value.
const GREP_VALUE_FLAGS = 'efABCm';

/**
 * `-O` in a cluster (`-O`, `-nOvim`, `-iO`) or `--op…` up to `--open-files-in-pager`; `-eFOO` and `-e -O` are a pattern.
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
 * Reads a cluster of short options of git grep up to the first option that takes a value.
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
 * A git alias that starts a shell command (`-c alias.x=!…`, `git config alias.x '!…'`) or takes its value from the
 * environment (`--config-env alias.x=VAR`); `git -c core.quotepath=false log` is allowed.
 * @param {readonly string[]} args
 * @param {{ subcommand: string, rest: readonly string[], config: readonly string[] }} git
 */
function shellAlias(args, { subcommand, rest, config }) {
  const fromEnv = args.some((arg, index) =>
    (/^--config-env=alias\./i.test(arg)) || (arg === '--config-env' && /^alias\./i.test(args[index + 1] ?? '')));
  if (fromEnv || config.some((setting) => /^alias\.[^=]*=\s*!/i.test(setting))) return true;
  return subcommand === 'config' && rest.some((arg) => /^alias\./i.test(arg)) && rest.some((arg) => /^\s*!/.test(arg));
}

// git accepts every unique prefix of a long option: `--d` up to `--delete`.
const BRANCH_DELETE_FLAGS = /^(?:--d(?:e(?:l(?:e(?:t(?:e)?)?)?)?)?|-[a-zA-Z]*[dD][a-zA-Z]*)$/;

/**
 * `git branch -d/-D/--delete` with `main` or `refs/heads/main` as operand, also in capitals.
 * @param {readonly string[]} rest
 */
function deletesMain(rest) {
  const deletes = rest.some((arg) => BRANCH_DELETE_FLAGS.test(arg));
  return deletes && rest.some((arg) => /^(?:refs\/heads\/)?main$/i.test(arg));
}

/**
 * The words of `git update-ref` or `git symbolic-ref` that are no option and no value of `-m`, also in a cluster. Read
 * from the left: a value is never an option again.
 * @param {readonly string[]} rest
 */
function refOperands(rest) {
  /** @type {string[]} */
  const operands = [];
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? '';
    if (/^-[^-m]*m$/.test(arg)) index += 1;
    else if (!arg.startsWith('-')) operands.push(arg);
  }
  return operands;
}

// The HEAD of another worktree can be main, whatever branch is checked out here.
const OTHER_HEAD = /^(?:main-worktree|worktrees\/[^/]+)\/HEAD$/;

/**
 * The local main as destination: of a refspec of fetch or pull, of update-ref (also through `HEAD` on main or the HEAD
 * of a named worktree), or as the new name of a rename or copy.
 * @param {string} subcommand @param {readonly string[]} rest @param {string} branch
 */
function writesLocalMain(subcommand, rest, branch) {
  const words = rest.filter((arg) => !arg.startsWith('-'));
  if (subcommand === 'fetch' || subcommand === 'pull')
    return words.some((spec) => spec.includes(':') && canName(spec, MAIN_NAMES));
  if (subcommand === 'update-ref') {
    const ref = refOperands(rest)[0] ?? '';
    return canName(ref, MAIN_NAMES) || (ref === 'HEAD' && branch === 'main') || OTHER_HEAD.test(ref);
  }
  if (subcommand !== 'branch') return false;
  const { options, operands } = branchWords(rest);
  // The new name is the second word, or the only one.
  return branchActions(options).renames && [operands[1], operands.at(-1)].some((name) => canName(name ?? '', MAIN_NAMES));
}

const COMMIT_VALUE_FLAGS = new Set(['m', 'F', 'C', 'c', 't']);

const COMMIT_VALUE_LONG = ['--message', '--file', '--author', '--date', '--template', '--reuse-message'];
/** Never takes the next word, so the option behind it is read as usual. */
const COMMIT_PLAIN_LONG = ['--amend', '--no-edit', '--signoff', '--quiet', '--all', '--allow-empty', '--verbose', '--no-verbose', '--no-gpg-sign', '--allow-empty-message', '--reset-author', '--no-status'];

/**
 * `-n` in a cluster (`-an`, `-nm x`), not in the value of `-m`. Any other long option without `=` may or may not take
 * the next word, also a `--`, so both readings count. Read from the end: `skips[i]` says whether an option read from
 * word `i` on skips the hooks.
 * @param {readonly string[]} rest
 */
function commitSkipsHooks(rest) {
  /** @type {boolean[]} */
  const skips = [];
  for (let index = rest.length - 1; index >= 0; index -= 1) {
    const arg = rest[index] ?? '';
    const word = commitWord(arg);
    const next = skips[index + 1] ?? false;
    const afterNext = skips[index + 2] ?? false;
    skips[index] = arg !== '--' && (word.hooks || (!word.takesNext && next) || ((word.takesNext || word.unsure === true) && afterNext));
  }
  return skips[0] ?? false;
}

/**
 * What a word of `git commit` says about the hooks, and whether the next word is its value.
 * @param {string} arg
 * @returns {{ hooks: boolean, takesNext: boolean, unsure?: boolean }}
 */
function commitWord(arg) {
  if (/^-[^-]/.test(arg)) return clusterFlags(arg.slice(1));
  const takesNext = COMMIT_VALUE_LONG.includes(arg);
  return { hooks: false, takesNext, unsure: !takesNext && !COMMIT_PLAIN_LONG.includes(arg) && /^--[^=]+$/.test(arg) };
}

/**
 * @param {string} cluster
 * @returns {{ hooks: boolean, takesNext: boolean }}
 */
function clusterFlags(cluster) {
  for (let index = 0; index < cluster.length; index += 1) {
    const flag = cluster[index] ?? '';
    if (flag === 'n') return { hooks: true, takesNext: false };
    // The value of -S is only ever attached.
    if (flag === 'S') break;
    if (COMMIT_VALUE_FLAGS.has(flag)) return { hooks: false, takesNext: index === cluster.length - 1 };
  }
  return { hooks: false, takesNext: false };
}

// The hooks read decisions and autoRunner from the local ref origin/main (ADR 0046). An own commit or another remote
// under that name would give authority that was never granted; the CI guard reads main at GitHub and stays the boundary.
const TRUSTED_CONFIG = /^(?:remote\.origin\.|url\.|include\.|includeif\.)/i;
const TRUSTED_NAME = /^(?:(?:refs\/)?(?:heads|tags)\/|refs\/)?origin\/(?:main|HEAD)$/i;
// Environment variables that give git another config, repository or worktree (`GIT_CONFIG_COUNT`, `GIT_DIR`, ...).
const GIT_ENV = /^GIT_(?:CONFIG\w*|DIR|COMMON_DIR|WORK_TREE|TEMPLATE_DIR)(?:\+?=|$)/;
const ENV_EXPORTERS = new Set(['export', 'declare', 'typeset', 'readonly', 'local']);
const READ_ONLY_CONFIG = ['--get', '--get-all', '--get-regexp', '--list', '-l', '--show-origin'];

/**
 * `git branch -d` names nothing, but with `-r` it removes origin/main itself, and a local branch of that name can be
 * the one an agent reads; `origin/HEAD` as a local branch is only removed.
 * @param {readonly string[]} rest
 */
function removesTrusted(rest) {
  if (!branchActions(rest).deletes) return false;
  const remote = rest.some((arg) => /^-[^-]*r/.test(arg) || abbreviates(arg, '--remotes', 5));
  return rest.some((arg) => TRUSTED_NAME.test(arg) && (remote || !/head$/i.test(arg)));
}

/**
 * @param {string} subcommand
 * @param {readonly string[]} rest
 */
function movesTrustedBase(subcommand, rest) {
  const operands = rest.filter((arg) => !arg.startsWith('-'));
  // Every way to give a branch or tag that name, which would be read before origin/main itself.
  if (givenNames(subcommand, rest).some((name) => TRUSTED_NAME.test(name))) return true;
  switch (subcommand) {
    case 'update-ref':
      if (rest.some((arg) => arg.length > 2 && '--stdin'.startsWith(arg))) return true;
      if (TRUSTED_NAME.test(refOperands(rest)[0] ?? '')) return true;
      return rest.some((arg) => /^refs\/remotes\/origin\//i.test(arg));
    case 'replace':
      // A replacement object makes main point to other content; only reading the list is allowed.
      return !(rest.length === 0 || rest.includes('--list') || rest.includes('-l'));
    case 'symbolic-ref':
      return rest.some((arg) => /^refs\/remotes\/origin\//.test(arg));
    case 'branch':
      return removesTrusted(rest);
    case 'fetch':
    case 'pull':
      return fetchMovesBase(rest);
    case 'push':
      return pushMovesBase(rest);
    case 'remote':
      return ['add', 'set-url', 'rename', 'remove', 'rm', 'set-head', 'set-branches'].includes(operands[0] ?? '');
    case 'config':
      return !rest.some((arg) => READ_ONLY_CONFIG.includes(arg)) && rest.some((arg) => TRUSTED_CONFIG.test(arg));
    default:
      return false;
  }
}

// `git config` that only reads (allowlist): a read action, or the old form with exactly one key. Every other option or
// form counts as writing; a key such as core.fsmonitor or diff.external makes git start a program later, also in the
// git calls of the hooks, which run outside the sandbox.
const CONFIG_READ_ACTIONS = new Set(['--get', '--get-all', '--get-regexp', '--get-urlmatch', '--get-color', '--get-colorbool', '--list', '-l']);
const CONFIG_READ_SUBCOMMANDS = new Set(['get', 'list']);
const CONFIG_READ_FLAGS = new Set(['--show-origin', '--show-scope', '--null', '-z', '--name-only', '--bool', '--int', '--bool-or-int', '--bool-or-str', '--path', '--expiry-date', '--no-type', '--global', '--system', '--local', '--worktree', '--includes', '--no-includes', '--fixed-value', '--all', '--regexp']);
const CONFIG_READ_VALUE_FLAGS = new Set(['--type', '-t', '--default', '--file', '-f', '--blob', '--url']);

const CONFIG_WRITE =
  'git config writes the git configuration; a key such as core.fsmonitor later starts a program outside the sandbox. Subagent: read only (--get, --list, get, list); main session: the owner decides (ADR 0045)';

/**
 * Git calls that can durably put a program in the repository that the hooks later start outside the sandbox:
 * `git config` that writes, an alias through `-c` (the role gate then does not see which subcommand runs) and `git init`
 * with a template (puts hooks in .git/hooks). Subagent: refuse; main session: ask.
 * @param {readonly string[]} args
 * @returns {string[]}
 */
export function gitPersistsProgram(args) {
  const { subcommand, rest, config } = gitSubcommand(args);
  /** @type {string[]} */
  const found = [];
  if (subcommand === 'config' && !configReadsOnly(rest)) found.push(CONFIG_WRITE);
  if (config.some((setting) => /^alias\./i.test(setting)))
    found.push('git -c alias.…: the role gate does not see which subcommand the alias starts; call the subcommand itself');
  const template = rest.some((arg) => abbreviates(arg, '--template', 3)) || config.some((setting) => /^init\.templatedir/i.test(setting));
  if (subcommand === 'init' && template) found.push('git init with a template puts hooks in .git/hooks; forbidden without the owner');
  return found;
}

/**
 * Whether `git config <rest>` only reads; unknown options and forms count as writing (fail closed).
 * @param {readonly string[]} rest
 */
export function configReadsOnly(rest) {
  let action = false;
  let index = 0;
  // Git reads options only before the first operand; everything after it is an operand (`git config k v -l` sets k).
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
  // The old form reads with exactly one key; a key always has a dot, the subcommands (set, edit, …) do not.
  return operands.length === 1 && first.includes('.');
}

/** @param {readonly string[]} rest */
function setsHooksPath(rest) {
  const reading = rest.some((arg) => ['--get', '--get-all', '--list', '-l', '--get-regexp'].includes(arg));
  return !reading && rest.some((arg) => /^core\.hookspath$/i.test(arg));
}

/**
 * A refspec that writes origin/main or the remote origin, also from origin (`git fetch origin main` is allowed);
 * `--refmap` and `--stdin` give refspecs in another place.
 * @param {readonly string[]} rest
 */
function fetchMovesBase(rest) {
  if (rest.some((arg) => abbreviates(arg, '--refmap', 5) || abbreviates(arg, '--stdin', 4))) return true;
  // `tag X` is the refspec refs/tags/X:refs/tags/X.
  const words = rest.filter((arg) => !arg.startsWith('-'));
  if (words.some((arg, index) => words[index - 1] === 'tag' && writesTrusted(arg))) return true;
  return rest.some((arg) => !arg.startsWith('-') && writesTrusted(arg) && arg.includes(':'));
}

/** A refspec or ref whose destination is origin/main, or a branch or tag of that name. @param {string} spec */
function writesTrusted(spec) {
  return canName(spec, ORIGIN_MAIN_NAMES) || TRUSTED_NAME.test(spec.slice(spec.lastIndexOf(':') + 1).replace(/^\+/, ''));
}

// The options of `git push` whose value can be the next word.
const PUSH_VALUES = ['--repo', '--push-option', '--receive-pack', '--exec', '--recurse-submodules'];

/** The words of a push that are the remote and the refspecs: no option and no value of one. @param {readonly string[]} rest */
function pushOperands(rest) {
  const isValue = (/** @type {string} */ before) =>
    /^-[^-o]*o$/.test(before) || (!before.includes('=') && PUSH_VALUES.some((full) => abbreviates(before, full, 4)));
  return rest.filter((arg, index) => !arg.startsWith('-') && !isValue(rest[index - 1] ?? ''));
}

/** A push that can write origin/main; a bare `origin` in front of the refspecs is the remote. @param {readonly string[]} rest */
function pushMovesBase(rest) {
  const operands = pushOperands(rest);
  const named = [...operands.filter((arg) => arg.toLowerCase() !== 'origin'), ...operands.slice(1)];
  return named.some(writesTrusted);
}

/**
 * main as destination in any spelling git completes, also by a pattern, `:`, `@` or an option that sends every branch.
 * @param {readonly string[]} rest
 * @param {string} branch
 */
function pushesMain(rest, branch) {
  if (rest.some((arg) => ['--all', '--mirror', '--branches'].some((full) => abbreviates(arg, full, 3)))) return true;
  // A push of the current branch sends main on main, and may do so when git names no branch or a detached HEAD.
  const onMain = ['main', '', 'HEAD'].includes(branch);
  if (onMain && pushOperands(rest).length <= 1) return true;
  if (onMain && pushOperands(rest).some((spec) => /^\+?(?:HEAD|@)$/.test(spec))) return true;
  // As a destination every word counts, also the value of an option; with --repo the first one can be a refspec too.
  const words = rest.filter((arg) => !arg.startsWith('-'));
  const refspecs = words.slice(rest.some((arg) => abbreviates(arg, '--repo', 5)) ? 0 : 1);
  return refspecs.some((spec) => {
    const plain = spec.replace(/^\+/, '');
    return plain === ':' || canName(plain, MAIN_NAMES);
  });
}

// Git accepts every unique prefix of a long option: everything from `--forc` on is --force, --force-with-lease[=…] or
// --force-if-includes. `--fo`/`--for` are ambiguous with --follow-tags and git refuses them itself; --follow-tags must pass.
const FORCE_OPTIONS = /^--forc/;
const PUSH_OPTIONS_WITH_VALUE = new Set(['--push-option', '--repo', '--receive-pack', '--exec']);

/**
 * `--force`, `--force-with-lease[=…]`, `--force-if-includes`, `-f` (also in a cluster such as `-uf`) or a refspec with `+`.
 * @param {readonly string[]} rest
 */
function forcePushes(rest) {
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] ?? '';
    if (FORCE_OPTIONS.test(arg) || arg.startsWith('+')) return true;
    if (PUSH_OPTIONS_WITH_VALUE.has(arg)) index += 1;
    else if (/^-[^-]/.test(arg)) {
      // `-o <optie>`: what is after `o` in the cluster is the value, no flag; `-uo` takes the next argument.
      const [flags = ''] = arg.slice(1).split('o');
      if (flags.includes('f')) return true;
      if (arg.endsWith('o')) index += 1;
    }
  }
  return false;
}

const GH_ISSUE_WRITES = new Set(['create', 'new', 'edit', 'close', 'reopen', 'delete', 'transfer', 'lock', 'unlock', 'pin', 'unpin', 'comment', 'develop']);
const GH_ISSUE_READS = new Set(['list', 'ls', 'view', 'status']);
// gh flags without a value; with every other flag without `=` cobra takes the next word as value.
const GH_BOOL_FLAGS = new Set(['--help', '-h', '--version']);
const GH_ISSUE_WRITE_TEXT = new RegExp(`\\bgh\\b.*\\bissue\\b.*\\b(?:${[...GH_ISSUE_WRITES].join('|')})\\b`);
// Programs that run another command; the role gate does not see that command as a segment of its own.
const COMMAND_RUNNERS = new Set(['xargs', 'eval', 'find']);
// The built-in gh groups; another first word is an alias (`gh alias set ic 'issue create'`) or extension.
const GH_GROUPS = new Set(['agent-task', 'alias', 'api', 'attestation', 'auth', 'browse', 'cache', 'codespace', 'completion', 'config', 'copilot', 'extension', 'gist', 'gpg-key', 'help', 'issue', 'label', 'licenses', 'org', 'pr', 'preview', 'project', 'release', 'repo', 'ruleset', 'run', 'search', 'secret', 'ssh-key', 'status', 'variable', 'version', 'workflow', '--help', '-h', '--version']);

/**
 * The words gh reads as a command, as cobra finds them: a flag without `=` takes the next word as value
 * (`gh --duplicate-of 3 issue close 1`), except `--help`/`-h`/`--version`. So values of options are no subcommand.
 * @param {readonly string[]} args
 */
function ghCommandWords(args) {
  /** @type {string[]} */
  const words = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--') break;
    if (arg === '' || arg === '-') continue; // cobra skips empty words; `-` is stdin, no command
    if (!arg.startsWith('-')) words.push(arg);
    else if (!arg.includes('=') && !GH_BOOL_FLAGS.has(arg) && !/^-[^-]./.test(arg)) index += 1;
  }
  return words;
}

/**
 * The write action of `gh issue <subcommando>` (`new` is the built-in alias of `create`), or empty. An unknown
 * subcommand counts as writing; rather one question too many than a bypass.
 * @param {readonly string[]} args
 */
function ghIssueAction(args) {
  const [group, action = ''] = ghCommandWords(args);
  if (group !== 'issue' || action === '' || GH_ISSUE_READS.has(action)) return '';
  return action === 'new' ? 'create' : action;
}

/**
 * A gh issue write action the role gate does not see as a command of its own: in `$( )` or backticks, in `sh -c`/`-lc`,
 * or behind a program that runs a command (`xargs`, `eval`) or a wrapper (`setsid`, `stdbuf`).
 * @param {string} program
 * @param {readonly string[]} args
 */
function hiddenGhIssue(program, args) {
  const shell = SHELLS.has(program) && args.some((arg) => /^-[a-z]*c[a-z]*$/.test(arg));
  if (shell || COMMAND_RUNNERS.has(program) || COMMAND_WRAPPERS.has(program)) return GH_ISSUE_WRITE_TEXT.test(args.join(' '));
  // The parser splits backticks without quotes over several words; then check the whole command.
  if (args.some((arg) => arg.includes('`'))) return GH_ISSUE_WRITE_TEXT.test(args.join(' '));
  return args.some((arg) => /\$\(/.test(arg) && GH_ISSUE_WRITE_TEXT.test(arg));
}

/**
 * Subagent: a gh alias can hide any call, so no `gh alias set|import` and no unknown first word.
 * @param {readonly string[]} args
 */
function ghAliasReason(args) {
  const [first = ''] = ghCommandWords(args);
  if (first === 'alias' && args.some((arg) => arg === 'set' || arg === 'import'))
    return 'subagent: gh alias set/import can hide a writing command (ADR 0059)';
  if (first !== '' && !GH_GROUPS.has(first)) return `subagent: gh ${first} is not a built-in gh group (alias or extension; ADR 0059)`;
  return '';
}

/**
 * Learning loop (ADR 0059, spec leerlus): a lesson is written only through `pnpm issue:lesson` (spec issue-leerpunt),
 * so the read and lesson forms of `gh issue` are replaced forms (`replacedFormReasons`). Here the rest: a hidden write,
 * the alias rule of a subagent and the actions without a row (`reopen`, `delete`, `lock`, …): ask for the main session,
 * refused for a subagent.
 * @param {readonly string[]} argv @param {string} role @param {Decision} decision
 */
function ghIssue(argv, role, decision) {
  const [word = '', ...args] = argv;
  const program = programName(word);
  if (hiddenGhIssue(program, args)) {
    gate(decision, { role, id: 'gh-issue' }, `gh issue inside ${program} (string, substitution or wrapper): the role gate does not look in there; a lesson is written with pnpm issue:lesson (ADR 0059). ${CARD}`);
    return;
  }
  const alias = program === 'gh' && role !== 'hoofdsessie' ? ghAliasReason(args) : '';
  if (alias !== '') refuse(decision, 'gh-issue', alias);
  const action = program === 'gh' ? ghIssueAction(args) : '';
  if (action === '' || replacedFormReasons(['issue', action], args).length > 0) return;
  if (role !== 'hoofdsessie') refuse(decision, 'gh-issue', `subagent: gh issue ${action} is done only by the main session (ADR 0059)`);
  else decision.ask.push(`gh issue ${action} outside the lesson forms: the owner confirms it (ADR 0101)`);
}

const SELF_REVIEW_API = /\/(?:labels|reviews|statuses|check-runs|check-suites)\b|\/requested_reviewers\b/;

/**
 * Without `-R x`, `--repo x` and `--repo=x`, which gh accepts before or after group and action (`gh -R o/r pr merge`),
 * and without empty words, which cobra skips when finding the command (`gh "" api …`). An empty word after a flag without
 * `=` stays: it can be the value of that flag (`gh api -f "" -X POST …`).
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
 * For every role, also the main session: self-review, PR labels, merging (WS-04), deleting a repository, aliases and
 * unreadable API input.
 * @param {readonly string[]} rawArgs
 * @param {readonly string[]} [expanded] words with shell expansion (`Command.expanded` from shell.mjs)
 * @returns {string[]}
 */
export function ghForbidden(rawArgs, expanded = []) {
  const args = withoutRepo(rawArgs);
  const [group = '', action = ''] = args;
  // The PR action comes from `ghCommandWords`, as cobra finds it, also after options (`gh pr --body x review 1`, lesson #399).
  // On `rawArgs`: `withoutRepo` also removes a `-R` that is the value of an earlier option (`gh pr --body -R review 1`).
  const [, prAction = ''] = ghCommandWords(rawArgs);
  /** @type {string[]} */
  const found = [];
  if (group !== '' && !GH_GROUPS.has(group)) found.push(`gh ${group}: unknown command (possibly an alias), refused for every role`);
  if (group === 'alias' && (action === 'set' || action === 'import')) found.push('gh alias set/import: an alias bypasses the role gate');
  if (group === 'pr' && prAction === 'review') found.push('gh pr review: the agent never approves itself (AGENTS.md)');
  found.push(...ownerOnly(rawArgs));
  const calls = group === 'api' ? apiCalls(rawArgs) : [];
  found.push(...new Set(calls.flatMap((api) => apiForbidden(api, expanded))));
  if ((group === 'pr' && prAction === 'merge') || calls.some(apiMerges))
    found.push('only the owner merges (also auto-merge), for every role (WS-04)');
  return found;
}

/**
 * The words after `gh api` in both readings: without `-R x`, and as typed, where a `-R` can be the value of an earlier
 * option (`-t -R -f …`). `gh api` itself has no `-R`, so the second one is what `gh` reads; both must pass.
 * @param {readonly string[]} rawArgs
 */
function apiCalls(rawArgs) {
  const start = rawArgs.findIndex((_, index) => withoutRepo(rawArgs.slice(0, index + 1))[0] === 'api');
  return [withoutRepo(rawArgs).slice(1), rawArgs.slice(start + 1)].map(apiCall);
}

/** What `gh api` may not do, for every role; merging stands in `ghForbidden`. @param {ApiCall} api @param {readonly string[]} expanded */
function apiForbidden(api, expanded) {
  const found = apiUnreadable(api, expanded);
  if (apiDeletesRepository(api)) found.push(REPO_DELETE_REASON);
  if (apiMovesMain(api)) found.push('gh api: deleting or moving main is forbidden, for every role');
  if (apiWritesSelfReview(api)) found.push('gh api: only the owner sets labels, reviews and statuses');
  if (apiLabelsOne(api)) found.push(ONE_LABEL_REASON);
  if (apiResolvesThread(api)) found.push(RESOLVE_REPLACED);
  if (apiWritesReviewComment(api))
    found.push('gh api: only the owner changes or deletes a review comment, for every role (ADR 0098)');
  return found;
}

const REPO_DELETE_REASON =
  'deleting a repository cannot be undone, so no role does it; the owner does it in the settings on GitHub (R-ROLE-08)';
// The repository itself, not an address below it; any letter case, as no other address has this form.
const ONE_REPOSITORY = /^(?:repos\/[^/]+\/[^/]+|repositories\/[^/]+)$/i;

/**
 * What only the owner does, read from the command: a PR label, and `gh repo delete`, also behind options; a `delete`
 * further on does not count (AC-32). @param {readonly string[]} args
 */
function ownerOnly(args) {
  const [group, action] = ghCommandWords(args);
  const found = setLabel(args) ? ['only the owner sets a PR label, for every role (R-ROLE-08)'] : [];
  if (group === 'repo' && action === 'delete') found.push(REPO_DELETE_REASON);
  return found;
}

/** `gh api` that sends DELETE to a repository (AC-31). @param {ApiCall} api */
function apiDeletesRepository({ endpoint, options }) {
  const method = options.findLast(({ name }) => name === 'method')?.value ?? '';
  const [filePath = ''] = endpoint.split(/[?#]/, 1);
  return method.toUpperCase() === 'DELETE' && ONE_REPOSITORY.test(filePath);
}

// `-l`, also in a cluster (`-dl`, `-lbug`), and `--label`, `--add-label`, `--remove-label` (pflag knows no abbreviations).
const PR_LABEL = /^(?:-[a-zA-Z]*l|--(?:label|add-label|remove-label)(?:=|$))/;
// `gh issue edit` also labels a PR (same numbers); `gh issue create --label leerpunt` does not fall under it (ADR 0059).
const ISSUE_LABEL = /^--(?:add-label|remove-label)(?:=|$)/;

/**
 * Does the command put or remove a label on a PR: `gh pr create|new|edit` or `gh issue edit` with a label option,
 * wherever it stands (also before the action, `gh pr -l x create`). The action comes from `ghCommandWords`, as cobra
 * finds it; an option value that counts as a word (`-dl x`) only makes the check stricter.
 * @param {readonly string[]} args
 */
function setLabel(args) {
  const [group = '', ...rest] = ghCommandWords(args);
  if (group === 'pr' && rest.some((word) => ['create', 'new', 'edit'].includes(word))) return args.some((arg) => PR_LABEL.test(arg));
  return group === 'issue' && rest.includes('edit') && args.some((arg) => ISSUE_LABEL.test(arg));
}

const MERGE_API = /\/(?:auto-)?merges?\/?(?:[?#]|$)/;
const MERGE_MUTATION = /\b(?:mergePullRequest|enablePullRequestAutoMerge|mergeBranch|enqueuePullRequest)\b/;

/**
 * `gh api` to …/merge or …/auto-merge (every method) or a GraphQL mutation that merges or queues a PR for it.
 * @param {ApiCall} api
 */
function apiMerges({ endpoint, args }) {
  if (isGraphql(endpoint)) return args.some((arg) => MERGE_MUTATION.test(arg));
  return MERGE_API.test(endpoint);
}

/** The replaced GraphQL mutation (spec github-route). @param {ApiCall} api */
function apiResolvesThread({ endpoint, args }) {
  return isGraphql(endpoint) && args.some((arg) => /\bresolveReviewThread\b/.test(arg));
}

/** @param {ApiCall} api */
function apiWritesSelfReview(api) {
  // `minimizeComment` (and with it `unminimizeComment`): a bot finding does not disappear from view unseen (ADR 0098).
  if (isGraphql(api.endpoint))
    return api.args.some((arg) => /mutation[\s\S]*(?:Review|Label|Status|CheckRun|minimizeComment)/i.test(arg)) || labelsByVariable(api);
  return apiMutates(api) && SELF_REVIEW_API.test(api.endpoint);
}

/** A mutation with a field whose name holds `label` (AC-27): the names inside a GraphQL input are fixed. @param {ApiCall} api */
function labelsByVariable({ args, options }) {
  return args.some((arg) => /\bmutation\b/i.test(arg)) &&
    options.some(({ name, value }) => NAMED_FIELDS.has(name) && /label/i.test(value.split('=', 1)[0] ?? ''));
}

/**
 * Whether the name of a field (up to the first `=`) is a plain word, with `[…]` parts at most, and not `reserved`.
 * @param {string} value @param {string} reserved
 */
function plainName(value, reserved) {
  const [, first] = /^(\w+)(?:\[[\w-]*\])*$/.exec(value.split('=', 1)[0] ?? '') ?? [];
  return first !== undefined && first.toLowerCase() !== reserved;
}

// One issue or pull request, before the query; the last segment is any text, as GitHub reads `1720abc` as 1720.
const ONE_ISSUE = /^(?:repos\/[^/]+\/[^/]+|repositories\/[^/]+)\/(?:issues|pulls)\/[^/]+$/;
const ONE_LABEL_REASON =
  'gh api: a write to one issue or pull request with a labels field, --input, a query or a field name that is not a plain word can set labels, and only the owner does that (R-ROLE-08); give each field with -f or -F';

/** A writing call on one issue or pull request that can set labels (AC-19, AC-20). @param {ApiCall} api */
function apiLabelsOne(api) {
  const [filePath = ''] = api.endpoint.split(/[?#]/, 1);
  if (!ONE_ISSUE.test(filePath) || !apiWrites(api)) return false;
  return /^[^#]*\?/.test(api.endpoint) ||
    api.options.some(({ name, value }) => name === 'input' || (NAMED_FIELDS.has(name) && !plainName(value, 'labels')));
}

// One review comment (`pulls/comments/<id>`); the reply route `pulls/<nr>/comments/<id>/replies` falls outside it (ADR 0098).
const REVIEW_COMMENT_API = /(?:^|\/)pulls\/+comments\/+[^/?#]+\/*(?:[?#]|$)/i;

/** A writing `gh api` call on a review comment: changing or deleting (ADR 0098, AC-10). @param {ApiCall} api */
function apiWritesReviewComment(api) {
  return apiMutates(api) && REVIEW_COMMENT_API.test(api.endpoint);
}

// In an endpoint every `$`, `\` or backtick is unreadable; in a GraphQL query only expansion (`$(`, `${`, backtick, `\`,
// or `$` outside single quotes): `query($n:Int!)` inside single quotes is a plain variable.
const UNREADABLE = /[$\\`]/;
const UNREADABLE_QUERY = /[`\\]|\$[({]/;

/**
 * Fail closed for every role: a GraphQL query that is not literal (expansion, a file through -F, `--input`) can be any
 * mutation, and an unreadable endpoint with a writing call can be …/merge, …/reviews or …/labels.
 * @param {ApiCall} api
 * @param {readonly string[]} expanded
 * @returns {string[]}
 */
function apiUnreadable(api, expanded) {
  const { endpoint, options, unreadable, branch } = api;
  // The field `query`, or a field whose name is not a plain other one (`[query]`, `Query`, `-f "$K=…"`).
  const query = options.filter(({ name, value }) => FIELDS.has(name) && !plainName(value, 'query'));
  const hidden = (/** @type {ApiOption} */ { name, value, word }) =>
    expanded.includes(word) || UNREADABLE_QUERY.test(value) || /^[^=]*=@/.test(value) || /^-[a-zA-Z]+=@/.test(word) ||
    (name === 'field' && FILLED_BRANCH.test(value));
  if (isGraphql(endpoint) && (options.some(({ name }) => name === 'input') || query.some(hidden)))
    return ['gh api graphql with a non-literal query ($(…), shell variable, \\, @file or --input) is forbidden, for every role'];
  if ((unreadable && apiMutates(api)) || (branch && apiWrites(api)))
    return ['gh api: a writing call to an unreadable endpoint is forbidden, for every role'];
  return [];
}

// What a subagent may do with `gh api`: only options that write or send nothing (`-H` only as Accept header).
const API_READ_OPTIONS = new Set(['jq', 'paginate', 'include', 'silent']);

/**
 * Reading through `gh api` for a subagent: a readable REST endpoint, no GraphQL and only known reading options.
 * @param {ApiCall} api
 */
function apiReads({ endpoint, options, unreadable }) {
  return endpoint !== '' && !unreadable && !isGraphql(endpoint) &&
    options.every(({ name, value }) => API_READ_OPTIONS.has(name) || (name === 'header' && /^accept:/i.test(value)));
}

/** @param {NormalEndpoint} endpoint */
function isGraphql(endpoint) {
  return /^graphql(?:[?#]|$)/i.test(endpoint);
}

const NAMED_FIELDS = new Set(['field', 'raw-field']);
const FIELDS = new Set([...NAMED_FIELDS, 'input']);
// gh fills in the branch after the check (in the endpoint and in the value of `-F`), so the gate does not know the target.
const FILLED_BRANCH = /\{branch\}|:branch\b/;

// `…/git/refs/heads/main` or `…/branches/main/rename` at the end of a normalized endpoint (spec cloud-netwerkvorm,
// Ontwerp punt 5, AC-14).
const MAIN_REF = /(?:^|\/)(?:git\/refs\/heads\/main|branches\/main\/rename)$/i;

/** A writing `gh api` call (non-GET or with fields) on the ref `main`, before the query (cloud-netwerkvorm/AC-13). @param {ApiCall} api */
function apiMovesMain(api) {
  return MAIN_REF.test(api.endpoint.replace(/[?#].*$/s, '')) && apiMutates(api);
}

/**
 * Every `%XX` to its character, repeated until nothing changes any more, except `%3F` and `%23`: decoded they would look
 * like the start of a query, while for GitHub they are characters in a name.
 * @param {string} text @returns {string}
 */
function decodeEscapes(text) {
  const decoded = text.replace(/%(?!3f|23)([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(String(hex), 16)));
  return decoded === text ? text : decodeEscapes(decoded);
}

/** @typedef {string & { readonly normal: true }} NormalEndpoint */

/**
 * The one form of a `gh api` endpoint that every check gets (spec gh-endpoint-form): without host, escapes, dot segments,
 * repeated or closing slashes, leading `/` and `api/v3/`. The query and fragment stay as typed, as do letter case and
 * placeholders.
 * @param {string} raw @returns {NormalEndpoint}
 */
function normalEndpoint(raw) {
  const [, before = '', after = ''] = /^([^?#]*)(.*)$/s.exec(raw) ?? [];
  const decoded = decodeEscapes(before.replace(/^https?:\/\/[^/]*/i, ''));
  const resolved = path.posix.normalize(`/${decoded}`).replace(/^\/|\/$/g, '').replace(/^api\/(?:v3\/)?/i, '');
  return /** @type {NormalEndpoint} */ (resolved + after);
}

// A `..` segment anywhere or a closing `.` segment: how GitHub handles the first is not measured.
const UNREADABLE_SEGMENT = /(?:^|\/)\.\.(?:\/|$)|(?:^|\/)\.\/*$/;

/** Judged on the typed word, before normalizing. @param {string} typed */
function unreadableEndpoint(typed) {
  const [filePath = ''] = typed.split(/[?#]/, 1);
  return UNREADABLE.test(typed) || UNREADABLE_SEGMENT.test(decodeEscapes(filePath));
}

/** REST with a method other than GET or with fields/input (gh then sends POST). @param {ApiCall} api */
function apiMutates({ options }) {
  const method = options.filter(({ name }) => name === 'method').at(-1)?.value ?? 'GET';
  return method.toUpperCase() !== 'GET' || options.some(({ name }) => FIELDS.has(name));
}

/**
 * A write as `gh` sends it: a given method other than GET, or no method and a field or `--input` (with `-X GET` the
 * fields go in the query). @param {ApiCall} api
 */
function apiWrites({ options }) {
  const method = options.filter(({ name }) => name === 'method').at(-1)?.value;
  return method === undefined ? options.some(({ name }) => FIELDS.has(name)) : method.toUpperCase() !== 'GET';
}

/**
 * @typedef {{ name: string, value: string, word: string }} ApiOption `word`: the argument the value was in.
 * @typedef {{ endpoint: NormalEndpoint, unreadable: boolean, branch: boolean, options: ApiOption[], args: readonly string[] }} ApiCall
 * `args`: the arguments, with the endpoint word in its normal form. `branch`: the typed endpoint holds a branch placeholder.
 */

// Short options of gh api with their long name; the long names in API_VALUES take a value.
const API_SHORT = new Map([['X', 'method'], ['H', 'header'], ['f', 'raw-field'], ['F', 'field'], ['q', 'jq'], ['t', 'template'], ['p', 'preview'], ['i', 'include']]);
const API_VALUES = new Set(['method', 'header', 'raw-field', 'field', 'input', 'jq', 'template', 'preview', 'hostname', 'cache']);

/**
 * Reads `gh api` arguments: options (also clusters such as `-iX PUT`, `-XPUT`, `-ftitle=x`, `--method=PUT`) and the
 * endpoint, in the form of `normalEndpoint`.
 * @param {readonly string[]} args
 * @returns {ApiCall}
 */
function apiCall(args) {
  /** @type {ApiOption[]} */
  const options = [];
  let at = -1;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    const next = args[index + 1] ?? '';
    // Behind `--` nothing is an option any more, whatever it starts with.
    if (arg === '--') {
      if (at === -1) at = index + 1;
      break;
    }
    const [long = '', ...inline] = arg.slice(2).split('=');
    const taken = arg.startsWith('--')
      ? pushOption(options, { name: long, value: inline.join('='), word: arg }, inline.length === 0 ? next : null)
      : arg.startsWith('-') && arg.length > 1 ? shortCluster(options, arg, next) : null;
    if (taken === true) index += 1;
    else if (taken === null && at === -1) at = index;
  }
  const typed = args[at] ?? '';
  const endpoint = normalEndpoint(typed);
  const normalArgs = args.map((arg, index) => (index === at ? endpoint : arg));
  return { endpoint, unreadable: unreadableEndpoint(typed), branch: FILLED_BRANCH.test(typed), options, args: normalArgs };
}

/**
 * Adds an option; takes `next` as value when the option asks for one and has none yet. Returns whether `next` is used up.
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
 * A cluster of short options; an option with a value takes the rest of the cluster or otherwise the next argument. As
 * `gh`, it drops one `=` before an attached value (`-X=PATCH`, `-f=title=x`).
 * @param {ApiOption[]} options
 * @param {string} arg
 * @param {string} next
 */
function shortCluster(options, arg, next) {
  for (let index = 1; index < arg.length; index += 1) {
    const flag = arg[index] ?? '';
    const name = API_SHORT.get(flag) ?? flag;
    const rest = arg.slice(index + 1);
    const value = rest.replace(/^=(?=.)/s, '');
    if (API_VALUES.has(name)) return pushOption(options, { name, value, word: arg }, rest === '' ? next : null);
    options.push({ name, value: '', word: arg });
    // `-i=t`: the text behind the `=` belongs to this option, so the word ends here.
    if (value !== rest) break;
  }
  return false;
}

// ---------- network form (spec cloud-netwerkvorm) ----------

// Ontwerp punt 3: the MCP tools that write files to GitHub, under every server name (AC-15: `mcp__github__…`,
// `mcp__plugin_engineering_github__…`); `create_pull_request` falls outside it (ADR 0078 point 4).
const MCP_WRITE = /^mcp__.+__(?:push_files|create_or_update_file|delete_file)$/;
// AC-16: the reason of the main rule for `git push`; with this reason the network form gives no second message.
const PUSH_MAIN_REASON = 'push to main is forbidden; open a PR';
const MCP_WRITE_REASON = 'Push with `git push origin HEAD` as a separate command; this route skips lefthook';
const NETWORK_SANDBOX =
  'outside this form it runs in the sandbox, without the token proxy and signing service (docs/ENVIRONMENT.md, "Cloud: commit, push, PR and evidence")';
// These prefixes have their own rule (`decideKitScript`).
const NETWORK_OWN_LINE = new Set(KIT_SCRIPTS.map(({ word }) => `pnpm ${word}`));
const GH_DELETE_FORM = 'gh api -X DELETE "repos/{owner}/{repo}/git/refs/heads/<branch>"';
// Substitution, process substitution or heredoc/herestring: then the command matches no pattern.
const NETWORK_UNCERTAIN = /\$\(|`|<\(|>\(|<</;
// `git push --delete|-d` (also in a cluster) or a refspec with an empty source (`:x`, `+:x`).
const PUSH_REMOVES = /^(?:--delete|-[a-zA-Z]*d[a-zA-Z]*|\+?:.+)$/;

/**
 * @typedef {{ text: string, words: string[], open: boolean, prefix: string[] }} NetworkPattern `text`: the pattern
 *   as in the settings; `words`: the pattern without a closing ` *`; `open`: that ` *` was there (zero or more further
 *   words); `prefix`: the words before ` *`, otherwise the first two words.
 * @typedef {{ program: string, sub: string, rest: readonly string[] }} NetworkCore
 */

/** @param {string} pattern @returns {NetworkPattern} */
function readPattern(pattern) {
  const all = pattern.trim().split(/\s+/);
  const open = all.length > 1 && all.at(-1) === '*';
  const words = open ? all.slice(0, -1) : all;
  return { text: pattern, words, open, prefix: open ? words : words.slice(0, 2) };
}

/**
 * Spec cloud-netwerkvorm (Ontwerp punt 2): a command that hits the prefix of a pattern from `ctx.networkForms` (program
 * and subcommand in a segment, also in a group, compound or substitution) must match a pattern with that prefix as a
 * whole; otherwise a deny for every role, with the form in the reason. `texts`: every command that `decideCommand`
 * judged, so also those in a substitution and in a text for a shell.
 * @param {{ command: string, texts: readonly string[] }} judged @param {Ctx} ctx @param {Decision} decision
 */
function decideNetworkForm({ command, texts }, ctx, decision) {
  const patterns = (ctx.networkForms ?? []).map(readPattern).filter(({ prefix }) => !NETWORK_OWN_LINE.has(prefix.join(' ')));
  if (patterns.length === 0) return;
  const cores = texts.flatMap((text) => parseCommands(text)).map(networkCore);
  /** @type {Map<string, NetworkPattern[]>} */
  const touched = new Map();
  for (const pattern of patterns) {
    const key = pattern.prefix.join(' ');
    if (cores.some((core) => touchesPrefix(core, pattern.prefix))) touched.set(key, [...(touched.get(key) ?? []), pattern]);
  }
  for (const [key, group] of touched) {
    if (group.some((pattern) => matchesPattern(command, pattern))) continue;
    if (key === 'git push' && decision.deny.includes(PUSH_MAIN_REASON)) continue;
    const removes = key === 'git push' && cores.some(({ program, sub, rest }) =>
      program === 'git' && sub === 'push' && rest.some((arg) => PUSH_REMOVES.test(arg)));
    const local = ctx.localNetworkForms;
    const missing = local === undefined ? [] : group.map(({ text }) => text).filter((text) => !local.includes(text));
    const drift = missing.length === 0 ? '' : `; ${networkDrift(missing)}`;
    const partly = cores.length > 1 ? `; ${NETWORK_PARTLY}` : '';
    refuse(decision, 'network-form', `${networkReason(key, group, removes)}${drift}${partly}`);
  }
}

// Spec rolhek-leerpunten/AC-8: a refusal stops the whole command, also the parts that are no network form.
const NETWORK_PARTLY =
  'nothing of this command ran, the other parts neither: run each part as its own call (spec rolhek-leerpunten/AC-8)';

/**
 * Spec rolhek-leerpunten/AC-6 (#962): the local settings miss patterns of the hit group, so the demanded form also runs
 * in the sandbox. @param {readonly string[]} missing
 */
function networkDrift(missing) {
  return `sandbox.excludedCommands of your local .claude/settings.json and settings.local.json lacks: ${missing.join(', ')}, so this form runs in the sandbox too; the owner updates the main checkout to main (docs/ENVIRONMENT.md, "Grens van de sandbox") (spec rolhek-leerpunten/AC-6)`;
}

/**
 * Program (without path, assignments and wrappers) and subcommand of a segment: for git from `gitSubcommand`, for pnpm
 * the script (`pnpmScript`), for gh the first command word, otherwise the first word that is no option.
 * @param {Command} segment @returns {NetworkCore}
 */
function networkCore(segment) {
  const [word = '', ...args] = splitCommand(segment.words).argv;
  const program = programName(word);
  if (program === 'git') {
    const { subcommand, rest } = gitSubcommand(args);
    return { program, sub: subcommand, rest };
  }
  if (program === 'pnpm') return { program, sub: pnpmScript(args), rest: [] };
  if (program === 'gh') return { program, sub: ghCommandWords(withoutRepo(args))[0] ?? '', rest: [] };
  return { program, sub: args.find((arg) => !arg.startsWith('-')) ?? '', rest: [] };
}

/** @param {NetworkCore} core @param {readonly string[]} prefix */
function touchesPrefix({ program, sub }, prefix) {
  const [name = '', subcommand] = prefix;
  return program === name.toLowerCase() && (subcommand === undefined || sub === subcommand);
}

/**
 * The pnpm script: the first word after the options (an option with a value takes the next word: `-C`/`--dir`,
 * `-F`/`--filter`, `--workspace` and the others of `pnpmCommand`; `--x=y` and an unknown option do not) and after an
 * optional `run`.
 * @param {readonly string[]} args @returns {string}
 */
function pnpmScript(args) {
  let index = 0;
  while ((args[index] ?? '').startsWith('-')) {
    const option = args[index] ?? '';
    index += PNPM_OPTIONS_WITH_VALUE.has(option) || option === '--workspace' ? 2 : 1;
  }
  const word = args[index] ?? '';
  return word === 'run' || word === 'run-script' ? pnpmScript(args.slice(index + 1)) : word;
}

/**
 * Does the whole command match the pattern: only words (no operator, redirect, group, heredoc or comment), no
 * substitution, and the words after shell parsing literally equal to the pattern; with ` *` words may follow.
 * @param {string} command @param {NetworkPattern} pattern
 */
function matchesPattern(command, { words, open }) {
  if (NETWORK_UNCERTAIN.test(command)) return false;
  // Both readings of spec rolhek-herstel/AC-4 must match (review N1).
  return [tokenize(command), tokenize(command, [], true)].every((tokens) => {
    if (tokens.some(({ kind }) => kind !== 'word') || !allTextRead(command, tokens)) return false;
    if (open ? tokens.length < words.length : tokens.length !== words.length) return false;
    return words.every((word, index) => tokens[index]?.value === word);
  });
}

/**
 * Every character of the command belongs to a token or is whitespace; so left-out text (a `#` comment) does not count as matching.
 * @param {string} command @param {readonly import('./shell.mjs').Token[]} tokens
 */
function allTextRead(command, tokens) {
  let position = 0;
  for (const { raw, value } of tokens) {
    const text = raw ?? value;
    const index = command.indexOf(text, position);
    if (index === -1 || command.slice(position, index).trim() !== '') return false;
    position = index + text.length;
  }
  return command.slice(position).trim() === '';
}

/**
 * The refusal text (Ontwerp punt 2): the patterns with this prefix, ` *` as ` …`; for `git commit` the form from
 * docs/ENVIRONMENT.md, and for a delete push also the gh api form (Ontwerp punt 5).
 * @param {string} key @param {readonly NetworkPattern[]} group @param {boolean} removes
 */
function networkReason(key, group, removes) {
  const form = key === 'git commit'
    ? 'git commit -F <file>'
    : group.map(({ words, open }) => `${words.join(' ')}${open ? ' …' : ''}`).join(' or ');
  const reason = `Network form: run this as a separate command in the form ${form}; ${NETWORK_SANDBOX}`;
  return removes ? `${reason}; you delete a remote branch with ${GH_DELETE_FORM}` : reason;
}
