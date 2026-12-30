// Probes of english-conversion-contract/AC-4 for configuration keys and values, environment names and GitHub or report
// text. Each probe puts one word in the place where its reader reads it and returns what the reader makes of it.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { storageDir } from '../../rails/hooks/lib/metrics.mjs';
import { messageCommand } from '../../rails/hooks/lib/notification.mjs';
import { rowErrors } from '../../rails/hooks/lib/path-table.mjs';
import { answerCheck } from '../../rails/hooks/lib/signal-answers.mjs';
import { subagentStop } from '../../rails/hooks/lib/workflow.mjs';
import { writeIssue } from '../../scripts/kit/check-toolchain.mjs';
import { duplicateTargets, readResolved } from '../../scripts/kit/lesson-check.mjs';
import { checkBody, closingVerdict, readLessonSection, readTemplate } from '../../scripts/kit/lesson.mjs';
import { littleMemory } from '../../scripts/kit/memory.mjs';
import { unsafeCast } from '../../src/core/shared/unsafe-cast.ts';
import type { Probe } from './retired-words-documents.ts';

const probe = (read: (word: string) => unknown, expected: unknown): Probe => ({ read, expected });

/** `gatesFrom` does not exist before phase 9; imported per call so that only its cases fail without it. */
async function loads(raw: Record<string, unknown>, word: string): Promise<string> {
  const table: unknown = await import('../../rails/hooks/lib/path-table.mjs');
  const loader: unknown = Reflect.get(unsafeCast<object>(table, 'a module is an object'), 'gatesFrom');
  if (typeof loader !== 'function') return 'path-table.mjs has no gatesFrom';
  try {
    Reflect.apply(loader, undefined, [raw]);
    return 'loaded';
  } catch (error) {
    return (error instanceof Error ? error.message : String(error)).replaceAll(word, '§');
  }
}

const row = (column: string, value: string, word: string): string =>
  rowErrors({ [column]: value })
    .join('; ')
    .replaceAll(word, '§');

const withEnv = <T>(name: string, value: string, run: () => T): T => {
  const old = new Map(['GATE_LOW_MEMORY', 'GATE_WEINIG_GEHEUGEN', name].map((key) => [key, process.env[key]]));
  for (const key of old.keys()) Reflect.deleteProperty(process.env, key);
  process.env[name] = value;
  try {
    return run();
  } finally {
    for (const [key, before] of old) {
      if (before === undefined) Reflect.deleteProperty(process.env, key);
      else process.env[key] = before;
    }
  }
};

const notified = (env: Record<string, string>): boolean => messageCommand({}, { env, has: () => true }) === null;
const lowMemory = (name: string): unknown =>
  withEnv(name, '1', () => littleMemory({ total: 64e9, available: 64e9, platform: 'linux', last: 0, cpus: 8 }));

/** A node script as `gh` that leaves a mark, waits `delayMs` and answers with three runs. */
function stubGh(dir: string, delayMs: number): string {
  const file = path.join(dir, 'gh');
  const runs = JSON.stringify([1, 2, 3].map((id) => ({ databaseId: id, createdAt: '2026-10-15T10:00:00Z' })));
  const body = `require('node:fs').writeFileSync(__dirname + '/called', '');
setTimeout(() => process.stdout.write('${runs}'), ${String(delayMs)});`;
  writeFileSync(file, `#!/usr/bin/env node\n${body}\n`);
  chmodSync(file, 0o755);
  return file;
}

/** `metrics.mjs --json` on one session with a branch; `gh` on PATH always fails, so only a read name reaches the stub. */
function metrics(env: (gh: string) => Record<string, string>, delayMs: number): { asked: boolean; out: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'retired-metrics-'));
  const line = { t: '2026-10-15T10:00:00.000Z', a: 'main-session', e: 'PostToolUse', s: 'a', k: 'git push' };
  const lines = [
    { ...line, b: 'x', id: 'p1' },
    { ...line, b: 'y', id: 'p2' },
  ];
  writeFileSync(path.join(dir, 'a.jsonl'), lines.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  const bin = mkdtempSync(path.join(tmpdir(), 'retired-bin-'));
  writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const own = stubGh(mkdtempSync(path.join(tmpdir(), 'retired-gh-')), delayMs);
  const names = /^(?:METING|METRICS)_/;
  const base = Object.entries(process.env).filter(([name]) => !names.test(name));
  const result = spawnSync(process.execPath, [path.resolve('scripts/kit/metrics.mjs'), '--json'], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...Object.fromEntries(base), PATH: `${bin}:${process.env['PATH'] ?? ''}`, METRICS_DIR: dir, ...env(own) },
    timeout: 30_000,
  });
  return { asked: existsSync(path.join(path.dirname(own), 'called')), out: result.stdout };
}
const ghUsed = (name: string): boolean => metrics((gh) => ({ [name]: gh }), 0).asked;
/** True when the slow `gh` was cut off, so its three runs are not counted. */
const cutOff = (name: string): boolean => {
  const { out } = metrics((gh) => ({ METRICS_GH: gh, [name]: '300' }), 1500);
  return out !== '' && !/"ciRounds":\s*\d/.test(out);
};

