// english-conversion-names/AC-13: every `pnpm` name that `sandbox.excludedCommands` takes out of the sandbox has its script
// in package.json, and the English names run the same file as the old ones (rule 5, point 6: both stay until phase 9).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';

const ROOT = path.resolve(import.meta.dirname, '../..');
const json = (file: string): unknown => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const scripts = z.object({ scripts: z.record(z.string(), z.string()) }).parse(json('package.json')).scripts;
const excluded = z
  .object({ sandbox: z.object({ excludedCommands: z.array(z.string()) }) })
  .parse(json('.claude/settings.json')).sandbox.excludedCommands;

/** The script names of the `pnpm <name> …` patterns. */
const names = excluded.flatMap((pattern) => {
  const name = /^pnpm (?:run )?([^\s*]+)/.exec(pattern)?.[1];
  return name === undefined ? [] : [name];
});

const PAIRS = [
  ['meting', 'metrics'],
  ['issue:leerpunt', 'issue:lesson'],
] as const;

describe('english-conversion-names/AC-13: the pnpm names of excludedCommands', () => {
  test('english-conversion-names/AC-13: every name has a script in package.json', () => {
    expect(names).toContain('pr:merge');
    expect(names.filter((name) => scripts[name] === undefined)).toEqual([]);
  });

  test.each(PAIRS)('english-conversion-names/AC-13: %s and %s are both in the list', (old, next) => {
    expect(excluded).toContain(`pnpm ${old} *`);
    expect(excluded).toContain(`pnpm ${next} *`);
  });

  test.each(PAIRS)('english-conversion-names/AC-13: %s and %s run the same command', (old, next) => {
    expect(scripts[old]).toBeDefined();
    expect(scripts[next]).toBe(scripts[old]);
  });
});
