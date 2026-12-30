// Bytes of the mandatory reading path per scenario (V2 measuring): `pnpm reading-path [--json] [--ref <git-ref>] [--base <git-ref>]`.
// Without --ref from the worktree, with --ref from git (`<ref>:<pad>`). A file that is not there counts 0 and is listed
// in `missing`.
// Of docs/framework.md only the text before the first `## ` heading counts, plus chapter 8 with 8a, 8b… (`chapterText`,
// like `facts.mjs chapter 8`); without §8 the whole file. Per scenario the facts output that the scenario files
// prescribe (reading-path-facts.mjs) counts too and, for `nieuwe-feature`, the path rules of an app feature (meting-stuurt/AC-4).
// "Let op" comes only from the difference with the base (ADR 0070 point 1, meting-stuurt/AC-1): by default
// `git merge-base origin/main <ref|HEAD>`, measured with this code on the files of the base. A scenario reports from
// 1 KB of growth; a kind when a unit newly goes over the target value or grows above it by at least 1 KB (5 lines).
// Target and threshold are shown without "let op". Never a violation; exit 1 only on an invalid --ref or --base
// (English `--base`) or on `--basis` and `--base` together.
// With $GITHUB_STEP_SUMMARY it also writes the output to the summary of the CI job (meting-stuurt/AC-3).
// `docs/app.md` counts in every scenario with CLAUDE.md, which imports it (spec app-agentregels).
// Tested in test/rails/metrics-key-figures-reading-path.test.ts, test/rails/reading-budget.test.ts, test/rails/metrics-steer-reading-path.test.ts,
// test/rails/app-agent-rules-reading-path.test.ts and test/rails/reading-path-one-git-read.test.ts.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dutchFlags } from '../../rails/hooks/lib/bilingual.mjs';
import { countLines, limitMessages, KB } from './reading-budget.mjs';
import { toSummary } from './summary.mjs';

const RULEBOOK = 'docs/framework.md';

export const SCENARIOS = {
  'nieuwe-feature': [
    'AGENTS.md',
    'CLAUDE.md',
    'docs/app.md',
    '.claude/agents/architect.md',
    '.claude/skills/spec/SKILL.md',
    'docs/framework.md',
    'docs/golden-path.md',
    'docs/dod.md',
  ],
  'lichte-fix': ['AGENTS.md', 'CLAUDE.md', 'docs/app.md', '.claude/agents/developer.md'],
  review: ['.claude/agents/reviewer.md', 'docs/dod.md', 'docs/framework.md'],
};

/** Path rules that Claude Code loads as soon as an agent reads in that path; for an app feature (meting-stuurt/AC-4). */
export const PATH_RULES = {
  'nieuwe-feature': ['.claude/rules/api.md', '.claude/rules/web.md', '.claude/rules/database.md'],
};

/**
 * Warning threshold and target per scenario, in bytes (ADR 0064 point 1), recalibrated on the honest measurement with
 * facts output and path rules (ADR 0070 point 4; on 3 November 2026: 72, 18 and 27 KB). Threshold: the measurement plus
 * about 20 %, as in 0064; target: the 25 KB of 0064 plus what counts now (~25 KB facts output and path rules).
 * @type {Record<string, { threshold: number, aimTarget?: number }>}
 */
export const TARGETS = {
  'nieuwe-feature': { threshold: 88 * KB, aimTarget: 50 * KB },
  'lichte-fix': { threshold: 22 * KB },
  review: { threshold: 34 * KB },
};