const ACCOUNTS = [{ id: 1, login: 'owner' }];
const comment = (body: string) => ({ body, association: 'OWNER', id: 1 });
const outdated = (word: string): unknown => {
  const source = (body: string) => ({ prs: [], comments: [comment(body)], accounts: ACCOUNTS });
  return closingVerdict(5, source(`${word} gone`)) !== closingVerdict(5, source('nothing'));
};
const section = (heading: string, step: string, evidence: string): number =>
  readLessonSection(`## ${heading}\n\n- #5: ${step} x; ${evidence} y\n`).length;

const FORM = readFileSync('.github/ISSUE_TEMPLATE/lesson.yml', 'utf8');
/** The headings of a complete lesson in the order of the form. */
const BODY: readonly (readonly [string, string])[] = [
  ['Kind', 'Missed error'],
  ['Source', 'PR 1'],
  ['Cost', 'unknown'],
  ['Generic reproduction', 'steps'],
  ['Proposed place', 'Remove or simplify'],
  ['Rationale', 'Metrics: a\nTakeover: b\nFallback: c'],
  ['Template SHA of the app', 'HEAD'],
];
const problems = (rows: readonly (readonly [string, string])[]): number =>
  checkBody(rows.map(([heading, value]) => `### ${heading}\n\n${value}\n`).join('\n'), readTemplate(FORM)).length;

const lessonHeading = (english: string): Probe =>
  probe((word) => problems(BODY.map(([h, v]) => [h === english ? word : h, v])) === 0, true);
/** `Earlier` is optional: it is read only when the check sees that it stands before the other headings. */
const earlier = probe((word) => problems([[word, '#1'], ...BODY]) > 0, true);
const lessonValue = (heading: string, value: string): Probe =>
  probe((word) => problems(BODY.map(([h, v]) => [h, h === heading ? word : v])) === 0, value !== '');
const rationale = (part: string): Probe =>
  probe((word) => problems(BODY.map(([h, v]) => [h, h === 'Rationale' ? v.replace(part, word) : v])) === 0, true);

async function toolchain(title: string): Promise<string> {
  const issue = { number: 7, title, body: '', user: { login: 'github-actions[bot]' } };
  const fetch = (_url: string, options: { method: string }) =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(options.method === 'GET' ? [issue] : issue) });
  return writeIssue([], '2026-01-01', unsafeCast({ repo: 'o/r', token: 't', fetch }, 'the parts writeIssue reads'));
}

const HEAD = 'a'.repeat(40);
/** The block reason of a reviewer stop on a diff under `db/`. */
function stopReason(report: string): string {
  const deps = {
    run: () => ({ code: 0, output: `${HEAD}\n` }),
    changed: () => ['db/x.sql'],
    read: () => null,
  };
  const payload = { agent_type: 'reviewer', last_assistant_message: report };
  return JSON.stringify(subagentStop(payload, unsafeCast(deps, 'the parts a reviewer stop reads')));
}
const reportWith = (heading: string, evidence: string): string =>
  `## ${heading}\n\nNo blocking findings\n\n${evidence}\n\nVerdict: approved ${HEAD}\n`;
const evidenceLine = (label: string, green: string): string => `${label} pnpm test:db ${green} ${HEAD}`;
const hasEvidence = (label: string, green: string): boolean =>
  !stopReason(reportWith('Findings', evidenceLine(label, green))).includes('no runner evidence');
const reserved = (words: string): boolean =>
  !stopReason(reportWith('Findings', `${words}\n\n\`\`\`bash\npnpm test:db\n\`\`\``)).includes('no runner evidence');
const answered = (words: string): boolean =>
  answerCheck('## Signals\n\n- skipped tests: 2\n', `skipped tests: ${words}\n`).unanswered.length === 0;

