// Budget of the factory: `pnpm check:budget [--json] [--write] [--help]` (refactor rollout step 3, Appendix A C7/C8).
// Measures factory size, product size (informational only), counts and agent models, and compares them with
// `.kit/budget.json`. Values only go down; raising one is an owner decision. Reading budgets are NOT here: `pnpm leespad`
// ratchets the route totals (C7) and its AGENTS.md/CLAUDE.md limits cover the always-loaded files.
// BLOCKING since decision D1 (spec floor-gate): in the template growth of a factory value (over, new) and any error
// exit 1; in an app it reports and exits 0 (an app's specs, ADRs and code are never refused). No targets (D3 open).
// Files that `.kit/floor.json` lists and the floor files themselves are no factory size (see split()).
// Product size is never reported as over budget and never blocks (C8 budgets only the factory).
// Tested in test/rails/budget.test.ts.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestFiles } from './starter-assemble.mjs';
import { naarSamenvatting } from './samenvatting.mjs';
import { inTemplate } from './template-release.mjs';

/** D1 landed: growth of a factory value fails the check (exit 1) in the template, and errors are not swallowed there. */
export const BLOCKING = true;

export const BUDGET_FILE = '.kit/budget.json';
/** Tracked files that are generated or the budget itself: not factory size. */
export const FACTORY_EXCLUDE = new Set(['pnpm-lock.yaml', 'db/schema.snapshot.sql', BUDGET_FILE]);
const FLOOR_FILE = '.kit/floor.json';
/** The floor list and the code that checks it: exempt, so adding a floor test or entry never grows the factory. */
const FLOOR_OWN = [FLOOR_FILE, 'scripts/kit/floor.mjs', 'scripts/kit/floor-tests.mjs', 'scripts/kit/floor-gate.mjs'];

/** The files that `.kit/floor.json` lists; throws when it cannot be read or parsed. @param {string} repo */
function floorFiles(repo) {
  const list = JSON.parse(readFileSync(path.join(repo, FLOOR_FILE), 'utf8'));
  const outcomes = typeof list === 'object' && list !== null ? list.outcomes : undefined;
  if (typeof outcomes !== 'object' || outcomes === null) throw new Error(`${FLOOR_FILE}: outcomes is missing`);
  return Object.values(outcomes).flatMap((entries) =>
    Array.isArray(entries) ? entries.flatMap((e) => (typeof e?.file === 'string' ? [e.file] : [])) : [],
  );
}
/** Generated files: counted nowhere, not even as product. */
const GENERATED = new Set(['db/schema.snapshot.sql']);
export const MODEL_RANK = ['haiku', 'sonnet', 'opus'];
export const EFFORT_RANK = ['low', 'medium', 'high', 'xhigh', 'max'];
/** Keys that are shown but never reported as over/new and never block. */
const INFORMATIONAL = /^product\./;

const HELP = `Usage: pnpm check:budget [--json] [--write] [--help]
  (none)   Table of recorded (.kit/budget.json) against measured values; growth fails (exit 1) in the template, an app only reports (exit 0).
  --json   The comparison as JSON.
  --write  Rewrite .kit/budget.json with the measured values (an owner decision when a value grows).
  --help   This explanation.
`;

/** @typedef {{ model: string, effort: string }} AgentModel */
/** @typedef {{ key: string, recorded: number | null, measured: number | null, status: 'equal' | 'over' | 'under' | 'new' | 'removed' | 'info' }} Row */

/** Position in a ranking, -1 when unknown. @param {readonly string[]} ranking @param {string} name */
export function rank(ranking, name) {
  return ranking.indexOf(name);
}

/** @param {number | null} recorded @param {number | null} measured @returns {Row['status']} */
function statusOf(recorded, measured) {
  if (recorded === null) return 'new';
  if (measured === null) return 'removed';
  if (measured === recorded) return 'equal';
  return measured > recorded ? 'over' : 'under';
}

/**
 * Compares recorded with measured numbers per key; new and removed keys are listed too. Informational keys
 * (product size) get status `info` unless equal.
 * @param {Record<string, number>} recorded @param {Record<string, number>} measured
 * @returns {Row[]}
 */
export function compare(recorded, measured) {
  const keys = [...new Set([...Object.keys(recorded), ...Object.keys(measured)])].sort();
  return keys.map((key) => {
    const r = recorded[key] ?? null;
    const m = measured[key] ?? null;
    const status = statusOf(r, m);
    return { key, recorded: r, measured: m, status: INFORMATIONAL.test(key) && status !== 'equal' ? 'info' : status };
  });
}

