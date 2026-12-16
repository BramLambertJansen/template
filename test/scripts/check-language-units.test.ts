// Tests for part A of docs/template/specs/english-conversion-strings.md, check rule 6 (AC-6): `pnpm check:language
// --units <file>` (scripts/kit/check-language-cli.mjs) prints the units of one file, one line per unit
// `<line> <kind> <dutch|-> <text>` with a line break inside a unit printed as `\n`, and exits 0. It reads the working
// tree relative to its cwd and needs no merge-base; a missing file exits 2. Dutch samples come from
// test/scripts/fixtures/english-conversion/language/dutch/strings.txt (D14).
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { ROOT, cleanup, corpusLines, tempDir } from './check-language-kit.ts';

afterEach(cleanup);

const CLI = path.join(ROOT, 'scripts/kit/check-language-cli.mjs');
const dutch = corpusLines('dutch', 'strings.txt');
const nlEcho = dutch[1] ?? '';
const nlFirst = dutch[4] ?? '';
const nlSecond = dutch[9] ?? '';

/** A plain directory (no git repo, so no merge-base) holding `file` with `content`. */
function workDir(file: string, content: string): string {
  const dir = tempDir('check-language-units-');
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
  return dir;
}

function units(dir: string, file: string): { status: number | null; lines: string[]; output: string } {
  const result = spawnSync(process.execPath, [CLI, '--units', file], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
  const output = `${result.stdout}\n${result.stderr}`;
  return { status: result.status, lines: result.stdout.split('\n').filter(Boolean), output };
}

const SHELL = [
  '#!/usr/bin/env bash',
  '# Builds the app.',
  `echo "${nlEcho}"`,
  'cat <<EOF',
  nlFirst,
  nlSecond,
  'EOF',
  '',
].join('\n');

describe('english-conversion-strings/AC-6: check:language --units prints the units of one file', () => {
  test('english-conversion-strings/AC-6: --units outside a git repo exits 0 and prints one line per unit', () => {
    const dir = workDir('scripts/build.sh', SHELL);
    const run = units(dir, 'scripts/build.sh');
    expect(run.status, run.output).toBe(0);
    for (const printed of run.lines)
      expect(printed, run.output).toMatch(/^\d+ (?:prose|comment|string|testName|path) (?:dutch|-) /);
  });

  test('english-conversion-strings/AC-6: a Dutch echo argument is printed with its line, kind `string` and the Dutch flag', () => {
    const dir = workDir('scripts/build.sh', SHELL);
    const run = units(dir, 'scripts/build.sh');
    const hit = run.lines.filter((printed) => printed.includes(nlEcho));
    expect(hit, run.output).toHaveLength(1);
    expect(hit[0] ?? '', run.output).toMatch(/^3 string dutch /);
  });

  test('english-conversion-strings/AC-6: an English comment is printed with `-` as its flag', () => {
    const dir = workDir('scripts/build.sh', SHELL);
    const run = units(dir, 'scripts/build.sh');
    const comment = run.lines.filter((printed) => /^2 comment - \s*Builds the app\.$/.test(printed));
    expect(comment, run.output).toHaveLength(1);
  });

  test('english-conversion-strings/AC-6: a here-document body of two lines is one line of output with `\\n` between them', () => {
    const dir = workDir('scripts/build.sh', SHELL);
    const run = units(dir, 'scripts/build.sh');
    const hit = run.lines.filter((printed) => printed.includes(nlFirst));
    expect(hit, run.output).toHaveLength(1);
    expect(hit[0] ?? '', run.output).toContain(`${nlFirst}\\n${nlSecond}`);
    expect(hit[0] ?? '', run.output).toMatch(/^\d+ string dutch /);
    expect(
      run.lines.some((printed) => printed.startsWith(nlSecond)),
      run.output,
    ).toBe(false);
  });

  test('recall hits are reported separately without changing the unit stream', () => {
    const dir = workDir('sample.ts', 'export const label = "basis";');
    const run = units(dir, 'sample.ts');
    expect(run.status, run.output).toBe(0);
    expect(run.lines).toEqual(['1 string - basis', '0 path - sample']);
    expect(run.output).toContain('recall: 1 string basis');
  });

  test('english-conversion-strings/AC-6: a missing file exits 2', () => {
    const dir = workDir('scripts/build.sh', SHELL);
    const run = units(dir, 'scripts/missing.sh');
    expect(run.status, run.output).toBe(2);
  });
});