/** The text before the first `## ` heading and the pieces from every `## ` heading to the next. @param {string} text */
function pieces(text) {
  const headings = [...text.matchAll(/^## /gm)].map((m) => m.index);
  return {
    before: text.slice(0, headings[0] ?? text.length),
    parts: headings.map((start, i) => text.slice(start, headings[i + 1] ?? text.length)),
  };
}

/** The number of a chapter heading (`## 8a. …` → `8a`), or undefined. @param {string} part */
function number(part) {
  return /^## (\d+[a-z]?)\./.exec(part)?.[1];
}

/**
 * The text before the first `## ` heading plus chapter `n`, from its heading to the next `## ` heading; for a number
 * without a letter (`8`) also the letter subchapters (`8a`, `8b`). Unknown: null.
 * @param {string} framework @param {string} n
 */
export function chapterText(framework, n) {
  if (!/^\d+[a-z]?$/.test(n)) return null;
  const { before, parts } = pieces(framework);
  const chosen = parts.filter((part) => {
    const nr = number(part);
    return nr === n || (/^\d+$/.test(n) && nr !== undefined && nr.replace(/[a-z]$/, '') === n);
  });
  return chosen.length === 0 ? null : before + chosen.join('');
}

/** What of a file counts in the reading path. @param {string} filePath @param {string | Buffer} content */
function countable(filePath, content) {
  if (filePath !== RULEBOOK) return content;
  const text = content.toString();
  return chapterText(text, '8') ?? text;
}

/**
 * @param {(filePath: string) => string | Buffer | null} read null: the file does not exist
 * @param {Record<string, readonly string[]>} scenarios
 */
export function readPath(read, scenarios) {
  /** @type {Record<string, { bytes: number, missing: string[] }>} */
  const out = {};
  for (const [name, paths] of Object.entries(scenarios)) {
    const telling = { bytes: 0, missing: /** @type {string[]} */ ([]) };
    for (const filePath of paths) {
      const content = read(filePath);
      if (content === null) telling.missing.push(filePath);
      else telling.bytes += Buffer.byteLength(countable(filePath, content));
    }
    out[name] = telling;
  }
  return out;
}

/** @typedef {{ name: string, value: number }} Unit */
/** @typedef {{ aimValue: number | null, unit: 'bytes' | 'regels', count: number, above: number, largest: Unit[] }} Measurement */

/**
 * Target value, unit and which paths count per kind (ADR 0065 point 2); operations without a target value. `app` is
 * `docs/app.md`, the facts of the app that CLAUDE.md imports (spec app-agentregels, R-DOC-01). `playbook` is the
 * setup playbook `docs/new-app.md` (spec nieuwe-app-script, OV-5).
 */
const KINDS = /** @type {const} */ ({
  chapters: { aimValue: 12 * KB, unit: 'bytes', filePath: null },
  rulebook: { aimValue: 40 * KB, unit: 'bytes', filePath: /^docs\/framework\.md$/ },
  specs: { aimValue: 10 * KB, unit: 'bytes', filePath: /^docs\/(?:template\/)?specs\/[^_/][^/]*\.md$/ },
  adrs: { aimValue: 6 * KB, unit: 'bytes', filePath: /^docs\/(?:template\/)?adr\/\d{4}-[^/]+\.md$/ },
  rules: { aimValue: 60, unit: 'regels', filePath: /^\.claude\/rules\/.+\.md$/ },
  app: { aimValue: 60, unit: 'regels', filePath: /^docs\/app\.md$/ },
  skills: { aimValue: 200, unit: 'regels', filePath: /^\.claude\/skills\/[^/]+\/SKILL\.md$/ },
  operations: { aimValue: null, unit: 'bytes', filePath: /^docs\/operations\/.+\.md$/ },
  playbook: { aimValue: 35 * KB, unit: 'bytes', filePath: /^docs\/new-app\.md$/ },
});

/**
 * The units of a kind. Chapters come from the rulebook: every `## <n>.` heading (§13 and §8a too) is a unit.
 * @param {{ unit: 'bytes' | 'regels', filePath: RegExp | null }} kind @param {readonly string[]} paths
 * @param {(filePath: string) => string | Buffer | null} read
 * @returns {Unit[]}
 */
function units({ unit, filePath }, paths, read) {
  if (filePath === null) {
    const book = paths.includes(RULEBOOK) ? read(RULEBOOK) : null;
    if (book === null) return [];
    return pieces(book.toString()).parts.flatMap((part) => {
      const nr = number(part);
      return nr === undefined ? [] : [{ name: `${RULEBOOK} §${nr}`, value: Buffer.byteLength(part) }];
    });
  }
  return paths
    .filter((p) => filePath.test(p))
    .flatMap((p) => {
      const content = read(p);
      if (content === null) return [];
      return [{ name: p, value: unit === 'bytes' ? Buffer.byteLength(content) : countLines(content.toString()) }];
    });
}

/**
 * All units per kind, descending (also for the comparison with the base).
 * @param {readonly string[]} paths @param {(filePath: string) => string | Buffer | null} read
 * @returns {Record<string, Unit[]>}
 */
export function unitsPerKind(paths, read) {
  return Object.fromEntries(
    Object.entries(KINDS).map(([kind, definition]) => [
      kind,
      units(definition, paths, read).sort((a, b) => b.value - a.value),
    ]),
  );
}

/**
 * Measurements per kind against their target value (leesbudget/AC-3): count, count above it and the five largest.
 * @param {readonly string[]} paths @param {(filePath: string) => string | Buffer | null} read
 * @returns {Record<string, Measurement>}
 */
export function measurements(paths, read) {
  return measurementsFrom(unitsPerKind(paths, read));
}

/** The measurements from units already computed. @param {Record<string, readonly Unit[]>} perKind @returns {Record<string, Measurement>} */
function measurementsFrom(perKind) {
  return Object.fromEntries(
    Object.entries(KINDS).map(([kind, { aimValue, unit }]) => {
      const list = perKind[kind] ?? [];
      const above = aimValue === null ? 0 : list.filter(({ value }) => value > aimValue).length;
      return [kind, { aimValue, unit, count: list.length, above, largest: list.slice(0, 5) }];
    }),
  );
}

/** @param {number} value @param {'bytes' | 'regels'} unit */
function size(value, unit) {
  return unit === 'bytes' ? `${String(Math.round(value / KB))} KB` : `${String(value)} regels`;
}

/** Minimum growth for "let op" (ADR 0070 point 1). @param {'bytes' | 'regels'} unit */
function step(unit) {
  return unit === 'bytes' ? KB : 5;
}

/**
 * "Let op" per unit against the base (meting-stuurt/AC-1): newly above the target value, or grown above it by at least
 * 1 KB (5 lines); compared by name.
 * @param {Record<string, readonly Unit[]>} now @param {Record<string, readonly Unit[]>} base
 * @returns {string[]}
 */
export function unitMessages(now, base) {
  return Object.entries(KINDS).flatMap(([kind, { aimValue, unit }]) => {
    if (aimValue === null) return [];
    const was = new Map((base[kind] ?? []).map(({ name, value }) => [name, value]));
    return (now[kind] ?? []).flatMap(({ name, value }) => {
      if (value <= aimValue) return [];
      const old = was.get(name);
      const heading = `let op: ${kind}: ${name} ${size(value, unit)}`;
      if (old === undefined || old <= aimValue)
        return [`${heading}, nieuw boven de streefwaarde ${size(aimValue, unit)}`];
      return value - old >= step(unit) ? [`${heading}, boven de streefwaarde gegroeid (was ${size(old, unit)})`] : [];
    });
  });
}

/** @param {ReturnType<typeof measurements>} m */
function measurementText(m) {
  const lines = ['Measurements against their target value (ADR 0065; a measurement, never red):'];
  for (const [kind, { aimValue, unit, count, above, largest }] of Object.entries(m)) {
    const aim = aimValue === null ? 'no target value' : `target value ${size(aimValue, unit)}`;
    lines.push(`${kind}: ${String(count)}, ${aim}${above > 0 ? `, ${String(above)} above it` : ''}`);
    if (largest.length > 0)
      lines.push(`  largest: ${largest.map(({ name, value }) => `${name} ${size(value, unit)}`).join(', ')}`);
  }
  return lines;
}

/** @typedef {{ bytes: number } | { bytes: null, reason: string }} FactsResult */
/** @typedef {{ bytes: number, missing: string[], facts: FactsResult & { sections: string[], all: boolean }, pathRules: { bytes: number, missing: string[] }, total: number | null }} Scenario */
/** @typedef {{ read: (filePath: string) => string | Buffer | null, reader: import('./facts-sections.mjs').Reader }} Reading */

/**
 * Files, facts output and path rules per scenario; `total` is null when the facts are unknown.
 * @param {Reading} reading @param {ReturnType<import('./reading-path-facts.mjs').worktreeCode>} code
 * @returns {Promise<Record<string, Scenario>>}
 */
async function meetScenarios(reading, code) {
  const { factsBytes, scenarioFacts } = await import('./reading-path-facts.mjs');
  const files = readPath(reading.read, SCENARIOS);
  const lines = readPath(reading.read, PATH_RULES);
  /** @type {Record<string, Scenario>} */
  const out = {};
  for (const [name, scenarioPaths] of Object.entries(SCENARIOS)) {
    const { without, ...call } = scenarioFacts(scenarioPaths, reading.read);
    /** @type {FactsResult} */
    const facts =
      without.length > 0
        ? { bytes: null, reason: `line without a recognised facts call: ${without.join(', ')}` }
        : await factsBytes(call, reading.reader, code);
    const own = files[name] ?? { bytes: 0, missing: [] };
    const pathRules = lines[name] ?? { bytes: 0, missing: [] };
    const total = facts.bytes === null ? null : own.bytes + facts.bytes + pathRules.bytes;
    out[name] = { ...own, facts: { ...call, ...facts }, pathRules, total };
  }
  return out;
}

/**
 * The comparison of one scenario with the base, as the tail of the scenario line.
 * @param {Scenario} now @param {Scenario | undefined} base @param {number} threshold
 */
function comparison(now, base, threshold) {
  if (base === undefined) return '';
  if (now.total === null || base.total === null) return '; no comparison: facts unknown';
  const growth = now.total - base.total;
  if (growth >= KB) return `; let op: ${String(growth)} bytes grown against the base (was ${String(base.total)})`;
  const above = now.total > threshold ? 'above the threshold, ' : '';
  return growth === 0 ? `; ${above}equal to the base` : `; ${above}was ${String(base.total)}`;
}

/** @param {Record<string, Scenario>} now @param {Record<string, Scenario> | null} base */
function scenarioText(now, base) {
  return Object.entries(now).map(([name, t]) => {
    const target = TARGETS[name] ?? { threshold: Number.POSITIVE_INFINITY };
    const mist = [...t.missing, ...t.pathRules.missing];
    const facts = t.facts.bytes === null ? `unknown (${t.facts.reason})` : String(t.facts.bytes);
    const total = t.total === null ? `${String(t.bytes)}+ bytes` : `${String(t.total)} bytes`;
    const parts = `files ${String(t.bytes)}, facts ${facts}, path rules ${String(t.pathRules.bytes)}`;
    const aim = target.aimTarget === undefined ? '' : `target ${String(target.aimTarget / KB)} KB, `;
    const limit = Number.isFinite(target.threshold) ? `; ${aim}threshold ${String(target.threshold / KB)} KB` : '';
    const missing = mist.length === 0 ? '' : ` (missing: ${mist.join(', ')})`;
    return `${name}: ${total} (${parts}${limit})${missing}${comparison(t, base?.[name], target.threshold)}`;
  });
}

/** Tracked paths in the worktree or in `ref`; empty without git. @param {string} cwd @param {string | undefined} ref */
function paths(cwd, ref) {
  const args = ref === undefined ? ['ls-files', '-z'] : ['ls-tree', '-r', '--name-only', '-z', ref];
  try {
    const out = execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\0').filter(Boolean);
  } catch {
    return [];
  }
}

/** The value of `--<naam> <waarde>` or `--<naam>=<waarde>`. @param {readonly string[]} args @param {string} name */
function option(args, name) {
  const i = args.findIndex((a) => a === name || a.startsWith(`${name}=`));
  if (i === -1) return undefined;
  const arg = args[i] ?? '';
  return arg.startsWith(`${name}=`) ? arg.slice(name.length + 1) : (args[i + 1] ?? '');
}

/** @param {string} ref @param {string} cwd */
function gitReader(ref, cwd) {
  if (ref === '' || ref.startsWith('-')) throw new Error(`ongeldige ref: ${ref}`);
  /** @type {import('node:child_process').ExecFileSyncOptionsWithStringEncoding} */
  const options = { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
  try {
    execFileSync('git', ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], options);
  } catch {
    throw new Error(`onbekende ref: ${ref}`);
  }
  return (/** @type {string} */ filePath) => {
    try {
      return execFileSync('git', ['show', `${ref}:${filePath}`], { ...options, maxBuffer: 16 * 1024 * 1024 });
    } catch {
      return null;
    }
  };
}

/**
 * New name → old name of the files that the rename list moves. The base of a comparison can be from before the rename,
 * and then a file has its old name there. Goes with the list (phase 9 of docs/english-conversion.md).
 * @returns {Map<string, string>}
 */
function formerNames() {
  const list = new URL('../../.kit/rename-map.json', import.meta.url);
  if (!existsSync(list)) return new Map();
  /** @type {{ entries: { kind: string, old: string, new: string }[] }} */
  const { entries } = JSON.parse(readFileSync(list, 'utf8'));
  return new Map(entries.filter(({ kind }) => kind === 'file').map((entry) => [entry.new, entry.old]));
}

/**
 * The files of a ref under their name of today. @param {readonly string[]} files @returns {{ files: string[], nameAtRef: (filePath: string) => string }}
 */
function underNewNames(files) {
  const there = new Set(files);
  const moved = new Map([...formerNames()].filter(([now, old]) => there.has(old) && !there.has(now)));
  const today = new Map([...moved].map(([now, old]) => [old, now]));
  return {
    files: files.map((file) => today.get(file) ?? file),
    nameAtRef: (filePath) => moved.get(filePath) ?? filePath,
  };
}

/**
 * File reader and facts reader for the worktree or a ref. The facts reader of the worktree is the one of facts.mjs
 * itself, so the measurement equals what an agent sees; for a ref the directories come from `git ls-tree`.
 * @param {string} cwd @param {string | undefined} ref @param {readonly string[]} files
 * @returns {Promise<Reading>}
 */
async function reading(cwd, ref, files) {
  if (ref === undefined) {
    const { worktree } = await import('./facts-sections.mjs');
    /** @param {string} filePath */
    const read = (filePath) => {
      try {
        return readFileSync(path.join(cwd, filePath));
      } catch {
        return null;
      }
    };
    return { read, reader: worktree };
  }
  const show = gitReader(ref, cwd);
  const { nameAtRef } = underNewNames(files);
  const { readAtCommit, treeAtBase } = await import('./ac-coverage.mjs');
  // The documents in one git call. Any other path, and every path when that call fails, has its own `git show`.
  const documents = readAtCommit(
    cwd,
    ref,
    files.filter((p) => p.endsWith('.md') && !p.includes('\n')),
  );
  /** @param {string} filePath */
  const read = (filePath) => {
    const name = nameAtRef(filePath);
    return documents?.get(name) ?? show(name);
  };
  /** @param {string} map */
  const list = (map) =>
    files
      .filter((p) => p.startsWith(`${map}/`))
      .map((p) => p.slice(map.length + 1))
      .filter((name) => !name.includes('/'));
  // `boom` is the tree for the AC coverage of `facts.mjs specs` (ADR 0104): test files, specs and ADRs at the ref.
  return {
    read,
    reader: { read: (filePath) => read(filePath)?.toString() ?? null, list, boom: () => treeAtBase(cwd, ref) },
  };
}

/**
 * The base: `--base <ref>`, otherwise `git merge-base origin/main <ref|HEAD>`; when it cannot be determined, a reason.
 * @param {readonly string[]} argv @param {string} cwd @param {string | undefined} ref
 * @returns {{ ref: string } | { reason: string }}
 */
function baseOf(argv, cwd, ref) {
  const explicit = option(argv, '--basis');
  if (explicit !== undefined) return { ref: explicit };
  try {
    /** @type {import('node:child_process').ExecFileSyncOptionsWithStringEncoding} */
    const options = { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
    return { ref: execFileSync('git', ['merge-base', 'refs/remotes/origin/main', ref ?? 'HEAD'], options).trim() };
  } catch {
    return { reason: 'base cannot be measured (no origin/main or merge-base); measurement without comparison' };
  }
}

/**
 * Measures one side: scenarios, measurements and units.
 * @param {string} cwd @param {string | undefined} ref @param {ReturnType<import('./reading-path-facts.mjs').worktreeCode>} code
 */
async function meet(cwd, ref, code) {
  const files = paths(cwd, ref);
  const read = await reading(cwd, ref, files);
  const units = unitsPerKind(ref === undefined ? files : underNewNames(files).files, read.read);
  return {
    read: read.read,
    scenarios: await meetScenarios(read, code),
    units,
    measurements: measurementsFrom(units),
  };
}

/** @param {readonly string[]} raw */
async function main(raw) {
  const cwd = process.cwd();
  try {
    // `--base` reads as `--basis` (D2, english-conversion-expand/AC-19); both at once is an error (AC-35).
    const argv = dutchFlags('reading-path.mjs', raw, ['readingPathFlags']);
    const ref = option(argv, '--ref');
    const { worktreeCode } = await import('./reading-path-facts.mjs');
    const code = worktreeCode();
    const now = await meet(cwd, ref, code);
    const baseRef = baseOf(argv, cwd, ref);
    const base = 'ref' in baseRef ? await meet(cwd, baseRef.ref, code) : null;
    const scenarios = Object.fromEntries(
      Object.entries(now.scenarios).map(([name, t]) => [name, { ...t, ...TARGETS[name] }]),
    );
    const messages = limitMessages((filePath) => now.read(filePath)?.toString() ?? null);
    const letOp = base === null ? [] : unitMessages(now.units, base.units);
    if (argv.includes('--json')) {
      const baseJson = 'ref' in baseRef ? { ref: baseRef.ref, scenarios: base?.scenarios } : baseRef;
      const json = { scenarios, base: baseJson, messages, letOp, measurements: now.measurements };
      process.stdout.write(`${JSON.stringify(json, null, 2)}\n`);
      return;
    }
    const heading = 'ref' in baseRef ? [`basis: ${baseRef.ref}`] : [baseRef.reason];
    const lines = [...heading, ...scenarioText(now.scenarios, base?.scenarios ?? null), ...messages, ...letOp];
    const text = `${[...lines, '', ...measurementText(now.measurements)].join('\n')}\n`;
    process.stdout.write(text);
    toSummary('pnpm reading-path (against the base)', lines);
  } catch (error) {
    process.stderr.write(`leespad: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main(process.argv.slice(2));
