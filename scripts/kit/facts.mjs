// Live facts (framework §8, ADR 0045): every role starts with these, not with what prose says.
// Usage: node scripts/kit/facts.mjs [gates|adr|specs|migrations|routes|permissions|error-codes|integrations|components|tokens|phase|recipes] [--all] [--json]
//        node scripts/kit/facts.mjs chapter <n>: the text before the first `## ` heading of docs/framework.md plus
//        chapter <n> (for 8 also 8a, 8b…; as `pnpm reading-path` counts); unknown: error message and exit 1 (ADR 0065).
//        node scripts/kit/facts.mjs path <path>: write level and decision from the path table, with the globs that give them
//        (ADR 0079), and who merges (`merge owner` or `merge main session`, spec agent-samenvoegen/AC-13).
//        node scripts/kit/facts.mjs route <path>...: the lowest allowed work route of these paths (spec minimum-route).
//        node scripts/kit/facts.mjs where <word...>: where something is in the code, without a word the areas; the
//        words stay as typed (spec code-map, code-map.mjs).
// Without a section everything; every role asks in step 1 of its agent file only for what it needs (.claude/agents/*.md).
// `specs` and `adr` show a capped list with a count line by default; `--all` shows everything (meting-stuurt/AC-5).
// The sections are in facts-sections.mjs, rendering and filters in facts-text.mjs; this file is only the CLI.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { knownFlags } from './flags.mjs';
import { toolchainProblemIn } from './toolchain.mjs';

// The safeguards first (lesson #462): a fresh cloud session that fails on the toolchain also hears that hooks or sandbox
// are missing. Only in Claude Code (AC-1); outside it safeguards.mjs is not even loaded.
if (process.env['CLAUDECODE'] === '1')
  try {
    const { monitorMessageIn } = await import('./safeguards.mjs');
    const message = monitorMessageIn(fileURLToPath(new URL('../..', import.meta.url)), process.env, Date.now());
    if (message !== null) console.error(message);
  } catch (error) {
    console.error(`⚠ monitoring cannot be checked: ${error instanceof Error ? error.message : String(error)}`);
  }

