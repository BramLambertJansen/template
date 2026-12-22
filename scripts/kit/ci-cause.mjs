// Spec ci-log point 10: the cause of a red CI job from its log, for `pnpm pr:log`. Causes replace the excerpt only
// when they are complete; in doubt the excerpt stays. Recognition works on lines without timestamp and ANSI codes,
// the excerpt gets the original lines. No regex here may backtrack badly: job logs hold very long lines.
import { logLines } from './github-evidence.mjs';

const MAX_LINES = 120;
const MAX_WIDTH = 300;
const MAX_CAUSES = 10;
const MAX_NAMES = 5;
const MAX_DIFFS = 6;
const TAIL = 15;

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const EXIT_ERROR = /^##\[error\]Process completed with exit code \d+\.$/;
const AGGREGATOR = /^##\[error\](a part of .+ is \S+)$/;
const GATE_RED = /^✗ gate:fast(?: \([^)]*\))? red: (.+)$/;
const GATE_RESULT = /^([✓✗]) (\S+) \(\d+(?:\.\d+)? s\)$/;
const RUNNER_PREFIX = /^(?:\/home\/runner\/work\/[^/]+\/[^/]+\/|\/repo\/|\/tmp\/new-resource-[^/]+\/)/;

const TSC_ERROR = /^(\S.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/;
const ESLINT_FINDING = /^\s+(\d+):(\d+)\s+(?:error|warning)\s+(.*)$/;
const ESLINT_SUMMARY = /^✖ (\d+) problems?\b/;
const VITEST_HEADING = /^⎯+ Failed (?:Suites|Tests) (\d+) ⎯+$/;
const VITEST_FAIL = /^\s*FAIL\s/;
const PLAYWRIGHT_BLOCK = /^\s*\d+\) \[[^\]]+\] › (\S+:\d+:\d+) › (.*)$/;
const PLAYWRIGHT_FAILED = /^\s*(\d+) failed$/;
const PLAYWRIGHT_FLAKY = /^\s*(\d+) flaky$/;
const SNAPSHOT_DIFFERS = '✗ check:snapshot: generated files differ';
const EARLY_RED = '✗ early-tests: ';
const EARLY_COUNT = /^✗ early-tests: (\d+) (?:real failures|tests expected a refusal and got 501)$/;
const EARLY_HINT = '  the guard let the request through, ';

/** A cause is one or more output lines. @typedef {string[]} Cause */
/** The causes of one tool, or `null` when they are not complete. @typedef {(lines: string[]) => Cause[] | null} Recogniser */
/** @typedef {{ lines: string[], complete: boolean }} Found */

/** @param {string} file */
const short = (file) => file.replace(RUNNER_PREFIX, '');

/** @param {readonly string[]} lines @param {RegExp} pattern the sum of its first group over all lines */
function sum(lines, pattern) {
  return lines.reduce((total, line) => total + Number(pattern.exec(line)?.[1] ?? 0), 0);
}

/** The lines of at most 10 causes, each at most 300 characters. @param {Cause[]} causes @returns {string[]} */
function capped(causes) {
  const lines = causes
    .slice(0, MAX_CAUSES)
    .flat()
    .map((line) => (line.length > MAX_WIDTH ? `${line.slice(0, MAX_WIDTH)}…` : line));
  const more = causes.length - MAX_CAUSES;
  return more > 0 ? [...lines, `… (${String(more)} more)`] : lines;
}

/** The position in a stack frame line that starts with `prefix`, else null. @param {string} line @param {string} prefix */
function frame(line, prefix) {
  const text = line.trim();
  if (!text.startsWith(prefix)) return null;
  let position = text.slice(text.lastIndexOf(' ') + 1);
  if (position.startsWith('(')) position = position.slice(1);
  if (position.endsWith(')')) position = position.slice(0, -1);
  return /:\d+:\d+$/.test(position) ? short(position) : null;
}

/** At most 6 difference lines of one failure, up to its first frame. @param {string[]} lines @param {string} prefix */
function differences(lines, prefix) {
  /** @type {string[]} */
  const found = [];
  let received = false;
  for (const line of lines) {
    const text = line.trim();
    if (frame(text, prefix) !== null) break;
    if (text.startsWith('+ Received')) received = true;
    else if (text === 'Call log:') received = false;
    else if ((received && /^[-+] /.test(text)) || /^(?:Expected|Received)[^:]*:/.test(text)) found.push(`  ${text}`);
  }
  return found.slice(0, MAX_DIFFS);
}