const same = (kind: (word: string) => Promise<string>): Probe => probe(kind, 'loaded');
const KEYS = [
  'paths',
  'maintenance',
  'approvers',
  'worktreeIgnore',
  'lesson',
  'testPaths',
  'generated',
  'migrations',
  'mcpReadOnly',
  'writeAccess',
  'selfLoading',
];
const env = (name: string, value: string): Record<string, string> => ({ [name]: value });
const KINDS = [
  'Missed error',
  'Repeated manual work',
  'Unclear instruction',
  'Missing component',
  'Friction in the workflow',
  'Pitfall without a check',
  'Code efficiency',
  'Coding agent strength',
  'Token efficiency',
];

/** Keyed by `<concept>/<English word>`. */
export const INPUT_PROBES: ReadonlyMap<string, Probe> = new Map<string, Probe>([
  ...KEYS.map((key) => [`gatesKey/${key}`, same((w) => loads({ [w]: {} }, w))] as const),
  ['pathRowKey/write', probe((w) => row(w, 'gate', w), '')],
  ['pathRowKey/decision', probe((w) => row(w, 'agent', w), '')],
  ['writeValue/free', probe((w) => row('write', w, w), 'unknown value §')],
  ['writeValue/beforeReview', probe((w) => row('write', w, w), '')],
  ['writeValue/alwaysAsk', probe((w) => row('write', w, w), '')],
  ['decisionValue/owner', probe((w) => row('decision', w, w), '')],
  ['decisionValue/decision-pr', probe((w) => row('decision', w, w), '')],
  ['mergeValue/owner', same((w) => loads({ merge: w }, w))],
  ['mergeValue/non-critical', same((w) => loads({ merge: w }, w))],
  ['actorValue/main-session', same((w) => loads({ writeAccess: { [w]: [] } }, w))],
  ['notifyEnv/KIT_NOTIFY', probe((w) => notified(env(w, 'off')), true)],
  ['notifyOff/off', probe((w) => notified(env('KIT_NOTIFY', w)), true)],
  ['memoryEnv/GATE_LOW_MEMORY', probe(lowMemory, true)],
  ['metricsEnv/METRICS_DIR', probe((w) => storageDir('/', env(w, '/metrics-here')) === '/metrics-here', true)],
  ['metricsEnv/METRICS_GH', probe(ghUsed, true)],
  ['metricsEnv/METRICS_GH_TIMEOUT_MS', probe(cutOff, true)],
  ['lessonSection/Lesson', probe((w) => section(w, 'step', 'evidence'), 1)],
  ['lessonSection/step', probe((w) => section('Lesson', w, 'evidence'), 1)],
  ['lessonSection/evidence', probe((w) => section('Lesson', 'step', w), 1)],
  ['ownerComment/outdated:', probe(outdated, true)],
  ['ownerComment/duplicate of', probe((w) => duplicateTargets(5, [comment(`${w} #7`)], ACCOUNTS), [7])],
  ['ownerComment/resolved:', probe((w) => readResolved(`${w} #7`) !== null, true)],
  ...BODY.map(([heading]) => [`issueFormHeading/${heading}`, lessonHeading(heading)] as const),
  ['issueFormHeading/Earlier', earlier],
  ...KINDS.map((kind) => [`lessonKind/${kind}`, lessonValue('Kind', kind)] as const),
  ...['Remove or simplify', 'Golden path or generator', 'Path rule'].map(
    (place) => [`lessonPlace/${place}`, lessonValue('Proposed place', place)] as const,
  ),
  ...['Metrics:', 'Takeover:', 'Fallback:'].map((part) => [`rationalePart/${part}`, rationale(part)] as const),
  ['reviewReport/Findings', probe((w) => !stopReason(reportWith(w, '')).includes('under the heading'), true)],
  ['reviewReport/Runner evidence:', probe((w) => hasEvidence(w, 'green on'), true)],
  ['reviewReport/green on', probe((w) => hasEvidence('Runner evidence:', w), true)],
  ['reviewReport/approved subject to runner checks', probe(reserved, true)],
  ['reviewReport/Circumvention: none', probe(answered, true)],
  ['toolchainIssueTitle/Toolchain: backlog or next major', probe(toolchain, 'Issue #7 closed.')],
]);

/** The whole Dutch evidence line, which the per-word cases cannot show: each of them mixes two languages. */
export const dutchEvidenceLine = (): boolean => hasEvidence('Runnerbewijs:', 'groen op');
