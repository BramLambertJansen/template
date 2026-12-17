// Budget of the factory: `pnpm check:budget [--json] [--write] [--help]` (refactor rollout step 3, Appendix A C7/C8).
// Measures reading budgets (the `pnpm leespad` route totals, reused from leespad.mjs), always-loaded bytes, product and
// factory size, counts and agent models, and compares them with `.kit/budget.json`. Values only go down; raising one is
// an owner decision. REPORT ONLY until decision D1 (the constitution): exit 0 always, see BLOCKING. No targets (D3 open).
// Tested in test/rails/budget.test.ts.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meet } from './leespad.mjs';
import { manifestFiles } from './starter-assemble.mjs';

/** Flip to true when D1 lands: growth then fails the check (exit 1). */
export const BLOCKING = false;

export const BUDGET_FILE = '.kit/budget.json';
const ALWAYS_LOADED = ['CLAUDE.md', 'AGENTS.md', 'docs/app.md'];
/** Tracked files that are generated, lock files or the budget itself: not factory size. */
export const FACTORY_EXCLUDE = new Set(['pnpm-lock.yaml', 'db/schema.snapshot.sql', BUDGET_FILE]);
export const MODEL_RANK = ['haiku', 'sonnet', 'opus'];
export const EFFORT_RANK = ['low', 'medium', 'high', 'xhigh', 'max'];

const HELP = `Usage: pnpm check:budget [--json] [--write] [--help]
  (none)   Table of recorded (.kit/budget.json) against measured values; report only (exit 0).
  --json   The comparison as JSON.
  --write  Rewrite .kit/budget.json with the measured values (an owner decision when a value grows).
  --help   This explanation.
`;

/** @typedef {{ model: string, effort: string }} AgentModel */
/** @typedef {{ key: string, recorded: number | null, measured: number | null, status: 'equal' | 'over' | 'under' | 'new' | 'removed' }} Row */

/** Position in a ranking, -1 when unknown. @param {readonly string[]} ranking @param {string} name */
export function rank(ranking, name) {
  return ranking.indexOf(name);
}

/**
 * Compares recorded with measured numbers per key; new and removed keys are listed too.
 * @param {Record<string, number>} recorded @param {Record<string, number>} measured
 * @returns {Row[]}
 */
export function compare(recorded, measured) {
  const keys = [...new Set([...Object.keys(recorded), ...Object.keys(measured)])].sort();
  return keys.map((key) => {
    const r = recorded[key] ?? null;
    const m = measured[key] ?? null;
    if (r === null) return { key, recorded: r, measured: m, status: 'new' };
    if (m === null) return { key, recorded: r, measured: m, status: 'removed' };
    return { key, recorded: r, measured: m, status: m > r ? 'over' : m < r ? 'under' : 'equal' };
  });
}

/** Agent models as comparable numbers: `model.<agent>` and `effort.<agent>` ranks. @param {Record<string, AgentModel>} agents */
export function modelRanks(agents) {
  /** @type {Record<string, number>} */
  const uit = {};
  for (const [naam, { model, effort }] of Object.entries(agents)) {
    uit[`model.${naam}`] = rank(MODEL_RANK, model);
    uit[`effort.${naam}`] = rank(EFFORT_RANK, effort);
  }
  return uit;
}

/** The frontmatter value of `key`. @param {string} tekst @param {string} key */
export function frontmatterWaarde(tekst, key) {
  const kop = /^---\n([\s\S]*?)\n---/.exec(tekst)?.[1] ?? '';
  return new RegExp(`^${key}:\\s*(\\S+)`, 'm').exec(kop)?.[1] ?? '';
}

/** Entries of a directory matching `re`, sorted; [] when absent. @param {string} repo @param {string} dir @param {RegExp} re */
function lijst(repo, dir, re) {
  try {
    return readdirSync(path.join(repo, dir))
      .filter((n) => re.test(n))
      .sort();
  } catch {
    return [];
  }
}

/** Bytes of a file, 0 when absent. @param {string} repo @param {string} pad */
function bytesVan(repo, pad) {
  try {
    return statSync(path.join(repo, pad)).size;
  } catch {
    return 0;
  }
}

/** @param {string} repo @param {readonly string[]} paden */
function omvang(repo, paden) {
  return { files: paden.length, bytes: paden.reduce((som, p) => som + bytesVan(repo, p), 0) };
}

/** Product set and factory set, repo-relative. @param {string} repo */
export function verdeel(repo) {
  const uit = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const alle = uit.split('\0').filter(Boolean);
  const product = new Set([...manifestFiles(repo), ...alle.filter((p) => p.startsWith('starter/'))]);
  const fabriek = alle.filter((p) => !product.has(p) && !FACTORY_EXCLUDE.has(p));
  return { product: [...product].sort(), fabriek };
}