/** @param {string[]} names @param {string[]} rest the lines after the `FAIL` lines @returns {Cause | null} */
function vitestCause(names, rest) {
  const position = rest.map((line) => frame(line, '❯ ')).find((found) => found !== null);
  const message = rest.find((line) => line.trim() !== '')?.trim();
  if (position === undefined || message === undefined || /^[❯⎯]/.test(message)) return null;
  const more = names.length - MAX_NAMES;
  return [
    position,
    ...names.slice(0, MAX_NAMES).map((name) => `  ${name}`),
    ...(more > 0 ? [`  … (${String(more)} more tests)`] : []),
    `  ${message}`,
    ...differences(rest, '❯ '),
  ];
}

/** Per block of adjacent `FAIL` lines: the names and what follows. @param {string[]} lines */
function vitestBlocks(lines) {
  const fails = lines.map((line) => VITEST_FAIL.test(line));
  const starts = fails.flatMap((fail, index) => (fail && !fails[index - 1] ? [index] : []));
  return starts.map((start, index) => {
    let end = start;
    while (fails[end]) end += 1;
    const names = lines.slice(start, end).map((line) => line.replace(VITEST_FAIL, '').trim());
    return { names, rest: lines.slice(end, starts[index + 1] ?? lines.length) };
  });
}

/** @param {string} line */
function breaksVitest(line) {
  const at = line.indexOf('Unhandled');
  return (at >= 0 && /Error|Rejection/.test(line.slice(at))) || line.startsWith('✗ skipped in CI:');
}

/** @type {Recogniser} */
function vitest(lines) {
  const first = lines.findIndex((line) => VITEST_HEADING.test(line.trim()));
  const last = lines.findLastIndex((line) => line.trimStart().startsWith('Test Files'));
  if (first < 0 || last < first || lines.some(breaksVitest)) return null;
  const body = lines.slice(first, last);
  const reported = sum(
    body.map((line) => line.trim()),
    VITEST_HEADING,
  );
  const blocks = vitestBlocks(body);
  if (new Set(blocks.flatMap((block) => block.names)).size !== reported) return null;
  const causes = blocks.map((block) => vitestCause(block.names, block.rest));
  return causes.every((cause) => cause !== null) ? causes : null;
}

/** @param {string} title without the trailing rule that Playwright draws */
function plainTitle(title) {
  let text = title.trimEnd();
  while (text.endsWith('─')) text = text.slice(0, -1);
  return text.trimEnd();
}

/** @param {string[]} block one failing test, header line first @returns {Cause | null} */
function playwrightCause(block) {
  const [, position = '', title = ''] = PLAYWRIGHT_BLOCK.exec(block[0] ?? '') ?? [];
  const messages = ['Test timeout', 'Error:'].flatMap((mark) => {
    const found = block.slice(1).find((line) => line.includes(mark));
    return found === undefined ? [] : [`  ${found.trim()}`];
  });
  if (messages.length === 0) return null;
  const at = block.map((line) => frame(line, 'at ')).find((found) => found !== null);
  return [at ?? short(position), `  ${plainTitle(title)}`, ...new Set(messages), ...differences(block, 'at ')];
}

/** @type {Recogniser} */
function playwright(lines) {
  if (lines.some((line) => line.includes('not a part of any test') || /\d interrupted\b/.test(line))) return null;
  const starts = lines.flatMap((line, index) => (PLAYWRIGHT_BLOCK.test(line) ? [index] : []));
  const causes = starts.map((start, index) => {
    const summary = lines.findIndex(
      (line, at) => at > start && (PLAYWRIGHT_FAILED.test(line) || PLAYWRIGHT_FLAKY.test(line)),
    );
    const next = starts[index + 1] ?? lines.length;
    return playwrightCause(lines.slice(start, summary < 0 ? next : Math.min(summary, next)));
  });
  if (causes.length !== sum(lines, PLAYWRIGHT_FAILED) + sum(lines, PLAYWRIGHT_FLAKY)) return null;
  return causes.every((cause) => cause !== null) ? causes : null;
}

/** One finding in the shape of point 10; null for a shape that may miss part of the message. */
function eslintFinding(/** @type {string} */ text) {
  const rest = text.trimEnd();
  const gap = rest.lastIndexOf('  ');
  if (gap >= 0) return `${rest.slice(0, gap).trimEnd()} (${rest.slice(gap).trim()})`;
  return rest.startsWith('Parsing error') ? rest : null;
}

