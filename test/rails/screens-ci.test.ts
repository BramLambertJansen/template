import { readFileSync } from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, test } from 'vitest';
import { expandAliases } from './workflow-text.ts';

// Spec screen-check: CI uploads the pictures of the screens from a green run of ui:check, here and in the starter.
const ROOT = path.join(import.meta.dirname, '../..');
const FOLDER = '.runner-output/test-results/screens/';

type Row = Readonly<Record<string, string>>;

interface Job {
  readonly name: string;
  readonly text: string;
}

function jobsOf(file: string): Job[] {
  const text = expandAliases(readFileSync(path.join(ROOT, file), 'utf8'));
  const jobs = text.slice(text.search(/^jobs:$/m));
  return jobs
    .split(/^(?= {2}[\w-]+:\s*$)/m)
    .slice(1)
    .map((block) => ({ name: /^ {2}([\w-]+):/.exec(block)?.[1] ?? '', text: block }));
}

/** The rows of a matrix: `include:` rows in braces, or one list `name: [a, b]`. */
function rowsOf(job: Job): Row[] {
  const matrix = /^ {6}matrix:\n((?: {8,}.*\n|\s*#.*\n)+)/m.exec(job.text)?.[1] ?? '';
  const included = [...matrix.matchAll(/^ {10}- \{(.*)\}$/gm)].map((row) =>
    Object.fromEntries(
      [...(row[1] ?? '').matchAll(/(\w+): (?:"([^"]*)"|([^,]+?))\s*(?:,|$)/g)].map((pair) => [
        pair[1] ?? '',
        pair[2] ?? pair[3]?.trim() ?? '',
      ]),
    ),
  );
  if (included.length > 0) return included;
  const list = /^ {8}(\w+): \[(.*)\]$/m.exec(matrix);
  return (list?.[2] ?? '').split(', ').map((value) => ({ [list?.[1] ?? '']: value }));
}

interface Upload {
  readonly job: Job;
  readonly condition: string;
  readonly with: Row;
}

function uploadsOf(job: Job): Upload[] {
  return job.text
    .split(/^(?= {6}- )/m)
    .filter((step) => step.includes('actions/upload-artifact@') && step.includes('screens'))
    .map((step) => ({
      job,
      condition: /^ {6}(?:- | {2})if: (.*)$/m.exec(step)?.[1] ?? '',
      with: Object.fromEntries(
        [...step.matchAll(/^ {10}([\w-]+): (.*)$/gm)].map((line) => [line[1] ?? '', line[2] ?? '']),
      ),
    }));
}

/** A GitHub expression for one row of the matrix, in a run that is green so far or not. */
function evaluate(expression: string, row: Row, green: boolean): unknown {
  return runInNewContext(expression, {
    matrix: row,
    strategy: { 'job-index': 0 },
    success: () => green,
    failure: () => !green,
    always: () => true,
    cancelled: () => false,
    startsWith: (text: string, start: string) => text.startsWith(start),
    endsWith: (text: string, end: string) => text.endsWith(end),
    contains: (text: string, part: string) => text.includes(part),
  });
}

/** Whether the step runs; a condition without a status function means `success()` as well. */
function runs(condition: string, row: Row, green: boolean): boolean {
  const expression = condition.replace(/^\$\{\{\s*(.*?)\s*\}\}$/, '$1');
  if (/\b(success|failure|always|cancelled)\(\)/.test(expression)) return Boolean(evaluate(expression, row, green));
  return green && (expression === '' || Boolean(evaluate(expression, row, green)));
}

/** A value of `with:`, with its `${{ … }}` worked out. */
const worked = (value: string, row: Row): string =>
  value.replaceAll(/\$\{\{\s*(.*?)\s*\}\}/g, (_, expression: string) =>
    String(evaluate(expression.replace('strategy.job-index', "strategy['job-index']"), row, true)),
  );

const isUiCheck = (row: Row): boolean => row['script'] === 'ui:check' || row['check'] === 'ui:check';

describe.each([
  {
    file: '.github/workflows/ci.yml',
    job: 'gate-slow-part',
    // Both halves run the step; the screens are all in the second, so only there no pictures is red.
    missing: Object.fromEntries([
      ['1/2', 'ignore'],
      ['2/2', 'error'],
    ]),
    uiRows: 2,
  },
  {
    file: 'starter/github/workflows/ci.yml',
    job: 'slow',
    missing: Object.fromEntries([['', 'error']]),
    uiRows: 1,
  },
])('screen-check/AC-34: $file', ({ file, job, missing, uiRows }) => {
  const jobs = jobsOf(file);
  const uploads = () => jobs.flatMap(uploadsOf);
  const upload = (): Upload => {
    const [only, ...more] = uploads();
    expect(more).toHaveLength(0);
    if (only === undefined) throw new Error(`no step in ${file} uploads the pictures of the screens`);
    return only;
  };
  const rows = () => rowsOf(upload().job);

  test('screen-check/AC-34: the job of ui:check has the upload step, and no other job', () => {
    expect(jobs.map(({ name }) => name)).toContain(job);
    expect(jobs.filter((one) => rowsOf(one).some(isUiCheck)).map(({ name }) => name)).toStrictEqual([job]);
    expect(uploads().map((one) => one.job.name)).toStrictEqual([job]);
  });

  test('screen-check/AC-34: it runs only for ui:check, and only when green', () => {
    expect(rows().filter(isUiCheck)).toHaveLength(uiRows);
    const running = (green: boolean) => rows().filter((row) => runs(upload().condition, row, green));
    expect(running(true)).toStrictEqual(rows().filter(isUiCheck));
    expect(running(false)).toStrictEqual([]);
  });

  test('screen-check/AC-34: the folder of checkScreen, 7 days, red without pictures', () => {
    const given = upload().with;

    expect(given['path']).toBe(FOLDER);
    expect(given['name']).toBe('screens-${{ strategy.job-index }}');
    expect(given['retention-days']).toBe('7');
    // The folder of the runner starts with a dot; without this the action finds nothing in it.
    expect(given['include-hidden-files']).toBe('true');
    for (const row of rows().filter(isUiCheck)) {
      const half = row['ui'] ?? '';
      expect(worked(given['if-no-files-found'] ?? '', row), JSON.stringify(row)).toBe(missing[half]);
    }
  });
});