/** Agent models as comparable numbers: `model.<agent>` and `effort.<agent>` ranks. @param {Record<string, AgentModel>} agents */
export function modelRanks(agents) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const [name, { model, effort }] of Object.entries(agents)) {
    out[`model.${name}`] = rank(MODEL_RANK, model);
    out[`effort.${name}`] = rank(EFFORT_RANK, effort);
  }
  return out;
}

/** The frontmatter value of `key`. @param {string} text @param {string} key */
export function frontmatterValue(text, key) {
  const head = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
  return new RegExp(`^${key}:\\s*(\\S+)`, 'm').exec(head)?.[1] ?? '';
}

/** Entries of a directory matching `re`, sorted; [] when absent. @param {string} repo @param {string} dir @param {RegExp} re */
function listDir(repo, dir, re) {
  try {
    return readdirSync(path.join(repo, dir))
      .filter((n) => re.test(n))
      .sort();
  } catch {
    return [];
  }
}

/** Bytes of a file, 0 when absent. @param {string} repo @param {string} file */
function bytesOf(repo, file) {
  try {
    return statSync(path.join(repo, file)).size;
  } catch {
    return 0;
  }
}

/** @param {string} repo @param {readonly string[]} files */
function sizeOf(repo, files) {
  return { files: files.length, bytes: files.reduce((sum, f) => sum + bytesOf(repo, f), 0) };
}

/** Product set (tracked files of the manifest and `starter/`) and factory set, repo-relative. @param {string} repo */
export function split(repo) {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const tracked = new Set(out.split('\0').filter(Boolean));
  const manifest = new Set(manifestFiles(repo));
  const shipped = [...tracked].filter((f) => manifest.has(f) || f.startsWith('starter/'));
  const product = new Set(shipped.filter((f) => !GENERATED.has(f)));
  const floor = new Set([...FLOOR_OWN, ...floorFiles(repo)]);
  const factory = [...tracked].filter((f) => !product.has(f) && !FACTORY_EXCLUDE.has(f) && !floor.has(f));
  return { product: [...product].sort(), factory };
}

/** Counts of the factory parts. @param {string} repo */
function counts(repo) {
  const md = /\.md$/;
  const skills = listDir(repo, '.claude/skills', /^[^.]/).filter(
    (n) => bytesOf(repo, `.claude/skills/${n}/SKILL.md`) > 0,
  );
  const adrs = [...listDir(repo, 'docs/template/adr', md), ...listDir(repo, 'docs/adr', md)];
  const specs = [...listDir(repo, 'docs/template/specs', md), ...listDir(repo, 'docs/specs', md)];
  return {
    adrs: adrs.filter((n) => /^\d{4}-/.test(n)).length,
    specs: specs.filter((n) => !n.startsWith('_')).length,
    skills: skills.length,
    rules: listDir(repo, '.claude/rules', md).length,
    agents: listDir(repo, '.claude/agents', md).length,
    hookFiles: listDir(repo, '.claude/hooks', /^[^.]/).length,
  };
}

/** @param {string} repo @returns {Record<string, AgentModel>} */
function agentModels(repo) {
  return Object.fromEntries(
    listDir(repo, '.claude/agents', /\.md$/).map((n) => {
      const text = readFileSync(path.join(repo, '.claude/agents', n), 'utf8');
      return [
        n.replace(/\.md$/, ''),
        { model: frontmatterValue(text, 'model'), effort: frontmatterValue(text, 'effort') },
      ];
    }),
  );
}

/** Today's values in the shape of `.kit/budget.json` (without `$comment`). @param {string} repo */
export function measure(repo) {
  const { product, factory } = split(repo);
  return {
    product: sizeOf(repo, product),
    factory: sizeOf(repo, factory),
    counts: counts(repo),
    agents: agentModels(repo),
  };
}

/** Flat numeric view of a `measure()` result or of the file. @param {ReturnType<typeof measure>} w */
export function flatten(w) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const [k, v] of Object.entries(w.counts)) out[`count.${k}`] = v;
  out['product.files'] = w.product.files;
  out['product.bytes'] = w.product.bytes;
  out['factory.files'] = w.factory.files;
  out['factory.bytes'] = w.factory.bytes;
  return { ...out, ...modelRanks(w.agents) };
}

/** Readable value: model and effort ranks as names. @param {string} key @param {number | null} v */
export function label(key, v) {
  if (v === null) return '-';
  const ranking = key.startsWith('model.') ? MODEL_RANK : key.startsWith('effort.') ? EFFORT_RANK : null;
  return ranking?.[v] ?? String(v);
}