/** @type {Recogniser} */
function eslint(lines) {
  if (lines.some((line) => line.includes('There are suppressions left'))) return null;
  /** @type {Cause[]} */
  const causes = [];
  let file = '';
  for (const line of lines) {
    if (line.startsWith('/')) file = short(line.trim());
    const [, row, column, text] = ESLINT_FINDING.exec(line) ?? [];
    const finding = text === undefined ? null : eslintFinding(text);
    if (finding !== null && file !== '') causes.push([`${file}:${String(row)}:${String(column)} ${finding}`]);
  }
  const reported = sum(lines, ESLINT_SUMMARY);
  return reported > 0 && causes.length === reported ? causes : null;
}

/** The first two indented lines after line `index`: the reason of a tsc error. @param {string[]} lines @param {number} index */
function reason(lines, index) {
  const next = lines.slice(index + 1, index + 3);
  const end = next.findIndex((line) => !line.startsWith(' ') || line.trim() === '');
  return next.slice(0, end < 0 ? next.length : end).map((line) => `  ${line.trim()}`);
}

/** @type {Recogniser} */
function tsc(lines) {
  if (lines.some((line) => line.includes('error TS') && !TSC_ERROR.test(line))) return null;
  const causes = lines.flatMap((line, index) => {
    const [, file, row, column, code, message] = TSC_ERROR.exec(line) ?? [];
    if (file === undefined) return [];
    const head = `${short(file)}:${String(row)}:${String(column)} ${String(code)}: ${String(message)}`;
    return [[head, ...reason(lines, index)]];
  });
  return causes.length > 0 ? causes : null;
}

/** @type {Recogniser} */
function snapshot(lines) {
  return lines.filter((line) => line.startsWith(SNAPSHOT_DIFFERS)).map((line) => [line]);
}

/** @param {string} line */
const vitestRed = (line) => line.trimStart().startsWith('Test Files') && /\d failed/.test(line);

/**
 * The closing list of early-tests, after the last `Test Files` line, as one cause: its red parts whole, the waiting
 * tests only as their count. Without a red vitest the list points to an error above it, so it is not complete.
 * @type {Recogniser}
 */
function earlyTests(lines) {
  if (!lines.some(vitestRed)) return null;
  const list = lines.slice(lines.findLastIndex((line) => line.trimStart().startsWith('Test Files')) + 1);
  /** @type {Cause} */
  const kept = [];
  for (const [index, line] of list.entries()) {
    if (line.startsWith('… early-tests: ')) kept.push(line);
    if (!line.startsWith(EARLY_RED)) continue;
    const end = list.findIndex((next, at) => at > index && !next.startsWith('  '));
    const part = list.slice(index, end < 0 ? list.length : end);
    const found = part.slice(1).filter((item) => !item.startsWith(EARLY_HINT)).length;
    if (Number(EARLY_COUNT.exec(line)?.[1]) !== found) return null;
    kept.push(...part);
  }
  return kept.some((line) => line.startsWith(EARLY_RED)) ? [kept] : null;
}

/**
 * In output order: the list of early-tests first, because it splits the real failures from the rest.
 * @type {{ red: (line: string) => boolean, causes: Recogniser }[]}
 */
const TOOLS = [
  { red: (line) => line.startsWith(EARLY_RED), causes: earlyTests },
  { red: vitestRed, causes: vitest },
  { red: (line) => PLAYWRIGHT_FAILED.test(line), causes: playwright },
  { red: (line) => ESLINT_SUMMARY.test(line), causes: eslint },
  { red: (line) => line.includes(': typecheck fails after'), causes: tsc },
  { red: (line) => line.startsWith(SNAPSHOT_DIFFERS), causes: snapshot },
];

/** The tool of a `gate:fast` script. @type {ReadonlyMap<string, Recogniser>} */
const SCRIPTS = new Map([
  ['typecheck', tsc],
  ['lint', eslint],
  ['test:unit', vitest],
]);

/** A failure that no recogniser shows, also next to a tool with complete causes. @param {string} line */
function unrecognised(line) {
  if (line.startsWith('✗ red: ')) return line.slice('✗ red: '.length).trim() !== 'runner';
  // Another check:snapshot failure points to earlier lines.
  if (line.startsWith('✗ check:snapshot:')) return !line.startsWith(SNAPSHOT_DIFFERS);
  // Vitest names a failed teardown only here, not in its summary.
  if (line.startsWith('error during close')) return true;
  return /^\s*not ok \d/.test(line) || breaksVitest(line);
}