/** The checked arguments; after `where` the words stay as typed. An unknown flag stops with exit 2. @param {string[]} raw */
function checkedArgs(raw) {
  if (raw[0] === 'where') return raw;
  try {
    return knownFlags('facts.mjs', raw, ['--all', '--json']);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
}

// Before the flag parsing: every argument after `route` is a path, also one named like a section (minimum-route/AC-8).
if (process.argv[2] === 'route') {
  const { routeCommand } = await import('./route.mjs');
  const { code, stdout, stderr } = routeCommand(process.argv.slice(3));
  process.stderr.write(stderr);
  await new Promise((done) => process.stdout.write(stdout, done));
  process.exit(code);
}

const args = checkedArgs(process.argv.slice(2));

/** Prints a chapter of the rulebook (leesbudget/AC-4) and stops. @param {string | undefined} n */
async function chapter(n) {
  const { chapterText } = await import('./reading-path.mjs');
  const book = existsSync('docs/framework.md') ? readFileSync('docs/framework.md', 'utf8') : null;
  const text = book === null || n === undefined ? null : chapterText(book, n);
  if (text === null) {
    console.error(
      `Unknown chapter: ${n ?? '(none)'}. Usage: node scripts/kit/facts.mjs chapter <n>, with <n> a \`## <n>.\` heading of docs/framework.md`,
    );
    process.exit(1);
  }
  await new Promise((done) => process.stdout.write(text, done));
  process.exit(0);
}

if (args[0] === 'chapter') await chapter(args[1]);

/** Prints the level of one path from the path table (ADR 0079 point 7, spec padtabel AC-13) and stops. @param {string | undefined} rel */
async function pathLine(rel) {
  if (rel === undefined || rel === '') {
    console.error('Usage: node scripts/kit/facts.mjs path <path>');
    process.exit(1);
  }
  const { pathLevel } = await import('../../rails/hooks/lib/path-table.mjs');
  /** @type {ReturnType<typeof pathLevel>} */
  let level;
  /** @type {string[]} */
  let fromApp = [];
  let merge = '';
  try {
    // The loader and the merger come from the merge script's module (spec agent-samenvoegen/AC-17).
    const { readPathTable, mergedBy } = await import('./merge-door.mjs');
    // Spec app-padtabel: the app file from the worktree adds to the path table; an app source is called `<glob> (app)`.
    const parsed = readPathTable();
    const { table } = parsed;
    fromApp = parsed.fromApp;
    level = pathLevel(rel, table);
    // Spec agent-samenvoegen/AC-13: who merges, with the same function as the merge script.
    merge = mergedBy(rel, table).replace('main-session', 'main session');
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    console.error(/^\.claude\/gates(?:\.app)?\.json: /.test(text) ? text : `.claude/gates.json: ${text}`);
    process.exit(1);
  }
  /** @param {string[]} globs */
  const sources = (globs) => globs.map((glob) => (fromApp.includes(glob) ? `${glob} (app)` : glob)).join(', ');
  const write = `write ${level.write} (${sources(level.sources.write)})`;
  const decision = `decision ${level.decision} (${sources(level.sources.decision)})`;
  const line = `${rel}: ${write}, ${decision}, merge ${merge}\n`;
  await new Promise((done) => process.stdout.write(line, done));
  process.exit(0);
}

if (args[0] === 'path') await pathLine(args[1]);

const { ORDER, specsText, toText } = await import('./facts-text.mjs');
const wanted = args.filter((arg) => !arg.startsWith('--'));
const unknown = args[0] === 'where' ? [] : wanted.filter((name) => !ORDER.includes(name));
if (unknown.length > 0) {
  console.error(`facts.mjs: unknown subcommand ${unknown.join(', ')}; choose from: ${ORDER.join(', ')}`);
  process.exit(2);
}

// `chapter` and `path` above load no dependencies and so also work with a broken toolchain: the rulebook and the path
// table stay readable while the agent works out the repair. The Node version check is skipped for them too; they use
// only built-in modules. The sections below load typescript (catalog.mjs),
// so without node_modules a stack trace otherwise (docs/ENVIRONMENT.md).
// In the cloud the message names the environment cache as the cause (spec cloud-toolchain-zelfherstel/AC-11).
const problem = toolchainProblemIn(fileURLToPath(new URL('../..', import.meta.url)), {
  cloud: process.env['CLAUDE_CODE_REMOTE'] === 'true',
});
if (problem !== null) {
  console.error(problem);
  process.exit(1);
}

/** Answers `where` from the code map and stops (spec code-map). @param {string[]} rest */
async function whereAnswer(rest) {
  const { codeMap, write } = await import('./code-map.mjs');
  const answer = await codeMap(rest, { command: 'node scripts/kit/facts.mjs where', allFlag: '--all' });
  await write(answer);
  process.exit();
}

if (args[0] === 'where') await whereAnswer(args.slice(1));

const { codeSections, reservedAdrNumbers, readerSections, plain, worktree } = await import('./facts-sections.mjs');

const all = args.includes('--all');
const fromReader = (/** @type {import('./facts-sections.mjs').Reserved} */ reserved) =>
  readerSections(worktree, { all, reserved });

/** @type {Record<string, () => Promise<import('./facts-sections.mjs').Result> | import('./facts-sections.mjs').Result>} */
const sections = {
  ...codeSections,
  adr: plain(async () => fromReader(await reservedAdrNumbers()).adr()),
  // `--json` gives per spec { spec, status, progress, built, living }; the text only name and status (ADR 0104, AC-25).
  specs: () => {
    const json = fromReader({}).specs();
    return { json, content: specsText(json) };
  },
  phase: plain(() => fromReader({}).phase()),
  // Spec agent-recepten: the recipe card for the own runtime; `--all` shows both columns.
  recipes: async () => {
    const { CARD, recipesSection } = await import('./recipes.mjs');
    return recipesSection(worktree.read(CARD), { cloud: process.env['CLAUDE_CODE_REMOTE'] === 'true', all });
  },
};

const names = wanted.length > 0 ? wanted : ORDER;
const results = await Promise.all(names.map(async (name) => ({ name, ...(await sections[name]?.()) })));
const json = args.includes('--json');
if (json) {
  console.info(JSON.stringify(Object.fromEntries(results.map(({ name, json }) => [name, json])), null, 2));
} else {
  console.info(
    toText(
      results.map(({ name, heading, content }) => ({
        name,
        ...(heading === undefined ? {} : { heading }),
        content,
      })),
    ),
  );
}
// Lesson #966: the coverage of `specs` reads only tracked files; report what does not count because of that. On stderr:
// stdout stays the facts output itself (JSON with --json; `factsBytes` in meting-stuurt/AC-4 measures it).
if (names.includes('specs')) {
  const { untrackedMessage } = await import('./ac-coverage.mjs');
  const message = untrackedMessage('.');
  if (message !== null) console.warn(`⚠ ${message}`);
}
