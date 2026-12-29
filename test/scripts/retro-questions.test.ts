// The retro no longer asks what was read but not used (spec retro, "Form", "Docs" and "Starter"; owner decision
// 25 December 2026).
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { retro, retroText } from '../../scripts/kit/retro.mjs';
import { expectAbsent } from '../support/absence.ts';

/** Backticks removed and whitespace collapsed (line breaks in markdown). */
const flat = (text: string): string => text.replace(/`/g, '').replace(/\s+/g, ' ');

const DROPPED = /read but not used/i;
const DROPPED_EXAMPLES = {
  recognizes: ['- Read but not used: [fill in]', 'what was read but not used'],
  allows: ['Was this ticket needed', 'sessions not read'],
} as const;

/** The block as printed for a branch without any measurement data. */
function block(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'retro-questions-'));
  try {
    return retroText(retro({ measurementDir: dir, transcriptDir: dir, branch: 'feat-x', runs: () => null }), 'feat-x');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('the retro without the question about what was read but not used', () => {
  test('the form of the retro no longer asks what was read but not used, and keeps the other questions in order', () => {
    const questions = [...block().matchAll(/^- ([^:\n]+): /gm)].map((match) => match[1]);
    expect(questions).toEqual([
      'Was this ticket needed',
      'Agents',
      'Way of working',
      'Use of subagents',
      'Interaction with the owner',
      'Green on the first CI run of the branch',
      'Skills loaded',
      'Blocking review findings',
      'Questions to the owner after the yes',
      'signal',
    ]);
  });

  test('the glossary of the template no longer names the question', () => {
    const row = readFileSync('docs/how-it-works.md', 'utf8')
      .split('\n')
      .find((line) => line.startsWith('| **Retro**'));
    expect(flat(row ?? '')).toContain('First: was the ticket needed. Then four questions');
    expectAbsent(flat(row ?? ''), DROPPED, DROPPED_EXAMPLES);
  });

  test('the working agreements of the starter no longer name the question', () => {
    const agreements = flat(readFileSync('starter/AGENTS.md', 'utf8'));
    expect(agreements).toContain('Every PR ends with ## Retro: was it needed; then one line each');
    expectAbsent(agreements, DROPPED, DROPPED_EXAMPLES);
  });
});