/** Counts of the factory parts. @param {string} repo */
function tellingen(repo) {
  const md = /\.md$/;
  const skills = lijst(repo, '.claude/skills', /^[^.]/).filter(
    (n) => bytesVan(repo, `.claude/skills/${n}/SKILL.md`) > 0,
  );
  const adrs = [...lijst(repo, 'docs/template/adr', md), ...lijst(repo, 'docs/adr', md)];
  const specs = [...lijst(repo, 'docs/template/specs', md), ...lijst(repo, 'docs/specs', md)];
  return {
    adrs: adrs.filter((n) => /^\d{4}-/.test(n)).length,
    specs: specs.filter((n) => !n.startsWith('_')).length,
    skills: skills.length,
    rules: lijst(repo, '.claude/rules', md).length,
    agents: lijst(repo, '.claude/agents', md).length,
    hooks: lijst(repo, '.claude/hooks', /^[^.]/).length,
  };
}

/** @param {string} repo @returns {Record<string, AgentModel>} */
function agentModellen(repo) {
  return Object.fromEntries(
    lijst(repo, '.claude/agents', /\.md$/).map((n) => {
      const tekst = readFileSync(path.join(repo, '.claude/agents', n), 'utf8');
      const model = frontmatterWaarde(tekst, 'model');
      return [n.replace(/\.md$/, ''), { model, effort: frontmatterWaarde(tekst, 'effort') }];
    }),
  );
}

/** Reading budgets: the route totals of `pnpm leespad`, facts included (bytes without facts when unknown). @param {string} repo */
async function leesbudgetten(repo) {
  const { werkmapCode } = await import('./leespad-feiten.mjs');
  const { scenarios } = await meet(repo, undefined, werkmapCode());
  return Object.fromEntries(Object.entries(scenarios).map(([naam, t]) => [naam, t.totaal ?? t.bytes]));
}

/** Today's values in the shape of `.kit/budget.json` (without `$comment`). @param {string} repo */
export async function measure(repo) {
  const { product, fabriek } = verdeel(repo);
  return {
    reading: await leesbudgetten(repo),
    alwaysLoadedBytes: ALWAYS_LOADED.reduce((som, p) => som + bytesVan(repo, p), 0),
    product: omvang(repo, product),
    factory: omvang(repo, fabriek),
    counts: tellingen(repo),
    agents: agentModellen(repo),
  };
}

/** Flat numeric view of a `measure()` result or of the file. @param {Awaited<ReturnType<typeof measure>>} w */
export function plat(w) {
  /** @type {Record<string, number>} */
  const uit = { alwaysLoadedBytes: w.alwaysLoadedBytes };
  for (const [k, v] of Object.entries(w.reading)) uit[`reading.${k}`] = v;
  for (const [k, v] of Object.entries(w.counts)) uit[`count.${k}`] = v;
  uit['product.files'] = w.product.files;
  uit['product.bytes'] = w.product.bytes;
  uit['factory.files'] = w.factory.files;
  uit['factory.bytes'] = w.factory.bytes;
  return { ...uit, ...modelRanks(w.agents) };
}

/** Readable value: model and effort ranks as names. @param {string} key @param {number | null} v */
export function label(key, v) {
  if (v === null) return '-';
  const ranking = key.startsWith('model.') ? MODEL_RANK : key.startsWith('effort.') ? EFFORT_RANK : null;
  return ranking?.[v] ?? String(v);
}

/** Table and over/under lines. @param {Row[]} rows */
export function render(rows) {
  const breed = Math.max(3, ...rows.map((r) => r.key.length));
  const regel = (/** @type {readonly string[]} */ [a = '', b = '', c = '', d = '']) =>
    `${a.padEnd(breed)}  ${b.padStart(10)}  ${c.padStart(10)}  ${d}`;
  const tabel = rows.map((r) => regel([r.key, label(r.key, r.recorded), label(r.key, r.measured), r.status]));
  const meldingen = rows.flatMap((r) => {
    const stap = `${r.key} ${label(r.key, r.recorded)} -> ${label(r.key, r.measured)}`;
    if (r.status === 'over') return [`over budget: ${stap}`];
    return r.status === 'under' ? [`under budget: ${stap}; lower ${BUDGET_FILE}`] : [];
  });
  return [regel(['key', 'recorded', 'measured', 'status']), ...tabel, '', ...meldingen];
}

/** @param {string} repo */
function leesBestand(repo) {
  return JSON.parse(readFileSync(path.join(repo, BUDGET_FILE), 'utf8'));
}

/** @param {string[]} args */
async function main(args) {
  if (args.includes('--help')) return void process.stdout.write(HELP);
  const repo = process.cwd();
  const gemeten = await measure(repo);
  if (args.includes('--write')) {
    const { $comment } = leesBestand(repo);
    writeFileSync(path.join(repo, BUDGET_FILE), `${JSON.stringify({ $comment, ...gemeten }, null, 2)}\n`);
    return void process.stdout.write(`${BUDGET_FILE} rewritten with the measured values.\n`);
  }
  const rows = compare(plat(leesBestand(repo)), plat(gemeten));
  if (args.includes('--json')) process.stdout.write(`${JSON.stringify({ blocking: BLOCKING, rows }, null, 2)}\n`);
  else process.stdout.write(`${render(rows).join('\n')}\n`);
  if (BLOCKING && rows.some((r) => r.status === 'over' || r.status === 'new')) process.exitCode = 1;
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main(process.argv.slice(2));