/** Outside `gate:fast`: every red tool, or null. @param {string[]} lines @returns {string[] | null} */
function toolCauses(lines) {
  const red = TOOLS.filter((tool) => lines.some(tool.red));
  if (red.length === 0 || lines.some(unrecognised)) return null;
  const found = red.map((tool) => tool.causes(lines));
  return found.every((causes) => causes !== null) ? found.flatMap(capped) : null;
}

/** The lines of one red script: its causes, else its last lines. @param {string} name @param {string[]} output @returns {Found} */
function scriptLines(name, output) {
  const causes = SCRIPTS.get(name)?.(output) ?? null;
  if (causes !== null && causes.length > 0) return { lines: [`${name}:`, ...capped(causes)], complete: true };
  const filled = output.filter((line) => line.trim() !== '' && !line.startsWith('[ELIFECYCLE]'));
  const left = filled.length - TAIL;
  const count = left > 0 ? [`… (${String(left)} lines left out)`] : [];
  return { lines: [`${name}:`, ...count, ...filled.slice(-TAIL)], complete: false };
}

/**
 * The output of every red script of a `gate:fast` run; null without the result list or the header of a red script.
 * @param {string[]} lines @returns {Found | null}
 */
function gateCauses(lines) {
  const red = lines.findLastIndex((line) => GATE_RED.test(line));
  const names = (GATE_RED.exec(lines[red] ?? '')?.[1] ?? '').split(', ');
  let list = red;
  while (list > 0 && GATE_RESULT.test(lines[list - 1] ?? '')) list -= 1;
  const failed = lines.slice(list, red).flatMap((line) => {
    const [, mark, name] = GATE_RESULT.exec(line) ?? [];
    return mark === '✗' ? [name] : [];
  });
  if (failed.length !== names.length || !names.every((name) => failed.includes(name))) return null;
  /** @type {number[]} */
  const headers = [];
  for (const name of names) {
    const header = lines.indexOf(`── ${name} ──`, (headers.at(-1) ?? -1) + 1);
    if (header < 0 || header >= list) return null;
    headers.push(header);
  }
  const scripts = names.map((name, index) =>
    scriptLines(name, lines.slice((headers[index] ?? 0) + 1, headers[index + 1] ?? list)),
  );
  return {
    lines: [`red: ${names.join(', ')}`, ...scripts.flatMap((script) => script.lines)],
    complete: scripts.every((script) => script.complete),
  };
}

/** What one segment gives besides its excerpt, or null. @param {string[]} lines @returns {Found | null} */
function segmentCauses(lines) {
  const errors = lines.filter((line) => line.startsWith('##[error]'));
  const onlyExit = errors.every((line) => EXIT_ERROR.test(line));
  const parts = errors.flatMap((line) => AGGREGATOR.exec(line)?.[1] ?? []);
  if (parts.length > 0 && errors.every((line) => EXIT_ERROR.test(line) || AGGREGATOR.test(line)))
    return { lines: parts, complete: true };
  if (lines.some((line) => GATE_RED.test(line))) {
    const gate = gateCauses(lines);
    return gate === null ? null : { lines: gate.lines, complete: gate.complete && onlyExit };
  }
  const causes = onlyExit ? toolCauses(lines) : null;
  return causes === null ? null : { lines: causes, complete: true };
}

/** The log cut after each run of adjacent `##[error]` lines, as `[from, to)`. @param {string[]} lines */
function segments(lines) {
  const errors = lines.map((line) => line.startsWith('##[error]'));
  const ends = errors.flatMap((error, index) => (error && !errors[index + 1] ? [index + 1] : []));
  return ends.map((to, index) => ({ from: ends[index - 1] ?? 0, to }));
}

/**
 * @param {string} log the job log
 * @param {(log: string) => string[]} excerpt the fallback (`foutUittreksel`)
 * @returns {string[]}
 */
export function jobLines(log, excerpt) {
  const raw = log.split('\n');
  const plain = logLines(log).map((line) => line.replace(ANSI, ''));
  const results = segments(plain).map(({ from, to }) => ({
    found: segmentCauses(plain.slice(from, to)),
    original: raw.slice(from, to).join('\n'),
  }));
  if (results.every((result) => result.found === null)) return excerpt(log);
  const lines = results.flatMap(({ found, original }, index) => [
    ...(index === 0 ? [] : ['…']),
    ...(found === null ? excerpt(original) : found.lines),
    ...(found === null || found.complete ? [] : ['…', ...excerpt(original)]),
  ]);
  return lines.length <= MAX_LINES
    ? lines
    : [...lines.slice(0, MAX_LINES), `… (${String(lines.length - MAX_LINES)} lines left out)`];
}