/** Table and over/under lines. @param {Row[]} rows */
export function render(rows) {
  const width = Math.max(3, ...rows.map((r) => r.key.length));
  const line = (/** @type {readonly string[]} */ [a = '', b = '', c = '', d = '']) =>
    `${a.padEnd(width)}  ${b.padStart(10)}  ${c.padStart(10)}  ${d}`;
  const table = rows.map((r) => line([r.key, label(r.key, r.recorded), label(r.key, r.measured), r.status]));
  const messages = rows.flatMap((r) => {
    const step = `${r.key} ${label(r.key, r.recorded)} -> ${label(r.key, r.measured)}`;
    if (r.status === 'over' || r.status === 'new') return [`over budget: ${step}`];
    return r.status === 'under' ? [`under budget: ${step}; lower ${BUDGET_FILE}`] : [];
  });
  return [line(['key', 'recorded', 'measured', 'status']), ...table, '', ...messages];
}

/** Whether the rows must fail the check once BLOCKING is true (factory growth only). @param {Row[]} rows */
export function failing(rows) {
  return rows.some((r) => r.status === 'over' || r.status === 'new');
}

/** @typedef {{ sizes: Map<string, number>, manifest: unknown, floor: unknown, agents: Record<string, AgentModel> }} Side */
/** @typedef {{ bytes: number, files: number, largest: { file: string, bytes: number }[], uncounted: string[] }} Growth */

/**
 * The paths that count as factory (budget-per-pr/AC-1); throws on an unusable manifest or floor list.
 * @param {readonly string[]} paths @param {unknown} manifest @param {unknown} floor @returns {string[]}
 */
export function countedPaths(paths, manifest, floor) {
  throw new Error(`not implemented: ${String([paths, manifest, floor].length)}`);
}

/**
 * Net difference of the counted set, the five files that grow most and the files that stay but no longer count (AC-2).
 * @param {Side} base @param {Side} head @returns {Growth}
 */
export function growthOf(base, head) {
  throw new Error(`not implemented: ${String([base, head].length)}`);
}

/**
 * Raised agents as `<agent>: model <old> -> <new>` lines, and head agents with an unknown model or effort (AC-3).
 * @param {Record<string, AgentModel>} base @param {Record<string, AgentModel>} head
 * @returns {{ raised: string[], unknown: string[] }}
 */
export function agentChanges(base, head) {
  throw new Error(`not implemented: ${String([base, head].length)}`);
}

/** Whether a PR body has a valid `Factory-growth:` line (AC-4). @param {string | null} body @returns {boolean} */
export function declaresGrowth(body) {
  throw new Error(`not implemented: ${String(body)}`);
}

/**
 * The growth of a repo against its base: `worktree` is the index with the working tree, `commit` is HEAD (AC-2, AC-7).
 * `null` when there is nothing to compare; throws on an unreadable side.
 * @param {string} root @param {'worktree' | 'commit'} head
 * @returns {{ growth: Growth, raised: string[], unknown: string[] } | null}
 */
export function factoryGrowth(root, head) {
  throw new Error(`not implemented: ${root} ${head}`);
}

/** @param {string} repo */
function readBudget(repo) {
  return JSON.parse(readFileSync(path.join(repo, BUDGET_FILE), 'utf8'));
}

/** Blocks only in the template; an unreadable gates.json is no template. @param {string} repo */
function blocksHere(repo) {
  try {
    return BLOCKING && inTemplate(repo);
  } catch {
    return false;
  }
}

/** @param {string[]} args */
function run(args) {
  const repo = process.cwd();
  const measured = measure(repo);
  if (args.includes('--write')) {
    const { $comment } = readBudget(repo);
    writeFileSync(path.join(repo, BUDGET_FILE), `${JSON.stringify({ $comment, ...measured }, null, 2)}\n`);
    process.stdout.write(`${BUDGET_FILE} rewritten with the measured values.\n`);
    return;
  }
  const rows = compare(flatten(readBudget(repo)), flatten(measured));
  if (args.includes('--json')) process.stdout.write(`${JSON.stringify({ blocking: BLOCKING, rows }, null, 2)}\n`);
  else process.stdout.write(`${render(rows).join('\n')}\n`);
  naarSamenvatting('pnpm check:budget (factory budget)', render(rows));
  if (blocksHere(repo) && failing(rows)) process.exitCode = 1;
}

/** @param {string[]} args */
function main(args) {
  if (args.includes('--help')) {
    process.stdout.write(HELP);
    return;
  }
  try {
    run(args);
  } catch (error) {
    process.stderr.write(`check:budget: ${error instanceof Error ? error.message : String(error)}\n`);
    if (blocksHere(process.cwd())) process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));
